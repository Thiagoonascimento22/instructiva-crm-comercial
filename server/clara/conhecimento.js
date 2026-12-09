/* ============================================================
   BASE DE CONHECIMENTO + CATÁLOGO DE PRODUTOS (porte da Clara)
   ------------------------------------------------------------
   Mesmo contrato da Clara (rotas, corpos e respostas em snake_case), com
   prefixo /api/ia:
     Clara /api/conhecimento/...  →  /api/ia/conhecimento/...
     Clara /api/produtos...       →  /api/ia/produtos...
   Sem Postgres: documentos, trechos (com vetores) e perguntas sem resposta
   ficam em <dataDir>/ia-conhecimento.json (carrega 1x, grava com atraso de
   ~1s, tmp + rename). Produtos ficam em db.engenharia.produtos.

   Busca híbrida igual à da Clara: palavras-chave (BM25 em português, sem
   acento, com radicais e stopwords) + semelhança de vetores (OpenAI
   text-embedding-3-small, mínimo 0,28), juntadas por Reciprocal Rank
   Fusion (k = 60, 20 candidatos de cada lado). Sem chave da OpenAI ou se os
   vetores falharem, usa só as palavras-chave.
   ============================================================ */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Busboy from "busboy";

const PREFIXO = "/api/ia";
const NOME_ARQUIVO = "ia-conhecimento.json";

// Mesmos números da Clara
const TAMANHO_TRECHO = 1200;
const SOBREPOSICAO = 150;
const MODELO_EMBEDDING = "text-embedding-3-small";
const LOTE_EMBEDDING = 96;            // Clara manda 96 textos por chamada (limite da tarefa: 100)
const SIMILARIDADE_MINIMA = 0.28;
const RRF_K = 60;
const CANDIDATOS = 20;                // LIMIT 20 em cada busca antes da fusão
const LIMITE_TESTE = 6;               // testar-busca devolve 6 trechos
const MAX_ARQUIVO = 25 * 1024 * 1024; // 25 MB por arquivo
const MAX_ARQUIVOS = 10;              // até 10 arquivos por envio
const PRODUTOS_NO_PROMPT = 40;        // a Clara manda no máximo 40 produtos ativos para a IA

// BM25
const K1 = 1.2;
const B = 0.75;

const agoraIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const semAcento = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

class ErroHttp extends Error {
  constructor(status, msg, detalhes) { super(msg); this.status = status; this.detalhes = detalhes; }
}

/* ============================================================
   TEXTO: trechos, HTML, catálogo (cópias fiéis da Clara)
   ============================================================ */

/** Divide em trechos de ~1.200 caracteres respeitando parágrafos, com sobreposição */
export function dividirEmTrechos(texto, tamanho = TAMANHO_TRECHO, sobreposicao = SOBREPOSICAO) {
  const limpo = String(texto || "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!limpo) return [];
  const paragrafos = limpo.split(/\n\n+/);
  const trechos = [];
  let atual = "";
  for (const p of paragrafos) {
    if ((atual + "\n\n" + p).length > tamanho && atual) {
      trechos.push(atual.trim());
      atual = atual.slice(-sobreposicao) + "\n\n" + p;
    } else {
      atual = atual ? atual + "\n\n" + p : p;
    }
    while (atual.length > tamanho * 1.5) {
      trechos.push(atual.slice(0, tamanho).trim());
      atual = atual.slice(tamanho - sobreposicao);
    }
  }
  if (atual.trim()) trechos.push(atual.trim());
  return trechos;
}

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ccedil: "ç", atilde: "ã", otilde: "õ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", acirc: "â", ecirc: "ê", ocirc: "ô", agrave: "à" };

/** HTML → texto legível, preservando títulos, parágrafos e listas */
export function htmlParaTexto(html) {
  html = String(html || "");
  const titulo = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim();
  const t = html
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(h[1-6])[^>]*>/gi, "\n\n## ").replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<(br|\/p|\/div|\/section|\/article|\/tr|\/li)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        try { return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))); }
        catch { return m; }
      }
      return ENTIDADES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n /g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { titulo: titulo.replace(/\s+/g, " ").replace(/&amp;/g, "&"), texto: t };
}

function linksDoMesmoSite(html, base) {
  const out = new Set();
  for (const m of String(html).matchAll(/href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], base);
      if (u.host !== base.host || !/^https?:$/.test(u.protocol)) continue;
      if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|css|js|ico|xml)$/i.test(u.pathname)) continue;
      if (/(login|cart|carrinho|checkout|wp-admin|wp-json|feed|tag\/|author\/)/i.test(u.pathname)) continue;
      u.hash = ""; u.search = "";
      out.add(u.toString());
    } catch { /* link inválido */ }
  }
  return [...out];
}

const brl = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Catálogo em texto (o mesmo que a Clara põe no prompt e no documento "Catálogo de produtos e ofertas") */
export function textoCatalogo(produtos) {
  return (produtos || []).map((p) => [
    `## ${p.nome}`,
    p.descricao && `Descrição: ${p.descricao}`,
    p.publico && `Para quem é: ${p.publico}`,
    p.beneficios && `Benefícios: ${p.beneficios}`,
    p.preco != null && `Preço: ${brl(p.preco)}${p.preco_promocional != null ? ` — condição atual: ${brl(p.preco_promocional)}` : ""}`,
    p.parcelamento && `Parcelamento: ${p.parcelamento}`,
    p.garantia && `Garantia: ${p.garantia}`,
    p.link_checkout && `Link de pagamento: ${p.link_checkout}`,
    p.observacoes && `Regras/quando usar: ${p.observacoes}`,
  ].filter(Boolean).join("\n")).join("\n\n");
}

/** Trechos achados → texto para a IA (igual ao formatarTrechos da Clara) */
export function formatarTrechos(trechos) {
  if (!trechos || !trechos.length) return "Nenhum trecho encontrado na base de conhecimento.";
  return trechos.map((t, i) => `[${i + 1}] (${t.titulo})\n${t.conteudo ?? t.texto ?? ""}`).join("\n\n---\n\n");
}

/* ============================================================
   PALAVRAS-CHAVE: português, sem acento, stopwords + radical
   ============================================================ */
