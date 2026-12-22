/* ============================================================
   ENGENHARIA DE VENDAS (v3.1)
   ------------------------------------------------------------
   Disparo em massa → a IA faz o 1º contato e qualifica → no 1º sinal de
   interesse passa pro vendedor da vez (rodízio de "Quem recebe os leads"),
   com nota fixada, aviso no CRM e no WhatsApp pessoal, prazo de resposta e
   redistribuição. Fora do horário o interessado fica na fila. O lead nunca
   troca de número: o vendedor responde pelo mesmo número, na caixa dele.

   Liga/desliga por unidade em Engenharia de Vendas (db.engenharia.ativa).
   Estado de cada conversa fica em chat.eng (grava junto com a conversa):
     aguardando  → disparo enviado, lead ainda não respondeu
     qualificando→ IA conversando
     fila        → interessado esperando vendedor (fora do horário/ninguém livre)
     com_vendedor→ passado pro vendedor
     sem_interesse | saiu (pediu pra sair)
   ============================================================ */
import fs from "fs";
import path from "path";
import { conversar, extrair, escrever, MODELOS, MODELO_PADRAO_CONVERSA, MODELO_PADRAO_LEITURA, ErroIA, infoModelo, listaModelos, registrarExtras, PROVEDORES, catalogoOpenRouter, testarModelo } from "./ia/provedores.js";
// v3.2: o cérebro é o da Clara (treinamento, prompt, ferramentas, funil), ligado aos vendedores do CRM
import { promptFixo, promptContexto, definicoesFerramentas, montarHistorico, limparResposta, dividirResposta, atrasoDigitacao, CONFIG_PADRAO, AGENTE_PADRAO, normalizarConfig, prepararEtapas, passagemSilenciosa } from "./clara/prompt.js";

export const ESTADOS_IA = new Set(["aguardando", "qualificando", "fila", "sem_interesse", "saiu"]);
const DIAS = ["0", "1", "2", "3", "4", "5", "6"];

function horarioPadrao() {
  const h = {};
  for (const d of DIAS) h[d] = { on: d !== "0" && d !== "6", inicio: "08:00", fim: "18:00", almocoIni: "12:00", almocoFim: "13:30" };
  return h;
}
const CFG_PADRAO = () => ({
  ativa: false,
  modeloConversa: MODELO_PADRAO_CONVERSA,
  modeloLeitura: MODELO_PADRAO_LEITURA,
  chaves: { gemini: "", openai: "", claude: "", openrouter: "" },
  modelosExtras: [],
  nomeIA: "Ana",
  treinamento: {
    sobre: "A Escola Instructiva forma técnicos em manutenção de celulares e eletrônicos, com cursos práticos, certificado e suporte. Muita gente chega querendo aprender uma profissão, aumentar a renda ou montar a própria assistência técnica.",
    perguntas: [
      "Você já trabalha como técnico?",
      "Você já tem uma assistência técnica?",
      "Pretende ter a sua própria assistência?",
      "De qual cidade você é?",
    ],
    jeito: "Simpática e direta, como uma pessoa da escola no WhatsApp. Frases curtas, linguagem simples, no máximo um emoji de vez em quando.",
    nunca: "Não passa preço, valor de parcela, link de pagamento nem promessa de desconto: quem fala de valores é o consultor. Não inventa informação.",
    extra: "",
  },
  mensagemForaHorario: "Perfeito! Nosso time de consultores atende de segunda a sexta, das 8h às 18h. Assim que abrir, um consultor vai te chamar aqui mesmo, combinado?",
  prazoMin: 10,
  tentativas: 3,
  limiteAbertos: 40,
  esperaSeg: 8,
  horario: horarioPadrao(),
  aviso: { template: "", idioma: "pt_BR", numeroId: "" },
  ritmoPorMin: 40,
  pularClientes: false,
  pularEmAtendimentoDias: 30,
  // v3.6: follow-up automático (a IA retoma com quem parou de responder) e sugestão de 1ª mensagem pro vendedor
  followup: { ativo: false, horas: 3, segunda: true },
  sugestaoVendedor: true,
});

// colunas do funil da IA (as mesmas da Clara, sem a lista de reserva)
const ETAPAS_PADRAO = [
  { nome: "Novo lead", cor: "#64748b", tipo: "aberta", inicial: true, ia_move: true, criterio_ia: "O lead acabou de chegar e ainda não respondeu nenhuma mensagem." },
  { nome: "Em conversa", cor: "#3b82f6", tipo: "aberta", ia_move: true, criterio_ia: "O lead respondeu e está conversando, mas ainda não mostrou interesse em comprar nem perguntou de preço ou pagamento." },
  { nome: "Em negociação", cor: "#059669", tipo: "aberta", ia_move: true, criterio_ia: "Qualquer sinal de compra: disse que tem interesse ou quer comprar/se matricular, perguntou preço, valor, parcelamento, desconto, formas de pagamento, como comprar, ou levantou objeção sobre o valor." },
  { nome: "Agendado", cor: "#6366f1", tipo: "aberta", ia_move: true, criterio_ia: "Ficou combinado um compromisso com dia ou horário: ligação, visita, aula experimental ou retorno para fechar (ex.: \"me chama sexta\", \"amanhã às 10h\")." },
  { nome: "Aguardando pagamento", cor: "#f59e0b", tipo: "aberta", ia_move: true, criterio_ia: "O lead decidiu comprar: pediu ou recebeu o link, Pix ou boleto e disse que vai pagar, ou está pagando. Falta só confirmar o pagamento." },
  { nome: "Matriculado", cor: "#d97706", tipo: "ganho", ia_move: true, criterio_ia: "O lead confirmou que pagou (mandou comprovante ou disse que pagou) ou a matrícula foi confirmada." },
  { nome: "Perdido", cor: "#ef4444", tipo: "perdido", ia_move: true, criterio_ia: "O lead recusou de forma clara e definitiva: não tem interesse, comprou em outro lugar ou pediu para parar." },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const primeiroNome = (n) => String(n || "").trim().split(/\s+/)[0] || "";
// chave do telefone: DDD + 8 últimos dígitos (ignora o 55 e o 9º dígito)
export function chaveFone(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.length < 10) return d.slice(-8);
  return d.slice(0, 2) + d.slice(-8);
}
const RE_SAIR = /^\s*(sair|parar|pare|stop|cancelar|descadastrar|remover|me tira( da lista)?|n[aã]o quero( mais)?( receber)?( mensage(m|ns))?)\s*[.!]*\s*$/i;

