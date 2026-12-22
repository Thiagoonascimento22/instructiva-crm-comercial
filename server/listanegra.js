// v3.9: LISTA NEGRA. Quem xingar ou ofender no WhatsApp entra sozinho na lista e nunca mais recebe disparo,
// nem de Toledo nem de Jesuítas: as duas unidades trocam a lista pela ponte.
//
// Como alguém entra:
//   1. palavrão ou xingamento numa mensagem do cliente (texto ou áudio transcrito), na hora que chega;
//   2. a IA, ao ler a conversa, viu o cliente ofender ou ser agressivo, mesmo sem palavrão;
//   3. o gerente põe um número na mão.
// O que acontece: todo disparo pula o número (campanha, disparo com IA, retomar e redisparar), e o modelo
// avulso (enviar um template pra um lead) é recusado. A conversa em andamento NÃO muda: o vendedor ou a IA
// continuam falando com a pessoa se ela escrever.
// O gerente vê a lista em Disparo › Lista negra e tira quem entrou por engano.
//
// Interruptor por unidade: LISTA_NEGRA=1. Desligada, nada muda: ninguém entra e ninguém é pulado.
import { chaveFone } from "./engenharia.js";

// texto do cliente -> minúsculo, sem acento, sem letra repetida 3+ vezes ("porraaaa" -> "porra"), 0->o, @->a...
export function normalizarTexto(s) {
  return String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[0@$]/g, (c) => ({ "0": "o", "@": "a", "$": "s" })[c])
    .replace(/([a-z])\1{2,}/g, "$1");
}

// FORTE: xingamento direto a quem está falando, entra na hora. Já normalizado; palavra inteira.
const FORTES = ["vtnc", "vsf", "tnc", "tmnc", "vtmnc"];
const FRASES_FORTES = [
  "vai tomar no", "tomar no cu", "tomar no c ", "vai se foder", "vai se fuder", "vai se fude", "vai te foder", "vai te fuder",
  "vai pro inferno", "vai para o inferno", "vai a merda", "vai pra merda", "enfia no cu", "enfia esse",
];
// TALVEZ: pode ser xingamento, desabafo, brincadeira ou falando de outra pessoa. A IA lê a conversa e decide.
const TALVEZ = [
  "porra", "poha", "caralho", "caralhos", "karalho", "krl", "krlh", "crl", "cacete",
  "merda", "merdas", "bosta", "bostas", "buceta", "bucetas", "piroca", "cu", "cuzinho", "cuzao", "cuzona", "cusao", "pqp", "fdp", "fdps",
  "foder", "fuder", "fude", "fodase", "fodido", "fodida", "fudido", "fudida", "fodam", "fodeu", "fudeu",
  "arrombado", "arrombada", "arrombados", "arombado", "arombada", "desgraca", "desgracado", "desgracada", "desgracados",
  "otario", "otaria", "otarios", "idiota", "idiotas", "imbecil", "imbecis", "babaca", "babacas",
  "retardado", "retardada", "retardados", "escroto", "escrota", "escrotos", "corno", "cornos", "puta", "putas", "puto",
  "vagabundo", "vagabunda", "vagabundos", "piranha", "piranhas", "baitola", "viado",
  "golpista", "golpistas", "ladrao", "ladroes", "safado", "safada", "safados", "safadeza", "nojento", "nojentos", "nojenta",
];
const FRASES_TALVEZ = [
  "filho da p", "filha da p", "pau no cu",
  "encher o saco", "enchendo o saco", "enche o saco", "encheu o saco", "vai pro diabo", "vai se ferrar", "vai te ferrar", "foda se", "foda-se",
];
const reDe = (l) => new RegExp("\\b(" + l.join("|") + ")\\b");
const RE_FORTE = reDe(FORTES), RE_TALVEZ = reDe(TALVEZ);
const RE_LIXO = /\b(seu|sua|seus|suas|um|uma|que|sao|e|eh|esse|essa|isso)\s+(e\s+)?(um\s+)?lixo\b(?!\s+eletronic)|\blixo\s+de\s+(curso|empresa|escola|gente|atendimento)/;

function onde(t, re, frases) {
  const m = t.match(re);
  if (m) return m.index;
  for (const f of frases) { const i = t.indexOf(f); if (i >= 0) return i; }
  return -1;
}
// devolve { trecho, forte } quando tem xingamento, senão null. forte = entra na hora; senão a IA confere.
export function acharOfensa(texto) {
  const t = normalizarTexto(texto) + " ";
  if (!t.trim()) return null;
  let ini = onde(t, RE_FORTE, FRASES_FORTES);
  const forte = ini >= 0;
  if (ini < 0) ini = onde(t, RE_TALVEZ, FRASES_TALVEZ);
  if (ini < 0) { const m = t.match(RE_LIXO); if (m) ini = m.index; }
  if (ini < 0) return null;
  // mesmo trecho no texto original (o tamanho muda pouco; pega uma janela em volta)
  const orig = String(texto || "").replace(/\s+/g, " ").trim();
  const a = Math.max(0, ini - 40);
  return { trecho: (a > 0 ? "…" : "") + orig.slice(a, ini + 60).trim() + (ini + 60 < orig.length ? "…" : ""), forte };
}

