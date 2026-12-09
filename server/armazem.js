/* ============================================================
   ARMAZÉM EM POSTGRES (v3.0 · base de alta performance)
   ------------------------------------------------------------
   Liga com ARMAZENAMENTO=postgres + DATABASE_URL no serviço do Railway.
   Sem isso nada muda: o CRM continua gravando em crm.json/waChats.json.

   As telas não mudam. O CRM continua com tudo na memória, igual hoje;
   o que muda é COMO grava:
   - cada CONVERSA vira uma linha (crm_conversas) e cada LEAD uma linha (crm_leads);
   - os índices grandes (wamidChat, msgCampanha, statusVistos) viram linhas (crm_indices);
   - o resto do banco (usuários, config, campanhas, vendas…) é uma linha só (crm_banco).
   A cada gravação só vai pro Postgres o que MUDOU: uma assinatura barata diz quem
   mexeu e, de minuto em minuto, uma conferência completa (cedendo a vez pro servidor
   atender as telas) pega qualquer mudança mais funda. Nada de regravar 100 MB.

   Webhook: cada evento da Meta é guardado ANTES de ser processado (webhook_eventos);
   se o servidor cair no meio, o boot reprocessa. Cada mensagem é processada uma vez
   só, pelo id da Meta (mensagens_vistas).

   Voltar atrás: tirar ARMAZENAMENTO=postgres. No boot em modo arquivo, se o Postgres
   estiver com dados mais novos, eles são exportados pros arquivos antes de subir.
   ============================================================ */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);

const INDICES = ["wamidChat", "msgCampanha", "statusVistos"];
const LOTE = 250;               // linhas por comando de gravação
const FATIA_MS = 8;             // cede a vez pro servidor a cada 8 ms de trabalho
const CONFERENCIA_MS = 60000;   // conferência completa de minuto em minuto
const ceder = () => new Promise((r) => setImmediate(r));
const md5 = (s) => crypto.createHash("md5").update(s).digest("base64").slice(0, 22);

// ---- assinaturas baratas (dizem se o objeto mudou sem serializar tudo) ----
function sv(v) {
  if (v == null) return "~";
  const t = typeof v;
  if (t === "string") return v.length <= 40 ? v : v.length + "…" + v.slice(-10);
  if (t === "number" || t === "boolean") return String(v);
  if (Array.isArray(v)) return "[" + v.length;
  if (t === "object") { let s = "{"; for (const k in v) { const x = v[k]; s += k + ":" + (x !== null && typeof x === "object" ? (Array.isArray(x) ? "[" + x.length : "{") : sv(x)) + ","; } return s; }
  return "?";
}
function sigConversa(c) {
  let s = "";
  for (const k in c) {
    if (k === "mensagens") continue;
    const v = c[k];
    s += k + "=" + (Array.isArray(v) ? "[" + v.length + (v.length ? sv(v[v.length - 1]) : "") : sv(v)) + ";";
  }
  const ms = Array.isArray(c.mensagens) ? c.mensagens : [];
  s += "#" + ms.length;
  for (let i = Math.max(0, ms.length - 3); i < ms.length; i++) s += "|" + sv(ms[i]);
  return s;
}
function sigLead(l) {
  let s = "";
  for (const k in l) {
    const v = l[k];
    s += k + "=" + (Array.isArray(v) ? "[" + v.length + (v.length ? sv(v[v.length - 1]) : "") : sv(v)) + ";";
  }
  return s;
}