export function instalarEngenharia(ctx) {
  const { app, db, salvar, auth, gerenteOnly, acharNumero, enviarTextoOficial, enviarTemplate, mostrarDigitando, vendedoresElegiveis, pesoDe, normalizaTelefone, etapasCRM, garantirCRM, obterVendas } = ctx;
  const kb = () => (ctx.kb && ctx.kb()) || { buscar: async () => [], registrarLacuna: () => {}, produtos: () => [] };
  // v3.5: ponte com a outra unidade (vendedores de lá entram no rodízio da IA)
  const ponte = () => (ctx.ponte && ctx.ponte()) || null;
  const listaNegra = () => (ctx.listaNegra && ctx.listaNegra()) || null; // v3.9
  // v3.5.4: as duas cidades INTERCALADAS (Toledo, Jesuítas, Toledo, Jesuítas…): no empate do rodízio, a vez alterna entre as cidades
  const elegiveis = () => {
    const p = ponte(), a = vendedoresElegiveis(), b = p ? p.remotosElegiveis() : [];
    if (!b.length) return a;
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) { if (a[i]) out.push(a[i]); if (b[i]) out.push(b[i]); }
    return out;
  };

  /* ---------------- configuração ---------------- */
  function cfg() {
    if (!db.engenharia || typeof db.engenharia !== "object") db.engenharia = CFG_PADRAO();
    const c = db.engenharia, p = CFG_PADRAO();
    for (const k of Object.keys(p)) if (c[k] === undefined) c[k] = p[k];
    if (!c.treinamento || typeof c.treinamento !== "object") c.treinamento = p.treinamento;
    for (const k of Object.keys(p.treinamento)) if (c.treinamento[k] === undefined) c.treinamento[k] = p.treinamento[k];
    if (!c.horario) c.horario = p.horario;
    if (!c.chaves) c.chaves = p.chaves;
    if (!c.aviso) c.aviso = p.aviso;
    if (!c.followup || typeof c.followup !== "object") c.followup = p.followup;
    if (!c.optout || typeof c.optout !== "object") c.optout = {};
    if (!Array.isArray(c.avisos)) c.avisos = [];
    if (!c.rodada) c.rodada = null;
    if (!c.uso) c.uso = { usd: 0, respostas: 0, leituras: 0, porDia: {} };
    // v3.4.5 (pedido do dono): prazo de 10 min, horário 08:00–12:00 e 13:30–18:00, a IA também fala com quem já é aluno.
    // Roda uma vez só; os valores de antes ficam guardados em backupRegrasV345.
    if (!c.regrasV345) {
      c.backupRegrasV345 = { prazoMin: c.prazoMin, pularClientes: c.pularClientes, horario: JSON.parse(JSON.stringify(c.horario)), em: Date.now() };
      c.prazoMin = 10; c.pularClientes = false;
      for (const d of DIAS) {
        const x = c.horario[d] || (c.horario[d] = { on: d !== "0" && d !== "6" });
        if (x.on && d !== "0" && d !== "6") Object.assign(x, { inicio: "08:00", fim: "18:00" }); // sábado/domingo ligados mantêm o horário deles
        x.inicio = x.inicio || "08:00"; x.fim = x.fim || "18:00"; x.almocoIni = "12:00"; x.almocoFim = "13:30";
      }
      c.regrasV345 = true;
    }
    // v3.2: IAs (agentes da Clara) e colunas do funil da IA
    if (!Array.isArray(c.agentes) || !c.agentes.length) c.agentes = [novoAgente({ nome: "IA Vendas", padrao: true })];
    if (!c.agentes.some((a) => a.padrao)) c.agentes[0].padrao = true;
    if (!Array.isArray(c.etapas) || !c.etapas.length) c.etapas = ETAPAS_PADRAO.map((e, i) => ({ id: "et_" + (i + 1) + "_" + Math.random().toString(36).slice(2, 6), ordem: i, ...e }));
    if (!Array.isArray(c.produtos)) c.produtos = [];
    if (!Array.isArray(c.modelosExtras)) c.modelosExtras = [];
    if (!extrasProntos) { extrasProntos = true; registrarExtras(c.modelosExtras); }
    return c;
  }
  let extrasProntos = false;
  function novoAgente(extra) {
    const agora = new Date().toISOString();
    const base = JSON.parse(JSON.stringify(AGENTE_PADRAO || {}));
    const config = JSON.parse(JSON.stringify(CONFIG_PADRAO || {}));
    // o padrão daqui: SDR ligado (qualifica e passa no primeiro sinal de interesse) e o GPT-6 Luna (o Claude está sem crédito)
    config.sdr = { ...(config.sdr || {}), ativo: true,
      criterio_quente: (config.sdr && config.sdr.criterio_quente) || "Qualquer sinal de interesse: respondeu com interesse, perguntou como funciona, preço, duração, certificado ou como se inscrever, contou que quer trabalhar na área ou montar assistência, ou pediu para falar com alguém.",
      perguntas: (config.sdr && config.sdr.perguntas) || "Você já trabalha como técnico?\nJá tem assistência técnica?\nPretende ter a sua própria assistência?\nDe qual cidade você é?",
      so_qualifica: true, passagem_silenciosa: true };
    if (config.persona) config.persona = { ...config.persona, empresa: config.persona.empresa || unidadeNome() };
    return { buffer_segundos: 8, max_historico: 30, silencio_inicio: null, silencio_fim: null, instrucoes_extra: "", ...base,
      id: "ag_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), modelo: "gpt-6-luna", config, ativo: false, padrao: false, criado_em: agora, atualizado_em: agora, ...(extra || {}) };
  }
  function chaves() {
    const c = cfg().chaves || {};
    return { claude: c.claude || process.env.ANTHROPIC_API_KEY || "", openai: c.openai || process.env.OPENAI_API_KEY || "", gemini: c.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "", openrouter: c.openrouter || process.env.OPENROUTER_API_KEY || "" };
  }
  // ligada = a IA padrão está ativa (o interruptor "IA ativa" do treinamento)
  const agentePadrao = () => cfg().agentes.find((a) => a.padrao) || cfg().agentes[0];
  const ativa = () => (cfg().agentes || []).some((a) => a && a.ativo);
  const iaDoChat = (chat) => { const a = agenteDe(chat); return !!(a && a.ativo); };
  function unidadeNome() {
    const u = String(process.env.UNIDADE || "").toLowerCase();
    return u === "toledo" ? "Instructiva Cursos" : u === "jesuitas" ? "Instructiva Academy" : "Escola Instructiva";
  }
  function linkCRM(chatId) {
    const base = process.env.CRM_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? "https://" + process.env.RAILWAY_PUBLIC_DOMAIN : "");
    return base ? base.replace(/\/+$/, "") + "/?chat=" + encodeURIComponent(chatId) : "";
  }
  function registrarUso(usd, tipo, modelo) {
    const u = cfg().uso;
    const dia = new Date().toISOString().slice(0, 10);
    u.usd = +(u.usd + (usd || 0)).toFixed(6);
    if (tipo === "resposta") u.respostas++; else u.leituras++;
    u.porDia[dia] = +((u.porDia[dia] || 0) + (usd || 0)).toFixed(6);
    // v3.3: gasto por modelo, por mês (tela Cérebro da IA)
    if (modelo) {
      const mes = dia.slice(0, 7);
      if (!u.porModelo || typeof u.porModelo !== "object") u.porModelo = {};
      const k = mes + "|" + modelo, x = u.porModelo[k] || { usd: 0, chamadas: 0 };
      x.usd = +(x.usd + (usd || 0)).toFixed(6); x.chamadas++; u.porModelo[k] = x;
      const ks = Object.keys(u.porModelo).sort();
      while (ks.length > 80) delete u.porModelo[ks.shift()];
    }
    const dias = Object.keys(u.porDia).sort();
    while (dias.length > 120) delete u.porDia[dias.shift()];
  }

  /* ---------------- horário do time ---------------- */
  function minutos(hhmm) { const [h, m] = String(hhmm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); }
  const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  // faixas de atendimento do dia: [inicio, almoço] e [volta do almoço, fim] (sem almoço: uma faixa só)
  function faixasDo(dia) {
    if (!dia || !dia.on) return [];
    const ini = minutos(dia.inicio), fim = minutos(dia.fim);
    if (fim <= ini) return [];
    const ai = /^\d{2}:\d{2}$/.test(dia.almocoIni || "") ? minutos(dia.almocoIni) : null;
    const af = /^\d{2}:\d{2}$/.test(dia.almocoFim || "") ? minutos(dia.almocoFim) : null;
    if (ai != null && af != null && ai > ini && af > ai && af < fim) return [[ini, ai], [af, fim]];
    return [[ini, fim]];
  }
  function faixaDe(ts) {
    const d = new Date(ts), m = d.getHours() * 60 + d.getMinutes();
    return faixasDo(cfg().horario[String(d.getDay())]).find(([a, b]) => m >= a && m < b) || null;
  }
  function dentroHorario(ts = Date.now()) { return !!faixaDe(ts); }
  // até quando o vendedor tem pra responder antes do lead ir pro próximo.
  // null = fica com ele: chegou fora do horário, ou o horário acaba (meio-dia / 18h) antes do prazo.
  function prazoDoVendedor(ts) {
    const f = faixaDe(ts);
    if (!f) return null;
    const d = new Date(ts);
    const fimFaixa = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, f[1]).getTime();
    const expira = ts + Math.max(1, Number(cfg().prazoMin) || 10) * 60000;
    return expira <= fimFaixa ? expira : null;
  }
  // quando o time volta: "hoje às 13:30", "amanhã às 08:00", "na segunda às 08:00"
  function proximaAbertura(ts = Date.now()) {
    const nomes = ["no domingo", "na segunda", "na terça", "na quarta", "na quinta", "na sexta", "no sábado"];
    const base = new Date(ts);
    for (let d = 0; d < 8; d++) {
      const dia = new Date(base.getFullYear(), base.getMonth(), base.getDate() + d);
      for (const [a] of faixasDo(cfg().horario[String(dia.getDay())])) {
        const ini = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), 0, a);
        if (ini.getTime() > ts) return (d === 0 ? "hoje" : d === 1 ? "amanhã" : nomes[dia.getDay()]) + " a partir das " + hhmm(a).replace(/:00$/, "h").replace(":", "h");
      }
    }
    return "no próximo horário de atendimento";
  }
  function textoHorario() {
    const h = cfg().horario, nomes = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
    // junta os dias seguidos com o mesmo horário: "segunda a sexta 08:00–12:00 e 13:30–18:00"
    const ordem = ["1", "2", "3", "4", "5", "6", "0"], grupos = [];
    ordem.forEach((d, i) => {
      const f = faixasDo(h[d]);
      if (!f.length) return;
      const t = f.map(([a, b]) => hhmm(a) + "–" + hhmm(b)).join(" e "), ult = grupos[grupos.length - 1];
      if (ult && ult.t === t && ult.i === i - 1) { ult.fim = d; ult.i = i; } else grupos.push({ ini: d, fim: d, i, t });
    });
    return grupos.map((g) => (g.ini === g.fim ? nomes[g.ini] : nomes[g.ini] + " a " + nomes[g.fim]) + " " + g.t).join("; ") || "sem horário definido";
  }

  /* ---------------- quem recebe (rodízio com peso + horário + limite) ---------------- */
  function abertosDe(uid) {
    const p = ponte();
    if (p && p.ehRemoto(uid)) return p.abertosRemoto(uid);
    let n = 0;
    for (const c of Object.values(db.waChats || {})) if (c && c.eng && c.eng.estado === "com_vendedor" && c.vendedorId === uid && !c.encerrado && !c.eng.vendaEm) n++;
    return n;
  }
  function donoConhecido(chat) {
    const k = chaveFone(chat.numero), corte = Date.now() - 30 * 86400000;
    let dono = null, ts = 0;
    const ver = (uid, t) => { if (uid && (t || 0) > corte && (t || 0) > ts) { dono = uid; ts = t; } };
    for (const a of chat.engAnteriores || []) ver(a.vendedorId, a.em);
    for (const c of Object.values(db.waChats || {})) if (c && c !== chat && c.canal === "oficial" && c.vendedorId && chaveFone(c.numero) === k) ver(c.vendedorId, c.atualizadoEm);
    for (const l of db.oficial.crmLeads || []) if (l && l.vendedorId && l.telefone && l.etapa !== "perdido" && chaveFone(l.telefone) === k) ver(l.vendedorId, l.atualizadoEm);
    return dono;
  }
  // passa pra quem já atende essa pessoa (se estiver no rodízio e com espaço); senão, o rodízio normal
  function vendedorParaPassar(chat, excluir = []) {
    const dono = donoConhecido(chat);
    if (dono && !excluir.includes(dono)) {
      const v = elegiveis().find((x) => x.id === dono);
      if (v && abertosDe(v.id) < (Number(cfg().limiteAbertos) || 9999)) return v;
    }
    return escolherVendedor(excluir);
  }
  function escolherVendedor(excluir = []) {
    const todos = elegiveis();
    if (!todos.length) return null;
    const c = cfg();
    const chave = todos.map((v) => v.id + ":" + pesoDe(v)).sort().join("|");
    if (!c.rodada || c.rodada.chave !== chave) c.rodada = { chave, credito: {} };
    const cred = c.rodada.credito;
    const livres = todos.filter((v) => !excluir.includes(v.id) && abertosDe(v.id) < (Number(c.limiteAbertos) || 9999));
    if (!livres.length) return null;
    const total = livres.reduce((s, v) => s + pesoDe(v), 0);
    for (const v of livres) cred[v.id] = (cred[v.id] || 0) + pesoDe(v);
    let esc = null;
    for (const v of livres) if (!esc || (cred[v.id] || 0) > (cred[esc.id] || 0)) esc = v;
    cred[esc.id] -= total;
    return esc;
  }

  /* ---------------- clientes, em atendimento e SAIR ---------------- */
  function estaFora(tel) { return !!cfg().optout[chaveFone(tel)]; }
  function marcarSaiu(tel, origem) { cfg().optout[chaveFone(tel)] = { em: Date.now(), origem: origem || "" }; }
  function conjuntoClientes() {
    const s = new Set();
    try { for (const v of (obterVendas().lista || [])) if (v && v.telefone) s.add(chaveFone(v.telefone)); } catch (_) {}
    // colunas de cliente (pelo código OU pelo nome da coluna: "Ganho", "Matriculado"...)
    const colsCliente = new Set((etapasCRM() || []).filter((e) => /matricul|ganh|vendid|aluno/i.test((e.k || "") + " " + (e.lb || ""))).map((e) => e.k));
    for (const l of (db.oficial.crmLeads || [])) if (l && l.telefone && (colsCliente.has(l.etapa) || /matricul|ganho|vendid|aluno/i.test(String(l.etapa || "")))) s.add(chaveFone(l.telefone));
    return s;
  }
  function conjuntoEmAtendimento(dias) {
    const corte = Date.now() - dias * 86400000, s = new Set();
    for (const c of Object.values(db.waChats || {})) {
      if (!c || c.canal !== "oficial" || !c.vendedorId || c.encerrado) continue;
      const falou = (c.mensagens || []).some((m) => m.role === "them" && (m.ts || 0) > corte);
      if (falou) s.add(chaveFone(c.numero));
    }
    for (const l of (db.oficial.crmLeads || [])) {
      if (l && l.vendedorId && l.telefone && l.etapa !== "perdido" && (l.atualizadoEm || 0) > corte) s.add(chaveFone(l.telefone));
    }
    return s;
  }
  // tira da fila do disparo quem não pode receber. Devolve quantos saíram por motivo.
  function filtrarContatos(campanha) {
    const c = cfg();
    const pul = { saiu: 0, clientes: 0, emAtendimento: 0, listaNegra: 0 };
    const ln = listaNegra();
    const ehIA = campanha.destinoLeads === "ia";
    const clientes = ehIA && c.pularClientes ? conjuntoClientes() : null;
    // v3.4.4 (pedido do dono): o disparo com a IA sempre começa uma conversa nova; quem já tem vendedor volta pra ele quando a IA passar
    const emAt = null;
    campanha.pendentes = (campanha.pendentes || []).filter((x) => {
      const k = chaveFone(x.telefone);
      if (c.optout[k]) { pul.saiu++; return false; }
      if (ln && ln.naLista(x.telefone)) { pul.listaNegra++; return false; } // v3.9: xingou
      if (clientes && clientes.has(k)) { pul.clientes++; return false; }
      if (emAt && emAt.has(k)) { pul.emAtendimento++; return false; }
      return true;
    });
    campanha.pulados = pul;
    campanha.total = campanha.pendentes.length;
    return pul;
  }

  /* ---------------- disparo: marca a conversa como da IA ---------------- */
  function marcarDisparo(chat, campanha) {
    if (campanha.destinoLeads !== "ia") return;
    const novoCiclo = !chat.eng || chat.eng.campanhaId !== campanha.id;
    if (chat.eng && novoCiclo) {
      if (!Array.isArray(chat.engAnteriores)) chat.engAnteriores = [];
      chat.engAnteriores.push({ campanhaId: chat.eng.campanhaId || null, estado: chat.eng.estado || null, vendedorId: chat.vendedorId || null, resumo: (chat.eng.nota && chat.eng.nota.resumo) || chat.eng.resumo || null, em: chat.atualizadoEm || chat.eng.disparadoEm || Date.now() });
      chat.engAnteriores = chat.engAnteriores.slice(-5);
    }
    chat.vendedorId = null; chat.vendedorNome = "";
    chat.iaId = null; chat.iaPausada = false;
    chat.encerrado = false; // v3.4.4: o disparo com a IA sempre começa uma conversa nova (reabre se estava encerrada)
    if (novoCiclo) {
      const ent = etapaEntradaIA();
      chat.eng = { estado: "aguardando", campanhaId: campanha.id, agenteId: campanha.agenteId || null, disparadoEm: Date.now(), numeroId: campanha.numeroId, tentativas: [], qualificacao: {}, campos: {}, custoUSD: 0, respostasIA: 0, etapaId: ent ? ent.id : null, atividades: [] };
      registrarAtividade(chat, { tipo: "campanha", autor: "sistema", descricao: "Recebeu o disparo “" + campanha.nome + "”" });
    }
  }
  function ritmoMs(campanha) {
    if (campanha.destinoLeads !== "ia") return 120;
    const porMin = Math.max(5, Math.min(600, Number(campanha.ritmoPorMin || cfg().ritmoPorMin) || 40));
    return Math.round(60000 / porMin);
  }

  /* ---------------- chegada de mensagem do lead ---------------- */
  // devolve true quando a Engenharia cuidou da conversa (não cai na distribuição normal)
  function aoReceber(chat, numeroCfg, msgObj) {
    const texto = String((msgObj && (msgObj.transcricao || msgObj.content)) || "");
    const e = chat.eng;
    // SAIR vale pra qualquer disparo (mesmo de vendedor): ninguém dispara de novo pra quem pediu
    // (só com a Engenharia ligada na unidade; quem já pediu pra sair continua respeitado mesmo se desligar)
    if (ativa() && RE_SAIR.test(texto) && (chat.origemDisparo || e)) {
      marcarSaiu(chat.numero, "mensagem");
      if (!Array.isArray(chat.notas)) chat.notas = [];
      chat.notas.push({ tipo: "optout", texto: "O contato pediu pra sair da lista de disparos (" + texto.trim().slice(0, 30) + ")", ts: Date.now(), por: "Sistema" });
      if (e && ESTADOS_IA.has(e.estado)) {
        if (!e.respondeuEm) e.respondeuEm = Date.now();
        e.estado = "saiu"; e.saiuEm = Date.now();
        const perd = etapasIA().find((x) => x.tipo === "perdido");
        if (perd) moverEtapa(chat, perd.id, "pediu para sair", "sistema", null, "Pediu para não receber mensagens");
        enviarComoIA(chat, numeroCfg, "Pronto, você não vai mais receber nossas mensagens. Se mudar de ideia, é só chamar aqui. 🙂").catch(() => {});
        salvar();
        return true;
      }
      salvar();
      return !!e;
    }
    if (!e) return false;
    agendarLeitura(chat);
    if (e.estado === "com_vendedor") {
      if (e.primeiraRespostaVendedorEm && !e.leadRespondeuVendedorEm) { e.leadRespondeuVendedorEm = Date.now(); salvar(); }
      return false;
    }
    if (!iaDoChat(chat)) return false; // a IA dessa conversa está desligada: segue a distribuição normal
    if (e.estado === "aguardando" || e.estado === "sem_interesse" || e.estado === "saiu") {
      if (e.estado === "saiu") delete cfg().optout[chaveFone(chat.numero)];
      if (e.estado === "aguardando") { e.respondeuEm = Date.now(); registrarAtividade(chat, { tipo: "respondeu", autor: "sistema", descricao: "O lead respondeu o disparo" }); }
      else e.reabertoEm = Date.now();
      e.estado = "qualificando";
      avancarPara(chat, "Em conversa", "respondeu");
    }
    if (e.estado === "qualificando") agendarResposta(chat);
    salvar();
    return true; // fila: espera o vendedor, a IA não responde de novo
  }

  /* ---------------- fila de respostas da IA ---------------- */
  const agendadas = new Map();
  const processando = new Set();
  let rodando = 0;
  const espera = [];
  function agendarResposta(chat, ms) {
    const id = chat.id;
    clearTimeout(agendadas.get(id));
    const ag = agenteDe(chat);
    const atraso = ms != null ? ms : Math.max(0, Number(ag && ag.buffer_segundos != null ? ag.buffer_segundos : cfg().esperaSeg) || 0) * 1000;
    agendadas.set(id, setTimeout(() => { agendadas.delete(id); naFila(() => responder(id)); }, atraso));
  }
  const leituras = new Map();
  function agendarLeitura(chat) {
    if (!chat || !chat.eng || !iaDoChat(chat)) return;
    clearTimeout(leituras.get(chat.id));
    leituras.set(chat.id, setTimeout(() => {
      leituras.delete(chat.id);
      const c = db.waChats[chat.id];
      if (!c || !c.eng || c.eng.estado === "saiu" || c.eng.etapaTravada) return;
      naFila(() => analisar(c).catch((e) => console.error("[eng] leitura:", e.message)));
    }, 90000));
  }
  function naFila(fn) {
    const rodar = () => { rodando++; Promise.resolve().then(fn).catch((e) => console.error("[eng] fila:", e.message)).finally(() => { rodando--; const p = espera.shift(); if (p) p(); }); };
    if (rodando < 6) rodar(); else espera.push(rodar);
  }
  function ultimaDoLead(chat) {
    const ms = chat.mensagens || [];
    for (let i = ms.length - 1; i >= 0; i--) if (ms[i].role === "them") return { i, m: ms[i] };
    return null;
  }
  // v3.5.10: reação (👍🙏) não pede resposta; e a "marca" de cada mensagem do lead (pra não insistir na mesma)
  const ehReacao = (m) => !!m && (m.tipo === "reaction" || /^(reagiu com .+|removeu a reação)$/.test(String(m.content || "").trim()));
  const marcaDe = (m) => String((m && m.ts) || "") + "|" + String((m && m.content) || "").slice(0, 40);
  /* ---------------- IAs, funil, atividades (modelo da Clara) ---------------- */
  const agoraIso = () => new Date().toISOString();
  const iso = (t) => (t ? new Date(t).toISOString() : null);
  function agentes() { return cfg().agentes; }
  function agentePorId(id) { return agentes().find((a) => a.id === id) || null; }
  // quem responde: a IA da conversa, senão a do disparo, senão a padrão
  function agenteDe(chat) {
    const e = chat.eng || {};
    const camp = e.campanhaId ? (db.oficial.campanhas || []).find((x) => x.id === e.campanhaId) : null;
    return agentePorId(e.agenteId) || (camp && agentePorId(camp.agenteId)) || agentePadrao();
  }
  function etapasIA() { return [...cfg().etapas].sort((a, b) => (a.ordem || 0) - (b.ordem || 0)); }
  function etapaPorId(id) { return cfg().etapas.find((e) => e.id === id) || null; }
  function etapaPorNome(nome) { const k = semAcento(nome); return cfg().etapas.find((e) => semAcento(e.nome) === k) || null; }
  function etapaEntradaIA() { const ets = etapasIA(); return ets.find((e) => e.inicial) || ets.find((e) => e.tipo === "aberta") || ets[0]; }
  function etapaDe(chat) {
    const e = chat.eng || {};
    const x = etapaPorId(e.etapaId);
    if (x) return x;
    // conversa sem coluna (veio de antes do funil): a coluna sai do estado dela
    const tipo = e.estado === "saiu" || e.estado === "sem_interesse" ? "perdido" : null;
    if (tipo) return etapasIA().find((t) => t.tipo === tipo) || etapaEntradaIA();
    if (e.estado === "com_vendedor" || e.estado === "fila") return etapaPorNome("Em negociação") || etapaEntradaIA();
    if (e.estado === "qualificando") return etapaPorNome("Em conversa") || etapaEntradaIA();
    return etapaEntradaIA();
  }
  function semAcento(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim(); }
  function registrarAtividade(chat, a) {
    const e = chat.eng; if (!e) return;
    if (!Array.isArray(e.atividades)) e.atividades = [];
    e.atividades.unshift({ id: "at_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), tipo: a.tipo, autor: a.autor || "sistema", descricao: a.descricao || "", dados: a.dados || {}, usuario_id: a.usuario ? a.usuario.id : null, usuario_nome: a.usuario ? a.usuario.nome : null, criado_em: agoraIso() });
    if (e.atividades.length > 200) e.atividades.length = 200;
  }
  // move de coluna (respeita "coluna fixada" quando quem move é a IA)
  function moverEtapa(chat, etapaId, motivo, autor, usuario, motivoPerda) {
    const e = chat.eng, nova = etapaPorId(etapaId);
    if (!e || !nova) return false;
    const atual = etapaDe(chat);
    if (autor === "ia" && e.etapaTravada) return false;
    if (atual && atual.id === nova.id) { if (motivoPerda) e.motivoPerda = motivoPerda; return false; }
    e.etapaId = nova.id; e.etapaMotivo = motivo || ""; e.etapaEm = Date.now();
    if (nova.tipo === "perdido") { e.motivoPerda = motivoPerda || e.motivoPerda || motivo || ""; }
    registrarAtividade(chat, { tipo: "etapa_alterada", autor, usuario, descricao: `Movido para “${nova.nome}”${motivo ? " · " + motivo : ""}`, dados: { de: atual ? atual.nome : null, para: nova.nome, motivo_perda: motivoPerda || null } });
    return true;
  }
  // a IA só anda pra frente entre colunas abertas; ganho/perdido só por gente ou pela leitura com confiança alta
  function iaPodeMover(chat, nova, confianca) {
    const atual = etapaDe(chat);
    if (!nova || chat.eng.etapaTravada || nova.ia_move === false) return false;
    if (atual && (atual.tipo === "ganho" || atual.tipo === "perdido")) return false;
    if (nova.tipo !== "aberta") return confianca === "alta";
    return !atual || (nova.ordem || 0) > (atual.ordem || 0);
  }
  function avancarPara(chat, nomeEtapa, motivo) {
    const nova = etapaPorNome(nomeEtapa);
    if (nova && iaPodeMover(chat, nova, "media")) moverEtapa(chat, nova.id, motivo, "ia");
  }
  function contatoDe(chat) {
    const e = chat.eng || {}, c = e.contato || {};
    const campos = { ...(e.campos || {}) };
    const q = e.qualificacao || {};
    if (q.cidade && !campos.cidade) campos.cidade = q.cidade;
    return { id: chat.id, nome: c.nome || null, nome_perfil: chat.nome && chat.nome !== chat.numero ? chat.nome : null, telefone: chat.numero, email: c.email || null,
      etiquetas: c.etiquetas || [], campos, optout_em: estaFora(chat.numero) ? iso((cfg().optout[chaveFone(chat.numero)] || {}).em) : null, notas: null };
  }
  function historicoIA(chat) {
    const camp = chat.eng && chat.eng.campanhaId ? (db.oficial.campanhas || []).find((x) => x.id === chat.eng.campanhaId) : null;
    const ag = agenteDe(chat);
    // a mensagem do disparo aparece pra IA com o texto de verdade (o CRM guarda só o nome do modelo)
    // v3.5.3: cada disparo é uma conversa nova também pra IA: ela só lê o que veio depois desse disparo
    const desde = chat.eng && chat.eng.disparadoEm ? chat.eng.disparadoEm - 2000 : 0;
    const msgs = desde ? (chat.mensagens || []).filter((m) => (m.ts || 0) >= desde) : chat.mensagens || [];
    return comFotos(montarHistorico(msgs, { maxHistorico: (ag && ag.max_historico) || 30, textoTemplate: () => (camp && camp.textoDisparo) || null }));
  }
  // v3.5.5: a IA vê as últimas 3 fotos que o lead mandou nessa conversa (lidas do volume, em resolução baixa)
  function comFotos(turnosH) {
    let restam = 3;
    for (let i = turnosH.length - 1; i >= 0; i--) {
      const t = turnosH[i];
      if (!t.fotos) continue;
      const imgs = [];
      for (const f of t.fotos.slice().reverse()) {
        if (restam <= 0) break;
        try {
          const arq = path.join(ctx.mediaDir || "", path.basename(String(f.arquivo || "")));
          if (!ctx.mediaDir || !fs.existsSync(arq)) continue;
          const buf = fs.readFileSync(arq);
          if (buf.length > 3.5 * 1024 * 1024) continue; // grande demais: fica só o aviso de que veio uma foto
          let mime = String(f.mimetype || "image/jpeg").toLowerCase().split(";")[0];
          if (mime === "image/jpg") mime = "image/jpeg";
          if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) continue;
          imgs.unshift({ mime, base64: buf.toString("base64") });
          restam--;
        } catch (_) {}
      }
      if (imgs.length) t.imagens = imgs;
      delete t.fotos;
    }
    for (const t of turnosH) delete t.fotos;
    return turnosH;
  }
  function emSilencio(ag, ts = Date.now()) {
    const i = ag && ag.silencio_inicio, f = ag && ag.silencio_fim;
    if (i == null || f == null || i === "" || f === "" || i === f) return false;
    const h = new Date(ts).getHours();
    return i < f ? (h >= i && h < f) : (h >= i || h < f);
  }
  async function montarPedido(chat, ag, ultimoTexto) {
    let trechos = [];
    try { trechos = await kb().buscar(String(ultimoTexto || "").slice(-1000), { agenteId: ag.id, limite: 4 }); } catch (_) {}
    const etapas = prepararEtapas(etapasIA());
    const etapaAtual = etapaDe(chat);
    const camp = chat.eng && chat.eng.campanhaId ? (db.oficial.campanhas || []).find((x) => x.id === chat.eng.campanhaId) : null;
    const conversa = { resumo: chat.eng && chat.eng.resumo || null, origem: camp ? "campanha" : "whatsapp", campanha: camp ? camp.nome : null, produto_interesse: chat.eng && chat.eng.produtoInteresse || null };
    return {
      sistemaFixo: promptFixo({ agente: ag, etapas, produtos: kb().produtos(), empresa: { nome: unidadeNome() } }),
      sistemaContexto: promptContexto({ contato: contatoDe(chat), conversa, etapaAtual: etapaAtual ? etapaAtual.nome : null, trechos: trechos.map((t) => ({ titulo: t.titulo, conteudo: t.texto || t.conteudo || "" })), agora: new Date(), fuso: "America/Sao_Paulo" }),
      ferramentas: definicoesFerramentas({ etapas, sdr: (ag.config && ag.config.sdr) || {} }),
      fontes: trechos.map((t) => t.titulo).filter((v, i, a) => v && a.indexOf(v) === i),
    };
  }

  // ferramentas da Clara, com efeito no CRM (simulação: sem efeito)
  function executor(chat, estado, simulacao) {
    const exec = async (nome, args) => {
      const e = chat.eng;
      if (nome === "buscar_conhecimento") {
        const r = await kb().buscar(String(args.consulta || ""), { agenteId: estado.agenteId, limite: 5 });
        if (!r.length) {
          if (!simulacao) kb().registrarLacuna({ pergunta: String(args.consulta || ""), conversaId: chat.id, contato: chat.numero });
          return "Nada encontrado na base. Não invente: diga que vai confirmar e chame registrar_duvida_sem_resposta.";
        }
        r.forEach((t) => { if (t.titulo && !estado.fontes.includes(t.titulo)) estado.fontes.push(t.titulo); });
        return r.map((t, i) => `[${i + 1}] (${t.titulo})\n${t.texto}`).join("\n\n---\n\n");
      }
      if (nome === "registrar_duvida_sem_resposta") {
        if (!simulacao) kb().registrarLacuna({ pergunta: String(args.pergunta || ""), conversaId: chat.id, contato: chat.numero });
        return "Dúvida registrada para a equipe responder.";
      }
      if (nome === "atualizar_contato") {
        if (simulacao) return "Contato atualizado.";
        e.contato = { ...(e.contato || {}) };
        if (args.nome) e.contato.nome = String(args.nome).slice(0, 120);
        if (args.email) e.contato.email = String(args.email).slice(0, 160);
        if (args.campos && typeof args.campos === "object") { e.campos = { ...(e.campos || {}) }; for (const [k, v] of Object.entries(args.campos)) if (v != null && String(v).trim()) e.campos[String(k).slice(0, 40)] = String(v).slice(0, 300); }
        if (Array.isArray(args.adicionar_etiquetas)) e.contato.etiquetas = Array.from(new Set([...(e.contato.etiquetas || []), ...args.adicionar_etiquetas.map((x) => String(x).slice(0, 60))])).slice(0, 20);
        return "Contato atualizado.";
      }
      if (nome === "registrar_nota") {
        if (!simulacao) registrarAtividade(chat, { tipo: "nota", autor: "ia", descricao: String(args.texto || "").slice(0, 1000) });
        return "Nota registrada.";
      }
      if (nome === "qualificar_lead") {
        if (!simulacao) {
          e.temperatura = ["quente", "morno", "frio"].includes(args.temperatura) ? args.temperatura : e.temperatura;
          e.notaLead = Math.max(0, Math.min(100, Math.round(Number(args.nota) || 0)));
          if (args.resumo) e.resumo = String(args.resumo).slice(0, 1000);
          if (args.produto_interesse) e.produtoInteresse = String(args.produto_interesse).slice(0, 200);
          if (args.cidade) { e.campos = { ...(e.campos || {}), cidade: String(args.cidade).slice(0, 120) }; }
        }
        return `Lead qualificado como ${args.temperatura} (${args.nota}).`;
      }
      if (nome === "mover_etapa") {
        if (simulacao) return `Movido para "${args.etapa}".`;
        const nova = etapaPorNome(args.etapa);
        if (!nova) return "Essa coluna não existe.";
        if (e.etapaTravada) return "A coluna desse lead está fixada pela equipe. Não mova.";
        if (!iaPodeMover(chat, nova, "media")) return "Não movi: só avanço entre colunas abertas.";
        moverEtapa(chat, nova.id, String(args.motivo || "").slice(0, 120), "ia");
        return `Movido para "${nova.nome}".`;
      }
      if (nome === "passar_para_vendedor" || nome === "transferir_para_humano") {
        const interesse = e.temperatura === "quente" || nome === "passar_para_vendedor" ? "alto" : e.temperatura === "frio" ? "baixo" : "medio";
        e.nota = { resumo: String(args.resumo || e.resumo || "").slice(0, 800), interesse, proximoPasso: String(args.motivo || "").slice(0, 400), respostas: { ...(e.campos || {}), ...(e.qualificacao || {}) }, em: Date.now(), modelo: estado.modelo };
        estado.passou = true;
        const calado = !!estado.silencioso;
        const semAviso = (pn) => { estado.calar = true; return `Lead passado${pn ? " para " + pn : ""}. NÃO escreva nenhuma mensagem para o contato: ${pn || "o vendedor"} continua a conversa daqui. Termine sem texto.`; };
        const avisoCurto = "Não diga que vai passar para outra pessoa e não apresente ninguém. Escreva UMA mensagem bem curta e natural dizendo que anotou tudo e que continuam a conversa por aqui ";
        if (simulacao) return calado ? semAviso("") : `Lead passado para Ana. Escreva agora uma mensagem curta apresentando Ana como consultor(a) que vai continuar o atendimento.`;
        e.interessadoEm = e.interessadoEm || Date.now();
        avancarPara(chat, "Em negociação", nome === "passar_para_vendedor" ? "lead quente" : "pediu atendimento humano");
        registrarAtividade(chat, { tipo: nome === "passar_para_vendedor" ? "qualificado" : "transferido", autor: "ia", descricao: (nome === "passar_para_vendedor" ? "Lead qualificado pela IA" : "A IA chamou alguém da equipe") + (args.motivo ? ": " + args.motivo : ""), dados: { resumo: args.resumo || "" } });
        const fora = !dentroHorario();
        const v = vendedorParaPassar(chat, []);
        if (!v) {
          e.estado = "fila"; e.filaMotivo = "ninguém livre"; e.filaEm = Date.now();
          if (calado) return "Nenhum vendedor livre agora; a equipe foi avisada. " + avisoCurto + "daqui a pouco.";
          return "Nenhum vendedor disponível agora; a equipe foi avisada. Diga ao contato que um consultor vai falar com ele em breve.";
        }
        atribuir(chat, v, "ia");
        const pn = primeiroNome(v.nome);
        // fora do horário o lead já fica com o vendedor; a IA só avisa que continuam no próximo horário
        if (fora && calado) return `Feito. O time está fora do horário agora (${textoHorario()}). ESCREVA AGORA, sem citar nomes: ${avisoCurto}${proximaAbertura()} (diga exatamente isso: "${proximaAbertura()}").`;
        if (fora) return `Lead passado para ${pn}, mas o time está fora do horário (${textoHorario()}). Escreva uma mensagem curta apresentando ${pn} como consultor(a) que vai falar com ele aqui mesmo ${proximaAbertura()}.`;
        if (calado) return semAviso(pn);
        return `Lead passado para ${pn}. Escreva agora uma mensagem curta apresentando ${pn} como consultor(a) que vai continuar o atendimento.`;
      }
      return "Ferramenta desconhecida.";
    };
    return async (nome, args) => {
      const acao = { ferramenta: nome, entrada: args, resultado: "" };
      estado.acoes.push(acao);
      const r = await exec(nome, args);
      acao.resultado = String(r).slice(0, 500);
      if (nome === "transferir_para_humano" || nome === "passar_para_vendedor") estado.transferir = { motivo: args.motivo || "", resumo: args.resumo || "" };
      return r;
    };
  }

  async function enviarComoIA(chat, numeroCfg, texto) {
    const n = numeroCfg || acharNumero(chat.numeroOficialId);
    if (!n) throw new Error("número da conversa não existe mais");
    const resp = await enviarTextoOficial(n, chat.numero, texto);
    const wamid = resp && resp.messages && resp.messages[0] && resp.messages[0].id;
    const ts = Date.now();
    const ag = agenteDe(chat);
    chat.mensagens.push({ role: "me", content: texto, ts, wamid: wamid || null, status: "sent", porIA: true, iaNome: ag && ag.config && ag.config.persona ? ag.config.persona.nome : "IA" });
    if (wamid) { if (!db.oficial.wamidChat) db.oficial.wamidChat = {}; db.oficial.wamidChat[wamid] = chat.id; }
    if (chat.mensagens.length > 300) chat.mensagens = chat.mensagens.slice(-300);
    chat.atualizadoEm = ts;
    return wamid;
  }

  async function responder(chatId) {
    const chat = db.waChats[chatId];
    if (!chat || !chat.eng || chat.eng.estado !== "qualificando" || chat.eng.iaPausada) return;
    const ag = agenteDe(chat);
    if (!ag || !ag.ativo) return;
    if (emSilencio(ag)) return; // horário de silêncio: a próxima mensagem do lead chama de novo
    if (processando.has(chatId)) { agendarResposta(chat, 3000); return; }
    const ult = ultimaDoLead(chat);
    if (!ult) return;
    if ((chat.mensagens || []).slice(ult.i + 1).some((m) => m.role === "me")) return; // já respondida
    if (ehReacao(ult.m)) return; // só reagiu (👍): não chama a IA
    processando.add(chatId);
    const e = chat.eng;
    try {
      const numeroCfg = acharNumero(chat.numeroOficialId);
      if (!numeroCfg) throw new ErroIA("o número dessa conversa não existe mais");
      mostrarDigitando(numeroCfg, chat.ultimaMsgLeadId).catch(() => {});
      const ultimoTexto = ult.m.transcricao || ult.m.content || "";
      const pedido = await montarPedido(chat, ag, ultimoTexto);
      const estado = { passou: false, encerrou: false, modelo: ag.modelo, agenteId: ag.id, acoes: [], fontes: [...pedido.fontes], silencioso: passagemSilenciosa(ag.config) };
      const r = await conversar({
        modelo: ag.modelo, chaves: chaves(), maxRodadas: 6,
        sistemaFixo: pedido.sistemaFixo, sistemaContexto: pedido.sistemaContexto,
        mensagens: historicoIA(chat), ferramentas: pedido.ferramentas, executar: executor(chat, estado, false),
      });
      e.custoUSD = +((e.custoUSD || 0) + r.custoUSD).toFixed(6);
      e.respostasIA = (e.respostasIA || 0) + 1;
      registrarUso(r.custoUSD, "resposta", r.modelo);
      e.erro = null; e.errosSeguidos = 0;
      if (Object.keys(e.qualificacao || {}).length || e.temperatura) e.qualificou = true;
      const nova = ultimaDoLead(chat);
      if (!estado.passou && nova && nova.m !== ult.m) { agendarResposta(chat, 1500); return; } // chegou mensagem nova: responde tudo junto
      const pn = primeiroNome((e.contato && e.contato.nome) || (chat.nome !== chat.numero ? chat.nome : ""));
      const texto = r.texto && !estado.calar ? limparResposta(r.texto, { primeiroNome: pn, contato: contatoDe(chat) }) : "";
      if (r.recusa || !texto) {
        if (!estado.passou) {
          // v3.5.9: terminou sem texto → tenta mais uma vez antes de avisar (antes o alerta chegava e ela respondia logo depois)
          const marca = marcaDe(ult.m);
          const fechamento = /^(ok+|okay|blz|beleza|obrigad[oa]s?|brigad[oa]|valeu|vlw|show|top|certo|entendi|t[aá] bom|t[aá] certo|de nada|tchau|at[eé] mais|👍+|🙏+|😊+|👏+)[\s!.,]*$/i.test(String(ult.m.transcricao || ult.m.content || "").trim());
          if (e.vazioDe !== marca) { e.vazioDe = marca; if (!fechamento) agendarResposta(chat, 20000); }
          else if (!fechamento) { e.erro = { msg: "a IA não quis responder essa mensagem", em: Date.now() }; avisarGerentes(chat, "A IA não respondeu uma mensagem — veja a conversa"); }
        }
      } else {
        e.vazioDe = null;
        const partes = dividirResposta(texto, { quebrar: !(ag.config && ag.config.quebrar_mensagens === false) });
        for (let k = 0; k < partes.length; k++) {
          await sleep(atrasoDigitacao(partes[k], k));
          const agoraUlt = ultimaDoLead(chat);
          if (!estado.passou && agoraUlt && agoraUlt.m !== ult.m) { agendarResposta(chat, 1500); break; }
          await enviarComoIA(chat, numeroCfg, partes[k]);
        }
      }
      if (estado.passou && chat.eng.estado === "com_vendedor") avisarVendedor(chat);
      salvar();
    } catch (err) {
      const msg = String((err && err.message) || err).slice(0, 300);
      e.erro = { msg, em: Date.now() };
      e.errosSeguidos = (e.errosSeguidos || 0) + 1;
      console.error("[eng] IA não respondeu", chat.numero, msg);
      // v3.5.2: acabou o saldo da conta de IA → não adianta insistir
      const semSaldo = SEM_SALDO.test(msg);
      if (!semSaldo && err && err.repetir !== false && e.errosSeguidos < 4) agendarResposta(chat, 20000 * e.errosSeguidos);
      else {
        avisarGerentes(chat, semSaldo ? "A IA está SEM SALDO na conta de IA: os leads estão indo direto pro vendedor da vez. Coloque crédito pra ela voltar." : "A IA não conseguiu responder: " + msg.slice(0, 120));
        // rede de segurança: o lead NUNCA fica parado sem ninguém → vai direto pro vendedor da vez
        passarSemIA(chat, semSaldo ? "a conta de IA ficou sem saldo" : "deu erro na IA (" + msg.slice(0, 80) + ")");
      }
      salvar();
    } finally { processando.delete(chatId); }
  }
  const SEM_SALDO = /insufficient_quota|exceeded your current quota|credit balance|billing|payment required|sem saldo|sem crédito/i;
  // a IA não conseguiu responder: passa o lead pra uma pessoa (mesmo rodízio, mesmas regras de prazo e horário)
  function passarSemIA(chat, motivo) {
    const e = chat.eng;
    if (!e || e.estado !== "qualificando") return;
    if (!e.nota) e.nota = { resumo: "A IA não conseguiu responder porque " + motivo + ". O lead respondeu o disparo e está esperando: continue a conversa.", interesse: "medio", respostas: { ...(e.campos || {}), ...(e.qualificacao || {}) }, em: Date.now(), modelo: "" };
    e.interessadoEm = e.interessadoEm || Date.now();
    registrarAtividade(chat, { tipo: "transferido", autor: "sistema", descricao: "A IA não conseguiu responder (" + motivo + "): o lead foi direto pra uma pessoa" });
    const v = vendedorParaPassar(chat, []);
    if (!v) { e.estado = "fila"; e.filaMotivo = "a IA parou e ninguém está livre"; e.filaEm = Date.now(); return; }
    atribuir(chat, v, "ia_falhou");
    avisarVendedor(chat);
  }

  // simulador da tela "Treinar a IA" (vale até o que ainda não foi salvo)
  async function simular(ag, mensagens, rascunho) {
    const agSim = rascunho ? { ...ag, config: rascunho.config || ag.config, instrucoes_extra: rascunho.instrucoes_extra != null ? rascunho.instrucoes_extra : ag.instrucoes_extra, modelo: rascunho.modelo || ag.modelo } : ag;
    const chat = { id: "sim", numero: "5500000000000", nome: "Contato de teste", mensagens: [], eng: { estado: "qualificando", qualificacao: {}, campos: {}, tentativas: [] } };
    const hist = (mensagens || []).slice(-40).map((m) => ({ papel: m.papel === "assistant" || m.papel === "ia" ? "ia" : "lead", texto: String(m.texto || "") }));
    const ultimoLead = [...hist].reverse().find((m) => m.papel === "lead");
    const pedido = await montarPedido(chat, agSim, ultimoLead ? ultimoLead.texto : "");
    const estado = { passou: false, encerrou: false, modelo: agSim.modelo, agenteId: agSim.id, acoes: [], fontes: [...pedido.fontes], silencioso: passagemSilenciosa(agSim.config) };
    const r = await conversar({ modelo: agSim.modelo, chaves: chaves(), maxRodadas: 6, sistemaFixo: pedido.sistemaFixo, sistemaContexto: pedido.sistemaContexto, mensagens: hist, ferramentas: pedido.ferramentas, executar: executor(chat, estado, true) });
    registrarUso(r.custoUSD, "resposta", r.modelo);
    const texto = r.texto && !estado.calar ? limparResposta(r.texto, { primeiroNome: "" }) : "";
    const partes = dividirResposta(texto, { quebrar: !(agSim.config && agSim.config.quebrar_mensagens === false) });
    return { resposta: texto, partes: texto ? partes : [], acoes: estado.acoes, transferir: estado.transferir || null, semAviso: !!estado.calar, tokens: { entrada: (r.uso.entrada || 0) + (r.uso.cacheLeitura || 0) + (r.uso.cacheEscrita || 0), saida: r.uso.saida || 0 }, fontes: estado.fontes, custo_usd: r.custoUSD, modelo: r.modelo };
  }
  function promptCompleto(ag) {
    const chat = { id: "exemplo", numero: "5545999999999", nome: "Maria", mensagens: [], eng: { estado: "qualificando" } };
    const etapas = prepararEtapas(etapasIA());
    return promptFixo({ agente: ag, etapas, produtos: kb().produtos(), empresa: { nome: unidadeNome() } }) + "\n\n" +
      promptContexto({ contato: contatoDe(chat), conversa: {}, etapaAtual: etapaEntradaIA() ? etapaEntradaIA().nome : null, trechos: [], agora: new Date(), fuso: "America/Sao_Paulo" });
  }

  // "Ler agora": a IA lê a conversa e diz etapa, interesse, objeções e próximo passo
  const FERRAMENTA_ANALISE = {
    nome: "registrar_analise",
    descricao: "Registra a leitura da conversa.",
    parametros: { type: "object", additionalProperties: false, required: ["etapa", "confianca", "interesse", "resumo", "proximo_passo"], properties: {
      etapa: { type: "string", description: "Nome exato de uma das colunas do funil" },
      confianca: { type: "string", enum: ["alta", "media", "baixa"] },
      motivo: { type: "string", description: "Evidência curta da conversa (máx. 12 palavras)" },
      interesse: { type: "string", enum: ["quente", "morno", "frio"] },
      sentimento: { type: "string", enum: ["positivo", "neutro", "negativo"] },
      ofendeu: { type: "boolean", description: "true SÓ se o Lead xingou, insultou ou foi agressivo/grosseiro com a escola, a IA ou o atendente. NÃO é ofensa: recusar, reclamar de preço, dizer que não tem interesse, pedir pra parar, palavrão como desabafo/empolgação/brincadeira ou falando de outra pessoa." },
      ofensa_trecho: { type: "string", description: "Se ofendeu: a frase do Lead, copiada (máx. 20 palavras)" },
      objecoes: { type: "array", items: { type: "object", properties: { categoria: { type: "string" }, texto: { type: "string" } } } },
      resumo: { type: "string" },
      proximo_passo: { type: "string" },
    } },
  };
  async function analisar(chat) {
    if (!(chat.mensagens || []).some((m) => m.role === "them")) return { pulado: "o lead ainda não respondeu" };
    const ets = etapasIA();
    const linhas = (chat.mensagens || []).slice(-60).map((m) => (m.role === "them" ? "Lead: " : m.porIA ? "IA: " : "Equipe: ") + String(m.transcricao || m.content || "").slice(0, 700)).join("\n");
    const sistema = `Você lê conversas de vendas de uma escola pelo WhatsApp e diz em que coluna do funil o lead está.\nColunas (use o nome exato):\n${ets.map((e) => `- "${e.nome}" (${e.tipo}): ${e.criterio_ia || ""}`).join("\n")}\nNa dúvida entre duas, fique na anterior. Ganho e perdido só com evidência clara.`;
    const r = await extrair({ modelo: cfg().modeloLeitura || MODELO_PADRAO_LEITURA, chaves: chaves(), sistema, texto: linhas, ferramenta: FERRAMENTA_ANALISE });
    registrarUso(r.custoUSD, "leitura", r.modelo);
    if (!r.dados) return { erro: "a IA não conseguiu ler a conversa" };
    const e = chat.eng, d = r.dados;
    e.analise = { ...d, objecoes: Array.isArray(d.objecoes) ? d.objecoes.slice(0, 8) : [] };
    e.analisadaEm = Date.now();
    if (["quente", "morno", "frio"].includes(d.interesse)) e.temperatura = d.interesse;
    // v3.9: a IA viu ofensa (mesmo sem palavrão) -> lista negra
    if (d.ofendeu === true && listaNegra()) {
      const ult = ultimaDoLead(chat);
      const trecho = String(d.ofensa_trecho || d.motivo || "").slice(0, 160);
      if (listaNegra().adicionar(chat.numero, { origem: "ia", trecho, nome: chat.nome, chatId: chat.id, ts: ult ? ult.m.ts : Date.now() }))
        listaNegra().anotar(chat, "Foi pra lista negra (a IA viu ofensa): “" + trecho + "”. Não recebe mais disparo.");
    }
    let movido = null;
    const nova = etapaPorNome(d.etapa);
    if (nova && iaPodeMover(chat, nova, d.confianca) && moverEtapa(chat, nova.id, d.motivo || "leitura da conversa", "ia")) movido = nova.nome;
    salvar();
    return { movido, analise: e.analise };
  }

  // v3.9: a IA confere se o palavrão foi CONTRA a escola/atendente (e não desabafo, brincadeira ou sobre outra pessoa).
  // Devolve { ofendeu, motivo } ou null quando não dá pra perguntar (sem chave, erro) — quem chamou decide.
  const FERRAMENTA_OFENSA = {
    nome: "registrar_ofensa",
    descricao: "Diz se o cliente ofendeu a escola ou quem atende.",
    parametros: { type: "object", additionalProperties: false, required: ["ofendeu"], properties: {
      ofendeu: { type: "boolean", description: "true se o Cliente xingou, insultou ou foi agressivo/grosseiro com a escola, a empresa, o atendente, o vendedor ou a IA" },
      motivo: { type: "string", description: "Por quê, em até 12 palavras" },
    } },
  };
  async function julgarOfensa(chat, trecho, idx) {
    const teste = process.env.LISTA_NEGRA_JUIZ_TESTE; // só nos testes locais (sem chave de IA): "ofendeu" | "nao" | "falha"
    if (teste) return teste === "ofendeu" ? { ofendeu: true, motivo: "teste" } : teste === "nao" ? { ofendeu: false, motivo: "teste" } : null;
    const ks = chaves();
    if (!ks.claude && !ks.openai && !ks.gemini && !ks.openrouter) return null;
    try {
      const ms = chat.mensagens || [], ate = idx != null && idx >= 0 ? idx + 1 : ms.length;
      const linhas = ms.slice(Math.max(0, ate - 14), ate + 2).map((m) => (m.role === "them" ? "Cliente: " : "Escola: ") + String(m.transcricao || m.content || "").slice(0, 400)).join("\n");
      const sistema = "Você confere conversas de WhatsApp entre uma escola de cursos e um cliente. A mensagem marcada tem palavrão. Diga se o CLIENTE xingou, insultou ou foi agressivo/grosseiro com a escola, a empresa, o atendente, o vendedor ou a IA.\n" +
        "NÃO é ofensa: palavrão como desabafo, empolgação ou brincadeira (\"porra que top\", \"não sou porra nenhuma\", \"se fodeu kkk\"), falar mal de outra pessoa ou de outra empresa, contar uma história, reclamar de preço, recusar, ou pedir pra parar de mandar mensagem sem xingar.";
      const r = await extrair({ modelo: cfg().modeloLeitura || MODELO_PADRAO_LEITURA, chaves: ks, sistema, texto: linhas + "\n\nMensagem marcada (do Cliente): " + String(trecho || "").slice(0, 300), ferramenta: FERRAMENTA_OFENSA });
      registrarUso(r.custoUSD, "leitura", r.modelo);
      if (!r.dados || typeof r.dados.ofendeu !== "boolean") return null;
      return { ofendeu: r.dados.ofendeu, motivo: String(r.dados.motivo || "").slice(0, 120) };
    } catch (e) { console.error("[lista-negra] juiz:", e.message); return null; }
  }

  /* ---------------- passagem pro vendedor ---------------- */
  function atribuir(chat, v, origem) {
    const e = chat.eng, agora = Date.now();
    const anterior = chat.vendedorId;
    const nomeV = v.remoto ? v.nome + " · " + v.unidade : v.nome;
    chat.vendedorId = v.id; chat.vendedorNome = nomeV; chat.atribuidoEm = agora; chat.encerrado = false;
    chat.respondeu = true; chat.naoLidas = Math.max(1, chat.naoLidas || 0); chat.atualizadoEm = agora;
    v.oficialLeadsRecebidos = (v.oficialLeadsRecebidos || 0) + 1;
    e.estado = "com_vendedor"; e.vendedorId = v.id; e.passadoEm = e.passadoEm || agora;
    if (!Array.isArray(e.tentativas)) e.tentativas = [];
    const expira = prazoDoVendedor(agora);
    e.tentativas.push({ vendedorId: v.id, nome: nomeV, em: agora, expiraEm: expira, origem, ficaComEle: !expira, unidade: v.remoto ? v.unidade : undefined });
    e.prazoEm = expira; e.primeiraRespostaVendedorEm = null;
    registrarAtividade(chat, { tipo: "distribuido", autor: origem === "ia" ? "ia" : "sistema", descricao: (origem === "redistribuido" ? "Prazo estourado: passado para " : origem === "fila" ? "Saiu da fila e foi para " : "Passado para ") + nomeV + (expira ? "" : " (fora do horário do prazo: fica com ele)"), dados: { vendedor_id: v.id, anterior_id: anterior || null, resumo: e.nota ? e.nota.resumo : "" } });
    if (!Array.isArray(chat.notas)) chat.notas = [];
    chat.notas.push({ tipo: "ia_handoff", texto: (origem === "redistribuido" ? "Prazo estourado: passado para " : origem === "fila" ? "Saiu da fila e foi para " : "IA passou para ") + nomeV, ts: agora, por: cfg().nomeIA || "IA" });
    // v3.5: vendedor da outra unidade → a conversa vai pro CRM de lá (o card do Pipeline nasce lá também)
    const p = ponte();
    if (p && anterior && p.ehRemoto(anterior) && anterior !== v.id) p.retirar(chat, anterior, nomeV);
    if (v.remoto && p) {
      gerarSugestao(chat).catch(() => {}).then(() => p.enviarLead(chat, v, origem)).catch((err) => ponteFalhou(chat, v, err));
      return;
    }
    leadNoPipeline(chat, v, anterior);
    gerarSugestao(chat).catch((err) => console.error("[eng] sugestão:", err && err.message));
  }
  // não deu pra entregar na outra unidade: passa pra alguém daqui (nunca deixa o lead parado)
  function ponteFalhou(chat, v, err) {
    console.error("[ponte] não entreguei", chat.numero, "pra", v.nome, "—", err && err.message);
    const e = chat.eng;
    if (!e || chat.vendedorId !== v.id || e.primeiraRespostaVendedorEm) return;
    const t = (e.tentativas || [])[e.tentativas.length - 1];
    if (t) t.falhouPonte = true;
    const excl = elegiveis().filter((x) => x.remoto).map((x) => x.id);
    const v2 = escolherVendedor(excl);
    if (v2) { atribuir(chat, v2, "ponte_falhou"); avisarVendedor(chat); }
    else { e.estado = "fila"; e.filaMotivo = "ninguém livre"; e.filaEm = Date.now(); chat.vendedorId = null; chat.vendedorNome = ""; }
    avisarGerentes(chat, "Não consegui entregar o lead pra " + v.nome + " (" + v.unidade + "): " + ((err && err.message) || "sem resposta") + (v2 ? ". Foi pra " + v2.nome : ""));
    salvar();
  }
  function etapaEntrada() {
    const ets = etapasCRM() || [];
    const ruim = /base|reserva|perdid|matricul|ganh|vendid|aluno/i;
    return (ets.find((e) => e.k === "novo") || ets.find((e) => !ruim.test((e.k || "") + " " + (e.lb || ""))) || ets[0] || {}).k || "novo";
  }
  // o vendedor também ganha o card no Pipeline dele (com a nota da IA)
  function leadNoPipeline(chat, v, anterior) {
    try {
      garantirCRM();
      const k = chaveFone(chat.numero);
      let lead = (db.oficial.crmLeads || []).find((l) => chaveFone(l.telefone) === k);
      const nota = chat.eng.nota;
      const texto = nota ? `🤖 Nota da IA (interesse ${nota.interesse}): ${nota.resumo}${nota.proximoPasso ? " · Próximo passo: " + nota.proximoPasso : ""}` : "Lead passado pela IA";
      if (!lead) {
        lead = { id: "lead_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nome: chat.nome && chat.nome !== chat.numero ? chat.nome : chat.numero, telefone: normalizaTelefone(chat.numero), email: "", curso: "", etapa: etapaEntrada(), vendedorId: v.id, valor: 0, origem: "Engenharia de Vendas (IA)", tags: ["IA"], notas: [], historico: [{ tipo: "criado", texto: "Lead qualificado pela IA", ts: Date.now() }], criadoEm: Date.now(), atualizadoEm: Date.now() };
        db.oficial.crmLeads.unshift(lead);
      } else {
        if (!Array.isArray(lead.historico)) lead.historico = [];
        if (lead.vendedorId !== v.id) lead.historico.push({ tipo: "atribuido", texto: "Passado pela IA para " + v.nome, ts: Date.now(), dados: { de: lead.vendedorId || anterior || null, para: v.id, auto: true } });
        lead.vendedorId = v.id;
        if (lead.etapa === "perdido") lead.etapa = etapaEntrada();
        lead.tags = Array.from(new Set([...(lead.tags || []), "IA"]));
        lead.atualizadoEm = Date.now();
      }
      if (!Array.isArray(lead.notas)) lead.notas = [];
      if (!chat.eng.notaNoLead) { lead.notas.push({ texto, ts: Date.now(), por: cfg().nomeIA || "IA" }); chat.eng.notaNoLead = true; }
      chat.eng.leadId = lead.id;
    } catch (e) { console.error("[eng] lead no pipeline:", e.message); }
  }

  /* ---------------- avisos (CRM + WhatsApp pessoal) ---------------- */
  function novoAviso(userId, tipo, chat, texto, extra) {
    const c = cfg();
    c.avisos.unshift({ id: "av_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), userId, tipo, chatId: chat.id, nome: chat.nome && chat.nome !== chat.numero ? chat.nome : chat.numero, texto, em: Date.now(), lido: false, ...(extra || {}) });
    if (c.avisos.length > 600) c.avisos.length = 600;
  }
  const limparParam = (s, n) => String(s || "").replace(/[\r\n\t]+/g, " ").replace(/\s{4,}/g, "   ").trim().slice(0, n) || "-";
  async function avisarPorWhats(u, chat, resumo) {
    const c = cfg();
    if (!c.aviso || !c.aviso.template || !u || !u.telefoneAviso) return false;
    const n = acharNumero(c.aviso.numeroId) || acharNumero(chat.numeroOficialId);
    if (!n) return false;
    try {
      const nome = chat.nome && chat.nome !== chat.numero ? chat.nome : chat.numero;
      await enviarTemplate(n, normalizaTelefone(u.telefoneAviso), c.aviso.template, c.aviso.idioma || "pt_BR", [limparParam(nome, 60), limparParam(resumo, 220), limparParam(linkCRM(chat.id), 300)], null);
      return true;
    } catch (e) { console.error("[eng] aviso WhatsApp falhou p/", u.nome, e.message); chat.eng.avisoErro = e.message; return false; }
  }
  function avisarVendedor(chat) {
    const e = chat.eng, u = (db.users || []).find((x) => x.id === chat.vendedorId);
    if (!u) return;
    const resumo = e.nota ? e.nota.resumo : "Lead interessado";
    novoAviso(u.id, "lead", chat, resumo, { prazoEm: e.prazoEm, interesse: e.nota && e.nota.interesse });
    avisarPorWhats(u, chat, resumo).then((ok) => { if (ok) { e.avisoWhatsEm = Date.now(); salvar(); } });
    salvar();
  }
  const _ultimoAlerta = new Map();
  function avisarGerentes(chat, texto) {
    // erro da IA repetido (ex.: sem crédito) avisa no máximo 1 vez a cada 10 min
    if (/^A IA/.test(texto)) {
      const k = texto.slice(0, 80), ult = _ultimoAlerta.get(k) || 0;
      if (Date.now() - ult < 600000) return;
      _ultimoAlerta.set(k, Date.now());
    }
    // v3.5.11: gerente que também vende (está no rodízio) só recebe o que é dele, a não ser que marque "recebe os alertas da equipe"
    const recebeAlertas = (u) => (u.alertasEquipe !== undefined ? u.alertasEquipe !== false : !u.oficialAtivo);
    for (const g of (db.users || []).filter((u) => u.role === "gerente" && u.ativo && recebeAlertas(u))) {
      novoAviso(g.id, "alerta", chat, texto);
      if (g.telefoneAviso && cfg().aviso.avisarGerente !== false) avisarPorWhats(g, chat, texto).catch(() => {});
    }
    salvar();
  }

  /* ---------------- vendedor respondeu ---------------- */
  function aoVendedorEnviar(chat, user) {
    const e = chat && chat.eng;
    if (!e) return;
    if (chat.ponte && chat.ponte.ativo) { const p = ponte(); if (p) p.noEnvioVendedor(chat, user); }
    if (ESTADOS_IA.has(e.estado) && user) {
      // uma pessoa escreveu numa conversa da IA: ela assume e a IA para
      const agora = Date.now();
      if (!chat.vendedorId) { chat.vendedorId = user.id; chat.vendedorNome = user.nome; chat.atribuidoEm = agora; }
      e.estado = "com_vendedor"; e.vendedorId = chat.vendedorId; e.assumidaPor = user.id;
      e.passadoEm = e.passadoEm || agora; e.primeiraRespostaVendedorEm = agora; e.prazoEm = null;
      if (!Array.isArray(e.tentativas)) e.tentativas = [];
      e.tentativas.push({ vendedorId: chat.vendedorId, nome: chat.vendedorNome, em: agora, atendeuEm: agora, origem: "assumida" });
      if (!Array.isArray(chat.notas)) chat.notas = [];
      chat.notas.push({ tipo: "ia_handoff", texto: "Conversa assumida por " + user.nome + " (a IA parou)", ts: agora, por: user.nome });
      registrarAtividade(chat, { tipo: "assumida", autor: "humano", usuario: user, descricao: user.nome + " assumiu a conversa (a IA parou)" });
      return;
    }
    if (e.estado !== "com_vendedor" || e.primeiraRespostaVendedorEm) return;
    if (user && user.role !== "gerente" && user.id !== chat.vendedorId) return;
    e.primeiraRespostaVendedorEm = Date.now();
    e.primeiraRespostaPor = user ? user.id : null;
    const t = (e.tentativas || [])[e.tentativas.length - 1];
    if (t) t.atendeuEm = e.primeiraRespostaVendedorEm;
    e.prazoEm = null;
    for (const a of cfg().avisos) if (a.chatId === chat.id && a.tipo === "lead" && !a.lido) a.lido = true;
  }

  /* ---------------- v3.6: follow-up automático ---------------- */
  // quem parou de responder no meio da conversa com a IA: 1ª tentativa depois de X horas, 2ª perto de fechar as 24h
  const followupAndando = new Set();
  function precisaFollowup(chat, agora) {
    const f = cfg().followup || {};
    const e = chat.eng;
    if (!e || e.ponte || e.estado !== "qualificando" || chat.encerrado || !iaDoChat(chat)) return 0;
    const ms = chat.mensagens || [];
    const ult = ms[ms.length - 1];
    if (!ult || ult.role !== "me" || ult.template) return 0; // a última é nossa: o lead sumiu
    const lead = ultimaDoLead(chat);
    if (!lead || (e.disparadoEm && lead.m.ts < e.disparadoEm)) return 0; // nunca respondeu esse disparo: é caso de re-disparo
    const desdeLead = agora - (lead.m.ts || 0);
    if (desdeLead > 23 * 3600000 + 45 * 60000) return 0; // fora das 24h: só modelo aprovado
    const feitos = (e.followups || []).filter((x) => x.em > lead.m.ts).length;
    const teste = Number(process.env.FOLLOWUP_TESTE_MIN) || 0; // só no CRM de teste: os tempos viram minutos
    if (feitos === 0 && agora - (ult.ts || 0) >= (teste ? teste * 60000 : Math.max(1, Number(f.horas) || 3) * 3600000)) return 1;
    if (feitos === 1 && f.segunda !== false && desdeLead >= (teste ? 2 * teste * 60000 : 20 * 3600000)) return 2;
    return 0;
  }
  async function fazerFollowup(chat, n) {
    const e = chat.eng, ag = agenteDe(chat);
    if (!ag || !ag.ativo || emSilencio(ag) || processando.has(chat.id)) return;
    processando.add(chat.id);
    if (!Array.isArray(e.followups)) e.followups = [];
    try {
      const numeroCfg = acharNumero(chat.numeroOficialId);
      if (!numeroCfg) throw new Error("número da conversa não existe mais");
      const lead = ultimaDoLead(chat);
      const horas = Math.max(1, Math.round((Date.now() - ((lead && lead.m.ts) || Date.now())) / 3600000));
      const pedido = await montarPedido(chat, ag, (lead && (lead.m.transcricao || lead.m.content)) || "");
      const nota = `[nota do sistema — não é mensagem do contato] O contato não responde há cerca de ${horas} hora(s).${n === 2 ? " Esta é a última tentativa de retomar." : ""} Se fizer sentido, escreva UMA mensagem curta e natural retomando de onde a conversa parou: sem repetir a última pergunta igualzinha, sem pressão e sem falar de preço. Se a conversa já tinha terminado (o contato recusou, se despediu, disse que não tem interesse ou pediu pra parar), não escreva nada.`;
      const r = await conversar({
        modelo: ag.modelo, chaves: chaves(), maxRodadas: 2,
        sistemaFixo: pedido.sistemaFixo, sistemaContexto: pedido.sistemaContexto,
        mensagens: [...historicoIA(chat), { papel: "lead", texto: nota }], ferramentas: pedido.ferramentas,
        executar: async () => "Agora não use ferramentas: só escreva a mensagem de retomada (ou nada).",
      });
      e.custoUSD = +((e.custoUSD || 0) + r.custoUSD).toFixed(6);
      registrarUso(r.custoUSD, "resposta", r.modelo);
      const pn = primeiroNome((e.contato && e.contato.nome) || (chat.nome !== chat.numero ? chat.nome : ""));
      const texto = r.texto && !r.recusa ? limparResposta(r.texto, { primeiroNome: pn, contato: contatoDe(chat) }) : "";
      // o lead respondeu enquanto a IA pensava? então não é mais follow-up
      const ult = (chat.mensagens || [])[chat.mensagens.length - 1];
      if (!texto || !ult || ult.role !== "me") { e.followups.push({ em: Date.now(), n, pulou: true }); salvar(); return; }
      const partes = dividirResposta(texto, { quebrar: !(ag.config && ag.config.quebrar_mensagens === false) });
      for (let k = 0; k < partes.length; k++) {
        await sleep(atrasoDigitacao(partes[k], k));
        const agoraUlt = (chat.mensagens || [])[chat.mensagens.length - 1];
        if (agoraUlt && agoraUlt.role === "them") break;
        await enviarComoIA(chat, numeroCfg, partes[k]);
      }
      e.followups.push({ em: Date.now(), n, texto: texto.slice(0, 200) });
      registrarAtividade(chat, { tipo: "followup", autor: "ia", descricao: `A IA retomou a conversa (follow-up ${n})` });
      salvar();
    } catch (err) {
      e.followups.push({ em: Date.now(), n, erro: String((err && err.message) || err).slice(0, 120) }); // não fica tentando em loop
      console.error("[eng] follow-up falhou", chat.numero, err && err.message);
      salvar();
    } finally { processando.delete(chat.id); }
  }
  function rodarFollowups(agora) {
    const f = cfg().followup || {};
    if (!f.ativo || !dentroHorario(agora) || followupAndando.size >= 2) return;
    for (const chat of Object.values(db.waChats || {})) {
      if (followupAndando.size >= 2) break;
      if (!chat || followupAndando.has(chat.id)) continue;
      const n = precisaFollowup(chat, agora);
      if (!n) continue;
      followupAndando.add(chat.id);
      fazerFollowup(chat, n).finally(() => followupAndando.delete(chat.id));
    }
  }

  /* ---------------- v3.6: sugestão da 1ª mensagem pro vendedor ---------------- */
  async function gerarSugestao(chat) {
    const e = chat.eng;
    if (!e || cfg().sugestaoVendedor === false || e.sugestao) return;
    const pn = primeiroNome((e.contato && e.contato.nome) || (chat.nome !== chat.numero ? chat.nome : ""));
    const conversa = (chat.mensagens || []).filter((m) => !m.template && (m.ts || 0) >= (e.disparadoEm || 0) - 2000).slice(-10)
      .map((m) => (m.role === "them" ? "Contato: " : "Escola: ") + String(m.transcricao || m.content || "").replace(/\s+/g, " ").slice(0, 300)).join("\n");
    const r = await Promise.race([
      escrever({
        modelo: cfg().modeloLeitura, chaves: chaves(), maxTokens: 400,
        sistema: "Você ajuda um vendedor da Escola Instructiva no WhatsApp. Escreva a PRIMEIRA mensagem que o vendedor vai mandar agora pra esse contato, continuando a conversa no mesmo número. Regras: 2 a 4 linhas, natural, sem parecer robô; comece cumprimentando pelo primeiro nome se souber; o vendedor se apresenta como {vendedor}, da Escola Instructiva (escreva literalmente {vendedor}); retome o que o contato disse ou pediu; termine com UMA pergunta que leve a conversa pra frente. Não invente preço, desconto nem condição. Não diga que houve transferência. Responda só com a mensagem.",
        texto: `Primeiro nome do contato: ${pn || "(não sei)"}\nResumo da IA: ${(e.nota && e.nota.resumo) || "-"}\nRespostas: ${JSON.stringify((e.nota && e.nota.respostas) || e.qualificacao || {}).slice(0, 600)}\n\nConversa até aqui:\n${conversa}`,
      }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("demorou")), 12000)),
    ]);
    registrarUso(r.custoUSD, "leitura", r.modelo);
    const t = String(r.texto || "").trim().replace(/^["“]|["”]$/g, "");
    if (t) { e.sugestao = t.slice(0, 700); salvar(); }
  }

  /* ---------------- relógio: prazo, fila e conversas paradas ---------------- */
  function vigiar() {
    if (!db.waChats) return;
    const agora = Date.now(), c = cfg();
    let mudou = false;
    const fila = [];
    for (const chat of Object.values(db.waChats)) {
      const e = chat && chat.eng;
      if (!e || e.ponte) continue; // v3.5: conversa que veio pela ponte: quem cuida do prazo é a unidade da IA
      if (e.estado === "com_vendedor" && e.prazoEm && !e.primeiraRespostaVendedorEm && agora > e.prazoEm && !dentroHorario(agora)) {
        // o horário acabou (meio-dia / 18h) com o prazo correndo: o lead fica com o vendedor
        e.prazoEm = null; e.ficouComVendedorEm = agora;
        const t = e.tentativas[e.tentativas.length - 1];
        if (t) t.ficaComEle = true;
        mudou = true;
      } else if (e.estado === "com_vendedor" && e.prazoEm && !e.primeiraRespostaVendedorEm && agora > e.prazoEm) {
        const t = e.tentativas[e.tentativas.length - 1];
        if (t) t.estourou = true;
        const tentados = e.tentativas.map((x) => x.vendedorId);
        const v = e.tentativas.length < (Number(c.tentativas) || 1) ? escolherVendedor(tentados) : null;
        if (v) {
          const antigo = (db.users || []).find((u) => u.id === chat.vendedorId);
          for (const a of c.avisos) if (a.chatId === chat.id && a.tipo === "lead" && !a.lido) a.lido = true;
          if (antigo) novoAviso(antigo.id, "perdeu", chat, "O prazo de resposta passou e o lead foi para " + primeiroNome(v.nome));
          atribuir(chat, v, "redistribuido");
          avisarVendedor(chat);
        } else {
          e.prazoEm = null; e.alertaGerenteEm = agora;
          avisarGerentes(chat, "Lead quente sem atendimento: nenhum vendedor respondeu a tempo (" + e.tentativas.length + " tentativa" + (e.tentativas.length > 1 ? "s" : "") + ")");
        }
        mudou = true;
      } else if (e.estado === "fila" && iaDoChat(chat)) fila.push(chat);
      else if (e.estado === "qualificando" && iaDoChat(chat) && !processando.has(chat.id) && !agendadas.has(chat.id)) {
        // conversa parada: o lead falou e ninguém respondeu (ex.: o servidor reiniciou no meio)
        const ult = ultimaDoLead(chat);
        if (ult && !ehReacao(ult.m) && e.vazioDe !== marcaDe(ult.m) && agora - (ult.m.ts || 0) > 90000 && agora - (ult.m.ts || 0) < 20 * 3600000 && !(chat.mensagens || []).slice(ult.i + 1).some((m) => m.role === "me") && (!e.erro || agora - e.erro.em > 60000)) agendarResposta(chat, 0);
      }
    }
    if (fila.length) {
      fila.sort((a, b) => (a.eng.filaEm || 0) - (b.eng.filaEm || 0));
      for (const chat of fila) {
        const v = vendedorParaPassar(chat, []);
        if (!v) break;
        atribuir(chat, v, "fila");
        avisarVendedor(chat);
        mudou = true;
      }
    }
    if (mudou) salvar();
    try { rodarFollowups(agora); } catch (e) { console.error("[eng] follow-up:", e.message); }
  }
  setInterval(() => { try { vigiar(); } catch (e) { console.error("[eng] vigia:", e.message); } }, 30000).unref();

  /* ---------------- telas ---------------- */
  function cfgPublica() {
    const c = cfg();
    const mask = (s) => (s ? "••••" + String(s).slice(-4) : "");
    const env = { claude: !!process.env.ANTHROPIC_API_KEY, openai: !!process.env.OPENAI_API_KEY, gemini: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY), openrouter: !!process.env.OPENROUTER_API_KEY };
    return {
      ativa: ativa(), modeloConversa: c.modeloConversa, modeloLeitura: c.modeloLeitura,
      chaves: { claude: mask(c.chaves.claude), openai: mask(c.chaves.openai), gemini: mask(c.chaves.gemini), openrouter: mask(c.chaves.openrouter) }, chavesNoServidor: env,
      nomeIA: c.nomeIA, treinamento: c.treinamento, mensagemForaHorario: c.mensagemForaHorario,
      prazoMin: c.prazoMin, tentativas: c.tentativas, limiteAbertos: c.limiteAbertos, esperaSeg: c.esperaSeg,
      horario: c.horario, aviso: c.aviso, ritmoPorMin: c.ritmoPorMin, pularClientes: c.pularClientes, pularEmAtendimentoDias: c.pularEmAtendimentoDias,
      followup: c.followup, sugestaoVendedor: c.sugestaoVendedor !== false,
      modelos: listaModelos(), uso: c.uso, dentroHorario: dentroHorario(), unidadeNome: unidadeNome(),
      saiu: Object.keys(c.optout).length,
    };
  }
  app.get("/api/eng/config", auth, gerenteOnly, (req, res) => res.json(cfgPublica()));
  app.put("/api/eng/config", auth, gerenteOnly, (req, res) => {
    const b = req.body || {}, c = cfg();
    const num = (v, min, max, pad) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : pad; };
    if (b.ativa !== undefined) { const a = agentePadrao(); if (a) { a.ativo = !!b.ativa; a.atualizado_em = new Date().toISOString(); } }
    if (b.modeloConversa && infoModelo(b.modeloConversa)) c.modeloConversa = b.modeloConversa;
    if (b.modeloLeitura && infoModelo(b.modeloLeitura)) c.modeloLeitura = b.modeloLeitura;
    if (b.chaves && typeof b.chaves === "object") for (const k of ["claude", "openai", "gemini", "openrouter"]) if (typeof b.chaves[k] === "string" && !b.chaves[k].startsWith("••••")) c.chaves[k] = b.chaves[k].trim().slice(0, 300);
    if (typeof b.nomeIA === "string") c.nomeIA = b.nomeIA.trim().slice(0, 40) || "Ana";
    if (b.treinamento && typeof b.treinamento === "object") {
      const t = b.treinamento;
      for (const k of ["sobre", "jeito", "nunca", "extra"]) if (typeof t[k] === "string") c.treinamento[k] = t[k].slice(0, 6000);
      if (Array.isArray(t.perguntas)) c.treinamento.perguntas = t.perguntas.map((p) => String(p || "").trim().slice(0, 200)).filter(Boolean).slice(0, 12);
    }
    if (typeof b.mensagemForaHorario === "string") c.mensagemForaHorario = b.mensagemForaHorario.slice(0, 600);
    if (b.prazoMin !== undefined) c.prazoMin = num(b.prazoMin, 1, 240, 10);
    if (b.tentativas !== undefined) c.tentativas = num(b.tentativas, 1, 10, 3);
    if (b.limiteAbertos !== undefined) c.limiteAbertos = num(b.limiteAbertos, 1, 9999, 40);
    if (b.esperaSeg !== undefined) c.esperaSeg = num(b.esperaSeg, 0, 60, 8);
    if (b.ritmoPorMin !== undefined) c.ritmoPorMin = num(b.ritmoPorMin, 5, 600, 40);
    if (b.pularClientes !== undefined) c.pularClientes = !!b.pularClientes;
    if (b.followup && typeof b.followup === "object") {
      if (b.followup.ativo !== undefined) c.followup.ativo = !!b.followup.ativo;
      if (b.followup.horas !== undefined) c.followup.horas = num(b.followup.horas, 1, 12, 3);
      if (b.followup.segunda !== undefined) c.followup.segunda = !!b.followup.segunda;
    }
    if (b.sugestaoVendedor !== undefined) c.sugestaoVendedor = !!b.sugestaoVendedor;
    if (b.pularEmAtendimentoDias !== undefined) c.pularEmAtendimentoDias = num(b.pularEmAtendimentoDias, 0, 365, 30);
    if (b.horario && typeof b.horario === "object") for (const d of DIAS) if (b.horario[d]) {
      const x = b.horario[d], hh = (s, pad) => (/^\d{2}:\d{2}$/.test(String(s)) ? String(s) : pad);
      const al = (v, atual) => (v === "" ? "" : /^\d{2}:\d{2}$/.test(String(v)) ? String(v) : atual || "");
      const ant = c.horario[d] || {};
      c.horario[d] = { on: !!x.on, inicio: hh(x.inicio, "08:00"), fim: hh(x.fim, "18:00"), almocoIni: al(x.almocoIni, ant.almocoIni), almocoFim: al(x.almocoFim, ant.almocoFim) };
    }
    if (b.aviso && typeof b.aviso === "object") {
      if (typeof b.aviso.template === "string") c.aviso.template = b.aviso.template.trim().slice(0, 120);
      if (typeof b.aviso.idioma === "string") c.aviso.idioma = b.aviso.idioma.trim().slice(0, 10) || "pt_BR";
      if (typeof b.aviso.numeroId === "string") c.aviso.numeroId = b.aviso.numeroId;
      if (b.aviso.avisarGerente !== undefined) c.aviso.avisarGerente = !!b.aviso.avisarGerente;
    }
    salvar();
    res.json(cfgPublica());
  });
  // telefone pessoal de cada vendedor (aviso no WhatsApp) + quem está recebendo
  /* ---------------- v3.5: painel de distribuição (ao vivo) ---------------- */
  // quem é o próximo da vez no rodízio (só olha, não gasta a vez)
  function proximoDaVez() {
    const todos = elegiveis();
    if (!todos.length) return null;
    const c = cfg();
    const chave = todos.map((v) => v.id + ":" + pesoDe(v)).sort().join("|");
    const cred = { ...((c.rodada && c.rodada.chave === chave && c.rodada.credito) || {}) };
    const livres = todos.filter((v) => abertosDe(v.id) < (Number(c.limiteAbertos) || 9999));
    if (!livres.length) return null;
    for (const v of livres) cred[v.id] = (cred[v.id] || 0) + pesoDe(v);
    let esc = null;
    for (const v of livres) if (!esc || (cred[v.id] || 0) > (cred[esc.id] || 0)) esc = v;
    return esc ? { id: esc.id, nome: esc.nome, unidade: esc.unidade || null } : null;
  }
  app.get("/api/eng/distribuicao", auth, gerenteOnly, (req, res) => {
    const p = ponte();
    if (p && !p.iaAqui()) return p.daUnidadeDaIA("/api/ponte/distribuicao").then((j) => res.json(p.traduzirDistribuicao(j))).catch((e) => res.status(502).json({ error: "Não consegui buscar em " + p.nomeOutra + ": " + e.message }));
    res.json(dadosDistribuicao());
  });
  function dadosDistribuicao() {
    const c = cfg();
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const hoje = d0.getTime();
    const vend = {};
    const V = (id, nome) => vend[id] || (vend[id] = { id, nome: nome || "", recebidos: 0, atendidos: 0, perdidos: 0, somaResp: 0, nResp: 0, aguardando: [], semPrazo: 0 });
    const feed = [];
    const r = { conversando: 0, fila: 0, aguardando: 0, passados: 0, atendidos: 0, redistribuidos: 0, foraHorario: 0, somaResp: 0, nResp: 0 };
    for (const chat of Object.values(db.waChats || {})) {
      const e = chat && chat.eng;
      if (!e || e.ponte) continue;
      const lead = chat.nome && chat.nome !== chat.numero ? chat.nome : chat.numero;
      if (e.estado === "qualificando") r.conversando++;
      for (const f of e.followups || []) if (f.em >= hoje && !f.pulou && !f.erro) r.followups = (r.followups || 0) + 1;
      if (e.estado === "fila") r.fila++;
      if (e.estado === "com_vendedor" && !e.primeiraRespostaVendedorEm && chat.vendedorId && !chat.encerrado && (e.prazoEm || (chat.atribuidoEm || e.passadoEm || 0) >= hoje)) {
        const s = V(chat.vendedorId, chat.vendedorNome);
        if (e.prazoEm) { r.aguardando++; s.aguardando.push({ chatId: chat.id, lead, prazoEm: e.prazoEm }); }
        else if ((chat.atribuidoEm || e.passadoEm || 0) >= hoje) s.semPrazo++;
      }
      for (const t of e.tentativas || []) {
        if (!t || !t.em || t.em < hoje || t.origem === "assumida" || !t.vendedorId) continue;
        const s = V(t.vendedorId, t.nome);
        s.recebidos++;
        if (t.origem === "redistribuido") r.redistribuidos++; else r.passados++;
        if (t.ficaComEle) r.foraHorario++;
        feed.push({ em: t.em, tipo: t.origem === "redistribuido" ? "redistribuido" : t.origem === "fila" ? "fila" : t.origem === "ponte_falhou" ? "ponte_falhou" : "passou", lead, chatId: chat.id, para: t.nome });
        if (t.atendeuEm) {
          const dt = Math.max(0, t.atendeuEm - t.em);
          s.atendidos++; s.somaResp += dt; s.nResp++; r.atendidos++; r.somaResp += dt; r.nResp++;
          feed.push({ em: t.atendeuEm, tipo: "atendeu", lead, chatId: chat.id, para: t.nome, min: Math.round(dt / 60000) });
        }
        if (t.estourou) s.perdidos++;
      }
    }
    const ids = new Set([...elegiveis().map((v) => v.id), ...Object.keys(vend)]);
    const abertos = {};
    for (const id of ids) abertos[id] = abertosDe(id);
    feed.sort((a, b) => b.em - a.em);
    const p = ponte();
    return {
      agora: Date.now(), dentroHorario: dentroHorario(), horario: textoHorario(), prazoMin: c.prazoMin, tentativas: c.tentativas, limiteAbertos: c.limiteAbertos,
      iaLigada: ativa(), proximo: proximoDaVez(),
      resumo: { followups: r.followups || 0, followupLigado: !!(c.followup && c.followup.ativo), conversando: r.conversando, fila: r.fila, aguardando: r.aguardando, passados: r.passados, atendidos: r.atendidos, redistribuidos: r.redistribuidos, foraHorario: r.foraHorario, mediaRespMin: r.nResp ? Math.round(r.somaResp / r.nResp / 60000) : null },
      vendedores: Object.values(vend).map(({ somaResp, ...s }) => ({ ...s, mediaRespMin: s.nResp ? Math.round(somaResp / s.nResp / 60000) : null })),
      abertos, feed: feed.slice(0, 40),
      ponte: p ? { ativa: p.ativa(), unidade: p.nomeOutra } : null,
    };
  }
  app.get("/api/eng/vendedores", auth, gerenteOnly, (req, res) => {
    const lista = (db.users || []).filter((u) => (u.role === "vendedor" || u.role === "gerente") && u.ativo).map((u) => ({ id: u.id, nome: u.nome, role: u.role, foto: u.foto || "", recebendo: !!u.oficialAtivo, peso: pesoDe(u), telefoneAviso: u.telefoneAviso || "", abertos: abertosDe(u.id) }));
    res.json(lista);
  });
  app.put("/api/eng/vendedores/:id", auth, gerenteOnly, (req, res) => {
    const u = (db.users || []).find((x) => x.id === req.params.id);
    if (!u) return res.status(404).json({ error: "Pessoa não encontrada" });
    if (req.body && typeof req.body.telefoneAviso === "string") u.telefoneAviso = req.body.telefoneAviso.replace(/\D/g, "").slice(0, 15);
    salvar();
    res.json({ ok: true });
  });
  // avisos de cada pessoa (o CRM pergunta a cada 15 s)
  // v3.5.7: leads que estão esperando a PRIMEIRA resposta dessa pessoa (o sino do CRM e a bolinha de "aguardando")
  app.get("/api/eng/minha-fila", auth, (req, res) => {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const lista = [];
    for (const chat of Object.values(db.waChats || {})) {
      const e = chat && chat.eng;
      if (!e || chat.vendedorId !== req.user.id || chat.encerrado || e.estado !== "com_vendedor" || e.primeiraRespostaVendedorEm) continue;
      const desde = chat.atribuidoEm || e.passadoEm || 0;
      if (!e.prazoEm && desde < d0.getTime() - 86400000) continue; // sem prazo e antigo: não fica tocando o sino pra sempre
      lista.push({ chatId: chat.id, nome: chat.nome && chat.nome !== chat.numero ? chat.nome : chat.numero, prazoEm: e.prazoEm || null, desde, resumo: e.nota && e.nota.resumo ? String(e.nota.resumo).slice(0, 160) : "", ponte: !!(chat.ponte && chat.ponte.ativo) });
    }
    lista.sort((a, b) => (a.prazoEm || 9e15) - (b.prazoEm || 9e15) || a.desde - b.desde);
    res.json(lista.slice(0, 30));
  });
  app.get("/api/eng/meus-avisos", auth, (req, res) => {
    const lista = cfg().avisos.filter((a) => a.userId === req.user.id && !a.lido).slice(0, 20);
    res.json(lista);
  });
  app.post("/api/eng/avisos/:id/lido", auth, (req, res) => {
    const a = cfg().avisos.find((x) => x.id === req.params.id && x.userId === req.user.id);
    if (a) { a.lido = true; salvar(); }
    res.json({ ok: true });
  });
  // funil da IA (Pipeline só da IA)
  const COLUNAS = [
    { k: "aguardando", lb: "Disparado · sem resposta" },
    { k: "qualificando", lb: "Conversando com a IA" },
    { k: "fila", lb: "Interessado · na fila" },
    { k: "com_vendedor", lb: "Com o vendedor" },
    { k: "vendeu", lb: "Vendeu" },
    { k: "sem_interesse", lb: "Sem interesse" },
    { k: "saiu", lb: "Pediu pra sair" },
  ];
  function vendasPorFone(desde) {
    const m = new Map();
    try {
      const pessoas = new Map(((obterVendas().pessoas) || []).map((p) => [p.id, p]));
      for (const v of (obterVendas().lista || [])) {
        if (!v || !v.telefone) continue;
        const ts = v.criadoEm || (v.data ? Date.parse(v.data + "T12:00:00") : 0);
        if (desde && ts < desde) continue;
        const p = pessoas.get(v.pessoaId);
        const k = chaveFone(v.telefone);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push({ valor: Number(v.valor) || 0, ts, userId: p ? p.userId : null, vendedor: p ? p.nome : "" });
      }
    } catch (_) {}
    return m;
  }
  function vendaDoChat(chat, vendas) {
    const e = chat.eng;
    if (!e || !e.passadoEm) return null;
    const vs = (vendas.get(chaveFone(chat.numero)) || []).filter((v) => v.ts >= e.passadoEm - 3600000);
    return vs.length ? vs.reduce((a, v) => ({ valor: a.valor + v.valor, ts: Math.min(a.ts, v.ts), userId: a.userId || v.userId }), { valor: 0, ts: Infinity, userId: null }) : null;
  }
  /* ---------------- métricas (Fase 3 · v3.3 com séries, horários e objeções) ---------------- */
  const usdBrl = () => Number(process.env.USD_BRL) || 5.5;
  const horaBR = (ts) => new Date(ts - 3 * 3600000).getUTCHours(); // Brasília (sem horário de verão)
  const diaBR = (ts) => new Date(ts - 3 * 3600000).toISOString().slice(0, 10);
  function calcularMetricas(dias, camp) {
    const desde = Date.now() - dias * 86400000;
    const campanhas = (db.oficial.campanhas || []).filter((x) => x.destinoLeads === "ia" && (camp ? x.id === camp : (x.criadoEm || 0) >= desde));
    const funil = { disparados: 0, entregues: 0, responderam: 0, interessados: 0, passados: 0, atendidos: 0, leadRespondeu: 0, vendas: 0, faturamento: 0, semInteresse: 0, saiu: 0 };
    for (const c of campanhas) { funil.disparados += c.enviados || 0; funil.entregues += c.entregues || 0; }
    const vendas = vendasPorFone(desde - 30 * 86400000);
    const porVend = new Map();
    const pv = (id) => { if (!porVend.has(id)) porVend.set(id, { recebidos: 0, atendidos: 0, naoAtendeu: 0, tempos: [], leadResp: 0, leadSemResp: 0, vendas: 0, faturamento: 0, abertos: 0 }); return porVend.get(id); };
    const ia = { conversas: 0, qualificou: 0, passou: 0, custoUSD: 0, respostas: 0 };
    const motivos = {}, temperatura = { quente: 0, morno: 0, frio: 0 }, porHora = Array(24).fill(0), etapas = {}, objecoes = {};
    const porDia = {};
    const dd = (ts) => { const k = diaBR(ts); if (!porDia[k]) porDia[k] = { responderam: 0, interessados: 0, passados: 0, vendas: 0 }; return porDia[k]; };
    const porCamp = new Map();
    for (const chat of Object.values(db.waChats || {})) {
      const e = chat && chat.eng;
      if (!e) continue;
      if (camp ? e.campanhaId !== camp : (e.disparadoEm || e.respondeuEm || 0) < desde) continue;
      if (e.campanhaId) { const pc = porCamp.get(e.campanhaId) || { responderam: 0, interessados: 0, passados: 0, vendas: 0 }; porCamp.set(e.campanhaId, pc); if (e.respondeuEm) pc.responderam++; if (e.interessadoEm) pc.interessados++; if (e.passadoEm) pc.passados++; }
      if (e.respondeuEm) { funil.responderam++; ia.conversas++; porHora[horaBR(e.respondeuEm)]++; if (e.respondeuEm >= desde) dd(e.respondeuEm).responderam++; }
      ia.custoUSD += e.custoUSD || 0; ia.respostas += e.respostasIA || 0;
      if (Object.keys(e.qualificacao || {}).length) ia.qualificou++;
      if (e.interessadoEm) { funil.interessados++; if (e.interessadoEm >= desde) dd(e.interessadoEm).interessados++; }
      if (temperatura[e.temperatura] !== undefined) temperatura[e.temperatura]++;
      const etp = etapaDe(chat);
      if (etp && e.estado !== "aguardando") etapas[etp.id] = (etapas[etp.id] || 0) + 1;
      for (const o of ((e.analise && e.analise.objecoes) || [])) {
        const k = String((o && o.categoria) || "outra").toLowerCase().trim().slice(0, 40) || "outra";
        const x = objecoes[k] || (objecoes[k] = { n: 0, exemplos: [] });
        x.n++; if (x.exemplos.length < 3 && o.texto) x.exemplos.push(String(o.texto).slice(0, 140));
      }
      if (e.estado === "sem_interesse" || (etp && etp.tipo === "perdido" && e.estado !== "saiu")) { funil.semInteresse++; motivos[e.motivoPerda || "outro"] = (motivos[e.motivoPerda || "outro"] || 0) + 1; }
      if (e.estado === "saiu") funil.saiu++;
      for (const t of e.tentativas || []) {
        const s = pv(t.vendedorId);
        if (t.nome && !s.nome) s.nome = t.nome; // v3.5.7: vendedor da outra cidade (pela ponte) não está nos usuários daqui
        s.recebidos++;
        if (t.atendeuEm) { s.atendidos++; s.tempos.push((t.atendeuEm - t.em) / 60000); }
        else if (t.estourou) s.naoAtendeu++;
      }
      if (e.passadoEm) {
        funil.passados++; ia.passou++;
        if (e.passadoEm >= desde) dd(e.passadoEm).passados++;
        if (e.primeiraRespostaVendedorEm) funil.atendidos++;
        if (e.leadRespondeuVendedorEm) funil.leadRespondeu++;
        const dono = chat.vendedorId;
        const s = dono ? pv(dono) : null;
        if (s && e.primeiraRespostaVendedorEm) { if (e.leadRespondeuVendedorEm) s.leadResp++; else s.leadSemResp++; }
        const venda = vendaDoChat(chat, vendas);
        if (venda) {
          funil.vendas++; funil.faturamento += venda.valor; const sv = pv(venda.userId || dono); sv.vendas++; sv.faturamento += venda.valor;
          if (venda.ts >= desde && venda.ts !== Infinity) dd(venda.ts).vendas++;
          if (e.campanhaId && porCamp.get(e.campanhaId)) porCamp.get(e.campanhaId).vendas++;
        }
        else if (s && e.estado === "com_vendedor" && !chat.encerrado) s.abertos++;
      }
    }
    const usuarios = new Map((db.users || []).map((u) => [u.id, u]));
    const vendedores = Array.from(porVend.entries()).filter(([id]) => id).map(([id, s]) => {
      const u = usuarios.get(id) || {};
      const remoto = String(id).startsWith("ponte:");
      const tm = s.tempos.length ? s.tempos.reduce((a, b) => a + b, 0) / s.tempos.length : null;
      return { id, nome: u.nome || s.nome || "—", unidade: remoto ? (String(s.nome || "").split(" · ")[1] || "outra cidade") : null, foto: u.foto || "", recebidos: s.recebidos, atendidos: s.atendidos, naoAtendeu: s.naoAtendeu, tempoMedioMin: tm == null ? null : +tm.toFixed(1), leadRespondeu: s.leadResp, leadNaoRespondeu: s.leadSemResp, vendas: s.vendas, faturamento: +s.faturamento.toFixed(2), conversao: s.recebidos ? +(100 * s.vendas / s.recebidos).toFixed(1) : 0, abertos: s.abertos };
    }).sort((a, b) => b.vendas - a.vendas || b.faturamento - a.faturamento || b.recebidos - a.recebidos);
    ia.custoUSD = +ia.custoUSD.toFixed(5);
    // série diária completa (dias sem movimento aparecem zerados)
    const serie = [];
    if (!camp && dias <= 120) for (let i = dias - 1; i >= 0; i--) { const k = diaBR(Date.now() - i * 86400000); serie.push({ dia: k, ...(porDia[k] || { responderam: 0, interessados: 0, passados: 0, vendas: 0 }) }); }
    else for (const k of Object.keys(porDia).sort()) serie.push({ dia: k, ...porDia[k] });
    const k = usdBrl();
    return {
      dias, funil: { ...funil, faturamento: +funil.faturamento.toFixed(2) }, vendedores,
      ia: { ...ia, custoBRL: +(ia.custoUSD * k).toFixed(4), porLeadBRL: ia.conversas ? +(ia.custoUSD * k / ia.conversas).toFixed(4) : 0, porVendaBRL: funil.vendas ? +(ia.custoUSD * k / funil.vendas).toFixed(3) : 0, modelo: (infoModelo((agentePadrao() || {}).modelo) || {}).nome || (agentePadrao() || {}).modelo, modeloAnalises: (infoModelo(cfg().modeloLeitura) || {}).nome || cfg().modeloLeitura },
      motivos, temperatura, porHora, serie,
      etapas: etapasIA().map((x) => ({ id: x.id, nome: x.nome, tipo: x.tipo, total: etapas[x.id] || 0 })),
      objecoes: Object.entries(objecoes).map(([categoria, x]) => ({ categoria, total: x.n, exemplos: x.exemplos })).sort((a, b) => b.total - a.total).slice(0, 10),
      porCampanha: campanhas.slice(0, 30).map((c) => ({ id: c.id, nome: c.nome, criadoEm: c.criadoEm, enviados: c.enviados || 0, entregues: c.entregues || 0, ...(porCamp.get(c.id) || { responderam: 0, interessados: 0, passados: 0, vendas: 0 }) })),
      campanhas: (db.oficial.campanhas || []).filter((x) => x.destinoLeads === "ia").slice(0, 60).map((x) => ({ id: x.id, nome: x.nome, criadoEm: x.criadoEm })),
    };
  }
  app.get("/api/eng/metricas", auth, gerenteOnly, (req, res) => {
    const dias = Math.max(1, Math.min(365, Number(req.query.dias) || 30));
    // v3.5.8: a IA mora na outra unidade → mostra as métricas de lá (são as mesmas pras duas cidades)
    const p = ponte();
    if (p && !p.iaAqui()) return p.daUnidadeDaIA("/api/ponte/metricas?dias=" + dias + "&campanhaId=" + encodeURIComponent(String(req.query.campanhaId || ""))).then((j) => res.json(j)).catch((e) => res.status(502).json({ error: "Não consegui buscar em " + p.nomeOutra + ": " + e.message }));
    res.json(calcularMetricas(dias, String(req.query.campanhaId || "")));
  });

  /* ---------------- análise completa do comercial feita pela IA (v3.3) ---------------- */
  const FERRAMENTA_RELATORIO = {
    nome: "registrar_relatorio",
    descricao: "Entrega a análise do comercial, baseada só nos dados recebidos.",
    parametros: { type: "object", additionalProperties: false, required: ["nota", "titulo", "resumo", "destaques", "gargalos", "plano"], properties: {
      nota: { type: "number", description: "Nota de 0 a 10 para a saúde do comercial no período" },
      titulo: { type: "string", description: "Uma frase que resume o período (máx. 12 palavras)" },
      resumo: { type: "string", description: "3 a 5 frases, com os números mais importantes" },
      destaques: { type: "array", items: { type: "string" }, description: "O que está funcionando bem, com número" },
      gargalos: { type: "array", items: { type: "object", additionalProperties: false, required: ["titulo", "evidencia", "impacto", "acao"], properties: {
        titulo: { type: "string" }, evidencia: { type: "string", description: "O número ou fato que mostra o problema" },
        impacto: { type: "string", enum: ["alto", "medio", "baixo"] }, acao: { type: "string", description: "O que fazer, bem prático" } } } },
      objecoes: { type: "array", items: { type: "object", additionalProperties: false, required: ["objecao", "como_responder"], properties: {
        objecao: { type: "string" }, frequencia: { type: "string" }, como_responder: { type: "string", description: "Resposta sugerida, no tom de WhatsApp" } } } },
      vendedores: { type: "array", items: { type: "object", additionalProperties: false, required: ["nome", "destaque", "melhorar"], properties: {
        nome: { type: "string" }, destaque: { type: "string" }, melhorar: { type: "string" }, acao: { type: "string" } } } },
      ia: { type: "string", description: "Como a IA está se saindo no primeiro contato e o que ajustar no treinamento dela" },
      oportunidades: { type: "array", items: { type: "string" } },
      plano: { type: "array", items: { type: "object", additionalProperties: false, required: ["acao", "quem", "quando"], properties: {
        acao: { type: "string" }, quem: { type: "string" }, quando: { type: "string", description: "hoje, esta semana, este mês" } } } },
      alertas: { type: "array", items: { type: "string" } },
      previsao: { type: "string", description: "O que esperar nas próximas semanas se nada mudar, e se o plano for seguido" },
    } },
  };
  const mascarar = (t) => String(t || "").replace(/\+?\d[\d\s().-]{7,}\d/g, "[telefone]").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]");
  function trechoConversa(chat, n = 8) {
    return (chat.mensagens || []).filter((m) => (m.transcricao || m.content)).slice(-n).map((m) => (m.role === "them" ? "Lead: " : m.porIA ? "IA: " : "Vendedor: ") + mascarar(String(m.transcricao || m.content).replace(/\s+/g, " ").slice(0, 180))).join("\n");
  }
  function montarDadosRelatorio(dias, camp) {
    const m = calcularMetricas(dias, camp);
    const desde = Date.now() - dias * 86400000, antes = desde - dias * 86400000;
    // comercial (Pipeline principal) e vendas, com o período anterior pra comparar
    const ets = etapasCRM() || [];
    const leads = (db.oficial.crmLeads || []).filter((l) => !l.pipelineId || l.pipelineId === "principal");
    const porEtapa = {};
    for (const l of leads) porEtapa[l.etapa] = (porEtapa[l.etapa] || 0) + 1;
    const novos = leads.filter((l) => (l.criadoEm || 0) >= desde).length, novosAntes = leads.filter((l) => (l.criadoEm || 0) >= antes && (l.criadoEm || 0) < desde).length;
    const V = obterVendas() || {}, pessoas = new Map((V.pessoas || []).map((p) => [p.id, p]));
    const tsV = (v) => v.criadoEm || (v.data ? Date.parse(v.data + "T12:00:00") : 0);
    const vPer = (V.lista || []).filter((v) => tsV(v) >= desde), vAnt = (V.lista || []).filter((v) => tsV(v) >= antes && tsV(v) < desde);
    const soma = (l) => +l.reduce((a, v) => a + (Number(v.valor) || 0), 0).toFixed(2);
    const agrupa = (l, chave) => { const o = {}; for (const v of l) { const k = chave(v) || "—"; const x = o[k] || (o[k] = { vendas: 0, valor: 0 }); x.vendas++; x.valor = +(x.valor + (Number(v.valor) || 0)).toFixed(2); } return Object.entries(o).map(([nome, x]) => ({ nome, ...x })).sort((a, b) => b.valor - a.valor).slice(0, 12); };
    // amostras de conversa (sem telefone), pra IA entender objeções e o jeito de atender
    const chats = Object.values(db.waChats || {}).filter((c) => c && c.eng && c.eng.respondeuEm && c.eng.respondeuEm >= desde && (!camp || c.eng.campanhaId === camp));
    const perdidos = chats.filter((c) => c.eng.estado === "sem_interesse" || c.eng.estado === "saiu" || (etapaDe(c) || {}).tipo === "perdido").slice(-10);
    const comVend = chats.filter((c) => c.eng.passadoEm && c.eng.estado === "com_vendedor").slice(-8);
    const ganhos = chats.filter((c) => (etapaDe(c) || {}).tipo === "ganho").slice(-4);
    const amostra = (l, tipo) => l.map((c) => ({ tipo, vendedor: ((db.users || []).find((u) => u.id === c.vendedorId) || {}).nome || null, etapa: (etapaDe(c) || {}).nome || null, motivo: c.eng.motivoPerda || null, conversa: trechoConversa(c) }));
    const lac = typeof (kb() || {}).lacunasAbertas === "function" ? kb().lacunasAbertas(12) : [];
    return {
      periodo: { dias, de: diaBR(desde), ate: diaBR(Date.now()), unidade: unidadeNome() },
      ia_funil: m.funil, ia: { conversas: m.ia.conversas, qualificou: m.ia.qualificou, passou: m.ia.passou, custo_reais: m.ia.custoBRL, custo_por_venda_reais: m.ia.porVendaBRL, modelo: m.ia.modelo },
      ia_colunas: m.etapas.map((e) => ({ coluna: e.nome, leads: e.total })), temperatura: m.temperatura, motivos_perda: m.motivos,
      objecoes_lidas_pela_ia: m.objecoes, respostas_por_hora: m.porHora, disparos: m.porCampanha,
      vendedores_leads_da_ia: m.vendedores.map(({ id, foto, ...v }) => v),
      comercial: { colunas: ets.map((e) => ({ coluna: e.lb, leads: porEtapa[e.k] || 0 })), leads_novos: novos, leads_novos_periodo_anterior: novosAntes },
      vendas: { quantidade: vPer.length, valor: soma(vPer), ticket_medio: vPer.length ? +(soma(vPer) / vPer.length).toFixed(2) : 0, periodo_anterior: { quantidade: vAnt.length, valor: soma(vAnt) },
        por_vendedor: agrupa(vPer, (v) => (pessoas.get(v.pessoaId) || {}).nome), por_curso: agrupa(vPer, (v) => v.curso) },
      duvidas_que_a_ia_nao_soube: lac,
      amostras: [...amostra(perdidos, "perdido"), ...amostra(comVend, "com vendedor, sem venda ainda"), ...amostra(ganhos, "ganho")],
    };
  }
  app.post("/api/eng/relatorio", auth, gerenteOnly, async (req, res) => {
    const b = req.body || {};
    const dias = Math.max(1, Math.min(365, Number(b.dias) || 30));
    const modelo = b.modelo && infoModelo(b.modelo) ? b.modelo : cfg().modeloLeitura || MODELO_PADRAO_LEITURA;
    try {
      const dados = montarDadosRelatorio(dias, String(b.campanhaId || ""));
      const sistema = `Você é um diretor comercial sênior e analista de dados. Analisa o comercial de uma escola de cursos técnicos (${unidadeNome()}: manutenção de celulares e eletrônicos), que vende pelo WhatsApp: disparos em massa, uma IA faz o primeiro contato e qualifica, e passa os interessados para os vendedores.
Regras:
- Use SÓ os dados recebidos. Toda afirmação importante vem com o número que a sustenta (ex.: "38% dos que responderam pediram preço").
- Seja específico e prático: nada de conselho genérico como "melhore o atendimento". Diga o quê, quem e como.
- Compare com o período anterior quando houver. Aponte o maior gargalo do funil (onde mais gente se perde).
- Vendedores: só comente quem tem pelo menos 3 leads. Seja justo, construtivo e direto.
- Objeções: use as amostras e as objeções lidas pela IA; sugira respostas curtas, no tom de WhatsApp.
- Se os dados forem poucos (ex.: a IA ainda não foi ligada), diga isso com clareza e foque no que dá pra concluir.
- Português do Brasil, simples, sem jargão. Valores em reais.`;
      const r = await extrair({ modelo, chaves: chaves(), sistema, texto: "Dados do período (JSON):\n" + JSON.stringify(dados), ferramenta: FERRAMENTA_RELATORIO, maxTokens: 7000, esforco: "medium" });
      registrarUso(r.custoUSD, "leitura", r.modelo);
      if (!r.dados) return res.status(502).json({ error: "A IA não conseguiu montar a análise. Tente de novo ou escolha outro cérebro." });
      const c = cfg();
      if (!Array.isArray(c.relatorios)) c.relatorios = [];
      const rel = { id: "rl_" + Date.now().toString(36), criadoEm: Date.now(), dias, campanhaId: b.campanhaId || "", modelo: r.modelo, modeloNome: (infoModelo(r.modelo) || {}).nome || r.modelo, custoBRL: +(r.custoUSD * usdBrl()).toFixed(3), por: req.user.nome, dados: r.dados };
      c.relatorios.unshift(rel);
      c.relatorios = c.relatorios.slice(0, 12);
      salvar();
      res.json(rel);
    } catch (e) {
      console.error("[eng] relatório:", e.message);
      res.status(e instanceof ErroIA ? 502 : 500).json({ error: e.message });
    }
  });
  app.get("/api/eng/relatorios", auth, gerenteOnly, (req, res) => res.json(cfg().relatorios || []));

  /* ---------------- Cérebro da IA (v3.3): qual IA conversa e qual analisa ---------------- */
  // estimativas: uma conversa ≈ 5 respostas (3 mil tokens de entrada, 70% em cache, 200 de saída); um relatório ≈ 20 mil de entrada e 7 mil de saída
  const custoMilConversas = (m) => 1000 * 5 * (3000 * (0.3 * m.entrada + 0.7 * (m.cacheLeitura || m.entrada)) + 200 * m.saida) / 1e6;
  const custoRelatorio = (m) => (20000 * m.entrada + 7000 * m.saida) / 1e6;
  function cerebroPublico() {
    const c = cfg(), ch = chaves(), k = usdBrl();
    const mask = (s) => (s ? "••••" + String(s).slice(-4) : "");
    const env = { claude: !!process.env.ANTHROPIC_API_KEY, openai: !!process.env.OPENAI_API_KEY, gemini: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY), openrouter: !!process.env.OPENROUTER_API_KEY };
    const ag = agentePadrao() || {};
    const mes = new Date().toISOString().slice(0, 7);
    const porModelo = Object.entries((c.uso && c.uso.porModelo) || {}).filter(([kk]) => kk.startsWith(mes + "|")).map(([kk, x]) => ({ id: kk.split("|")[1], nome: (infoModelo(kk.split("|")[1]) || {}).nome || kk.split("|")[1], reais: +(x.usd * k).toFixed(2), chamadas: x.chamadas })).sort((a, b) => b.reais - a.reais);
    const usados = new Set([ag.modelo, c.modeloLeitura, ...c.agentes.map((a) => a.modelo)]);
    return {
      conversa: ag.modelo, analises: c.modeloLeitura, usdBrl: k,
      agentes: c.agentes.map((a) => ({ id: a.id, nome: a.nome, modelo: a.modelo, padrao: !!a.padrao, ativo: !!a.ativo })),
      modelos: listaModelos().filter((m) => !m.antigo || usados.has(m.id)).map((m) => ({ id: m.id, nome: m.nome, provedor: m.provedor, resumo: m.resumo, nivel: m.nivel, entrada: m.entrada, saida: m.saida, temChave: !!ch[m.provedor], milConversasBRL: +(custoMilConversas(m) * k).toFixed(2), relatorioBRL: +(custoRelatorio(m) * k).toFixed(3) })),
      provedores: Object.entries(PROVEDORES).map(([id, p]) => ({ id, nome: p.nome, site: p.site, variavel: p.chave, servidor: env[id], colada: mask(c.chaves[id]), pronta: !!ch[id] })),
      gastoMes: { reais: +porModelo.reduce((a, x) => a + x.reais, 0).toFixed(2), porModelo },
    };
  }
  app.get(["/api/eng/cerebro", "/api/ia/cerebro"], auth, gerenteOnly, (req, res) => res.json(cerebroPublico()));
  app.put(["/api/eng/cerebro", "/api/ia/cerebro"], auth, gerenteOnly, (req, res) => {
    const b = req.body || {}, c = cfg();
    if (b.addExtra && typeof b.addExtra === "object") {
      const x = b.addExtra;
      if (!/^or:[\w.-]+\/[\w.:-]+$/.test(String(x.id || ""))) return res.status(400).json({ error: "Modelo inválido", erro: "Modelo inválido" });
      c.modelosExtras = [...c.modelosExtras.filter((m) => m.id !== x.id), { id: x.id, nome: String(x.nome || "").slice(0, 60), entrada: +x.entrada || 0, saida: +x.saida || 0, cacheLeitura: +x.cacheLeitura || 0 }].slice(-20);
      registrarExtras(c.modelosExtras);
    }
    if (b.removerExtra) {
      const usados = new Set([c.modeloLeitura, ...c.agentes.map((a) => a.modelo)]);
      if (usados.has(b.removerExtra)) return res.status(400).json({ error: "Esse modelo está em uso. Troque o cérebro antes de tirar da lista.", erro: "Esse modelo está em uso. Troque o cérebro antes de tirar da lista." });
      c.modelosExtras = c.modelosExtras.filter((m) => m.id !== b.removerExtra); registrarExtras(c.modelosExtras);
    }
    if (b.conversa !== undefined) {
      if (!infoModelo(b.conversa)) return res.status(400).json({ error: "Modelo desconhecido", erro: "Modelo desconhecido" });
      const alvo = b.aplicarTodos ? c.agentes : [agentePadrao()].filter(Boolean);
      for (const a of alvo) { a.modelo = b.conversa; a.atualizado_em = new Date().toISOString(); }
      c.modeloConversa = b.conversa;
    }
    if (b.analises !== undefined) { if (!infoModelo(b.analises)) return res.status(400).json({ error: "Modelo desconhecido", erro: "Modelo desconhecido" }); c.modeloLeitura = b.analises; }
    if (b.chaves && typeof b.chaves === "object") for (const kk of Object.keys(PROVEDORES)) if (typeof b.chaves[kk] === "string" && !b.chaves[kk].startsWith("••••")) c.chaves[kk] = b.chaves[kk].trim().slice(0, 300);
    salvar();
    res.json(cerebroPublico());
  });
  app.post(["/api/eng/cerebro/testar", "/api/ia/cerebro/testar"], auth, gerenteOnly, async (req, res) => {
    const modelo = String((req.body && req.body.modelo) || "");
    if (!infoModelo(modelo)) return res.status(400).json({ error: "Modelo desconhecido", erro: "Modelo desconhecido" });
    try { const r = await testarModelo({ modelo, chaves: chaves() }); registrarUso(r.custoUSD, "leitura", modelo); res.json(r); }
    catch (e) { res.json({ ok: false, erro: e.message }); }
  });
  app.get(["/api/eng/cerebro/catalogo", "/api/ia/cerebro/catalogo"], auth, gerenteOnly, async (req, res) => {
    try { res.json(await catalogoOpenRouter(String(req.query.q || ""))); }
    catch (e) { res.status(502).json({ error: e.message, erro: e.message }); }
  });

  // análises que antes usavam a OpenAI direto agora passam pela IA escolhida (modelo de leitura)
  async function textoIA(sistema, texto, maxTokens) {
    const r = await escrever({ modelo: cfg().modeloLeitura, sistema, texto, chaves: chaves(), maxTokens });
    registrarUso(r.custoUSD, "leitura", r.modelo);
    return r.texto;
  }

  return {
    ativa, aoReceber, aoVendedorEnviar, filtrarContatos, marcarDisparo, ritmoMs, estaFora, textoIA, ESTADOS_IA, cfg,
    // v3.2: usado pelas telas da Clara (server/clara/rotas.js)
    agentes, agentePorId, agentePadrao, novoAgente, normalizarConfig, agenteDe, etapasIA, etapaPorId, etapaDe, etapaEntradaIA,
    moverEtapa, registrarAtividade, contatoDe, simular, promptCompleto, analisar, atribuir, avisarVendedor, escolherVendedor, leadNoPipeline, novoAviso, elegiveis, abertosDe,
    calcularMetricas, dadosDistribuicao,
    marcarSaiu, julgarOfensa, chaveFone, vendasPorFone, vendaDoChat, dentroHorario, prazoDoVendedor, textoHorario, proximaAbertura, unidadeNome, chaves, kb, agendarResposta, iaDoChat,
  };
}
