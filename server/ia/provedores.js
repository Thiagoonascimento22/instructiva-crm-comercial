/* ============================================================
   IA · PROVEDORES (v3.1 · Engenharia de Vendas)
   ------------------------------------------------------------
   Um jeito só de conversar com Claude, GPT ou Gemini. O resto do
   CRM chama conversar()/extrair() e não sabe qual IA está por trás.
   - Claude: SDK oficial (@anthropic-ai/sdk), treinamento em cache de 1 h,
     esforço "low", tool_choice automático (o Sonnet 5.5 recusa ferramenta forçada).
   - GPT: Responses API (cache automático da OpenAI no começo igual do prompt).
   - Gemini: generateContent (cache implícito do Google).
   Preços em US$ por 1 milhão de tokens (conferidos em 08/12/2026).
   ============================================================ */
import Anthropic from "@anthropic-ai/sdk";

export const MODELOS = {
  "claude-sonnet-5-5": { provedor: "claude", nome: "Claude Sonnet 5.5", entrada: 2, saida: 10, cacheLeitura: 0.2, cacheEscrita: 4, resumo: "O mais caprichado na conversa" },
  "claude-haiku-5-5": { provedor: "claude", nome: "Claude Haiku 5.5", entrada: 0.1, saida: 0.5, cacheLeitura: 0.01, cacheEscrita: 0.2, resumo: "Rápido e barato" },
  "gpt-6-luna": { provedor: "openai", nome: "GPT-6 Luna", entrada: 0.1, saida: 0.5, cacheLeitura: 0.01, cacheEscrita: 0.1, resumo: "O mais barato da OpenAI" },
  "gpt-6.1-terra": { provedor: "openai", nome: "GPT-6.1 Terra", entrada: 1, saida: 5, cacheLeitura: 0.05, cacheEscrita: 1, resumo: "GPT intermediário" },
  "gpt-5-mini": { provedor: "openai", nome: "GPT-5 mini", entrada: 0.25, saida: 2, cacheLeitura: 0.025, cacheEscrita: 0.25, resumo: "GPT barato (geração anterior)" },
  "gemini-3.1-flash-lite": { provedor: "gemini", nome: "Gemini 3.1 Flash-Lite", entrada: 0.25, saida: 1.5, cacheLeitura: 0.025, cacheEscrita: 0.25, resumo: "O mais barato do Google" },
  "gemini-3.8-flash": { provedor: "gemini", nome: "Gemini 3.8 Flash", entrada: 0.75, saida: 3.75, cacheLeitura: 0.075, cacheEscrita: 0.75, resumo: "Gemini mais esperto" },
};
export const MODELO_PADRAO_CONVERSA = "gpt-6-luna";
export const MODELO_PADRAO_LEITURA = "gpt-6-luna";

export class ErroIA extends Error {
  constructor(msg, { repetir = false, provedor = "", status = 0 } = {}) { super(msg); this.repetir = repetir; this.provedor = provedor; this.status = status; }
}

function custoUSD(modelo, u) {
  const p = MODELOS[modelo] || MODELOS[MODELO_PADRAO_CONVERSA];
  return ((u.entrada || 0) * p.entrada + (u.cacheLeitura || 0) * p.cacheLeitura + (u.cacheEscrita || 0) * p.cacheEscrita + (u.saida || 0) * p.saida) / 1e6;
}
const somaUso = (a, b) => ({ entrada: a.entrada + (b.entrada || 0), cacheLeitura: a.cacheLeitura + (b.cacheLeitura || 0), cacheEscrita: a.cacheEscrita + (b.cacheEscrita || 0), saida: a.saida + (b.saida || 0) });
const usoZero = () => ({ entrada: 0, cacheLeitura: 0, cacheEscrita: 0, saida: 0 });

// histórico do CRM -> turnos alternados (junta mensagens seguidas do mesmo lado)
function turnos(mensagens) {
  const out = [];
  for (const m of mensagens || []) {
    const papel = m.papel === "lead" ? "lead" : "ia";
    const texto = String(m.texto || "").trim();
    if (!texto) continue;
    const ult = out[out.length - 1];
    if (ult && ult.papel === papel) ult.texto += "\n" + texto;
    else out.push({ papel, texto });
  }
  // a conversa precisa começar pelo lado do lead
  if (out.length && out[0].papel !== "lead") out.unshift({ papel: "lead", texto: "[a conversa foi iniciada pela escola]" });
  return out;
}