// Lista de stopwords do dicionário "portuguese" do Postgres (snowball), já sem acento
const STOPWORDS = new Set((
  "de a o que e do da em um para com nao uma os no se na por mais as dos como mas ao ele das seu sua ou quando muito nos ja eu " +
  "tambem so pelo pela ate isso ela entre depois sem mesmo aos seus quem nas me esse eles voce essa num nem suas meu minha numa " +
  "pelos elas qual lhe deles essas esses pelas este dele tu te voces vos lhes meus minhas teu tua teus tuas nosso nossa nossos " +
  "nossas dela delas esta estes estas aquele aquela aqueles aquelas isto aquilo estou estamos estao estive esteve estivemos " +
  "estiveram estava estavamos estavam estivera estiveramos esteja estejamos estejam estivesse estivessemos estivessem estiver " +
  "estivermos estiverem hei ha havemos hao houve houvemos houveram houvera houveramos haja hajamos hajam houvesse houvessemos " +
  "houvessem houver houvermos houverem houverei houvera houveremos houverao houveria houveriamos houveriam sou somos sao era " +
  "eramos eram fui foi fomos foram fora foramos seja sejamos sejam fosse fossemos fossem for formos forem serei sera seremos " +
  "serao seria seriamos seriam tenho tem temos tinha tinhamos tinham tive teve tivemos tiveram tivera tiveramos tenha tenhamos " +
  "tenham tivesse tivessemos tivessem tiver tivermos tiverem terei tera teremos terao teria teriamos teriam"
).split(" "));

// Sufixos removidos (o mais longo primeiro); o radical precisa ficar com 3+ letras
const SUFIXOS = ["izacao", "amento", "imento", "acao", "icao", "mente", "idade", "ancia", "encia", "ador", "edor", "idor", "avel", "ivel",
  "ismo", "ista", "eiro", "eira", "inho", "inha", "ando", "endo", "indo", "cao", "oso", "osa", "ico", "ica", "ivo", "iva", "ado", "ada",
  "ido", "ida", "ia", "ar", "er", "ir", "ao", "a", "e", "o"];

/** Radical simples em português (consistente entre a pergunta e o texto: preço/preços, parcela/parcelar/parcelamento) */
function radical(p) {
  if (p.length <= 3 || /\d/.test(p)) return p;
  // plural
  if (/(oes|aes)$/.test(p)) p = p.slice(0, -3) + "ao";
  else if (/[aeo]is$/.test(p) && p.length > 4) p = p.slice(0, -2) + "l";
  else if (/ns$/.test(p)) p = p.slice(0, -2) + "m";
  else if (/[rzl]es$/.test(p) && p.length > 4) p = p.slice(0, -2);
  else if (/[^su]s$/.test(p)) p = p.slice(0, -1);
  for (const s of SUFIXOS) {
    if (p.endsWith(s) && p.length - s.length >= 3) return p.slice(0, -s.length);
  }
  return p;
}

function termos(texto) {
  const out = [];
  for (const p of semAcento(texto).split(/[^a-z0-9]+/)) {
    if (p.length < 2 || STOPWORDS.has(p)) continue;
    out.push(radical(p));
  }
  return out;
}

/* ============================================================
   EMBEDDINGS (OpenAI)
   ============================================================ */
async function postarEmbeddings(lote, chave, tentativas, timeoutMs) {
  let ultimoErro = null;
  let espera = 1000;
  for (let t = 0; t < tentativas; t++) {
    if (t > 0) { await esperar(espera); espera = Math.min(espera * 2, 8000); }
    let r, j;
    try {
      r = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODELO_EMBEDDING, input: lote }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      j = await r.json().catch(() => null);
    } catch (e) {
      ultimoErro = new Error(`Embeddings: ${e.name === "TimeoutError" ? "a OpenAI não respondeu a tempo" : e.message}`);
      continue; // erro de rede/tempo: tenta de novo
    }
    if (r.ok && j && Array.isArray(j.data) && j.data.length === lote.length) return j;
    const msg = `Embeddings: ${j?.error?.message || r.status}`;
    if (r.status === 429 || r.status >= 500) {
      ultimoErro = new Error(msg);
      const ra = Number(r.headers.get("retry-after"));
      if (Number.isFinite(ra) && ra > 0) espera = Math.min(ra * 1000, 20000);
      continue;
    }
    throw new Error(r.ok ? "Embeddings: resposta inesperada da OpenAI" : msg);
  }
  throw ultimoErro || new Error("Embeddings: falhou");
}

async function gerarEmbeddings(textos, chave, { tentativas = 4, timeoutMs = 60000 } = {}) {
  const vetores = [];
  for (let i = 0; i < textos.length; i += LOTE_EMBEDDING) {
    const lote = textos.slice(i, i + LOTE_EMBEDDING);
    const j = await postarEmbeddings(lote, chave, tentativas, timeoutMs);
    for (const d of [...j.data].sort((a, b) => a.index - b.index)) vetores.push(d.embedding);
  }
  return vetores;
}

function norma(v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  return Math.sqrt(s);
}

/* ============================================================
   VALIDAÇÃO (equivalente ao zod da Clara, mensagens em português)
   ============================================================ */
function validar(corpo, regras, { parcial = false } = {}) {
  const fonte = corpo && typeof corpo === "object" ? corpo : {};
  const out = {};
  const detalhes = [];
  for (const [campo, r] of Object.entries(regras)) {
    let v = fonte[campo];
    if (v === undefined) {
      if (!parcial && "padrao" in r) out[campo] = r.padrao;
      else if (!parcial && r.obrigatorio) detalhes.push(`${campo}: obrigatório`);
      continue;
    }
    if (v === null) {
      if (r.nulo) out[campo] = null;
      else detalhes.push(`${campo}: não pode ficar vazio`);
      continue;
    }
    const max = r.max != null ? Number(r.max).toLocaleString("pt-BR") : "";
    switch (r.tipo) {
      case "texto":
        if (typeof v !== "string") { detalhes.push(`${campo}: esperava um texto`); continue; }
        if (r.min && v.length < r.min) { detalhes.push(`${campo}: obrigatório`); continue; }
        if (r.max != null && v.length > r.max) { detalhes.push(`${campo}: texto grande demais (máximo de ${max} caracteres)`); continue; }
        break;
      case "numero":
        if (typeof v !== "number" || !Number.isFinite(v)) { detalhes.push(`${campo}: esperava um número`); continue; }
        if (r.inteiro && !Number.isInteger(v)) { detalhes.push(`${campo}: esperava um número inteiro`); continue; }
        if (r.min != null && v < r.min) { detalhes.push(`${campo}: valor menor que ${r.min}`); continue; }
        if (r.max != null && v > r.max) { detalhes.push(`${campo}: valor maior que ${max}`); continue; }
        break;
      case "bool":
        if (typeof v !== "boolean") { detalhes.push(`${campo}: esperava verdadeiro ou falso`); continue; }
        break;
      case "enum":
        if (!r.valores.includes(v)) { detalhes.push(`${campo}: use ${r.valores.map((x) => `"${x}"`).join(" ou ")}`); continue; }
        break;
      case "url":
        if (typeof v !== "string") { detalhes.push(`${campo}: Endereço inválido`); continue; }
        try { new URL(v); } catch { detalhes.push(`${campo}: Endereço inválido`); continue; }
        break;
      case "id":
        if (typeof v !== "string" || !v || v.length > 100) { detalhes.push(`${campo}: identificador inválido`); continue; }
        break;
      case "faq":
        if (!Array.isArray(v)) { detalhes.push(`${campo}: esperava uma lista`); continue; }
        if (v.some((f) => !f || typeof f.pergunta !== "string" || typeof f.resposta !== "string")) { detalhes.push(`${campo}: cada item precisa de pergunta e resposta`); continue; }
        v = v.map((f) => ({ pergunta: f.pergunta, resposta: f.resposta }));
        break;
    }
    out[campo] = v;
  }
  if (detalhes.length) throw new ErroHttp(400, "Dados inválidos", detalhes);
  return out;
}