export function criarArmazem({ log = console } = {}) {
  const ligado = String(process.env.ARMAZENAMENTO || "").trim().toLowerCase() === "postgres";
  const url = process.env.DATABASE_URL || "";
  let pool = null;
  let ativo = false;               // true depois de carregar/migrar com sucesso

  const M = { modo: "arquivo", gravacoes: 0, puladas: 0, ultimaMs: 0, maiorMs: 0, linhas: 0, erros: 0, ultimoErro: "", ultimoErroEm: 0, conferencias: 0, eventosGuardados: 0, eventosReprocessados: 0, duplicadasIgnoradas: 0 };

  // estado do que já está gravado no Postgres
  const estConv = new Map();   // id -> { sig, hash }
  const estLead = new Map();   // id -> { sig, hash }
  const estIdx = {};           // tipo -> { n, ultima, ref }
  let hashBanco = "", sigOrdem = "";

  async function q(sql, params) { return pool.query(sql, params); }

  async function conectar(tentativas = 20) {
    const { Pool } = require("pg");
    const interno = /\.railway\.internal/.test(url) || /localhost|127\.0\.0\.1/.test(url);
    pool = new Pool({ connectionString: url, max: 6, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, ssl: interno ? false : { rejectUnauthorized: false } });
    pool.on("error", (e) => log.error("[armazém] conexão caiu:", e.message));
    let ultimo = null;
    for (let i = 0; i < tentativas; i++) {
      try { await q("select 1"); ultimo = null; break; }
      catch (e) { ultimo = e; log.log(`[armazém] esperando o Postgres (${i + 1}/${tentativas}): ${e.message}`); await new Promise((r) => setTimeout(r, 3000)); }
    }
    if (ultimo) throw ultimo;
    await q(`
      create table if not exists crm_meta (chave text primary key, valor text not null, atualizado_em timestamptz not null default now());
      create table if not exists crm_banco (chave text primary key, dados text not null, hash text, atualizado_em timestamptz not null default now());
      create table if not exists crm_conversas (id text primary key, ordem bigserial, dados text not null, hash text not null, atualizado_em timestamptz not null default now());
      create table if not exists crm_leads (id text primary key, ordem bigserial, dados text not null, hash text not null, atualizado_em timestamptz not null default now());
      create table if not exists crm_indices (tipo text not null, chave text not null, valor text, ordem bigserial, primary key (tipo, chave));
      create table if not exists webhook_eventos (id bigserial primary key, recebido_em timestamptz not null default now(), corpo text not null, processado_em timestamptz, erro text);
      create index if not exists webhook_eventos_pendentes on webhook_eventos (id) where processado_em is null;
      create table if not exists mensagens_vistas (wamid text primary key, visto_em timestamptz not null default now());
    `);
  }

  async function meta(chave) { const r = await q("select valor from crm_meta where chave=$1", [chave]); return r.rows[0] ? r.rows[0].valor : null; }
  async function setMeta(chave, valor) { await q("insert into crm_meta (chave, valor, atualizado_em) values ($1,$2,now()) on conflict (chave) do update set valor=excluded.valor, atualizado_em=now()", [chave, String(valor)]); }

  // ---------- gravação ----------
  async function upsert(tabela, lote) {
    if (!lote.length) return;
    await q(`insert into ${tabela} (id, dados, hash, atualizado_em)
             select x.id, x.dados, x.hash, now() from unnest($1::text[], $2::text[], $3::text[]) as x(id, dados, hash)
             on conflict (id) do update set dados=excluded.dados, hash=excluded.hash, atualizado_em=now()`,
      [lote.map((x) => x.id), lote.map((x) => x.json), lote.map((x) => x.hash)]);
    M.linhas += lote.length;
  }

  // percorre uma coleção {id -> obj} gravando só quem mudou
  async function gravarColecao(tabela, ids, pegar, sigFn, est, completo) {
    const lote = [];
    const vistos = new Set();
    let t = Date.now();
    const descarregar = async () => {
      if (!lote.length) return;
      const copia = lote.splice(0, lote.length);
      await upsert(tabela, copia);
      for (const x of copia) est.set(x.id, { sig: x.sig, hash: x.hash });
    };
    for (const id of ids) {
      const o = pegar(id);
      if (o == null || typeof o !== "object") continue;
      vistos.add(id);
      const sig = sigFn(o);
      const e = est.get(id);
      if (completo || !e || e.sig !== sig) {
        const json = JSON.stringify(o);
        const hash = md5(json);
        if (!e || e.hash !== hash) lote.push({ id, json, hash, sig });
        else e.sig = sig;
      }
      if (lote.length >= LOTE) await descarregar();
      if (Date.now() - t > FATIA_MS) { await ceder(); t = Date.now(); }
    }
    await descarregar();
    const sumiram = [];
    for (const id of est.keys()) if (!vistos.has(id)) sumiram.push(id);
    for (let i = 0; i < sumiram.length; i += 2000) {
      const parte = sumiram.slice(i, i + 2000);
      await q(`delete from ${tabela} where id = any($1::text[])`, [parte]);
      parte.forEach((id) => est.delete(id));
    }
  }

  // índices: objetos que só ganham chave nova (na ordem em que entram). Grava só as novas;
  // se encolheu ou foi trocado, regrava o índice inteiro.
  async function gravarIndice(tipo, obj) {
    obj = obj && typeof obj === "object" ? obj : {};
    const chaves = Object.keys(obj);
    const e = estIdx[tipo] || { n: 0, ultima: null, ref: null };
    let novas;
    const continua = e.ref === obj && chaves.length >= e.n && (e.n === 0 || chaves[e.n - 1] === e.ultima);
    if (continua) novas = chaves.slice(e.n);
    else { await q("delete from crm_indices where tipo=$1", [tipo]); novas = chaves; }
    for (let i = 0; i < novas.length; i += 2000) {
      const parte = novas.slice(i, i + 2000);
      await q(`insert into crm_indices (tipo, chave, valor) select $1, x.k, x.v from unnest($2::text[], $3::text[]) as x(k, v)
               on conflict (tipo, chave) do update set valor=excluded.valor`, [tipo, parte, parte.map((k) => String(obj[k]))]);
      M.linhas += parte.length;
      await ceder();
    }
    estIdx[tipo] = { n: chaves.length, ultima: chaves.length ? chaves[chaves.length - 1] : null, ref: obj };
  }

  function semPartes(db) {
    const { waChats, ...resto } = db || {};
    if (resto.oficial && typeof resto.oficial === "object") {
      const of = { ...resto.oficial };
      delete of.crmLeads;
      for (const k of INDICES) delete of[k];
      resto.oficial = of;
    }
    return resto;
  }

  async function gravarTudo(db, completo) {
    const chats = db.waChats || {};
    await gravarColecao("crm_conversas", Object.keys(chats), (id) => chats[id], sigConversa, estConv, completo);
    const leads = Array.isArray(db.oficial && db.oficial.crmLeads) ? db.oficial.crmLeads : [];
    const porId = new Map();
    for (const l of leads) if (l && l.id) porId.set(l.id, l);
    await gravarColecao("crm_leads", Array.from(porId.keys()), (id) => porId.get(id), sigLead, estLead, completo);
    // ordem dos leads no Pipeline (a maioria entra no começo da lista)
    const so = leads.length + ":" + (leads[0] && leads[0].id) + ":" + (leads[1] && leads[1].id) + ":" + (leads[leads.length - 1] && leads[leads.length - 1].id);
    if (completo || so !== sigOrdem) {
      const json = JSON.stringify(leads.map((l) => l && l.id).filter(Boolean));
      await q("insert into crm_banco (chave, dados, hash, atualizado_em) values ('ordem_leads',$1,$2,now()) on conflict (chave) do update set dados=excluded.dados, hash=excluded.hash, atualizado_em=now()", [json, md5(json)]);
      sigOrdem = so;
    }
    const of = db.oficial || {};
    for (const tipo of INDICES) await gravarIndice(tipo, of[tipo]);
    const json = JSON.stringify(semPartes(db));
    const h = md5(json);
    if (h !== hashBanco) {
      await q("insert into crm_banco (chave, dados, hash, atualizado_em) values ('principal',$1,$2,now()) on conflict (chave) do update set dados=excluded.dados, hash=excluded.hash, atualizado_em=now()", [json, h]);
      hashBanco = h;
    }
  }

  // agenda gravações (no máx. 1 por vez; a próxima pega tudo que mudou no meio)
  let getDbRef = null;
  let timer = null, gravando = false, sujo = false, ultimaConferencia = 0, falhasSeguidas = 0;
  let promessaAtual = null;
  function agendar(ms = 700) {
    sujo = true;
    if (!ativo || timer || gravando) return;
    timer = setTimeout(rodar, ms);
  }
  async function rodar(forcarCompleta) {
    timer = null;
    if (gravando) { sujo = true; return promessaAtual; }
    gravando = true; sujo = false;
    const t0 = Date.now();
    const completo = forcarCompleta === true || Date.now() - ultimaConferencia > CONFERENCIA_MS;
    promessaAtual = (async () => {
      try {
        await gravarTudo(getDbRef(), completo);
        if (completo) { ultimaConferencia = Date.now(); M.conferencias++; }
        await setMeta("ultimaGravacao", Date.now());
        M.gravacoes++; M.ultimaMs = Date.now() - t0; if (M.ultimaMs > M.maiorMs) M.maiorMs = M.ultimaMs;
        falhasSeguidas = 0;
      } catch (e) {
        M.erros++; M.ultimoErro = String(e.message || e).slice(0, 240); M.ultimoErroEm = Date.now();
        falhasSeguidas++; sujo = true;
        log.error("[armazém] ERRO ao gravar no Postgres (vai tentar de novo):", M.ultimoErro);
      } finally {
        gravando = false;
        if (sujo && ativo && !timer) timer = setTimeout(rodar, falhasSeguidas ? Math.min(30000, 1000 * 2 ** Math.min(falhasSeguidas, 5)) : 700);
      }
    })();
    return promessaAtual;
  }
  // rede de segurança: conferência completa mesmo sem ninguém pedir gravação
  setInterval(() => { if (ativo && !gravando && !timer && Date.now() - ultimaConferencia > CONFERENCIA_MS) timer = setTimeout(rodar, 0); }, 15000).unref();

  // ---------- leitura ----------
  async function lerTabela(tabela, cada) {
    let depois = -1;
    for (;;) {
      const r = await q(`select id, ordem, dados, hash from ${tabela} where ordem > $1 order by ordem limit 5000`, [depois]);
      if (!r.rows.length) break;
      for (const row of r.rows) cada(row);
      depois = Number(r.rows[r.rows.length - 1].ordem);
      await ceder();
    }
  }

  async function carregar() {
    const rp = await q("select dados, hash from crm_banco where chave='principal'");
    if (!rp.rows[0]) throw new Error("Postgres sem o banco principal");
    const db = JSON.parse(rp.rows[0].dados);
    hashBanco = rp.rows[0].hash || "";
    db.waChats = {};
    await lerTabela("crm_conversas", (row) => { const c = JSON.parse(row.dados); db.waChats[row.id] = c; estConv.set(row.id, { sig: sigConversa(c), hash: row.hash }); });
    const porId = new Map();
    const ordemPg = [];
    await lerTabela("crm_leads", (row) => { const l = JSON.parse(row.dados); porId.set(row.id, l); ordemPg.push(row.id); estLead.set(row.id, { sig: sigLead(l), hash: row.hash }); });
    const ro = await q("select dados from crm_banco where chave='ordem_leads'");
    const ordem = ro.rows[0] ? JSON.parse(ro.rows[0].dados) : [];
    const leads = [], usados = new Set();
    for (const id of ordem) { const l = porId.get(id); if (l && !usados.has(id)) { leads.push(l); usados.add(id); } }
    for (const id of ordemPg) if (!usados.has(id)) { leads.push(porId.get(id)); usados.add(id); }
    if (!db.oficial || typeof db.oficial !== "object") db.oficial = {};
    db.oficial.crmLeads = leads;
    sigOrdem = leads.length + ":" + (leads[0] && leads[0].id) + ":" + (leads[1] && leads[1].id) + ":" + (leads[leads.length - 1] && leads[leads.length - 1].id);
    for (const tipo of INDICES) {
      const obj = {};
      let depois = -1;
      for (;;) {
        const r = await q("select chave, valor, ordem from crm_indices where tipo=$1 and ordem > $2 order by ordem limit 20000", [tipo, depois]);
        if (!r.rows.length) break;
        for (const row of r.rows) obj[row.chave] = tipo === "statusVistos" ? 1 : row.valor;
        depois = Number(r.rows[r.rows.length - 1].ordem);
      }
      db.oficial[tipo] = obj;
      const ch = Object.keys(obj);
      estIdx[tipo] = { n: ch.length, ultima: ch.length ? ch[ch.length - 1] : null, ref: obj };
    }
    return db;
  }

  // ---------- webhook: guardar antes de processar + uma vez só por mensagem ----------
  async function guardarEvento(corpo) {
    if (!ativo) return null;
    const r = await q("insert into webhook_eventos (corpo) values ($1) returning id", [JSON.stringify(corpo || {})]);
    M.eventosGuardados++;
    return r.rows[0].id;
  }
  async function eventoProcessado(id, erro) {
    if (!ativo || !id) return;
    await q("update webhook_eventos set processado_em=now(), erro=$2 where id=$1", [id, erro ? String(erro).slice(0, 500) : null]);
  }
  async function eventosPendentes() {
    if (!ativo) return [];
    const r = await q("select id, corpo from webhook_eventos where processado_em is null and recebido_em > now() - interval '3 hours' order by id limit 2000");
    return r.rows.map((x) => ({ id: x.id, corpo: JSON.parse(x.corpo) }));
  }
  // true = primeira vez que vemos essa mensagem; false = repetida
  async function marcarVista(wamid) {
    if (!ativo || !wamid) return true;
    const r = await q("insert into mensagens_vistas (wamid) values ($1) on conflict do nothing returning wamid", [String(wamid)]);
    return r.rowCount > 0;
  }
  // faxina: eventos e mensagens vistas mais velhos que 15 dias
  setInterval(async () => {
    if (!ativo) return;
    try {
      await q("delete from webhook_eventos where recebido_em < now() - interval '15 days'");
      await q("delete from mensagens_vistas where visto_em < now() - interval '15 days'");
    } catch (_) {}
  }, 6 * 3600000).unref();

  // ---------- backup em arquivo, montado em partes (não trava o servidor) ----------
  async function backupEmArquivo(db, destino) {
    const tmp = destino + ".tmp";
    const out = fs.createWriteStream(tmp);
    let erroStream = null;
    out.on("error", (e) => { erroStream = e; });
    const escrever = (s) => new Promise((ok, erro) => { if (erroStream) return erro(erroStream); if (out.write(s)) ok(); else out.once("drain", ok); });
    const { waChats, ...resto } = db;
    const of = resto.oficial || {};
    const ofSemLeads = { ...of }; delete ofSemLeads.crmLeads;
    const restoSemOf = { ...resto }; delete restoSemOf.oficial;
    let s = JSON.stringify(restoSemOf);
    await escrever(s.slice(0, -1) + (s.length > 2 ? "," : "") + '"oficial":');
    s = JSON.stringify(ofSemLeads);
    await escrever(s.slice(0, -1) + (s.length > 2 ? "," : "") + '"crmLeads":[');
    let t = Date.now(), buf = "", primeiro = true;
    for (const l of of.crmLeads || []) {
      buf += (primeiro ? "" : ",") + JSON.stringify(l); primeiro = false;
      if (buf.length > 1048576) { await escrever(buf); buf = ""; }
      if (Date.now() - t > FATIA_MS) { await ceder(); t = Date.now(); }
    }
    await escrever(buf + ']},"waChats":{'); buf = ""; primeiro = true;
    for (const id of Object.keys(waChats || {})) {
      const c = waChats[id]; if (c === undefined) continue;
      buf += (primeiro ? "" : ",") + JSON.stringify(id) + ":" + JSON.stringify(c); primeiro = false;
      if (buf.length > 1048576) { await escrever(buf); buf = ""; }
      if (Date.now() - t > FATIA_MS) { await ceder(); t = Date.now(); }
    }
    await escrever(buf + "}}");
    await new Promise((ok, erro) => { if (erroStream) return erro(erroStream); out.end(ok); });
    if (erroStream) throw erroStream;
    await fs.promises.rename(tmp, destino);
  }

  // exporta o Postgres pros arquivos (usado na volta pro modo arquivo)
  async function exportarParaArquivos(DB_PATH, CHATS_PATH) {
    const db = await carregar();
    const { waChats, ...resto } = db;
    const sufixo = "." + new Date().toISOString().replace(/[:.]/g, "-");
    for (const p of [DB_PATH, CHATS_PATH]) { try { if (fs.existsSync(p)) fs.copyFileSync(p, p + ".antes-da-volta" + sufixo); } catch (_) {} }
    fs.writeFileSync(DB_PATH + ".tmp", JSON.stringify(resto)); fs.renameSync(DB_PATH + ".tmp", DB_PATH);
    fs.writeFileSync(CHATS_PATH + ".tmp", JSON.stringify(waChats || {})); fs.renameSync(CHATS_PATH + ".tmp", CHATS_PATH);
    return { leads: (resto.oficial && resto.oficial.crmLeads || []).length, conversas: Object.keys(waChats || {}).length };
  }

  return {
    get ligado() { return ligado && !!url; },
    get ativo() { return ativo; },
    metricas: M,
    conectar, meta, setMeta, carregar,
    // primeira vez: copia tudo que está na memória (veio dos arquivos) pro Postgres
    async importar(db) {
      estConv.clear(); estLead.clear(); for (const k of Object.keys(estIdx)) delete estIdx[k]; hashBanco = ""; sigOrdem = "";
      await q("truncate crm_conversas, crm_leads, crm_indices, crm_banco");
      await gravarTudo(db, true);
      await setMeta("fonte", "postgres");
      await setMeta("migradoEm", new Date().toISOString());
      await setMeta("ultimaGravacao", Date.now());
    },
    ligar(getDb) { getDbRef = getDb; ativo = true; M.modo = "postgres"; ultimaConferencia = Date.now(); },
    agendar,
    async gravarAgora(completo = true) {
      if (!ativo) return;
      if (timer) { clearTimeout(timer); timer = null; }
      if (gravando && promessaAtual) await promessaAtual;
      await rodar(completo);
    },
    pendente() { return gravando || sujo || !!timer; },
    guardarEvento, eventoProcessado, eventosPendentes, marcarVista,
    backupEmArquivo, exportarParaArquivos,
    contarDuplicada() { M.duplicadasIgnoradas++; },
    contarReprocessado() { M.eventosReprocessados++; },
    async fechar() { try { await pool.end(); } catch (_) {} },
    _interno: { sigConversa, sigLead, semPartes, gravarTudo, q: (...a) => q(...a) },
  };
}

export default criarArmazem;