export function instalarListaNegra(ctx) {
  const { app, db, salvar, auth, gerenteOnly, normalizaTelefone } = ctx;
  const ponte = () => (ctx.ponte && ctx.ponte()) || null;
  const eng = () => (ctx.eng && ctx.eng()) || null; // a IA que confere o palavrão "talvez"
  const ativa = () => process.env.LISTA_NEGRA === "1";
  const UNIDADE = String(process.env.UNIDADE || "").toLowerCase();
  const nomeUnidade = UNIDADE === "toledo" ? "Toledo" : UNIDADE === "jesuitas" ? "Jesuítas" : UNIDADE || "";
  const log = (...a) => console.log("[lista-negra]", ...a);

  function lista() {
    if (!db.listaNegra || typeof db.listaNegra !== "object" || Array.isArray(db.listaNegra)) db.listaNegra = {};
    return db.listaNegra;
  }
  const chaveDe = (tel) => { const k = chaveFone(tel); return k && k.length >= 8 ? k : null; };
  function naLista(tel) {
    if (!ativa()) return false;
    const k = chaveDe(tel);
    const x = k && lista()[k];
    return !!(x && !x.removidoEm);
  }
  // números da própria escola (os oficiais e o celular cadastrado da equipe): nunca entram sozinhos
  function ehDaEquipe(tel) {
    const k = chaveDe(tel);
    if (!k) return false;
    for (const n of (db.oficial && db.oficial.numeros) || []) if (n && n.numero && chaveDe(n.numero) === k) return true;
    for (const u of db.users || []) for (const c of ["telefoneAviso", "telefone", "whatsapp", "celular"]) if (u && u[c] && chaveDe(u[c]) === k) return true;
    return false;
  }
  function entradaDe(tel) { const k = chaveDe(tel); const x = k && lista()[k]; return x && !x.removidoEm ? x : null; }

  // info: { origem: "palavrao"|"ia"|"manual"|"varredura", trecho, nome, chatId, por, ts (quando o cliente falou) }
  function adicionar(tel, info = {}, lote = null) {
    if (!ativa()) return false;
    const k = chaveDe(tel);
    if (!k) return false;
    const atual = lista()[k];
    if (atual && !atual.removidoEm) return false; // já está
    // um gerente tirou da lista: só volta se a pessoa xingar DE NOVO depois disso (não pela mesma mensagem antiga)
    if (atual && atual.removidoEm && info.origem !== "manual" && (Number(info.ts) || Date.now()) <= atual.removidoEm) return false;
    if (info.origem !== "manual" && ehDaEquipe(tel)) return false;
    const agora = Date.now();
    const digitos = String(normalizaTelefone ? normalizaTelefone(tel) || "" : "").replace(/\D/g, "") || String(tel || "").replace(/\D/g, "");
    lista()[k] = {
      tel: digitos, nome: String(info.nome || "").slice(0, 80), em: agora, origem: info.origem || "palavrao",
      trecho: String(info.trecho || "").slice(0, 200), unidade: nomeUnidade, por: String(info.por || "").slice(0, 60),
      chatId: info.chatId || null, mudouEm: agora,
    };
    if (lote) lote[k] = lista()[k];
    else { salvar(); empurrar({ [k]: lista()[k] }); }
    log(`entrou ${k.slice(0, 2)}…${k.slice(-4)} (${info.origem || "palavrao"})`);
    return true;
  }
  function remover(k, por) {
    const x = lista()[k];
    if (!x || x.removidoEm) return false;
    x.removidoEm = Date.now(); x.removidoPor = String(por || "").slice(0, 60); x.mudouEm = x.removidoEm;
    salvar();
    empurrar({ [k]: x });
    return true;
  }
  // junta com a lista da outra unidade: vale a mudança mais nova de cada número
  function mesclar(entradas) {
    if (!entradas || typeof entradas !== "object") return 0;
    let n = 0;
    for (const [k, x] of Object.entries(entradas)) {
      if (!x || typeof x !== "object" || !/^\d{8,12}$/.test(k)) continue;
      const atual = lista()[k];
      if (!atual || (Number(x.mudouEm) || 0) > (Number(atual.mudouEm) || 0)) {
        lista()[k] = {
          tel: String(x.tel || "").replace(/\D/g, "").slice(0, 15), nome: String(x.nome || "").slice(0, 80), em: Number(x.em) || Date.now(),
          origem: String(x.origem || "palavrao").slice(0, 20), trecho: String(x.trecho || "").slice(0, 200), unidade: String(x.unidade || "").slice(0, 20),
          por: String(x.por || "").slice(0, 60), chatId: null, mudouEm: Number(x.mudouEm) || Date.now(),
          ...(x.removidoEm ? { removidoEm: Number(x.removidoEm), removidoPor: String(x.removidoPor || "").slice(0, 60) } : {}),
        };
        n++;
      }
    }
    if (n) salvar();
    return n;
  }

  /* ---------- ponte: manda na hora e confere a cada minuto ---------- */
  function empurrar(entradas) {
    const p = ponte();
    if (!p || !p.ativa() || !p.chamar) return;
    p.chamar("/api/ponte/lista-negra", { entradas }, 8000).catch(() => {}); // se falhar, a conferência de 1 em 1 min acerta
  }
  async function puxar() {
    const p = ponte();
    if (!ativa() || !p || !p.ativa() || !p.chamar) return;
    try { const j = await p.chamar("/api/ponte/lista-negra", null, 15000); if (j && j.ativa) mesclar(j.entradas); } catch (_) {}
  }
  setInterval(() => { puxar(); }, 60000).unref();
  setTimeout(() => { puxar(); }, 8000).unref();
  const soPonte = (req, res, next) => { const p = ponte(); return p && p.chaveOk(req) ? next() : res.status(403).json({ error: "ponte desligada ou chave errada" }); };
  app.get("/api/ponte/lista-negra", soPonte, (req, res) => res.json(ativa() ? { ativa: true, entradas: lista() } : { ativa: false }));
  app.post("/api/ponte/lista-negra", soPonte, (req, res) => {
    if (!ativa()) return res.json({ ok: true, ativa: false });
    res.json({ ok: true, mudou: mesclar((req.body || {}).entradas) });
  });

  /* ---------- mensagem do cliente chegando ---------- */
  const textoDe = (m) => [m.content, m.transcricao, m.caption].filter(Boolean).join(" \n ");
  const julgando = new Set();
  function entrar(chat, trecho, origem, ts, comoAnota) {
    const ok = adicionar(chat.numero, { origem, trecho, nome: chat.nome, chatId: chat.id, ts });
    if (ok) anotar(chat, "Foi pra lista negra (" + comoAnota + "): “" + trecho + "”. Não recebe mais disparo.");
    return ok;
  }
  // forte: entra na hora. talvez: a IA lê a conversa e diz se foi contra a gente (sem IA ou se der erro, entra).
  function conferirMensagem(chat, msgObj) {
    if (!ativa() || !chat || !msgObj || msgObj.role !== "them" || naLista(chat.numero) || ehDaEquipe(chat.numero)) return false;
    const achou = acharOfensa(textoDe(msgObj));
    if (!achou) return false;
    if (achou.forte) return entrar(chat, achou.trecho, "palavrao", msgObj.ts, "xingou");
    const k = chaveDe(chat.numero);
    if (!k || julgando.has(k)) return false;
    julgando.add(k);
    const idx = (chat.mensagens || []).lastIndexOf(msgObj);
    Promise.resolve(eng() && eng().julgarOfensa ? eng().julgarOfensa(chat, achou.trecho, idx) : null)
      .then((j) => {
        if (j && j.ofendeu === false) { log("palavrão sem ofensa (" + (j.motivo || "desabafo") + "): não entrou"); return; }
        if (entrar(chat, achou.trecho, "palavrao", msgObj.ts, j ? "xingou; a IA conferiu" : "xingou")) salvar();
      })
      .catch((e) => log("erro:", e.message))
      .finally(() => julgando.delete(k));
    return false;
  }
  function anotar(chat, texto) {
    if (!Array.isArray(chat.notas)) chat.notas = [];
    chat.notas.push({ tipo: "lista_negra", texto, ts: Date.now(), por: "Sistema" });
  }

  /* ---------- telas do gerente (Disparo › Lista negra) ---------- */
  const publico = (k, x) => ({ chave: k, tel: x.tel, nome: x.nome, em: x.em, origem: x.origem, trecho: x.trecho, unidade: x.unidade, por: x.por });
  app.get("/api/lista-negra", auth, gerenteOnly, (req, res) => {
    if (!ativa()) return res.json({ ativa: false, total: 0, lista: [] });
    const l = Object.entries(lista()).filter(([, x]) => x && !x.removidoEm).map(([k, x]) => publico(k, x)).sort((a, b) => b.em - a.em);
    res.json({ ativa: true, unidade: nomeUnidade, total: l.length, lista: l });
  });
  app.post("/api/lista-negra", auth, gerenteOnly, (req, res) => {
    if (!ativa()) return res.status(400).json({ error: "A lista negra está desligada nesta unidade." });
    const b = req.body || {};
    const k = chaveDe(b.telefone);
    if (!k || String(b.telefone || "").replace(/\D/g, "").length < 10) return res.status(400).json({ error: "Telefone inválido. Use DDD + número." });
    if (naLista(b.telefone)) return res.status(400).json({ error: "Esse número já está na lista negra." });
    adicionar(b.telefone, { origem: "manual", nome: b.nome, trecho: b.motivo, por: req.user.nome });
    res.json({ ok: true });
  });
  app.delete("/api/lista-negra/:chave", auth, gerenteOnly, (req, res) => {
    if (!ativa()) return res.status(400).json({ error: "A lista negra está desligada nesta unidade." });
    if (!remover(String(req.params.chave), req.user.nome)) return res.status(404).json({ error: "Esse número não está na lista." });
    res.json({ ok: true });
  });
  // procura xingamento nas conversas que já existem. aplicar=false só mostra (simulação).
  // O palavrão "talvez" passa pela IA (a resposta fica guardada 30 min, então "pôr na lista" não pergunta de novo).
  const juizCache = new Map();
  async function julgarComCache(chat, trecho, idx, ts) {
    const chave = chat.id + "|" + ts;
    const c = juizCache.get(chave);
    if (c && Date.now() - c.em < 30 * 60000) return c.j;
    const j = eng() && eng().julgarOfensa ? await eng().julgarOfensa(chat, trecho, idx) : null;
    juizCache.set(chave, { j, em: Date.now() });
    return j;
  }
  let varrendo = false;
  app.post("/api/lista-negra/varrer", auth, gerenteOnly, async (req, res) => {
    if (!ativa()) return res.status(400).json({ error: "A lista negra está desligada nesta unidade." });
    if (varrendo) return res.status(409).json({ error: "Já estou procurando. Espere terminar." });
    varrendo = true;
    try {
      const aplicar = !!(req.body && req.body.aplicar);
      const candidatos = new Map();
      for (const c of Object.values(db.waChats || {})) {
        if (!c || c.canal === "instagram" || !c.numero) continue;
        const k = chaveDe(c.numero);
        if (!k || candidatos.has(k) || naLista(c.numero) || ehDaEquipe(c.numero)) continue;
        const ms = c.mensagens || [];
        const x = lista()[k];
        let talvez = null;
        for (let i = ms.length - 1; i >= 0; i--) {
          const m = ms[i];
          if (!m || m.role !== "them") continue;
          if (x && x.removidoEm && (m.ts || 0) <= x.removidoEm) break; // um gerente já tirou essa pessoa
          const a = acharOfensa(textoDe(m));
          if (!a) continue;
          if (a.forte) { candidatos.set(k, { chat: c, trecho: a.trecho, ts: m.ts || 0, i, forte: true }); talvez = null; break; }
          if (!talvez) talvez = { chat: c, trecho: a.trecho, ts: m.ts || 0, i, forte: false };
        }
        if (talvez && !candidatos.has(k)) candidatos.set(k, talvez);
        if (candidatos.size >= 400) break;
      }
      // a IA confere os "talvez", 6 por vez
      const fila = [...candidatos.values()].filter((a) => !a.forte);
      let descartados = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let a = fila.shift(); a; a = fila.shift()) {
          const j = await julgarComCache(a.chat, a.trecho, a.i, a.ts);
          if (j && j.ofendeu === false) { candidatos.delete(chaveDe(a.chat.numero)); descartados++; }
          else a.conferido = !!j;
        }
      }));
      let entraram = 0;
      const lote = {};
      if (aplicar) for (const [, a] of candidatos) {
        if (adicionar(a.chat.numero, { origem: "varredura", trecho: a.trecho, nome: a.chat.nome, chatId: a.chat.id, ts: a.ts, por: req.user.nome }, lote)) {
          entraram++;
          anotar(a.chat, "Foi pra lista negra (xingou numa conversa antiga" + (a.conferido ? "; a IA conferiu" : "") + "): “" + a.trecho + "”. Não recebe mais disparo.");
        }
      }
      if (entraram) { salvar(); empurrar(lote); }
      const exemplos = [...candidatos.values()].sort((a, b) => b.ts - a.ts).slice(0, 60).map((a) => ({ nome: a.chat.nome || "", tel: String(a.chat.numero || ""), trecho: a.trecho, em: a.ts }));
      res.json({ ok: true, achados: candidatos.size, descartados, entraram, exemplos });
    } catch (e) { res.status(500).json({ error: e.message }); }
    finally { varrendo = false; }
  });

  return { ativa, naLista, entradaDe, ehDaEquipe, adicionar, remover, conferirMensagem, anotar, mesclar };
}