async function comRepeticao(fn, provedor) {
  let ultimo;
  for (let i = 0; i < 3; i++) {
    try { return await fn(); } catch (e) {
      ultimo = e;
      if (!(e instanceof ErroIA) || !e.repetir || i === 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1) + Math.random() * 500));
    }
  }
  throw ultimo;
}
function erroHttp(provedor, status, corpo) {
  const msg = (corpo && (corpo.error && (corpo.error.message || corpo.error.status))) || ("HTTP " + status);
  return new ErroIA(`${provedor}: ${msg}`, { repetir: status === 429 || status >= 500 || status === 408, provedor, status });
}
async function postJson(url, headers, body, provedor) {
  let r;
  try {
    r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  } catch (e) { throw new ErroIA(`${provedor}: sem conexão (${e.message})`, { repetir: true, provedor }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erroHttp(provedor, r.status, j);
  return j;
}

/* ---------------- Claude ---------------- */
const _clientes = new Map();
function clienteClaude(chave) {
  if (!chave) throw new ErroIA("Falta a chave do Claude (ANTHROPIC_API_KEY)", { provedor: "claude" });
  if (!_clientes.has(chave)) _clientes.set(chave, new Anthropic({ apiKey: chave, maxRetries: 2, timeout: 90000 }));
  return _clientes.get(chave);
}
function erroClaude(e) {
  if (e instanceof ErroIA) return e;
  const st = e && e.status;
  if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError) return new ErroIA("Claude: " + e.message, { repetir: true, provedor: "claude", status: st || 0 });
  if (e instanceof Anthropic.AuthenticationError) return new ErroIA("Claude: chave inválida", { provedor: "claude", status: st });
  if (e instanceof Anthropic.APIError) return new ErroIA("Claude: " + e.message, { repetir: st === 529, provedor: "claude", status: st });
  return new ErroIA("Claude: " + ((e && e.message) || e), { repetir: true, provedor: "claude" });
}
function usoClaude(u) {
  if (!u) return usoZero();
  return { entrada: u.input_tokens || 0, cacheLeitura: u.cache_read_input_tokens || 0, cacheEscrita: u.cache_creation_input_tokens || 0, saida: u.output_tokens || 0 };
}
function paramsClaude(modelo, extra) {
  const p = { model: modelo, max_tokens: 8000, output_config: { effort: "low" }, ...extra };
  // Sonnet 5.5: se o filtro de segurança recusar, o próprio servidor tenta outro modelo
  if (modelo === "claude-sonnet-5-5") { p.betas = ["server-side-fallback-2026-07-01"]; p.fallbacks = "default"; }
  return p;
}
async function conversarClaude({ modelo, sistemaFixo, sistemaContexto, mensagens, ferramentas, executar, maxRodadas, chaves }) {
  const cli = clienteClaude(chaves.claude);
  const tools = ferramentas.map((f) => ({ name: f.nome, description: f.descricao, input_schema: f.parametros }));
  const system = [
    { type: "text", text: sistemaFixo, cache_control: { type: "ephemeral", ttl: "1h" } },
    { type: "text", text: sistemaContexto },
  ];
  const msgs = turnos(mensagens).map((t) => ({ role: t.papel === "lead" ? "user" : "assistant", content: t.texto }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") throw new ErroIA("não há mensagem nova do lead pra responder", { provedor: "claude" });
  let uso = usoZero(), texto = "", ultimoTexto = "";
  const acoes = [];
  for (let rodada = 0; rodada < maxRodadas; rodada++) {
    let resp;
    try { resp = await cli.beta.messages.create(paramsClaude(modelo, { system, tools, tool_choice: { type: "auto" }, messages: msgs })); }
    catch (e) { throw erroClaude(e); }
    uso = somaUso(uso, usoClaude(resp.usage));
    const textos = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (textos) ultimoTexto = textos;
    if (resp.stop_reason === "refusal") return { texto: "", acoes, uso, recusa: true };
    if (resp.stop_reason === "pause_turn") { msgs.push({ role: "assistant", content: resp.content }); continue; }
    const chamadas = resp.content.filter((b) => b.type === "tool_use");
    if (!chamadas.length) { texto = textos; break; }
    msgs.push({ role: "assistant", content: resp.content });
    const resultados = [];
    for (const c of chamadas) {
      let r, erro = false;
      try { r = await executar(c.name, c.input || {}); } catch (e) { r = "Erro: " + e.message; erro = true; }
      acoes.push({ nome: c.name, args: c.input || {}, resultado: String(r).slice(0, 500) });
      resultados.push({ type: "tool_result", tool_use_id: c.id, content: String(r), ...(erro ? { is_error: true } : {}) });
    }
    msgs.push({ role: "user", content: resultados });
  }
  return { texto: texto || ultimoTexto, acoes, uso };
}
async function extrairClaude({ modelo, sistema, texto, ferramenta, chaves }) {
  const cli = clienteClaude(chaves.claude);
  const tools = [{ name: ferramenta.nome, description: ferramenta.descricao, input_schema: ferramenta.parametros }];
  let uso = usoZero();
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    let resp;
    try {
      resp = await cli.beta.messages.create(paramsClaude(modelo, {
        system: sistema + `\n\nEntregue o resultado chamando a ferramenta ${ferramenta.nome}, uma única vez, sem escrever texto fora dela.`,
        tools, tool_choice: { type: "auto" }, max_tokens: 4000, messages: [{ role: "user", content: texto }],
      }));
    } catch (e) { throw erroClaude(e); }
    uso = somaUso(uso, usoClaude(resp.usage));
    const c = resp.content.find((b) => b.type === "tool_use" && b.name === ferramenta.nome);
    if (c && resp.stop_reason !== "max_tokens") return { dados: c.input || {}, uso };
  }
  return { dados: null, uso };
}

/* ---------------- GPT (OpenAI · Responses API) ----------------
   Os GPT-6 só aceitam ferramenta + raciocínio pela Responses API (testado em 08/12/2026). */
async function chamarOpenAI(chave, corpo) {
  if (!chave) throw new ErroIA("Falta a chave da OpenAI (OPENAI_API_KEY)", { provedor: "openai" });
  const base = { store: false, max_output_tokens: 4000, reasoning: { effort: "low" }, include: ["reasoning.encrypted_content"], ...corpo };
  return comRepeticao(async () => {
    try { return await postJson("https://api.openai.com/v1/responses", { Authorization: "Bearer " + chave }, base, "GPT"); }
    catch (e) {
      // modelo que não raciocina: tenta sem o ajuste de raciocínio
      if (e instanceof ErroIA && e.status === 400 && /reasoning|effort|encrypted/i.test(e.message)) {
        const { reasoning, include, ...sem } = base;
        return await postJson("https://api.openai.com/v1/responses", { Authorization: "Bearer " + chave }, sem, "GPT");
      }
      throw e;
    }
  }, "openai");
}
function usoOpenAI(u) {
  if (!u) return usoZero();
  const d = u.input_tokens_details || {};
  const cache = d.cached_tokens || 0, escrita = d.cache_write_tokens || 0;
  return { entrada: Math.max(0, (u.input_tokens || 0) - cache - escrita), cacheLeitura: cache, cacheEscrita: escrita, saida: u.output_tokens || 0 };
}
const textoOpenAI = (j) => (j.output || []).filter((o) => o.type === "message").flatMap((o) => o.content || []).filter((c) => c.type === "output_text").map((c) => c.text).join("\n").trim();
const ferramentaOpenAI = (f) => ({ type: "function", name: f.nome, description: f.descricao, parameters: f.parametros, strict: false });
async function conversarOpenAI({ modelo, sistemaFixo, sistemaContexto, mensagens, ferramentas, executar, maxRodadas, chaves }) {
  const tools = ferramentas.map(ferramentaOpenAI);
  let input = [{ role: "developer", content: sistemaFixo }];
  for (const t of turnos(mensagens)) input.push({ role: t.papel === "lead" ? "user" : "assistant", content: t.texto });
  input.push({ role: "developer", content: sistemaContexto }); // contexto no fim: o começo fica igual e entra no cache
  let uso = usoZero(), texto = "", ultimoTexto = "";
  const acoes = [];
  for (let rodada = 0; rodada < maxRodadas; rodada++) {
    const j = await chamarOpenAI(chaves.openai, { model: modelo, input, tools, tool_choice: "auto" });
    uso = somaUso(uso, usoOpenAI(j.usage));
    const t = textoOpenAI(j);
    if (t) ultimoTexto = t;
    const chamadas = (j.output || []).filter((o) => o.type === "function_call");
    if (!chamadas.length) { texto = t; break; }
    input = input.concat(j.output); // devolve tudo (inclui o raciocínio criptografado)
    for (const c of chamadas) {
      let args = {};
      try { args = JSON.parse(c.arguments || "{}"); } catch (_) {}
      let r;
      try { r = await executar(c.name, args); } catch (e) { r = "Erro: " + e.message; }
      acoes.push({ nome: c.name, args, resultado: String(r).slice(0, 500) });
      input.push({ type: "function_call_output", call_id: c.call_id, output: String(r) });
    }
  }
  return { texto: texto || ultimoTexto, acoes, uso };
}
async function extrairOpenAI({ modelo, sistema, texto, ferramenta, chaves }) {
  const j = await chamarOpenAI(chaves.openai, {
    model: modelo, max_output_tokens: 3000,
    input: [{ role: "developer", content: sistema }, { role: "user", content: texto }],
    tools: [ferramentaOpenAI(ferramenta)],
    tool_choice: { type: "function", name: ferramenta.nome },
  });
  const c = (j.output || []).find((o) => o.type === "function_call");
  let dados = null;
  if (c) { try { dados = JSON.parse(c.arguments || "{}"); } catch (_) {} }
  return { dados, uso: usoOpenAI(j.usage) };
}

/* ---------------- Gemini (Google) ---------------- */
function esquemaGemini(s) {
  // o Gemini aceita um pedaço do JSON Schema: tira o que ele não entende
  if (!s || typeof s !== "object") return s;
  if (Array.isArray(s)) return s.map(esquemaGemini);
  const o = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "additionalProperties" || k === "$schema") continue;
    o[k] = typeof v === "object" ? esquemaGemini(v) : v;
  }
  return o;
}
async function chamarGemini(chave, modelo, corpo) {
  if (!chave) throw new ErroIA("Falta a chave do Gemini (cole em Engenharia de Vendas › IA)", { provedor: "gemini" });
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`;
  return comRepeticao(async () => {
    try { return await postJson(url, { "x-goog-api-key": chave }, corpo, "Gemini"); }
    catch (e) {
      if (e instanceof ErroIA && e.status === 400 && corpo.generationConfig && corpo.generationConfig.thinkingConfig && /think/i.test(e.message)) {
        const gc = { ...corpo.generationConfig }; delete gc.thinkingConfig;
        return await postJson(url, { "x-goog-api-key": chave }, { ...corpo, generationConfig: gc }, "Gemini");
      }
      throw e;
    }
  }, "gemini");
}
function usoGemini(u) {
  if (!u) return usoZero();
  const cache = u.cachedContentTokenCount || 0;
  return { entrada: Math.max(0, (u.promptTokenCount || 0) - cache), cacheLeitura: cache, cacheEscrita: 0, saida: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}
async function conversarGemini({ modelo, sistemaFixo, sistemaContexto, mensagens, ferramentas, executar, maxRodadas, chaves }) {
  const tools = [{ functionDeclarations: ferramentas.map((f) => ({ name: f.nome, description: f.descricao, parameters: esquemaGemini(f.parametros) })) }];
  const contents = turnos(mensagens).map((t) => ({ role: t.papel === "lead" ? "user" : "model", parts: [{ text: t.texto }] }));
  let uso = usoZero(), texto = "", ultimoTexto = "";
  const acoes = [];
  for (let rodada = 0; rodada < maxRodadas; rodada++) {
    const j = await chamarGemini(chaves.gemini, modelo, {
      systemInstruction: { parts: [{ text: sistemaFixo + "\n\n" + sistemaContexto }] },
      contents, tools, toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      generationConfig: { maxOutputTokens: 4000, thinkingConfig: { thinkingLevel: "low" } },
    });
    uso = somaUso(uso, usoGemini(j.usageMetadata));
    const cand = (j.candidates || [])[0] || {};
    const parts = (cand.content && cand.content.parts) || [];
    const t = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("\n").trim();
    if (t) ultimoTexto = t;
    const chamadas = parts.filter((p) => p.functionCall);
    if (!chamadas.length) { texto = t; break; }
    contents.push(cand.content); // devolve igual (inclui a assinatura do raciocínio)
    const respostas = [];
    for (const p of chamadas) {
      const args = p.functionCall.args || {};
      let r;
      try { r = await executar(p.functionCall.name, args); } catch (e) { r = "Erro: " + e.message; }
      acoes.push({ nome: p.functionCall.name, args, resultado: String(r).slice(0, 500) });
      respostas.push({ functionResponse: { name: p.functionCall.name, response: { resultado: String(r) } } });
    }
    contents.push({ role: "user", parts: respostas });
  }
  return { texto: texto || ultimoTexto, acoes, uso };
}
async function extrairGemini({ modelo, sistema, texto, ferramenta, chaves }) {
  const j = await chamarGemini(chaves.gemini, modelo, {
    systemInstruction: { parts: [{ text: sistema }] },
    contents: [{ role: "user", parts: [{ text }] }],
    tools: [{ functionDeclarations: [{ name: ferramenta.nome, description: ferramenta.descricao, parameters: esquemaGemini(ferramenta.parametros) }] }],
    toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [ferramenta.nome] } },
    generationConfig: { maxOutputTokens: 3000, thinkingConfig: { thinkingLevel: "low" } },
  });
  const parts = ((((j.candidates || [])[0] || {}).content) || {}).parts || [];
  const c = parts.find((p) => p.functionCall);
  return { dados: c ? c.functionCall.args || {} : null, uso: usoGemini(j.usageMetadata) };
}

/* ---------------- entrada única ---------------- */
export function provedorDe(modelo) { return (MODELOS[modelo] || {}).provedor || "claude"; }

// conversa com ferramentas. Devolve { texto, acoes, uso, custoUSD, modelo, recusa? }
export async function conversar(op) {
  const modelo = MODELOS[op.modelo] ? op.modelo : MODELO_PADRAO_CONVERSA;
  const base = { ferramentas: [], executar: async () => "", maxRodadas: 5, chaves: {}, ...op, modelo };
  const prov = provedorDe(modelo);
  const r = prov === "openai" ? await conversarOpenAI(base) : prov === "gemini" ? await conversarGemini(base) : await conversarClaude(base);
  return { ...r, modelo, custoUSD: custoUSD(modelo, r.uso) };
}
// leitura estruturada (classificar, resumir, extrair). Devolve { dados, uso, custoUSD, modelo }
export async function extrair(op) {
  const modelo = MODELOS[op.modelo] ? op.modelo : MODELO_PADRAO_LEITURA;
  const base = { chaves: {}, ...op, modelo };
  const prov = provedorDe(modelo);
  const r = prov === "openai" ? await extrairOpenAI(base) : prov === "gemini" ? await extrairGemini(base) : await extrairClaude(base);
  return { ...r, modelo, custoUSD: custoUSD(modelo, r.uso) };
}
// texto livre (relatórios/análises antigas que agora usam a IA nova)
export async function escrever({ modelo, sistema, texto, chaves, maxTokens = 3000 }) {
  modelo = MODELOS[modelo] ? modelo : MODELO_PADRAO_LEITURA;
  const prov = provedorDe(modelo);
  if (prov === "openai") {
    const j = await chamarOpenAI(chaves.openai, { model: modelo, max_output_tokens: maxTokens, input: [{ role: "developer", content: sistema }, { role: "user", content: texto }] });
    const u = usoOpenAI(j.usage);
    return { texto: textoOpenAI(j), uso: u, custoUSD: custoUSD(modelo, u), modelo };
  }
  if (prov === "gemini") {
    const j = await chamarGemini(chaves.gemini, modelo, { systemInstruction: { parts: [{ text: sistema }] }, contents: [{ role: "user", parts: [{ text: texto }] }], generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: "low" } } });
    const u = usoGemini(j.usageMetadata);
    const parts = ((((j.candidates || [])[0] || {}).content) || {}).parts || [];
    return { texto: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("\n").trim(), uso: u, custoUSD: custoUSD(modelo, u), modelo };
  }
  const cli = clienteClaude(chaves.claude);
  let resp;
  try { resp = await cli.beta.messages.create(paramsClaude(modelo, { max_tokens: Math.max(maxTokens, 4000), system: sistema, messages: [{ role: "user", content: texto }] })); }
  catch (e) { throw erroClaude(e); }
  const u = usoClaude(resp.usage);
  return { texto: resp.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim(), uso: u, custoUSD: custoUSD(modelo, u), modelo };
}