const REGRAS_PRODUTO = {
  nome: { tipo: "texto", min: 1, max: 160, obrigatorio: true },
  descricao: { tipo: "texto", max: 4000, padrao: "" },
  publico: { tipo: "texto", max: 1000, padrao: "" },
  beneficios: { tipo: "texto", max: 4000, padrao: "" },
  preco: { tipo: "numero", min: 0, max: 9999999999.99, nulo: true },
  preco_promocional: { tipo: "numero", min: 0, max: 9999999999.99, nulo: true },
  parcelamento: { tipo: "texto", max: 300, padrao: "" },
  link_checkout: { tipo: "texto", max: 600, padrao: "" },
  garantia: { tipo: "texto", max: 300, padrao: "" },
  observacoes: { tipo: "texto", max: 3000, padrao: "" },
  ativo: { tipo: "bool", padrao: true },
};
const dinheiro = (v) => (v == null ? null : Math.round(v * 100) / 100); // numeric(12,2)

/* ============================================================
   UPLOAD multipart (busboy): até 10 arquivos de até 25 MB
   ============================================================ */
function lerMultipart(req) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = Busboy({ headers: req.headers, defParamCharset: "utf8", limits: { fileSize: MAX_ARQUIVO, files: MAX_ARQUIVOS, fields: 50, fieldSize: 1024 * 1024 } });
    } catch {
      reject(new ErroHttp(400, "Envie os arquivos como formulário (multipart/form-data)"));
      return;
    }
    const campos = Object.create(null);
    const arquivos = [];
    let erro = null;
    let terminou = false;
    const fim = (e, v) => { if (terminou) return; terminou = true; e ? reject(e) : resolve(v); };
    bb.on("file", (_campo, stream, info) => {
      const partes = [];
      stream.on("data", (d) => { if (!stream.truncated) partes.push(d); });
      stream.on("limit", () => { partes.length = 0; erro = erro || new ErroHttp(413, `${info.filename || "Arquivo"}: maior que 25 MB`); });
      stream.on("end", () => {
        if (stream.truncated || !info.filename) return;
        arquivos.push({ nome: info.filename, mime: info.mimeType || "", buffer: Buffer.concat(partes) });
      });
    });
    bb.on("field", (k, v) => { campos[k] = v; });
    bb.on("filesLimit", () => { erro = erro || new ErroHttp(413, `Envie no máximo ${MAX_ARQUIVOS} arquivos de uma vez`); });
    bb.on("error", (e) => fim(new ErroHttp(400, `Não consegui ler o envio: ${e.message}`)));
    bb.on("close", () => (erro ? fim(erro) : fim(null, { campos, arquivos })));
    req.on("aborted", () => fim(new ErroHttp(400, "Envio interrompido")));
    req.pipe(bb);
  });
}

let _pdfParse = null;
async function lerPdf(buffer) {
  // lib interna: o index do pdf-parse tenta ler um arquivo de teste ao ser importado (mesmo cuidado da Clara)
  if (!_pdfParse) _pdfParse = (await import("pdf-parse/lib/pdf-parse.js")).default;
  // cópia num Uint8Array próprio: o pdf.js antigo ignora o byteOffset do Buffer (arquivo pequeno vem do pool e dava "bad XRef entry")
  return (await _pdfParse(new Uint8Array(buffer))).text;
}
let _mammoth = null;
async function lerDocx(buffer) {
  if (!_mammoth) { const m = await import("mammoth"); _mammoth = m.default || m; }
  return (await _mammoth.extractRawText({ buffer })).value;
}
/** TXT/MD/CSV: UTF-8; se não for UTF-8 válido (planilha salva no Windows), lê como Latin-1 */
function lerTexto(buffer) {
  let t;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { t = buffer.toString("latin1"); }
  return t.replace(/^﻿/, "");
}

/* ============================================================
   IMPORTAR SITE: download com tempo-limite
   ============================================================ */
function enderecoInterno(u) {
  const h = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h === "0.0.0.0" || h === "::" || h === "::1"
    || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    || /^(fc|fd|fe80)[0-9a-f]*:/.test(h) || /^::ffff:/.test(h);
}

