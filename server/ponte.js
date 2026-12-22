// v3.5: PONTE entre as unidades (Toledo ⇄ Jesuítas). Cada unidade continua com o próprio CRM.
//
// A IA mora em Toledo e conversa pelo número da Clara. Na hora de passar o lead, o rodízio inclui também
// os vendedores LIGADOS de Jesuítas ("Quem recebe os leads" de lá), um por um, junto com os de Toledo.
// Quando cai pra alguém de Jesuítas, a conversa vai pro CRM de Jesuítas, na caixa dele, com a nota da IA,
// e ele responde de lá pelo MESMO número (o token de Jesuítas enxerga o número da Clara).
// Toledo continua dono do prazo: se ninguém responder no prazo, o lead vai pro próximo (de qualquer unidade)
// e sai da caixa de quem perdeu.
//
// Em Jesuítas o número da Clara fica cadastrado só como "número da ponte": ele só processa as conversas
// que a IA passou pra lá (as outras respostas do disparo continuam só em Toledo, sem duplicar).
//
// Interruptor por unidade: PONTE_ATIVA=1 (desligada = nada muda). Segredo igual nas duas: PONTE_CHAVE.
// Endereço da OUTRA unidade: PONTE_URL.
import crypto from "crypto";

export function instalarPonte(ctx) {
  const { app, db, salvar, auth, gerenteOnly, podeReceberLeads, pesoDe, acharNumero, acharChatTolerante, acharOuCriarChat } = ctx;
  const eng = () => ctx.eng();
  const UNIDADE = String(process.env.UNIDADE || "").toLowerCase();
  const CHAVE = String(process.env.PONTE_CHAVE || "");
  const URL_OUTRA = String(process.env.PONTE_URL || "").replace(/\/+$/, "");
  const ativa = () => process.env.PONTE_ATIVA === "1" && CHAVE.length >= 16 && /^https?:\/\//.test(URL_OUTRA);
  // v3.5.8: em qual unidade a IA mora (as telas da IA só aparecem lá; a outra mostra as métricas de lá)
  const UNIDADE_IA = String(process.env.PONTE_IA || "toledo").toLowerCase();
  const iaAqui = () => !ativa() || !UNIDADE || UNIDADE === UNIDADE_IA;
  const PREFIXO = "ponte:";
  const nomeOutra = UNIDADE === "toledo" ? "Jesuítas" : UNIDADE === "jesuitas" ? "Toledo" : "outra unidade";
  const st = { ultimaSync: 0, erro: "", remotos: [], recentes: {}, enviados: 0, falhas: 0, retirados: 0, atendeu: 0 };
  const log = (...a) => console.log("[ponte]", ...a);

  function chaveOk(req) {
    const k = String(req.headers["x-ponte-chave"] || "");
    if (!ativa() || !k || k.length !== CHAVE.length) return false;
    try { return crypto.timingSafeEqual(Buffer.from(k), Buffer.from(CHAVE)); } catch (_) { return false; }
  }
  const soPonte = (req, res, next) => (chaveOk(req) ? next() : res.status(403).json({ error: "ponte desligada ou chave errada" }));

  async function chamar(caminho, corpo, ms = 8000) {
    const r = await fetch(URL_OUTRA + caminho, {
      method: corpo ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "x-ponte-chave": CHAVE },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(ms),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    return j;
  }
  async function comTentativas(fn, vezes = 3, esperaMs = 3000) {
    let ult;
    for (let i = 0; i < vezes; i++) {
      try { return await fn(); } catch (e) { ult = e; if (i < vezes - 1) await new Promise((r) => setTimeout(r, esperaMs)); }
    }
    throw ult;
  }

  /* ================= lado que RECEBE os leads (Jesuítas) ================= */
  const abertosPonte = (uid) => Object.values(db.waChats || {}).filter((c) => c && c.ponte && c.ponte.ativo && c.vendedorId === uid && !c.encerrado && !(c.eng && c.eng.vendaEm)).length;
  function vendedoresLocais() {
    return (db.users || []).filter(podeReceberLeads).map((u) => ({
      id: u.id, nome: u.nome, foto: u.foto || "", gerente: u.role === "gerente",
      recebendo: !!u.oficialAtivo, peso: pesoDe(u), abertos: abertosPonte(u.id),
    }));
  }
  app.get("/api/ponte/vendedores", soPonte, (req, res) => res.json({ unidade: UNIDADE, vendedores: vendedoresLocais() }));
  // liga/desliga e peso de um vendedor daqui, pedido pelo painel da outra unidade
  app.post("/api/ponte/vendedor/:id", soPonte, (req, res) => {
    const u = (db.users || []).find((x) => x.id === req.params.id && podeReceberLeads(x));
    if (!u) return res.status(404).json({ error: "Pessoa não encontrada" });
    const b = req.body || {};
    if (b.recebendo !== undefined) u.oficialAtivo = !!b.recebendo;
    if (b.peso !== undefined) u.oficialPercentual = Math.max(1, Math.min(100, Number(b.peso) || 1));
    salvar();
    res.json({ ok: true, vendedores: vendedoresLocais() });
  });

  // o número da Clara cadastrado aqui só como ponte (não aparece pra disparo e só processa conversa passada pela IA)
  function numeroPonte(n) {
    if (!db.oficial.numeros) db.oficial.numeros = [];
    let num = db.oficial.numeros.find((x) => x.phoneNumberId === n.phoneNumberId);
    if (num && !num.ponte) return num; // é um número DESTA unidade: usa ele mesmo, sem virar ponte
    if (!num) {
      num = { id: "num_ponte_" + String(n.phoneNumberId).slice(-8), apelido: (n.apelido || "IA") + " · ponte " + nomeOutra, numero: n.numero || "",
        phoneNumberId: n.phoneNumberId, wabaId: n.wabaId || "", ativo: true, vendedorId: null, ponte: nomeOutra, criadoEm: Date.now() };
      db.oficial.numeros.push(num);
      log("número da ponte cadastrado:", num.apelido);
    }
    if (!num.ponte) num.ponte = nomeOutra;
    num.ativo = true;
    return num;
  }

  app.post("/api/ponte/receber", soPonte, (req, res) => {
    try {
      const b = req.body || {};
      const u = (db.users || []).find((x) => x.id === b.vendedorId && podeReceberLeads(x));
      if (!u) return res.status(404).json({ error: "Vendedor não existe aqui" });
      if (!b.numero || !b.numero.phoneNumberId || !b.telefone) return res.status(400).json({ error: "faltou número ou telefone" });
      // v3.5.6: número de teste (de um CRM de teste) nunca entra aqui
      if (process.env.PONTE_ACEITA_TESTE !== "1" && !/^\d{6,}$/.test(String(b.numero.phoneNumberId))) return res.status(400).json({ error: "número de teste recusado" });
      const num = numeroPonte(b.numero);
      const numeroProprio = !num.ponte; // a conversa está voltando pra unidade dona do número
      let chat = acharChatTolerante(num.id, b.telefone) || acharOuCriarChat(num.id, String(b.telefone), b.nome || b.telefone);
      if (b.nome && b.nome !== b.telefone) chat.nome = b.nome;
      // histórico: o que veio de Toledo (só texto; foto/áudio ficam guardados lá)
      const ultTs = (chat.mensagens || []).reduce((m, x) => Math.max(m, x.ts || 0), 0);
      const vistos = new Set((chat.mensagens || []).map((x) => x.wamid).filter(Boolean));
      for (const m of Array.isArray(b.mensagens) ? b.mensagens : []) {
        if (!m || !m.ts || m.ts <= ultTs || (m.wamid && vistos.has(m.wamid))) continue;
        chat.mensagens.push({ role: m.role === "me" ? "me" : "them", content: String(m.content || "").slice(0, 4000), ts: m.ts, wamid: m.wamid || undefined, template: m.template || undefined, ia: m.ia || undefined, daPonte: true });
      }
      if (chat.mensagens.length > 300) chat.mensagens = chat.mensagens.slice(-300);
      const agora = Date.now();
      // estava com outra pessoa daqui (o prazo dela passou): ela fica sabendo
      const antes = chat.ponte && chat.ponte.ativo && chat.vendedorId && chat.vendedorId !== u.id ? chat.vendedorId : null;
      if (antes) {
        try { for (const a of eng().cfg().avisos || []) if (a.chatId === chat.id && a.tipo === "lead" && !a.lido) a.lido = true; } catch (_) {}
        try { eng().novoAviso(antes, "perdeu", chat, "O prazo de resposta passou e o lead foi para " + u.nome); } catch (_) {}
      }
      chat.ponte = numeroProprio ? null : { ativo: true, de: nomeOutra, chave: String(b.chave || ""), em: agora };
      if (numeroProprio) delete chat.ponte;
      chat.vendedorId = u.id; chat.vendedorNome = u.nome; chat.atribuidoEm = agora;
      chat.respondeu = true; chat.origemDisparo = true; chat.encerrado = false; chat.iaPausada = true;
      chat.naoLidas = Math.max(1, chat.naoLidas || 0); chat.atualizadoEm = agora;
      if (b.campanha) chat.campanha = String(b.campanha).slice(0, 120);
      const tent = { vendedorId: u.id, nome: u.nome, em: agora, expiraEm: Number(b.prazoEm) || null, origem: b.por ? "transferencia" : "ponte" };
      if (numeroProprio && chat.eng) {
        // a conversa é desta unidade e está voltando: mantém o histórico da IA e só troca o dono
        const e = chat.eng;
        e.estado = "com_vendedor"; e.vendedorId = u.id; e.prazoEm = Number(b.prazoEm) || null; e.primeiraRespostaVendedorEm = null;
        if (!Array.isArray(e.tentativas)) e.tentativas = [];
        e.tentativas.push(tent);
      } else if (numeroProprio) {
        chat.eng = { estado: "com_vendedor", vendedorId: u.id, passadoEm: agora, prazoEm: Number(b.prazoEm) || null, nota: b.nota || null, tentativas: [tent], atividades: [] };
      } else {
        chat.eng = { estado: "com_vendedor", ponte: true, vendedorId: u.id, passadoEm: agora, prazoEm: Number(b.prazoEm) || null,
          nota: b.nota || null, qualificacao: b.qualificacao || {}, campos: b.campos || {}, temperatura: b.temperatura || null,
          tentativas: [tent], atividades: [], notaNoLead: false, sugestao: b.sugestao ? String(b.sugestao).slice(0, 700) : undefined };
      }
      if (!Array.isArray(chat.notas)) chat.notas = [];
      const quem = b.por ? b.por + " (" + nomeOutra + ") transferiu" : "A IA de " + nomeOutra + " passou";
      chat.notas.push({ tipo: b.por ? "transferencia" : "ia_handoff", texto: `${quem} essa conversa pra ${u.nome}` + (b.nota && b.nota.resumo ? " · " + String(b.nota.resumo).slice(0, 300) : ""), ts: agora, por: b.por || "IA" });
      const E = eng();
      try { E.registrarAtividade(chat, { tipo: "distribuido", autor: b.por ? "humano" : "ia", descricao: `${quem} pra ${u.nome}`, dados: { vendedor_id: u.id } }); } catch (_) {}
      try { E.leadNoPipeline(chat, u, null); } catch (e) { log("lead no pipeline:", e.message); }
      try { E.avisarVendedor(chat); } catch (e) { log("aviso:", e.message); }
      salvar();
      st.enviados++;
      log(`recebeu ${b.telefone} → ${u.nome}`);
      res.json({ ok: true, chatId: chat.id });
    } catch (e) {
      console.error("[ponte] receber:", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  // v3.5.6: tira o que um CRM de TESTE mandou por engano (número da ponte com phoneNumberId de teste):
  // a conversa sai da caixa (encerrada, sem dono), os avisos somem, o card do Pipeline criado por ela sai e o número falso é removido
  app.post("/api/ponte/limpar-testes", soPonte, (req, res) => {
    const falsos = (db.oficial.numeros || []).filter((n) => n.ponte && !/^\d{6,}$/.test(String(n.phoneNumberId || "")));
    const idsNum = new Set(falsos.map((n) => n.id));
    const out = { numeros: falsos.map((n) => n.apelido), conversas: 0, cards: 0, avisos: 0 };
    const leads = db.oficial.crmLeads || [];
    for (const ch of Object.values(db.waChats || {})) {
      if (!ch || !idsNum.has(ch.numeroOficialId)) continue;
      const leadId = ch.eng && ch.eng.leadId;
      if (leadId) {
        const i = leads.findIndex((l) => l && l.id === leadId && String(l.telefone || "").replace(/\D/g, "").slice(-8) === String(ch.numero || "").replace(/\D/g, "").slice(-8) && (l.origem || "") === "Engenharia de Vendas (IA)");
        if (i >= 0) { leads.splice(i, 1); out.cards++; }
      }
      try { const av = eng().cfg().avisos || []; for (let i = av.length - 1; i >= 0; i--) if (av[i].chatId === ch.id) { av.splice(i, 1); out.avisos++; } } catch (_) {}
      ch.encerrado = true; ch.vendedorId = null; ch.vendedorNome = ""; ch.naoLidas = 0;
      if (ch.ponte) { ch.ponte.ativo = false; ch.ponte.teste = true; }
      if (ch.eng) { ch.eng.estado = "transferido"; ch.eng.prazoEm = null; }
      out.conversas++;
    }
    db.oficial.numeros = (db.oficial.numeros || []).filter((n) => !idsNum.has(n.id));
    salvar();
    log("limpeza de teste:", JSON.stringify(out));
    res.json({ ok: true, ...out });
  });

  // o prazo passou (ou o gerente mudou): a conversa sai da caixa de quem estava com ela aqui
  app.post("/api/ponte/retirar", soPonte, (req, res) => {
    const b = req.body || {};
    const num = (db.oficial.numeros || []).find((x) => x.phoneNumberId === b.phoneNumberId);
    const chat = num && acharChatTolerante(num.id, String(b.telefone || ""));
    if (!chat || !chat.ponte) return res.json({ ok: true, nada: true });
    if (b.vendedorId && chat.vendedorId !== b.vendedorId) return res.json({ ok: true, outro: true });
    chat.ponte.ativo = false; chat.ponte.retiradoEm = Date.now();
    chat.encerrado = true;
    if (chat.eng) { chat.eng.estado = "transferido"; chat.eng.prazoEm = null; }
    if (!Array.isArray(chat.notas)) chat.notas = [];
    chat.notas.push({ tipo: "ia_handoff", texto: "O prazo de resposta passou e a conversa foi para " + (b.para || "outro vendedor"), ts: Date.now(), por: "Sistema" });
    try { for (const a of eng().cfg().avisos || []) if (a.chatId === chat.id && a.tipo === "lead" && !a.lido) a.lido = true; } catch (_) {}
    try { if (chat.vendedorId) eng().novoAviso(chat.vendedorId, "perdeu", chat, "O prazo de resposta passou e o lead foi para " + (b.para || "outro vendedor")); } catch (_) {}
    salvar();
    st.retirados++;
    res.json({ ok: true });
  });

  // o vendedor daqui respondeu uma conversa da ponte: avisa a unidade da IA (para o prazo)
  function noEnvioVendedor(chat, user) {
    if (!ativa() || !chat || !chat.ponte || !chat.ponte.ativo || chat.ponte.avisouAtendeu) return;
    chat.ponte.avisouAtendeu = Date.now();
    const corpo = { tipo: "atendeu", chave: chat.ponte.chave, telefone: chat.numero, vendedor: { id: user ? user.id : chat.vendedorId, nome: user ? user.nome : chat.vendedorNome } };
    comTentativas(() => chamar("/api/ponte/evento", corpo), 4, 5000).then(() => { st.atendeu++; }).catch((e) => {
      chat.ponte.avisouAtendeu = null; // tenta de novo na próxima mensagem
      log("não consegui avisar que atendeu:", e.message);
    });
  }
  // conversa da ponte na chegada de mensagem: "pular" (não é dessa unidade) | "guardar" (só guarda, sem IA nem rodízio) | null
  function filtroEntrada(numeroCfg, chat) {
    if (numeroCfg && numeroCfg.ponte) return chat && chat.ponte && chat.ponte.ativo ? "guardar" : "pular";
    if (chat && chat.ponte) return "guardar";
    return null;
  }

  /* ================= lado da IA (Toledo) ================= */
  const ehRemoto = (id) => String(id || "").startsWith(PREFIXO);
  async function sincronizar() {
    if (!ativa()) return;
    try {
      const j = await chamar("/api/ponte/vendedores", null, 8000);
      st.remotos = (j.vendedores || []).map((v) => ({
        id: PREFIXO + v.id, idRemoto: v.id, nome: v.nome, foto: v.foto || "", gerente: !!v.gerente, role: "vendedor", remoto: true, unidade: nomeOutra,
        oficialAtivo: !!v.recebendo, oficialPercentual: Number(v.peso) || 1, abertosRemoto: Number(v.abertos) || 0,
      }));
      st.ultimaSync = Date.now(); st.erro = ""; st.recentes = {};
    } catch (e) { st.erro = e.message; }
  }
  setInterval(() => { sincronizar().catch(() => {}); }, 15000).unref();
  setTimeout(() => { sincronizar().catch(() => {}); }, 3000).unref();
  const fresco = () => ativa() && Date.now() - st.ultimaSync < 90000;
  // vendedores da outra unidade que estão recebendo agora (entram no rodízio da IA junto com os daqui)
  const remotosElegiveis = () => (fresco() ? st.remotos.filter((v) => v.oficialAtivo) : []);
  const abertosRemoto = (id) => { const v = st.remotos.find((x) => x.id === id); return (v ? v.abertosRemoto : 0) + (st.recentes[id] || 0); };

  function mensagensParaPonte(chat) {
    return (chat.mensagens || []).slice(-60).map((m) => {
      let t = String(m.content || "");
      if (m.transcricao) t = "🎤 Áudio: " + m.transcricao;
      return { role: m.role, content: t, ts: m.ts, wamid: m.wamid, template: m.template, ia: m.ia };
    });
  }
  async function enviarLead(chat, v, origem, por) {
    const n = acharNumero(chat.numeroOficialId);
    if (!n || !n.phoneNumberId) throw new Error("número da conversa não encontrado");
    st.recentes[v.id] = (st.recentes[v.id] || 0) + 1;
    const e = chat.eng || {};
    const corpo = {
      chave: chat.id, telefone: chat.numero, nome: chat.nome && chat.nome !== chat.numero ? chat.nome : "",
      numero: { phoneNumberId: n.phoneNumberId, wabaId: n.wabaId, numero: n.numero, apelido: n.apelido },
      vendedorId: v.idRemoto, origem, prazoEm: e.prazoEm || null, nota: e.nota || null,
      qualificacao: e.qualificacao || {}, campos: e.campos || {}, temperatura: e.temperatura || null,
      campanha: chat.campanha || "", mensagens: mensagensParaPonte(chat), por: por || undefined, sugestao: e.sugestao || undefined,
    };
    await comTentativas(() => chamar("/api/ponte/receber", corpo, 10000), 3, 3000);
    st.enviados++;
    log(`passou ${chat.numero} → ${v.nome} (${nomeOutra})`);
  }
  function retirar(chat, idAnterior, novoNome) {
    if (!ativa()) return;
    const n = acharNumero(chat.numeroOficialId);
    if (!n) return;
    const corpo = { telefone: chat.numero, phoneNumberId: n.phoneNumberId, vendedorId: String(idAnterior).slice(PREFIXO.length), para: novoNome };
    comTentativas(() => chamar("/api/ponte/retirar", corpo), 3, 4000).then(() => { st.retirados++; }).catch((e) => log("não consegui tirar da caixa de lá:", e.message));
  }
  // transferência manual (botão Transferir) pra alguém da outra unidade
  const vendedoresRemotos = () => (fresco() ? st.remotos.filter((v) => !v.gerente) : []);
  async function transferir(chat, idRemoto, user) {
    if (!fresco()) throw new Error("Sem conexão com " + nomeOutra + " agora. Tente de novo em instantes.");
    const v = st.remotos.find((x) => x.id === idRemoto);
    if (!v) throw new Error("Essa pessoa não está mais disponível em " + nomeOutra);
    await enviarLead(chat, v, "transferencia", user && user.nome);
    return v;
  }
  app.get("/api/ponte/transferir-lista", auth, gerenteOnly, (req, res) => {
    res.json({ ativa: ativa(), ok: fresco(), unidade: nomeOutra, vendedores: vendedoresRemotos().map((v) => ({ id: v.id, nome: v.nome, oficialAtivo: v.oficialAtivo, unidade: v.unidade })) });
  });

  // a outra unidade avisa: o vendedor de lá respondeu
  app.post("/api/ponte/evento", soPonte, (req, res) => {
    const b = req.body || {};
    let chat = b.chave && db.waChats[b.chave];
    if (!chat || !chat.eng) return res.json({ ok: true, nada: true });
    const uid = PREFIXO + (b.vendedor && b.vendedor.id);
    if (b.tipo === "atendeu" && chat.vendedorId === uid) {
      try { eng().aoVendedorEnviar(chat, { id: uid, nome: (b.vendedor && b.vendedor.nome) || "", role: "vendedor" }); } catch (_) {}
      if (!Array.isArray(chat.notas)) chat.notas = [];
      chat.notas.push({ tipo: "ia_handoff", texto: ((b.vendedor && b.vendedor.nome) || "O vendedor") + " (" + nomeOutra + ") respondeu o lead", ts: Date.now(), por: "Sistema" });
      chat.atualizadoEm = Date.now();
      salvar();
      st.atendeu++;
    }
    res.json({ ok: true });
  });

  // v3.5.8: a unidade da IA entrega métricas e distribuição pra outra mostrar igual
  app.get("/api/ponte/metricas", soPonte, (req, res) => {
    try { const dias = Math.max(1, Math.min(365, Number(req.query.dias) || 30)); res.json(eng().calcularMetricas(dias, String(req.query.campanhaId || ""))); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.get("/api/ponte/distribuicao", soPonte, (req, res) => {
    try { res.json(eng().dadosDistribuicao()); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  const daUnidadeDaIA = (caminho) => chamar(caminho, null, 15000);
  // os ids vêm do ponto de vista da unidade da IA: "ponte:X" é gente DAQUI (X) e "Y" é gente de LÁ (ponte:Y)
  const troca = (id) => (String(id || "").startsWith(PREFIXO) ? String(id).slice(PREFIXO.length) : id ? PREFIXO + id : id);
  function traduzirDistribuicao(j) {
    if (!j || typeof j !== "object") return j;
    const out = { ...j };
    out.vendedores = (j.vendedores || []).map((v) => ({ ...v, id: troca(v.id) }));
    out.abertos = Object.fromEntries(Object.entries(j.abertos || {}).map(([k, n]) => [troca(k), n]));
    if (j.proximo) out.proximo = { ...j.proximo, id: troca(j.proximo.id), unidade: String(j.proximo.id || "").startsWith(PREFIXO) ? null : nomeOutra };
    out.ponte = { ativa: true, unidade: nomeOutra };
    out.daOutraUnidade = nomeOutra;
    return out;
  }
  // v3.8: iaRemota = este gerente vê e treina a IA da outra unidade daqui; podeLiberarIA = o dono pode marcar quem vê
  app.get("/api/eng/onde-ia", auth, (req, res) => res.json({
    iaAqui: iaAqui(), unidadeIA: iaAqui() ? UNIDADE : nomeOutra,
    iaRemota: ponteIA.podeIAremota(req.user), podeLiberarIA: ponteIA.podeLiberar(), souDono: !!req.user.dono,
  }));

  // painel: situação da ponte + liga/desliga vendedor da outra unidade
  app.get("/api/eng/ponte", auth, gerenteOnly, (req, res) => res.json({
    ativa: ativa(), unidadeRemota: nomeOutra, ok: fresco(), ultimaSync: st.ultimaSync, erro: st.erro,
    enviados: st.enviados, retirados: st.retirados, atendeu: st.atendeu,
    vendedores: st.remotos.map((v) => ({ id: v.id, nome: v.nome, foto: v.foto, gerente: v.gerente, recebendo: v.oficialAtivo, peso: v.oficialPercentual, abertos: abertosRemoto(v.id), unidade: v.unidade })),
  }));
  app.post("/api/eng/ponte/vendedor/:id", auth, gerenteOnly, async (req, res) => {
    if (!ativa()) return res.status(400).json({ error: "A ponte com " + nomeOutra + " está desligada" });
    try {
      const id = String(req.params.id).replace(PREFIXO, "");
      await chamar("/api/ponte/vendedor/" + encodeURIComponent(id), { recebendo: req.body && req.body.recebendo, peso: req.body && req.body.peso });
      await sincronizar();
      res.json({ ok: true });
    } catch (e) { res.status(502).json({ error: "Não consegui falar com " + nomeOutra + ": " + e.message }); }
  });

  /* ================= v3.8: gerente autorizado vê e treina a IA da outra unidade ================= */
  // Interruptor por unidade: PONTE_IA_GERENTES=1 (desligado = nada muda) e a ponte ligada.
  // Na unidade SEM a IA (Jesuítas): o dono marca, gerente por gerente, quem vê a IA (u.iaPonte).
  //   Pra essas pessoas, todo /api/ia/... (telas da Clara, conversas, mídias) vai pra unidade da IA pela ponte.
  // Na unidade COM a IA (Toledo): aceita esse repasse como "gerente visitante", que LÊ tudo da IA
  //   (funil, conversas, treino, métricas) e só MUDA o treino (o que a IA sabe e fala).
  //   Nunca: cérebro/chaves, ligar/desligar ou criar/apagar IA, mover lead, responder cliente.
  const iaGerentesLigado = () => process.env.PONTE_IA_GERENTES === "1" && ativa();
  const repassaIA = () => iaGerentesLigado() && !iaAqui();
  const podeIAremota = (u) => !!(u && u.ativo && u.role === "gerente" && u.iaPonte && repassaIA());
  const msgErro = (m) => ({ error: m, erro: m, mensagem: m });

  const ESCRITA_VISITANTE = [
    ["PATCH", /^\/api\/ia\/agentes\/[^/]+$/],
    ["POST", /^\/api\/ia\/agentes\/[^/]+\/(simular|preencher)$/],
    ["POST", /^\/api\/ia\/conhecimento(\/(arquivo|url|testar-busca))?$/],
    ["POST", /^\/api\/ia\/conhecimento\/[^/]+\/reprocessar$/],
    ["POST", /^\/api\/ia\/conhecimento\/lacunas\/[^/]+\/responder$/],
    ["PATCH", /^\/api\/ia\/conhecimento\/(lacunas\/)?[^/]+$/],
    ["DELETE", /^\/api\/ia\/conhecimento\/[^/]+$/],
    ["POST", /^\/api\/ia\/produtos$/],
    ["PATCH", /^\/api\/ia\/produtos\/[^/]+$/],
    ["DELETE", /^\/api\/ia\/produtos\/[^/]+$/],
  ];
  function visitantePode(metodo, caminho) {
    if (!/^\/api\/ia\/[a-z]/.test(caminho) || /\.\.|\/\/|%2e|%2f/i.test(caminho)) return false;
    if (/^\/api\/ia\/cerebro(\/|$)/.test(caminho)) return false;
    if (metodo === "GET") return true;
    return ESCRITA_VISITANTE.some(([m, re]) => m === metodo && re.test(caminho));
  }
  // lado da IA: quem chegou pela ponte com x-ponte-usuario. Devolve { user } ou { erro, msg }; null = não é visita.
  function visitaIA(req) {
    if (!req.headers["x-ponte-usuario"]) return null;
    if (!iaGerentesLigado() || !iaAqui() || !chaveOk(req)) return { erro: 403, msg: "A visita pela ponte está desligada nesta unidade." };
    const caminho = String(req.originalUrl || "").split("?")[0];
    if (!visitantePode(req.method, caminho)) return { erro: 403, msg: `Isso só dá pra fazer no CRM de ${UNIDADE === "toledo" ? "Toledo" : "Jesuítas"}. Daí você vê as conversas e muda o treino da IA.` };
    let v = null;
    try { v = JSON.parse(Buffer.from(String(req.headers["x-ponte-usuario"]), "base64").toString("utf8")); } catch (_) { v = null; }
    if (!v || !v.id) return { erro: 400, msg: "Visita sem identificação." };
    // o que a tela da IA manda junto ao salvar o treino, mas o visitante não pode mudar
    if (req.method === "PATCH" && /^\/api\/ia\/agentes\//.test(caminho) && req.body && typeof req.body === "object") {
      delete req.body.modelo; delete req.body.ativo; delete req.body.padrao;
    }
    return { user: { id: PREFIXO + String(v.id).slice(0, 60), nome: String(v.nome || "Gerente").slice(0, 80) + " (" + nomeOutra + ")", login: "", role: "gerente", ativo: true, visitanteIA: true } };
  }
  function lerCorpoCru(req, limite) {
    return new Promise((ok, falha) => {
      const partes = []; let n = 0;
      req.on("data", (c) => { n += c.length; if (n > limite) { falha(new Error("Arquivo grande demais")); req.destroy(); } else partes.push(c); });
      req.on("end", () => ok(Buffer.concat(partes)));
      req.on("error", falha);
    });
  }
  // lado sem a IA: repassa o pedido do gerente autorizado pra unidade da IA
  async function repassarIA(req, res, next) {
    if (!podeIAremota(req.user)) return next();
    const caminho = String(req.originalUrl || "");
    const so = caminho.split("?")[0];
    if (!visitantePode(req.method, so)) return res.status(403).json(msgErro(`Isso só dá pra fazer no CRM de ${nomeOutra}. Daqui você vê as conversas e muda o treino da IA.`));
    const headers = { "x-ponte-chave": CHAVE, "x-ponte-usuario": Buffer.from(JSON.stringify({ id: req.user.id, nome: req.user.nome })).toString("base64") };
    let body;
    try {
      if (req.method !== "GET") {
        const ct = String(req.headers["content-type"] || "");
        if (/application\/json/i.test(ct)) { headers["Content-Type"] = "application/json"; body = JSON.stringify(req.body == null ? {} : req.body); }
        else { body = await lerCorpoCru(req, 30 * 1024 * 1024); if (ct) headers["Content-Type"] = ct; }
      }
    } catch (e) { return res.status(413).json(msgErro(e.message)); }
    const demorado = /\/(simular|preencher|arquivo|url|reprocessar)$/.test(so);
    try {
      const r = await fetch(URL_OUTRA + caminho, { method: req.method, headers, body, signal: AbortSignal.timeout(demorado ? 180000 : 30000) });
      const buf = Buffer.from(await r.arrayBuffer());
      if (r.status === 401) return res.status(503).json(msgErro(`O CRM de ${nomeOutra} ainda não liberou a IA pela ponte.`));
      res.status(r.status);
      for (const h of ["content-type", "content-disposition"]) { const v = r.headers.get(h); if (v) res.setHeader(h, v); }
      res.setHeader("Cache-Control", "no-store");
      res.end(buf);
    } catch (e) {
      res.status(502).json(msgErro(`Não consegui falar com o CRM de ${nomeOutra} agora (${e.name === "TimeoutError" ? "demorou demais" : e.message}). Tente de novo.`));
    }
  }
  const ponteIA = { repassa: repassaIA, repassar: repassarIA, visita: visitaIA, podeIAremota, podeLiberar: repassaIA };
  if (iaGerentesLigado()) log(iaAqui() ? `gerentes de ${nomeOutra} autorizados podem ver e treinar a IA daqui` : `gerentes autorizados veem e treinam a IA de ${nomeOutra}`);

  if (ativa()) log(`LIGADA nesta unidade (${UNIDADE || "?"}) ⇄ ${nomeOutra}`);
  return { chamar, chaveOk, ativa, ehRemoto, remotosElegiveis, abertosRemoto, enviarLead, retirar, noEnvioVendedor, filtroEntrada, sincronizar, nomeOutra, transferir, iaAqui, daUnidadeDaIA, traduzirDistribuicao, ponteIA };
}
