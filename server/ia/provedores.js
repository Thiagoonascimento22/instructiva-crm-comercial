/* ============================================================
   IA · PROVEDORES (v3.1 · Engenharia de Vendas)
   ------------------------------------------------------------
   Um jeito só de conversar com Claude, GPT ou Gemini. O resto do
   CRM chama conversar()/extrair() e não sabe qual IA está por trás.
   - Claude: SDK oficial (@anthropic-ai/sdk), treinamento em cache de 1 h,
     esforço "low", tool_choice automático (o Sonnet 5.5 recusa ferramenta forçada).
   - GPT: Responses API (cache automático da OpenAI no começo igual do prompt).
   - Gemini: generateContent (cache implícito do Google).
   - Outras (v3.3): DeepSeek, Grok, Qwen, Mistral, Llama, Kimi, GLM… pelo
     OpenRouter (uma chave só, formato da OpenAI). Id "or:<fornecedor/modelo>".
   Preços em US$ por 1 milhão de tokens (conferidos em 09/12/2026 nos catálogos
   da OpenAI e do OpenRouter; o do OpenRouter é lido ao vivo quando dá).
   ============================================================ */
import Anthropic from "@anthropic-ai/sdk";

// nivel: "barato" (dia a dia), "equilibrado", "top" (análises caprichadas; mais caro)
export const MODELOS = {
  // OpenAI
  "gpt-6-luna": { provedor: "openai", nome: "GPT-6 Luna", entrada: 0.1, saida: 0.5, cacheLeitura: 0.01, cacheEscrita: 0.1, resumo: "O mais barato da OpenAI, ótimo pra conversar", nivel: "barato" },
  "gpt-6.1-terra": { provedor: "openai", nome: "GPT-6.1 Terra", entrada: 1, saida: 5, cacheLeitura: 0.05, cacheEscrita: 1, resumo: "GPT intermediário", nivel: "equilibrado" },
  "gpt-6.2-sol": { provedor: "openai", nome: "GPT-6.2 Sol", entrada: 2, saida: 10, cacheLeitura: 0.1, cacheEscrita: 2, resumo: "O GPT mais esperto do dia a dia, bom pra análises", nivel: "top" },
  "gpt-6.2-astra": { provedor: "openai", nome: "GPT-6.2 Astra", entrada: 8, saida: 40, cacheLeitura: 0.4, cacheEscrita: 8, resumo: "Topo de linha da OpenAI (caro)", nivel: "top" },
  "gpt-5-mini": { provedor: "openai", nome: "GPT-5 mini", entrada: 0.25, saida: 2, cacheLeitura: 0.025, cacheEscrita: 0.25, resumo: "GPT barato (geração anterior)", nivel: "barato", antigo: true },
  // Google
  "gemini-3.1-flash-lite": { provedor: "gemini", nome: "Gemini 3.1 Flash-Lite", entrada: 0.25, saida: 1.5, cacheLeitura: 0.025, cacheEscrita: 0.25, resumo: "O mais barato do Google", nivel: "barato" },
  "gemini-3.8-flash": { provedor: "gemini", nome: "Gemini 3.8 Flash", entrada: 0.75, saida: 3.75, cacheLeitura: 0.075, cacheEscrita: 0.75, resumo: "Gemini rápido e esperto", nivel: "equilibrado" },
  "gemini-4-hydrogen": { provedor: "gemini", nome: "Gemini 4 Hydrogen", entrada: 1.5, saida: 7.5, cacheLeitura: 0.075, cacheEscrita: 1.5, resumo: "Gemini 4, equilibrado", nivel: "equilibrado" },
  "gemini-4-neon": { provedor: "gemini", nome: "Gemini 4 Neon", entrada: 3, saida: 15, cacheLeitura: 0.15, cacheEscrita: 3, resumo: "Gemini 4 mais forte, bom pra análises", nivel: "top" },
  // Anthropic
  "claude-haiku-5-5": { provedor: "claude", nome: "Claude Haiku 5.5", entrada: 0.1, saida: 0.5, cacheLeitura: 0.01, cacheEscrita: 0.2, resumo: "Claude rápido e barato", nivel: "barato" },
  "claude-sonnet-5-5": { provedor: "claude", nome: "Claude Sonnet 5.5", entrada: 2, saida: 10, cacheLeitura: 0.2, cacheEscrita: 4, resumo: "O mais caprichado na conversa", nivel: "equilibrado" },
  "claude-opus-5-5": { provedor: "claude", nome: "Claude Opus 5.5", entrada: 4, saida: 20, cacheLeitura: 0.2, cacheEscrita: 8, resumo: "O Claude mais inteligente, ótimo pra análises", nivel: "top" },
  // Outras, pelo OpenRouter (uma chave só)
  "or:deepseek/deepseek-v4.1-flash": { provedor: "openrouter", nome: "DeepSeek V4.1 Flash", entrada: 0.12, saida: 0.48, cacheLeitura: 0.12, cacheEscrita: 0.12, resumo: "Chinesa, muito barata", nivel: "barato" },
  "or:qwen/qwen4-35b-a3b": { provedor: "openrouter", nome: "Qwen 4 35B", entrada: 0.06, saida: 0.36, cacheLeitura: 0.06, cacheEscrita: 0.06, resumo: "Alibaba, baratíssima", nivel: "barato" },
  "or:meta-llama/llama-4-maverick": { provedor: "openrouter", nome: "Llama 4 Maverick", entrada: 0.35, saida: 1, cacheLeitura: 0.35, cacheEscrita: 0.35, resumo: "Meta (Facebook), código aberto", nivel: "barato" },
  "or:mistralai/mistral-large-4-0": { provedor: "openrouter", nome: "Mistral Large 4", entrada: 0.7, saida: 2.1, cacheLeitura: 0.7, cacheEscrita: 0.7, resumo: "Francesa, equilibrada", nivel: "equilibrado" },
  "or:z-ai/glm-5.4": { provedor: "openrouter", nome: "GLM 5.4", entrada: 1.4, saida: 4.4, cacheLeitura: 1.4, cacheEscrita: 1.4, resumo: "Zhipu, equilibrada", nivel: "equilibrado" },
  "or:qwen/qwen4-max": { provedor: "openrouter", nome: "Qwen 4 Max", entrada: 1.425, saida: 4.275, cacheLeitura: 1.425, cacheEscrita: 1.425, resumo: "Alibaba, a mais forte deles", nivel: "top" },
  "or:x-ai/grok-4.7": { provedor: "openrouter", nome: "Grok 4.7", entrada: 2, saida: 6, cacheLeitura: 0.5, cacheEscrita: 2, resumo: "xAI (Elon Musk)", nivel: "top" },
  "or:moonshotai/kimi-k3.1-pro": { provedor: "openrouter", nome: "Kimi K3.1 Pro", entrada: 0.253, saida: 8.1, cacheLeitura: 0.253, cacheEscrita: 0.253, resumo: "Moonshot, forte em raciocínio", nivel: "top" },
};
export const PROVEDORES = {
  openai: { nome: "OpenAI (GPT)", chave: "OPENAI_API_KEY", site: "platform.openai.com" },
  gemini: { nome: "Google (Gemini)", chave: "GEMINI_API_KEY", site: "aistudio.google.com" },
  claude: { nome: "Anthropic (Claude)", chave: "ANTHROPIC_API_KEY", site: "console.anthropic.com" },
  openrouter: { nome: "Outras IAs (OpenRouter)", chave: "OPENROUTER_API_KEY", site: "openrouter.ai" },
};
// modelos do OpenRouter que o gerente acrescentou pela busca (ficam em db.engenharia.modelosExtras)
const EXTRAS = new Map();
export function registrarExtras(lista) {
  EXTRAS.clear();
  for (const m of lista || []) if (m && /^or:[\w.-]+\/[\w.:-]+$/.test(m.id) && !MODELOS[m.id]) EXTRAS.set(m.id, { provedor: "openrouter", nome: String(m.nome || m.id.slice(3)).slice(0, 60), entrada: +m.entrada || 0, saida: +m.saida || 0, cacheLeitura: +m.cacheLeitura || +m.entrada || 0, cacheEscrita: +m.entrada || 0, resumo: "Acrescentado pela busca", nivel: "extra" });
}
export function infoModelo(id) { return MODELOS[id] || EXTRAS.get(id) || null; }
export function listaModelos() { return [...Object.entries(MODELOS), ...EXTRAS.entries()].map(([id, m]) => ({ id, ...m })); }
export const MODELO_PADRAO_CONVERSA = "gpt-6-luna";
export const MODELO_PADRAO_LEITURA = "gpt-6-luna";