async function baixar(url) {
  const u = new URL(url);
  if (enderecoInterno(u)) throw new Error("endereço interno não permitido");
  const r = await fetch(url, {
    headers: { "User-Agent": "EscolaInstructivaAI/1.0 (+base de conhecimento)", Accept: "text/html,text/plain" },
    signal: AbortSignal.timeout(20000),
    redirect: "follow",
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const tipo = r.headers.get("content-type") || "";
  if (!/text\/html|text\/plain/.test(tipo)) throw new Error(`tipo não suportado (${tipo.split(";")[0]})`);
  return r.text();
}

/* ============================================================
   INSTALAÇÃO
   ============================================================ */
export function instalarConhecimento({ app, auth, gerenteOnly, dataDir, chaves, db, salvar }) {
  const P = PREFIXO;
  const arquivo = path.join(dataDir, NOME_ARQUIVO);
  const getDb = () => (typeof db === "function" ? db() : db);
  const salvarBanco = () => { try { if (typeof salvar === "function") salvar(); } catch (e) { console.error("[ia/conhecimento] salvar banco:", e.message); } };
  const chaveOpenAI = () => {
    try { const c = typeof chaves === "function" ? chaves() : chaves; return String((c && c.openai) || "").trim(); }
    catch { return ""; }
  };

  /* ---------------- estado em memória ---------------- */
  /** documentos na ordem em que foram criados */
  let documentos = [];
  const porId = new Map();
  /** documento_id → trechos (ordem crescente) */
  const trechosPorDoc = new Map();
  let lacunas = [];

  function montarTrecho(t) {
    const emb = Array.isArray(t.embedding) && t.embedding.length ? Float32Array.from(t.embedding) : null;
    const lista = termos(t.conteudo);
    const tf = new Map();
    for (const x of lista) tf.set(x, (tf.get(x) || 0) + 1);
    return { id: t.id || uuid(), documento_id: t.documento_id, ordem: t.ordem, conteudo: t.conteudo, embedding: emb, _norma: emb ? norma(emb) : 0, _tf: tf, _len: lista.length || 1 };
  }

  function normalizarDoc(d) {
    return {
      id: String(d.id || uuid()),
      agente_id: d.agente_id ?? null,
      titulo: String(d.titulo ?? ""),
      tipo: d.tipo || "texto",
      conteudo: String(d.conteudo ?? ""),
      status: d.status || "processando",
      erro: d.erro ?? null,
      total_trechos: Number(d.total_trechos) || 0,
      categoria: d.categoria ?? "Geral",
      url_origem: d.url_origem ?? null,
      ativo: d.ativo !== false,
      criado_em: d.criado_em || agoraIso(),
      atualizado_em: d.atualizado_em || d.criado_em || agoraIso(),
    };
  }

  /* ---------------- disco ---------------- */
  function carregar() {
    try {
      if (!fs.existsSync(arquivo)) return;
      const j = JSON.parse(fs.readFileSync(arquivo, "utf8"));
      documentos = (Array.isArray(j.documentos) ? j.documentos : []).map(normalizarDoc);
      for (const d of documentos) porId.set(d.id, d);
      for (const t of Array.isArray(j.trechos) ? j.trechos : []) {
        if (!t || !porId.has(t.documento_id)) continue;
        if (!trechosPorDoc.has(t.documento_id)) trechosPorDoc.set(t.documento_id, []);
        trechosPorDoc.get(t.documento_id).push(montarTrecho(t));
      }
      for (const lista of trechosPorDoc.values()) lista.sort((a, b) => a.ordem - b.ordem);
      lacunas = Array.isArray(j.lacunas) ? j.lacunas.filter((l) => l && l.id) : [];
      let nTrechos = 0;
      for (const l of trechosPorDoc.values()) nTrechos += l.length;
      console.log(`[ia/conhecimento] base carregada: ${documentos.length} documentos, ${nTrechos} trechos, ${lacunas.length} perguntas sem resposta`);
    } catch (e) {
      console.error("[ia/conhecimento] não consegui ler", arquivo, "-", e.message);
      try { fs.copyFileSync(arquivo, arquivo + ".corrompido." + Date.now()); } catch { /* sem cópia */ }
      documentos = []; porId.clear(); trechosPorDoc.clear(); lacunas = [];
    }
  }

  function serializar() {
    const trechos = [];
    for (const d of documentos) {
      for (const t of trechosPorDoc.get(d.id) || []) {
        trechos.push({ id: t.id, documento_id: t.documento_id, ordem: t.ordem, conteudo: t.conteudo, embedding: t.embedding ? Array.from(t.embedding, r5) : null });
      }
    }
    return JSON.stringify({ versao: 1, documentos, trechos, lacunas });
  }

  let timerGravar = null;
  let gravando = null;
  let sujo = false;
  function salvarEmBreve(ms = 1000) {
    sujo = true;
    if (timerGravar) return;
    timerGravar = setTimeout(() => { timerGravar = null; gravar(); }, ms);
  }
  async function gravar() {
    if (gravando) { salvarEmBreve(); return gravando; }
    sujo = false;
    gravando = (async () => {
      try {
        await fs.promises.mkdir(path.dirname(arquivo), { recursive: true });
        const tmp = arquivo + ".tmp";
        await fs.promises.writeFile(tmp, serializar());
        await fs.promises.rename(tmp, arquivo); // rename é atômico: nunca fica pela metade
      } catch (e) {
        console.error("[ia/conhecimento] erro ao gravar:", e.message);
        sujo = true;
        if (!timerGravar) salvarEmBreve(5000);
      }
    })();
    try { await gravando; } finally { gravando = null; }
  }
  /** Grava o que estiver pendente agora (testes / desligamento) */
  async function gravarAgora() {
    if (timerGravar) { clearTimeout(timerGravar); timerGravar = null; }
    if (gravando) await gravando;
    if (sujo) await gravar();
  }
  // nada se perde ao reiniciar o container: o index.js chama process.exit no SIGTERM, e o "exit" grava síncrono
  process.on("exit", () => {
    if (!sujo && !timerGravar && !gravando) return;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + ".tmp-saida";
      fs.writeFileSync(tmp, serializar());
      fs.renameSync(tmp, arquivo);
    } catch (e) { console.error("[ia/conhecimento] erro ao gravar na saída:", e.message); }
  });

  carregar();

  /* ---------------- documentos ---------------- */
  function novoDocumento(d) {
    const agora = agoraIso();
    const doc = normalizarDoc({ ...d, id: uuid(), criado_em: agora, atualizado_em: agora });
    documentos.push(doc);
    porId.set(doc.id, doc);
    salvarEmBreve();
    return doc;
  }
  function removerDocumento(id) {
    const doc = porId.get(id);
    if (!doc) return false;
    porId.delete(id);
    documentos = documentos.filter((d) => d.id !== id);
    trechosPorDoc.delete(id);
    for (const l of lacunas) if (l.documento_id === id) l.documento_id = null; // ON DELETE SET NULL
    salvarEmBreve();
    return true;
  }
  const vistaLista = (d) => ({
    id: d.id, agente_id: d.agente_id, titulo: d.titulo, tipo: d.tipo, status: d.status, erro: d.erro, total_trechos: d.total_trechos,
    caracteres: d.conteudo.length, categoria: d.categoria, url_origem: d.url_origem, ativo: d.ativo, criado_em: d.criado_em, atualizado_em: d.atualizado_em,
  });
  const vistaCompleta = (d) => ({
    id: d.id, agente_id: d.agente_id, titulo: d.titulo, tipo: d.tipo, conteudo: d.conteudo, status: d.status, erro: d.erro,
    total_trechos: d.total_trechos, criado_em: d.criado_em, atualizado_em: d.atualizado_em, categoria: d.categoria, url_origem: d.url_origem, ativo: d.ativo,
  });
  const maisNovosPrimeiro = (lista) => lista.slice().reverse().sort((a, b) => (a.criado_em < b.criado_em ? 1 : a.criado_em > b.criado_em ? -1 : 0));

  /** A IA existe? (agentes ficam em db.engenharia.agentes; sem lista, aceita) */
  function validarAgente(agenteId) {
    if (agenteId === undefined || agenteId === null || agenteId === "") return null;
    if (typeof agenteId !== "string" || agenteId.length > 100) throw new ErroHttp(400, "Agente inválido");
    const ags = getDb()?.engenharia?.agentes;
    if (Array.isArray(ags) && ags.length && !ags.some((a) => a && a.id === agenteId)) throw new ErroHttp(400, "Agente inválido");
    return agenteId;
  }

  function criarDocumento({ titulo, tipo, conteudo, agente_id, categoria }) {
    if (!String(conteudo || "").trim()) throw new ErroHttp(400, `"${titulo}" está vazio (se for PDF escaneado, ele precisa ter texto selecionável)`);
    const doc = novoDocumento({ agente_id, titulo, tipo, conteudo, categoria: categoria ? String(categoria).slice(0, 60) : "Geral", status: "processando" });
    const resposta = { id: doc.id, titulo: doc.titulo, tipo: doc.tipo, status: doc.status, agente_id: doc.agente_id, categoria: doc.categoria, criado_em: doc.criado_em };
    indexarDepois(doc.id);
    return resposta;
  }

  /* ---------------- indexação (fila em processo, 1 por vez) ---------------- */
  const textoFonte = (d) => `${d.titulo}\n\n${d.conteudo}`;

  async function indexarDocumento(id) {
    const doc = porId.get(id);
    if (!doc) return;
    const fonte = textoFonte(doc);
    try {
      const textos = dividirEmTrechos(fonte);
      let vetores = textos.map(() => null);
      const chave = chaveOpenAI();
      if (chave && textos.length) vetores = await gerarEmbeddings(textos, chave);
      // se mudou ou foi excluído enquanto gerava os vetores, a versão nova já está na fila
      const atual = porId.get(id);
      if (!atual || textoFonte(atual) !== fonte) return;
      trechosPorDoc.set(id, textos.map((conteudo, i) => montarTrecho({ documento_id: id, ordem: i, conteudo, embedding: vetores[i] })));
      atual.status = "pronto";
      atual.erro = null;
      atual.total_trechos = textos.length;
      atual.atualizado_em = agoraIso();
      salvarEmBreve();
    } catch (e) {
      const atual = porId.get(id);
      if (atual && textoFonte(atual) === fonte) {
        atual.status = "erro";
        atual.erro = String(e.message || e).slice(0, 500);
        salvarEmBreve();
      }
      console.error(`[ia/conhecimento] não consegui indexar "${doc.titulo}":`, e.message);
    }
  }

  const pendentes = new Map(); // id → { promessa, resolver }
  const ordemFila = [];
  let indexando = false;
  function indexarDepois(id) {
    let p = pendentes.get(id);
    if (!p) {
      let resolver;
      const promessa = new Promise((r) => { resolver = r; });
      p = { promessa, resolver };
      pendentes.set(id, p);
      ordemFila.push(id);
    }
    setImmediate(bombearIndexacao); // nunca indexa dentro da requisição: a resposta sai antes (status 'processando', como na Clara)
    return p.promessa;
  }
  async function bombearIndexacao() {
    if (indexando) return;
    indexando = true;
    try {
      while (ordemFila.length) {
        const id = ordemFila.shift();
        const p = pendentes.get(id);
        pendentes.delete(id);
        try { await indexarDocumento(id); } catch (e) { console.error("[ia/conhecimento] fila:", e.message); }
        if (p) p.resolver();
      }
    } finally { indexando = false; }
  }

  /* ---------------- importar site (fila própria, 1 por vez) ---------------- */
  async function importarUrl(p) {
    const inicial = new URL(p.url);
    const fila = [inicial.toString()];
    const vistos = new Set();
    const limite = p.seguirLinks ? Math.min(p.limite || 15, 40) : 1;
    let importadas = 0;
    while (fila.length && vistos.size < limite) {
      const url = fila.shift();
      if (vistos.has(url)) continue;
      vistos.add(url);
      let doc = p.documentoId && url === inicial.toString() ? porId.get(p.documentoId) : documentos.find((d) => d.url_origem === url);
      try {
        const html = await baixar(url);
        const { titulo, texto } = htmlParaTexto(html);
        if (p.seguirLinks && url === inicial.toString()) for (const l of linksDoMesmoSite(html, inicial)) if (!vistos.has(l)) fila.push(l);
        if (texto.length < 80) { // página sem conteúdo útil
          if (doc && doc.status === "processando") { doc.status = "erro"; doc.erro = `A página ${url} não tem texto suficiente para a base`; salvarEmBreve(); }
          continue;
        }
        if (doc && porId.has(doc.id)) {
          doc.titulo = titulo || url; doc.conteudo = texto; doc.status = "processando"; doc.atualizado_em = agoraIso();
          salvarEmBreve();
        } else {
          doc = novoDocumento({ agente_id: p.agenteId ?? null, titulo: titulo || url, tipo: "url", conteudo: texto, categoria: p.categoria || "Site", url_origem: url, status: "processando" });
        }
        await indexarDepois(doc.id);
        importadas++;
      } catch (e) {
        if (doc && porId.has(doc.id)) { doc.status = "erro"; doc.erro = `Não consegui ler ${url}: ${e.message}`; salvarEmBreve(); }
        else if (url === inicial.toString()) novoDocumento({ agente_id: p.agenteId ?? null, titulo: url, tipo: "url", conteudo: "", categoria: p.categoria || "Site", url_origem: url, status: "erro", erro: `Não consegui ler a página: ${e.message}` });
      }
    }
    return { importadas, visitadas: vistos.size };
  }
  const filaUrls = [];
  let importando = false;
  function importarDepois(job) {
    filaUrls.push(job);
    if (importando) return;
    importando = true;
    (async () => {
      try {
        while (filaUrls.length) {
          const j = filaUrls.shift();
          try { await importarUrl(j); } catch (e) { console.error("[ia/conhecimento] importar site:", e.message); }
        }
      } finally { importando = false; }
    })();
  }

  /* ---------------- busca híbrida ---------------- */
  function porPalavras(consulta, elegiveis) {
    const q = [...new Set(termos(String(consulta).replace(/[?!]/g, " ")))];
    if (!q.length) return [];
    const N = elegiveis.length;
    const df = new Map(q.map((x) => [x, 0]));
    let somaLen = 0;
    for (const { t } of elegiveis) {
      somaLen += t._len;
      for (const x of q) if (t._tf.has(x)) df.set(x, df.get(x) + 1);
    }
    const media = somaLen / N || 1;
    const idf = new Map(q.map((x) => [x, Math.log(1 + (N - df.get(x) + 0.5) / (df.get(x) + 0.5))]));
    const out = [];
    for (const e of elegiveis) {
      let s = 0;
      for (const x of q) {
        const tf = e.t._tf.get(x);
        if (tf) s += idf.get(x) * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (e.t._len / media)));
      }
      if (s > 0) out.push({ ...e, s });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, CANDIDATOS);
  }

  function porVetor(vetor, elegiveis) {
    const q = Float32Array.from(vetor);
    const nq = norma(q) || 1;
    const out = [];
    for (const e of elegiveis) {
      const v = e.t.embedding;
      if (!v || v.length !== q.length || !e.t._norma) continue;
      let dot = 0;
      for (let i = 0; i < q.length; i++) dot += q[i] * v[i];
      const s = dot / (nq * e.t._norma);
      if (s >= SIMILARIDADE_MINIMA) out.push({ ...e, s });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, CANDIDATOS);
  }

  /**
   * Busca híbrida: semântica + palavras-chave, combinadas por Reciprocal Rank Fusion.
   * Só documentos ativos e prontos; agente_id null vale para todas as IAs.
   * Devolve [{ conteudo, titulo, documento_id, score }] como a Clara.
   */
  async function buscarConhecimento(agenteId, consulta, limite = 5) {
    if (!String(consulta || "").trim()) return [];
    const agente = agenteId ?? null;
    const elegiveis = [];
    for (const d of documentos) {
      if (d.status !== "pronto" || !d.ativo) continue;
      if (d.agente_id != null && d.agente_id !== agente) continue;
      for (const t of trechosPorDoc.get(d.id) || []) elegiveis.push({ t, d });
    }
    if (!elegiveis.length) return [];
    const textoAchado = porPalavras(consulta, elegiveis);
    let vetorAchado = [];
    const chave = chaveOpenAI();
    if (chave && elegiveis.some((e) => e.t.embedding)) {
      try {
        const [v] = await gerarEmbeddings([String(consulta)], chave, { tentativas: 2, timeoutMs: 15000 });
        vetorAchado = porVetor(v, elegiveis);
      } catch (e) {
        console.error("[ia/conhecimento] busca vetorial falhou, usando só texto:", e.message);
      }
    }
    const pontos = new Map();
    const somar = (lista) => lista.forEach((r, i) => {
      const atual = pontos.get(r.t.id) ?? { conteudo: r.t.conteudo, titulo: r.d.titulo, documento_id: r.d.id, score: 0 };
      atual.score += 1 / (RRF_K + i + 1);
      pontos.set(r.t.id, atual);
    });
    somar(vetorAchado);
    somar(textoAchado);
    return [...pontos.values()].sort((a, b) => b.score - a.score).slice(0, Math.max(1, Number(limite) || 5));
  }

  /* ---------------- perguntas sem resposta ---------------- */
  /** Guarda a dúvida que a base não respondeu (agrupando perguntas parecidas) */
  function registrarLacuna({ pergunta, conversaId = null, contato = null } = {}) {
    try {
      const p = String(pergunta || "").trim().slice(0, 500);
      if (p.length < 4) return;
      const chave = semAcento(p).replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
      if (!chave) return;
      const agora = agoraIso();
      const l = lacunas.find((x) => x.chave === chave);
      if (l) {
        l.ocorrencias = (Number(l.ocorrencias) || 0) + 1;
        l.atualizado_em = agora;
        if (l.status === "resolvida") l.status = "aberta";
      } else {
        lacunas.push({
          id: uuid(), pergunta: p, chave, ocorrencias: 1, conversa_id: conversaId ?? null,
          contato: contato == null ? null : typeof contato === "object" ? contato : String(contato),
          status: "aberta", documento_id: null, criado_em: agora, atualizado_em: agora,
        });
      }
      salvarEmBreve();
    } catch (e) {
      console.error("[ia/conhecimento] registrar pergunta sem resposta:", e.message);
    }
  }

  /* ---------------- produtos ---------------- */
  function listaProdutos(criar = false) {
    const banco = getDb();
    if (!banco || typeof banco !== "object") return [];
    if (!banco.engenharia || typeof banco.engenharia !== "object") {
      if (!criar) return [];
      banco.engenharia = {};
    }
    if (!Array.isArray(banco.engenharia.produtos)) {
      if (!criar) return [];
      banco.engenharia.produtos = [];
    }
    return banco.engenharia.produtos;
  }
  const ordemNome = (a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR");
  const vistaProduto = (p) => ({
    id: p.id, nome: p.nome, descricao: p.descricao ?? "", publico: p.publico ?? "", beneficios: p.beneficios ?? "",
    preco: p.preco ?? null, preco_promocional: p.preco_promocional ?? null, parcelamento: p.parcelamento ?? "",
    link_checkout: p.link_checkout ?? "", garantia: p.garantia ?? "", observacoes: p.observacoes ?? "",
    ativo: p.ativo !== false, ordem: Number(p.ordem) || 0, criado_em: p.criado_em || null, atualizado_em: p.atualizado_em || null,
  });
  const produtosAtivos = () => listaProdutos().filter((p) => p && p.ativo !== false).slice().sort(ordemNome).map(vistaProduto);

  /** Mantém um documento "Catálogo de produtos" na base para a busca também encontrar os produtos */
  function sincronizarCatalogo() {
    const ativos = produtosAtivos();
    const doc = documentos.find((d) => d.tipo === "catalogo");
    const conteudo = ativos.length ? textoCatalogo(ativos) : "";
    if (!conteudo) { if (doc) removerDocumento(doc.id); return; }
    let id;
    if (doc) {
      if (doc.conteudo === conteudo && doc.status !== "erro") return;
      doc.conteudo = conteudo; doc.status = "processando"; doc.atualizado_em = agoraIso();
      id = doc.id;
      salvarEmBreve();
    } else {
      id = novoDocumento({ titulo: "Catálogo de produtos e ofertas", tipo: "catalogo", conteudo, categoria: "Produtos", agente_id: null, status: "processando" }).id;
    }
    indexarDepois(id);
  }

  /* ---------------- rotas ---------------- */
  function responderErro(res, e) {
    if (res.headersSent) return;
    if (e instanceof ErroHttp) return res.status(e.status).json(e.detalhes ? { erro: e.message, detalhes: e.detalhes } : { erro: e.message });
    console.error("[ia/conhecimento]", e);
    res.status(500).json({ erro: "Erro interno" });
  }
  const rota = (fn) => (req, res) => {
    Promise.resolve().then(() => fn(req, res)).then((r) => { if (!res.headersSent) res.json(r); }).catch((e) => responderErro(res, e));
  };
  const doc404 = (id) => {
    const d = porId.get(String(id));
    if (!d) throw new ErroHttp(404, "Documento não encontrado");
    return d;
  };

  // ── Conhecimento: rotas fixas primeiro (antes das com :id) ──

  app.get(`${P}/conhecimento`, auth, rota((req) => {
    const agenteId = typeof req.query.agente_id === "string" && req.query.agente_id ? req.query.agente_id : null;
    const lista = agenteId ? documentos.filter((d) => d.agente_id === agenteId || d.agente_id == null) : documentos;
    return maisNovosPrimeiro(lista).map(vistaLista);
  }));

  // Resumo para o topo da tela
  app.get(`${P}/conhecimento/resumo/geral`, auth, rota(() => {
    let trechos = 0, caracteres = 0;
    for (const d of documentos) { caracteres += d.conteudo.length; trechos += (trechosPorDoc.get(d.id) || []).length; }
    return {
      documentos: documentos.length,
      trechos,
      caracteres,
      produtos: listaProdutos().filter((p) => p && p.ativo !== false).length,
      lacunas: lacunas.filter((l) => l.status === "aberta").length,
    };
  }));

  // ── Perguntas sem resposta ──
  app.get(`${P}/conhecimento/lacunas/lista`, auth, rota((req) => {
    const { status } = validar(req.query, { status: { tipo: "enum", valores: ["aberta", "resolvida", "ignorada"], padrao: "aberta" } });
    return lacunas.filter((l) => l.status === status)
      .slice().sort((a, b) => (b.ocorrencias - a.ocorrencias) || (a.atualizado_em < b.atualizado_em ? 1 : a.atualizado_em > b.atualizado_em ? -1 : 0))
      .slice(0, 200)
      .map((l) => ({ id: l.id, pergunta: l.pergunta, ocorrencias: l.ocorrencias, status: l.status, conversa_id: l.conversa_id ?? null, contato: l.contato ?? null, criado_em: l.criado_em, atualizado_em: l.atualizado_em }));
  }));

  // Responder vira uma entrada de FAQ na base (documento "Respostas da equipe")
  app.post(`${P}/conhecimento/lacunas/:id/responder`, auth, gerenteOnly, rota((req) => {
    const { resposta, pergunta } = validar(req.body, { resposta: { tipo: "texto", min: 2, max: 5000, obrigatorio: true }, pergunta: { tipo: "texto", max: 500 } });
    const l = lacunas.find((x) => x.id === req.params.id);
    if (!l) throw new ErroHttp(404, "Pergunta não encontrada");
    const entrada = `Pergunta: ${pergunta || l.pergunta}\nResposta: ${resposta}`;
    let doc = documentos.find((d) => d.tipo === "faq" && d.titulo === "Respostas da equipe" && d.agente_id == null);
    if (doc) {
      doc.conteudo = doc.conteudo + "\n\n" + entrada; doc.status = "processando"; doc.atualizado_em = agoraIso();
    } else {
      doc = novoDocumento({ titulo: "Respostas da equipe", tipo: "faq", conteudo: entrada, categoria: "Dúvidas frequentes", agente_id: null, status: "processando" });
    }
    l.status = "resolvida"; l.documento_id = doc.id; l.atualizado_em = agoraIso();
    salvarEmBreve();
    indexarDepois(doc.id);
    return { ok: true };
  }));

  app.patch(`${P}/conhecimento/lacunas/:id`, auth, gerenteOnly, rota((req) => {
    const { status } = validar(req.body, { status: { tipo: "enum", valores: ["aberta", "ignorada"], obrigatorio: true } });
    const l = lacunas.find((x) => x.id === req.params.id);
    if (l) { l.status = status; l.atualizado_em = agoraIso(); salvarEmBreve(); }
    return { ok: true };
  }));

  // Testar a busca: mostra o que a IA encontraria para uma pergunta
  app.post(`${P}/conhecimento/testar-busca`, auth, rota((req) => {
    const { consulta, agente_id } = validar(req.body, { consulta: { tipo: "texto", min: 1, max: 1000, obrigatorio: true }, agente_id: { tipo: "id", nulo: true } });
    return buscarConhecimento(agente_id ?? null, consulta, LIMITE_TESTE);
  }));

  // Texto livre ou FAQ (perguntas e respostas)
  app.post(`${P}/conhecimento`, auth, gerenteOnly, rota((req) => {
    const d = validar(req.body, {
      titulo: { tipo: "texto", min: 1, max: 200, obrigatorio: true },
      tipo: { tipo: "enum", valores: ["texto", "faq"], padrao: "texto" },
      conteudo: { tipo: "texto", max: 500000 },
      faq: { tipo: "faq" },
      agente_id: { tipo: "id", nulo: true },
      categoria: { tipo: "texto", max: 60 },
    });
    const conteudo = d.tipo === "faq" && d.faq?.length ? d.faq.map((f) => `Pergunta: ${f.pergunta}\nResposta: ${f.resposta}`).join("\n\n") : (d.conteudo || "");
    return criarDocumento({ titulo: d.titulo, tipo: d.tipo, conteudo, agente_id: validarAgente(d.agente_id), categoria: d.categoria });
  }));

  // Upload de PDF, DOCX, TXT, MD, CSV — até 10 arquivos de uma vez
  app.post(`${P}/conhecimento/arquivo`, auth, gerenteOnly, rota(async (req) => {
    const { campos, arquivos } = await lerMultipart(req);
    if (!arquivos.length) throw new ErroHttp(400, "Envie pelo menos um arquivo");
    const agenteId = validarAgente(campos.agente_id || null);
    const criados = [], erros = [];
    for (const a of arquivos) {
      try {
        let conteudo = "", tipo = "texto";
        if (/\.pdf$/i.test(a.nome) || a.mime === "application/pdf") { conteudo = await lerPdf(a.buffer); tipo = "pdf"; }
        else if (/\.docx$/i.test(a.nome)) { conteudo = await lerDocx(a.buffer); tipo = "docx"; }
        else if (/\.(txt|md|csv|json)$/i.test(a.nome) || a.mime.startsWith("text/")) conteudo = lerTexto(a.buffer);
        else throw new ErroHttp(400, `${a.nome}: formato não suportado (use PDF, DOCX, TXT, MD ou CSV)`);
        criados.push(criarDocumento({ titulo: a.nome.replace(/\.[^.]+$/, ""), tipo, conteudo, agente_id: agenteId, categoria: campos.categoria }));
      } catch (e) {
        erros.push(e instanceof ErroHttp ? e.message : `${a.nome}: ${e.message || "não consegui ler o arquivo"}`);
      }
    }
    if (!criados.length) throw new ErroHttp(400, erros.join(" · "));
    return { criados, erros };
  }));

  // Importar site / página (roda em segundo plano)
  app.post(`${P}/conhecimento/url`, auth, gerenteOnly, rota((req) => {
    const d = validar(req.body, {
      url: { tipo: "url", obrigatorio: true },
      seguir_links: { tipo: "bool", padrao: false },
      limite: { tipo: "numero", inteiro: true, min: 1, max: 40 },
      categoria: { tipo: "texto", max: 60 },
      agente_id: { tipo: "id", nulo: true },
    });
    if (!/^https?:\/\//i.test(d.url)) throw new ErroHttp(400, "Use um endereço que comece com http:// ou https://");
    importarDepois({ url: d.url, seguirLinks: d.seguir_links, limite: d.limite, categoria: d.categoria || "Site", agenteId: validarAgente(d.agente_id) });
    return { ok: true };
  }));

  app.get(`${P}/conhecimento/:id`, auth, rota((req) => vistaCompleta(doc404(req.params.id))));

  app.get(`${P}/conhecimento/:id/trechos`, auth, rota((req) => {
    if (!porId.has(req.params.id)) return [];
    return (trechosPorDoc.get(req.params.id) || []).map((t) => ({ ordem: t.ordem, conteudo: t.conteudo }));
  }));

  app.post(`${P}/conhecimento/:id/reprocessar`, auth, gerenteOnly, rota((req) => {
    const d = doc404(req.params.id);
    d.status = "processando"; d.erro = null;
    salvarEmBreve();
    if (d.url_origem) importarDepois({ url: d.url_origem, seguirLinks: false, categoria: d.categoria, agenteId: d.agente_id, documentoId: d.id });
    else indexarDepois(d.id);
    return { ok: true };
  }));

  app.patch(`${P}/conhecimento/:id`, auth, gerenteOnly, rota((req) => {
    const d = validar(req.body, {
      titulo: { tipo: "texto", min: 1, max: 200 },
      conteudo: { tipo: "texto", max: 500000 },
      agente_id: { tipo: "id", nulo: true },
      categoria: { tipo: "texto", max: 60 },
      ativo: { tipo: "bool" },
    });
    const atual = doc404(req.params.id);
    const agenteId = d.agente_id !== undefined ? validarAgente(d.agente_id) : atual.agente_id;
    const mudouTexto = d.conteudo !== undefined || d.titulo !== undefined;
    atual.titulo = d.titulo ?? atual.titulo;
    atual.conteudo = d.conteudo ?? atual.conteudo;
    atual.agente_id = agenteId;
    atual.categoria = d.categoria ?? atual.categoria;
    atual.ativo = d.ativo ?? atual.ativo;
    if (mudouTexto) atual.status = "processando";
    atual.atualizado_em = agoraIso();
    salvarEmBreve();
    if (mudouTexto) indexarDepois(atual.id);
    return { id: atual.id, titulo: atual.titulo, status: atual.status, categoria: atual.categoria, ativo: atual.ativo };
  }));

  app.delete(`${P}/conhecimento/:id`, auth, gerenteOnly, rota((req) => {
    removerDocumento(req.params.id);
    return { ok: true };
  }));

  // ── Catálogo de produtos e ofertas — fonte oficial de preço, condição e link para a IA ──

  app.get(`${P}/produtos`, auth, rota(() => listaProdutos().filter(Boolean).slice().sort(ordemNome).map(vistaProduto)));

  app.post(`${P}/produtos`, auth, gerenteOnly, rota((req) => {
    const d = validar(req.body, REGRAS_PRODUTO);
    const lista = listaProdutos(true);
    const agora = agoraIso();
    const p = {
      id: uuid(), nome: d.nome, descricao: d.descricao, publico: d.publico, beneficios: d.beneficios,
      preco: dinheiro(d.preco ?? null), preco_promocional: dinheiro(d.preco_promocional ?? null),
      parcelamento: d.parcelamento, link_checkout: d.link_checkout, garantia: d.garantia, observacoes: d.observacoes,
      ativo: d.ativo, ordem: lista.reduce((m, x) => Math.max(m, Number(x && x.ordem) || 0), 0) + 1, criado_em: agora, atualizado_em: agora,
    };
    lista.push(p);
    salvarBanco();
    sincronizarCatalogo();
    return vistaProduto(p);
  }));

  app.patch(`${P}/produtos/:id`, auth, gerenteOnly, rota((req) => {
    const p = listaProdutos().find((x) => x && x.id === req.params.id);
    if (!p) throw new ErroHttp(404, "Produto não encontrado");
    const d = validar(req.body, REGRAS_PRODUTO, { parcial: true });
    for (const k of Object.keys(d)) p[k] = k === "preco" || k === "preco_promocional" ? dinheiro(d[k]) : d[k];
    p.atualizado_em = agoraIso();
    salvarBanco();
    sincronizarCatalogo();
    return vistaProduto(p);
  }));

  app.delete(`${P}/produtos/:id`, auth, gerenteOnly, rota((req) => {
    const lista = listaProdutos();
    const i = lista.findIndex((x) => x && x.id === req.params.id);
    if (i >= 0) { lista.splice(i, 1); salvarBanco(); }
    sincronizarCatalogo();
    return { ok: true };
  }));

  /* ---------------- retomada após reiniciar ---------------- */
  setTimeout(() => {
    try {
      for (const d of documentos) {
        if (d.status !== "processando") continue;
        if (d.url_origem) importarDepois({ url: d.url_origem, seguirLinks: false, categoria: d.categoria, agenteId: d.agente_id, documentoId: d.id });
        else indexarDepois(d.id);
      }
      sincronizarCatalogo(); // produtos mudados por fora (ex.: restauração de backup) entram no catálogo da busca
    } catch (e) { console.error("[ia/conhecimento] retomada:", e.message); }
  }, 2000).unref?.();

  /* ---------------- o que o motor da IA usa ---------------- */
  /** Trechos mais relevantes para a pergunta: [{ titulo, texto, score }] (também traz conteudo e documento_id) */
  async function buscar(consulta, { agenteId = null, limite = 5 } = {}) {
    const r = await buscarConhecimento(agenteId, consulta, limite);
    return r.map((t) => ({ titulo: t.titulo, texto: t.conteudo, score: t.score, conteudo: t.conteudo, documento_id: t.documento_id }));
  }
  /** Produtos ativos (ordem, nome), no máximo 40 como a Clara manda para a IA */
  const produtos = () => produtosAtivos().slice(0, PRODUTOS_NO_PROMPT);
  /** Bloco "CATÁLOGO OFICIAL" do prompt da Clara (null se não houver produto ativo) */
  function resumoParaPrompt() {
    const ps = produtos();
    if (!ps.length) return null;
    return `# CATÁLOGO OFICIAL DE PRODUTOS E OFERTAS
Fonte oficial de preço, condição e link. Se houver conflito com outro material, vale o catálogo. Nunca ofereça condição que não esteja aqui.

${textoCatalogo(ps)}`;
  }
  /** Quantos documentos são só desta IA (Clara: agentes.total_documentos) */
  const totalDocumentosDoAgente = (agenteId) => documentos.filter((d) => d.agente_id === agenteId).length;
  /** Copiar IA: duplica os documentos exclusivos dela (com trechos e vetores) */
  function copiarDocumentosDoAgente(origemId, destinoId) {
    let n = 0;
    for (const d of documentos.filter((x) => x.agente_id === origemId)) {
      const novo = novoDocumento({ ...d, agente_id: destinoId });
      trechosPorDoc.set(novo.id, (trechosPorDoc.get(d.id) || []).map((t) => ({ ...t, id: uuid(), documento_id: novo.id })));
      n++;
    }
    return n;
  }
  /** Excluir IA: apaga os documentos exclusivos dela (ON DELETE CASCADE da Clara) */
  function apagarDocumentosDoAgente(agenteId) {
    const ids = documentos.filter((d) => d.agente_id === agenteId).map((d) => d.id);
    ids.forEach(removerDocumento);
    return ids.length;
  }

  // v3.3: dúvidas que a IA não soube responder (pra análise da IA nas métricas)
  function lacunasAbertas(n = 15) {
    return lacunas.filter((l) => l.status === "aberta").sort((a, b) => (Number(b.ocorrencias) || 0) - (Number(a.ocorrencias) || 0)).slice(0, n).map((l) => ({ pergunta: l.pergunta, vezes: Number(l.ocorrencias) || 1 }));
  }

  return {
    lacunasAbertas,
    buscar, registrarLacuna, produtos, resumoParaPrompt,
    formatarTrechos, textoCatalogo, sincronizarCatalogo,
    totalDocumentosDoAgente, copiarDocumentosDoAgente, apagarDocumentosDoAgente,
    gravarAgora,
  };
}