export class ErroIA extends Error {
  constructor(msg, { repetir = false, provedor = "", status = 0 } = {}) { super(msg); this.repetir = repetir; this.provedor = provedor; this.status = status; }
}

function custoUSD(modelo, u) {
  const p = infoModelo(modelo) || MODELOS[MODELO_PADRAO_CONVERSA];
  return ((u.entrada || 0) * p.entrada + (u.cacheLeitura || 0) * p.cacheLeitura + (u.cacheEscrita || 0) * p.cacheEscrita + (u.saida || 0) * p.saida) / 1e6;
}
const somaUso = (a, b) => ({ entrada: a.entrada + (b.entrada || 0), cacheLeitura: a.cacheLeitura + (b.cacheLeitura || 0), cacheEscrita: a.cacheEscrita + (b.cacheEscrita || 0), saida: a.saida + (b.saida || 0) });
const usoZero = () => ({ entrada: 0, cacheLeitura: 0, cacheEscrita: 0, saida: 0 });

// v3.5.5: a IA vê as fotos que o lead mandou (vão junto do texto do turno, em resolução baixa)
const conteudoOpenAI = (t) => (t.imagens && t.imagens.length ? [{ type: "input_text", text: t.texto }, ...t.imagens.map((i) => ({ type: "input_image", image_url: `data:${i.mime};base64,${i.base64}`, detail: "low" }))] : t.texto);
const conteudoClaude = (t) => (t.imagens && t.imagens.length ? [{ type: "text", text: t.texto }, ...t.imagens.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.base64 } }))] : t.texto);
const partesGemini = (t) => [{ text: t.texto }, ...(t.imagens || []).map((i) => ({ inline_data: { mime_type: i.mime, data: i.base64 } }))];
const conteudoOR = (t) => (t.imagens && t.imagens.length ? [{ type: "text", text: t.texto }, ...t.imagens.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.base64}` } }))] : t.texto);

// histórico do CRM -> turnos alternados (junta mensagens seguidas do mesmo lado)
function turnos(mensagens) {
  const out = [];
  for (const m of mensagens || []) {
    const papel = m.papel === "lead" ? "lead" : "ia";
    const texto = String(m.texto || "").trim();
    if (!texto) continue;
    const imgs = papel === "lead" && Array.isArray(m.imagens) ? m.imagens.filter((i) => i && i.base64) : [];
    const ult = out[out.length - 1];
    if (ult && ult.papel === papel) { ult.texto += "\n" + texto; if (imgs.length) ult.imagens = [...(ult.imagens || []), ...imgs]; }
    else out.push(imgs.length ? { papel, texto, imagens: imgs } : { papel, texto });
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
function paramsClaude(modelo, extra, esforco = "low") {
  const p = { model: modelo, max_tokens: 8000, output_config: { effort: esforco }, ...extra };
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
  const msgs = turnos(mensagens).map((t) => ({ role: t.papel === "lead" ? "user" : "assistant", content: t.papel === "lead" ? conteudoClaude(t) : t.texto }));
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
async function extrairClaude({ modelo, sistema, texto, ferramenta, chaves, maxTokens, esforco }) {
  const cli = clienteClaude(chaves.claude);
  const tools = [{ name: ferramenta.nome, description: ferramenta.descricao, input_schema: ferramenta.parametros }];
  let uso = usoZero();
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    let resp;
    try {
      resp = await cli.beta.messages.create(paramsClaude(modelo, {
        system: sistema + `\n\nEntregue o resultado chamando a ferramenta ${ferramenta.nome}, uma única vez, sem escrever texto fora dela.`,
        tools, tool_choice: { type: "auto" }, max_tokens: Math.max(4000, maxTokens || 0), messages: [{ role: "user", content: texto }],
      }, esforco || "low"));
    } catch (e) { throw erroClaude(e); }
    uso = somaUso(uso, usoClaude(resp.usage));
    const c = resp.content.find((b) => b.type === "tool_use" && b.name === ferramenta.nome);
    if (c && resp.stop_reason !== "max_tokens") return { dados: c.input || {}, uso };
  }
  return { dados: null, uso };
}

/* ---------------- GPT (OpenAI · Responses API) ----------------
   Os GPT-6 só aceitam ferramenta + raciocínio pela Responses API (testado em 08/12/2026). */
async function chamarOpenAI(chave, corpo, esforco = "low") {
  if (!chave) throw new ErroIA("Falta a chave da OpenAI (OPENAI_API_KEY)", { provedor: "openai" });
  const base = { store: false, max_output_tokens: 4000, reasoning: { effort: esforco }, include: ["reasoning.encrypted_content"], ...corpo };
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
  for (const t of turnos(mensagens)) input.push({ role: t.papel === "lead" ? "user" : "assistant", content: t.papel === "lead" ? conteudoOpenAI(t) : t.texto });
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
async function extrairOpenAI({ modelo, sistema, texto, ferramenta, chaves, maxTokens, esforco }) {
  const j = await chamarOpenAI(chaves.openai, {
    model: modelo, max_output_tokens: maxTokens || 3000,
    input: [{ role: "developer", content: sistema }, { role: "user", content: texto }],
    tools: [ferramentaOpenAI(ferramenta)],
    tool_choice: { type: "function", name: ferramenta.nome },
  }, esforco || "low");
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
  if (!chave) throw new ErroIA("Falta a chave do Gemini (cole em Inteligência › Cérebro da IA)", { provedor: "gemini" });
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
  const contents = turnos(mensagens).map((t) => ({ role: t.papel === "lead" ? "user" : "model", parts: t.papel === "lead" ? partesGemini(t) : [{ text: t.texto }] }));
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
async function extrairGemini({ modelo, sistema, texto, ferramenta, chaves, maxTokens, esforco }) {
  const j = await chamarGemini(chaves.gemini, modelo, {
    systemInstruction: { parts: [{ text: sistema }] },
    contents: [{ role: "user", parts: [{ text }] }],
    tools: [{ functionDeclarations: [{ name: ferramenta.nome, description: ferramenta.descricao, parameters: esquemaGemini(ferramenta.parametros) }] }],
    toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [ferramenta.nome] } },
    generationConfig: { maxOutputTokens: maxTokens || 3000, thinkingConfig: { thinkingLevel: esforco === "medium" || esforco === "high" ? "high" : "low" } },
  });
  const parts = ((((j.candidates || [])[0] || {}).content) || {}).parts || [];
  const c = parts.find((p) => p.functionCall);
  return { dados: c ? c.functionCall.args || {} : null, uso: usoGemini(j.usageMetadata) };
}

/* ---------------- Outras IAs (OpenRouter · formato chat da OpenAI) ---------------- */
async function chamarOpenRouter(chave, corpo) {
  if (!chave) throw new ErroIA("Falta a chave do OpenRouter (cole em Inteligência › Cérebro da IA)", { provedor: "openrouter" });
  const h = { Authorization: "Bearer " + chave, "X-Title": "Instructiva CRM" };
  return comRepeticao(async () => {
    try { return await postJson("https://openrouter.ai/api/v1/chat/completions", h, corpo, "OpenRouter"); }
    catch (e) {
      // modelo que não aceita ferramenta forçada: tenta no automático
      if (e instanceof ErroIA && e.status === 400 && corpo.tool_choice && typeof corpo.tool_choice === "object") return await postJson("https://openrouter.ai/api/v1/chat/completions", h, { ...corpo, tool_choice: "auto" }, "OpenRouter");
      throw e;
    }
  }, "openrouter");
}
function usoOpenRouter(u) {
  if (!u) return usoZero();
  const cache = (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0;
  return { entrada: Math.max(0, (u.prompt_tokens || 0) - cache), cacheLeitura: cache, cacheEscrita: 0, saida: u.completion_tokens || 0 };
}
const idOR = (modelo) => String(modelo).replace(/^or:/, "");
const ferramentaOR = (f) => ({ type: "function", function: { name: f.nome, description: f.descricao, parameters: f.parametros } });
async function conversarOpenRouter({ modelo, sistemaFixo, sistemaContexto, mensagens, ferramentas, executar, maxRodadas, chaves }) {
  const tools = ferramentas.map(ferramentaOR);
  const msgs = [{ role: "system", content: sistemaFixo + "\n\n" + sistemaContexto }];
  for (const t of turnos(mensagens)) msgs.push({ role: t.papel === "lead" ? "user" : "assistant", content: t.papel === "lead" ? conteudoOR(t) : t.texto });
  let uso = usoZero(), texto = "", ultimoTexto = "";
  const acoes = [];
  for (let rodada = 0; rodada < maxRodadas; rodada++) {
    const j = await chamarOpenRouter(chaves.openrouter, { model: idOR(modelo), messages: msgs, ...(tools.length ? { tools, tool_choice: "auto" } : {}), max_tokens: 4000 });
    uso = somaUso(uso, usoOpenRouter(j.usage));
    const m = ((j.choices || [])[0] || {}).message || {};
    const t = String(m.content || "").trim();
    if (t) ultimoTexto = t;
    const chamadas = m.tool_calls || [];
    if (!chamadas.length) { texto = t; break; }
    msgs.push({ role: "assistant", content: m.content || "", tool_calls: chamadas });
    for (const c of chamadas) {
      let args = {};
      try { args = JSON.parse((c.function && c.function.arguments) || "{}"); } catch (_) {}
      let r;
      try { r = await executar(c.function.name, args); } catch (e) { r = "Erro: " + e.message; }
      acoes.push({ nome: c.function.name, args, resultado: String(r).slice(0, 500) });
      msgs.push({ role: "tool", tool_call_id: c.id, content: String(r) });
    }
  }
  return { texto: texto || ultimoTexto, acoes, uso };
}
async function extrairOpenRouter({ modelo, sistema, texto, ferramenta, chaves, maxTokens }) {
  const j = await chamarOpenRouter(chaves.openrouter, {
    model: idOR(modelo), max_tokens: maxTokens || 3000,
    messages: [{ role: "system", content: sistema + `\n\nEntregue o resultado chamando a ferramenta ${ferramenta.nome}.` }, { role: "user", content: texto }],
    tools: [ferramentaOR(ferramenta)], tool_choice: { type: "function", function: { name: ferramenta.nome } },
  });
  const m = ((j.choices || [])[0] || {}).message || {};
  const c = (m.tool_calls || []).find((x) => x.function && x.function.name === ferramenta.nome);
  let dados = null;
  if (c) { try { dados = JSON.parse(c.function.arguments || "{}"); } catch (_) {} }
  return { dados, uso: usoOpenRouter(j.usage) };
}

// catálogo ao vivo do OpenRouter (público, sem chave), guardado 12 h
let _catalogo = { em: 0, lista: [] };
export async function catalogoOpenRouter(busca = "") {
  if (Date.now() - _catalogo.em > 12 * 3600000 || !_catalogo.lista.length) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      _catalogo = { em: Date.now(), lista: (j.data || []).filter((m) => (m.supported_parameters || []).includes("tools") && !String(m.id).includes(":") && !String(m.id).startsWith("~")).map((m) => ({
        id: "or:" + m.id, nome: String(m.name || m.id).replace(/^[^:]+:\s*/, ""), fornecedor: String(m.id).split("/")[0], criado: (m.created || 0) * 1000,
        entrada: +(+((m.pricing || {}).prompt || 0) * 1e6).toFixed(4), saida: +(+((m.pricing || {}).completion || 0) * 1e6).toFixed(4),
        cacheLeitura: +(+((m.pricing || {}).input_cache_read || 0) * 1e6).toFixed(4) || undefined, contexto: m.context_length || 0,
      })).sort((a, b) => b.criado - a.criado) };
    } catch (e) { if (!_catalogo.lista.length) throw new ErroIA("Não consegui ler o catálogo do OpenRouter agora: " + e.message, { provedor: "openrouter" }); }
  }
  const q = String(busca || "").toLowerCase().trim();
  return (q ? _catalogo.lista.filter((m) => (m.id + " " + m.nome).toLowerCase().includes(q)) : _catalogo.lista).slice(0, 40);
}

/* ---------------- entrada única ---------------- */
export function provedorDe(modelo) { return (infoModelo(modelo) || {}).provedor || (String(modelo).startsWith("or:") ? "openrouter" : "claude"); }
const valido = (m) => !!infoModelo(m);

// conversa com ferramentas. Devolve { texto, acoes, uso, custoUSD, modelo, recusa? }
export async function conversar(op) {
  const modelo = valido(op.modelo) ? op.modelo : MODELO_PADRAO_CONVERSA;
  const base = { ferramentas: [], executar: async () => "", maxRodadas: 5, chaves: {}, ...op, modelo };
  const prov = provedorDe(modelo);
  const r = prov === "openai" ? await conversarOpenAI(base) : prov === "gemini" ? await conversarGemini(base) : prov === "openrouter" ? await conversarOpenRouter(base) : await conversarClaude(base);
  return { ...r, modelo, custoUSD: custoUSD(modelo, r.uso) };
}
// leitura estruturada (classificar, resumir, extrair). Devolve { dados, uso, custoUSD, modelo }
export async function extrair(op) {
  const modelo = valido(op.modelo) ? op.modelo : MODELO_PADRAO_LEITURA;
  const base = { chaves: {}, ...op, modelo };
  const prov = provedorDe(modelo);
  const r = prov === "openai" ? await extrairOpenAI(base) : prov === "gemini" ? await extrairGemini(base) : prov === "openrouter" ? await extrairOpenRouter(base) : await extrairClaude(base);
  return { ...r, modelo, custoUSD: custoUSD(modelo, r.uso) };
}
// texto livre (relatórios/análises antigas que agora usam a IA nova)
export async function escrever({ modelo, sistema, texto, chaves, maxTokens = 3000 }) {
  modelo = valido(modelo) ? modelo : MODELO_PADRAO_LEITURA;
  const prov = provedorDe(modelo);
  if (prov === "openrouter") {
    const j = await chamarOpenRouter(chaves.openrouter, { model: idOR(modelo), max_tokens: maxTokens, messages: [{ role: "system", content: sistema }, { role: "user", content: texto }] });
    const u = usoOpenRouter(j.usage);
    return { texto: String((((j.choices || [])[0] || {}).message || {}).content || "").trim(), uso: u, custoUSD: custoUSD(modelo, u), modelo };
  }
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

// teste rápido de um modelo (tela Cérebro da IA): manda uma pergunta curtinha e mede o tempo
export async function testarModelo({ modelo, chaves }) {
  const t0 = Date.now();
  const r = await escrever({ modelo, sistema: "Você é um teste de conexão. Responda em português, numa frase curta.", texto: "Diga 'Tudo certo por aqui!' e o seu nome de modelo.", chaves, maxTokens: 300 });
  return { ok: !!r.texto, resposta: String(r.texto || "").slice(0, 200), ms: Date.now() - t0, custoUSD: r.custoUSD, modelo: r.modelo };
}
