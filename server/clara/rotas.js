/* ============================================================
   CLARA DENTRO DO CRM (v3.2) — rotas que as telas da Clara usam
   ------------------------------------------------------------
   As telas da Clara (pasta clara/, publicadas em /ia) chamam as mesmas
   rotas do servidor dela, só que com o prefixo /api/ia. Aqui cada rota
   responde no MESMO formato da Clara, mas com os dados do CRM:
   - IAs (agentes) e colunas do funil ficam em db.engenharia;
   - cada conversa do funil da IA é uma conversa do WhatsApp oficial (chat.eng);
   - "Responsável" = vendedor do CRM; quem recebe = "Quem recebe os leads".
   A base de conhecimento e o catálogo ficam em server/clara/conhecimento.js.
   ============================================================ */
import { extrair, infoModelo, listaModelos, PROVEDORES } from "../ia/provedores.js";
import { podeTela } from "../acessos.js";

export function instalarRotasClara({ app, db, salvar, auth, gerenteOnly, podeVerVend, eng, kb, vendas, ESTADOS_IA }) {
  const iso = (t) => (t ? new Date(t).toISOString() : null);
  const ehGerente = (u) => u && u.role === "gerente";
  const usuario = (id) => (db.users || []).find((u) => u.id === id) || null;
  const erro = (res, status, msg) => res.status(status).json({ error: msg, mensagem: msg });
  const NA_IA = (c) => !!(c && c.eng && (c.canal === "oficial") && c.eng.estado !== "aguardando" && !c.encerrado);
  // v3.3: vendedor só abre o funil da IA se o gerente liberou essa tela pra ele
  app.use("/api/ia/pipeline", auth, (req, res, next) => (req.user.role === "vendedor" && !podeTela(db, req.user, "funilIA")) ? erro(res, 403, "O Pipeline da IA não está liberado pra você. Fale com o gerente.") : next());

  /* ---------------- quem está logado (formato da Clara) ---------------- */
  app.get("/api/ia/auth/me", auth, (req, res) => {
    const u = req.user;
    res.json({
      usuario: { id: u.id, nome: u.nome, email: u.login || "" },
      // v3.8: visitante = gerente da outra unidade (pela ponte): vê tudo, só muda o treino
      empresas: [{ id: "crm", nome: eng.unidadeNome(), papel: ehGerente(u) ? "admin" : "operador", visitante: !!u.visitanteIA }],
    });
  });

  /* ---------------- IAs (agentes) ---------------- */
  function usoDe(ag) {
    const campanhas = (db.oficial.campanhas || []).filter((c) => c.destinoLeads === "ia" && (c.agenteId === ag.id || (!c.agenteId && ag.padrao)) && (c.status === "rodando" || c.status === "agendada"))
      .map((c) => ({ id: c.id, nome: c.nome }));
    let conversas = 0;
    for (const c of Object.values(db.waChats || {})) if (NA_IA(c) && c.eng.estado === "qualificando" && eng.agenteDe(c) === ag) conversas++;
    // os números onde ela atende = os números dos disparos com a IA dos últimos 30 dias
    const desde = Date.now() - 30 * 86400000, ids = new Set();
    for (const c of (db.oficial.campanhas || [])) if (c.destinoLeads === "ia" && (c.agenteId === ag.id || (!c.agenteId && ag.padrao)) && (c.criadoEm || 0) > desde) ids.add(c.numeroId);
    const numeros = (db.oficial.numeros || []).filter((n) => ids.has(n.id)).map((n) => ({ id: n.id, nome: n.apelido || n.numero, ia_ativa: !!ag.ativo }));
    return { numeros, campanhas, conversas };
  }
  const agentePublico = (a, comUso) => ({ ...a, temperatura: null, ...(comUso ? { uso: usoDe(a) } : {}) });
  // v3.3: a lista vem do Cérebro da IA (GPT, Gemini, Claude e as outras pelo OpenRouter), avisando quando falta a chave
  app.get("/api/ia/agentes/modelos", auth, (req, res) => {
    const ch = eng.chaves();
    const usd = (v) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
    res.json(listaModelos().filter((m) => !m.antigo).map((m) => ({
      id: m.id, nomeCurto: m.nome, provedor: m.provedor, resumo: m.resumo,
      nome: `${m.nome} · ${(PROVEDORES[m.provedor] || {}).nome || m.provedor} (${m.resumo}${ch[m.provedor] ? "" : " · falta a chave em Cérebro da IA"} — US$ ${usd(m.entrada)} entrada / US$ ${usd(m.saida)} saída por milhão de tokens)`,
      preco: { entrada: m.entrada, saida: m.saida, moeda: "USD", por: "milhão de tokens" },
    })));
  });
  app.get("/api/ia/agentes/vozes/elevenlabs", auth, (req, res) => res.json([]));
  app.get("/api/ia/agentes", auth, (req, res) => {
    const lista = [...eng.agentes()].sort((a, b) => (b.padrao ? 1 : 0) - (a.padrao ? 1 : 0) || String(a.criado_em).localeCompare(String(b.criado_em)));
    res.json(lista.map((a) => agentePublico(a, true)));
  });
  app.get("/api/ia/agentes/:id", auth, (req, res) => {
    const a = eng.agentePorId(req.params.id);
    if (!a) return erro(res, 404, "IA não encontrada");
    res.json(agentePublico(a, true));
  });
  app.get("/api/ia/agentes/:id/prompt", auth, (req, res) => {
    const a = eng.agentePorId(req.params.id);
    if (!a) return erro(res, 404, "IA não encontrada");
    res.json({ prompt: eng.promptCompleto(a) });
  });
  app.post("/api/ia/agentes", auth, gerenteOnly, (req, res) => {
    const nome = String((req.body && req.body.nome) || "").trim().slice(0, 100);
    if (!nome) return erro(res, 400, "Dê um nome para a IA");
    const a = eng.novoAgente({ nome, ativo: true });
    eng.agentes().push(a); salvar();
    res.json(agentePublico(a, true));
  });
  app.post("/api/ia/agentes/:id/copiar", auth, gerenteOnly, (req, res) => {
    const base = eng.agentePorId(req.params.id);
    if (!base) return erro(res, 404, "IA não encontrada");
    const nome = String((req.body && req.body.nome) || "").trim().slice(0, 100) || base.nome + " (cópia)";
    const a = eng.novoAgente({ ...JSON.parse(JSON.stringify(base)), nome, padrao: false, ativo: true });
    a.id = "ag_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    a.criado_em = a.atualizado_em = new Date().toISOString();
    eng.agentes().push(a); salvar();
    res.json(agentePublico(a, true));
  });
  app.patch("/api/ia/agentes/:id", auth, gerenteOnly, (req, res) => {
    const a = eng.agentePorId(req.params.id);
    if (!a) return erro(res, 404, "IA não encontrada");
    const b = req.body || {};
    const inteiro = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
    if (typeof b.nome === "string") { const n = b.nome.trim().slice(0, 100); if (!n) return erro(res, 400, "Dê um nome para a IA"); a.nome = n; }
    if (b.modelo !== undefined) { if (!infoModelo(b.modelo)) return erro(res, 400, "Modelo de IA desconhecido"); a.modelo = b.modelo; }
    if (b.config && typeof b.config === "object") a.config = eng.normalizarConfig(b.config);
    if (typeof b.instrucoes_extra === "string") a.instrucoes_extra = b.instrucoes_extra.slice(0, 60000);
    if (b.buffer_segundos !== undefined) { const n = inteiro(b.buffer_segundos, 0, 120); if (n == null) return erro(res, 400, "A espera para juntar mensagens vai de 0 a 120 segundos"); a.buffer_segundos = n; }
    if (b.max_historico !== undefined) { const n = inteiro(b.max_historico, 4, 100); if (n == null) return erro(res, 400, "O histórico vai de 4 a 100 mensagens"); a.max_historico = n; }
    for (const k of ["silencio_inicio", "silencio_fim"]) if (b[k] !== undefined) {
      if (b[k] === null || b[k] === "") a[k] = null;
      else { const n = inteiro(b[k], 0, 23); if (n == null) return erro(res, 400, "A hora vai de 0 a 23"); a[k] = n; }
    }
    if (b.ativo !== undefined) a.ativo = !!b.ativo;
    if (b.padrao === true) { for (const x of eng.agentes()) x.padrao = false; a.padrao = true; }
    a.atualizado_em = new Date().toISOString();
    salvar();
    res.json(agentePublico(a, true));
  });
  app.delete("/api/ia/agentes/:id", auth, gerenteOnly, (req, res) => {
    const a = eng.agentePorId(req.params.id);
    if (!a) return erro(res, 404, "IA não encontrada");
    if (a.padrao) return erro(res, 400, "Essa é a IA padrão. Escolha outra como padrão antes de excluir.");
    if (usoDe(a).campanhas.length) return erro(res, 400, "Essa IA está respondendo um disparo em andamento.");
    const lista = eng.agentes();
    lista.splice(lista.indexOf(a), 1);
    for (const c of Object.values(db.waChats || {})) if (c && c.eng && c.eng.agenteId === a.id) c.eng.agenteId = null;
    salvar();
    res.json({ ok: true });
  });
  app.post("/api/ia/agentes/:id/simular", auth, async (req, res) => {
    const a = eng.agentePorId(req.params.id);
    if (!a) return erro(res, 404, "IA não encontrada");
    try { res.json(await eng.simular(a, (req.body && req.body.mensagens) || [], req.body && req.body.rascunho)); }
    catch (e) { erro(res, 400, e.message); }
  });
  app.post("/api/ia/agentes/:id/voz-teste", auth, gerenteOnly, (req, res) => erro(res, 400, "A resposta em áudio ainda não está ligada neste CRM."));

  // "Preencher com IA": cola o material da escola e a IA organiza em cada parte do treinamento
  const CAMPOS_ESCOLA = ["sobre", "diferenciais", "unidades", "horario", "modalidade", "certificado", "suporte", "pagamento", "descontos", "matricula", "garantia", "links"];
  const PLAYBOOK = ["abertura", "qualificacao", "apresentacao", "preco", "objecoes", "fechamento", "recuperacao"];
  const FERRAMENTA_PREENCHER = {
    nome: "preencher_treinamento",
    descricao: "Organiza o material da escola nas partes do treinamento. Preencha só o que estiver no material; nunca invente.",
    parametros: { type: "object", additionalProperties: false, properties: {
      empresa: { type: "string" }, objetivo: { type: "string" }, tom: { type: "string" }, como_escreve: { type: "string" },
      ...Object.fromEntries(CAMPOS_ESCOLA.map((k) => ["escola_" + k, { type: "string" }])),
      ...Object.fromEntries(PLAYBOOK.map((k) => [k, { type: "string" }])),
      sempre: { type: "string" }, nunca: { type: "string" }, quando_humano: { type: "string" },
      faq: { type: "array", items: { type: "object", properties: { pergunta: { type: "string" }, resposta: { type: "string" } } } },
      exemplos: { type: "array", items: { type: "object", properties: { contato: { type: "string" }, resposta: { type: "string" } } } },
      cursos: { type: "array", items: { type: "object", properties: { nome: { type: "string" }, descricao: { type: "string" }, publico: { type: "string" }, beneficios: { type: "string" }, preco: { type: "number" }, preco_promocional: { type: "number" }, parcelamento: { type: "string" }, link_checkout: { type: "string" }, garantia: { type: "string" } } } },
    } },
  };
  app.post("/api/ia/agentes/:id/preencher", auth, gerenteOnly, async (req, res) => {
    const a = eng.agentePorId(req.params.id);
    if (!a) return erro(res, 404, "IA não encontrada");
    const texto = String((req.body && req.body.texto) || "").slice(0, 60000);
    if (texto.trim().length < 40) return erro(res, 400, "Cole um pouco mais de material");
    try {
      const r = await extrair({ modelo: a.modelo, chaves: eng.chaves(), ferramenta: FERRAMENTA_PREENCHER, texto,
        sistema: "Você organiza o material de uma escola (cursos técnicos) no treinamento de uma IA de vendas pelo WhatsApp. Use só o que está no material, com as palavras dele quando der. Deixe vazio o que não estiver no material. Português do Brasil." });
      const d = r.dados || {};
      const campos = [];
      const por = (caminho, v) => { if (typeof v === "string" && v.trim()) campos.push({ caminho, valor: v.trim() }); };
      por("config.persona.empresa", d.empresa); por("config.persona.objetivo", d.objetivo); por("config.tom", d.tom); por("config.como_escreve", d.como_escreve);
      CAMPOS_ESCOLA.forEach((k) => por("config.escola." + k, d["escola_" + k]));
      PLAYBOOK.forEach((k) => por("config.playbook." + k, d[k]));
      por("config.sempre", d.sempre); por("config.nunca", d.nunca); por("config.escalacao.quando", d.quando_humano);
      res.json({ campos, faq: (d.faq || []).filter((x) => x && x.pergunta && x.resposta).slice(0, 60), exemplos: (d.exemplos || []).filter((x) => x && x.contato && x.resposta).slice(0, 30), cursos: (d.cursos || []).filter((x) => x && x.nome).slice(0, 40) });
    } catch (e) { erro(res, 400, e.message); }
  });

  /* ---------------- equipe, números, templates e outras telas que o funil consulta ---------------- */
  app.get("/api/ia/equipe", auth, (req, res) => {
    const lista = (db.users || []).filter((u) => u.ativo && (u.role === "vendedor" || u.role === "gerente")).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
    res.json(lista.map((u) => ({
      id: u.id, nome: u.nome, email: u.login || "", avatar_url: null, papel: ehGerente(u) ? "admin" : "operador",
      vendedor: { na_fila: !!u.oficialAtivo, telefone_aviso: u.telefoneAviso || null, regioes: [], produtos: [], max_abertos: null, ultimo_lead_em: null },
      conversas_abertas: Object.values(db.waChats || {}).filter((c) => NA_IA(c) && c.vendedorId === u.id).length,
    })));
  });
  app.get("/api/ia/canais", auth, (req, res) => res.json({
    canais: (db.oficial.numeros || []).map((n) => ({ id: n.id, nome: n.apelido || n.numero, numero_exibicao: n.numero, ativo: !!n.ativo, agente_id: null, ia_ativa: true })),
    bloqueio_pagamento: null,
  }));
  app.get("/api/ia/templates", auth, (req, res) => res.json([]));
  app.get("/api/ia/listas", auth, (req, res) => res.json([]));
  app.get("/api/ia/cadencias", auth, (req, res) => res.json([]));
  app.get("/api/ia/cadencias/conversa/:id", auth, (req, res) => res.json(null));

  /* ---------------- funil da IA ---------------- */
  function podeVerChat(u, c) { return ehGerente(u) || podeVerVend(u, c.vendedorId); }
  function ultimaMsg(c) { const ms = c.mensagens || []; return ms[ms.length - 1] || null; }
  function ultimaEntrada(c) { const ms = c.mensagens || []; for (let i = ms.length - 1; i >= 0; i--) if (ms[i].role === "them") return ms[i].ts || 0; return 0; }
  function cardDe(c, vendasMap) {
    const e = c.eng, et = eng.etapaDe(c), u = c.vendedorId ? usuario(c.vendedorId) : null, ct = eng.contatoDe(c);
    const camp = e.campanhaId ? (db.oficial.campanhas || []).find((x) => x.id === e.campanhaId) : null;
    const ult = ultimaMsg(c);
    const venda = vendasMap ? eng.vendaDoChat(c, vendasMap) : null;
    const notas = (e.atividades || []).filter((a) => a.tipo === "nota").length + (c.notas || []).filter((n) => n.tipo === "obs" && !n.viaClara).length;
    return {
      id: c.id, etapa_id: et ? et.id : null, etapa_travada: !!e.etapaTravada, etapa_motivo: e.etapaMotivo || null,
      ia_ativa: !!(e.estado === "qualificando" && !e.iaPausada && eng.iaDoChat(c)), valor: e.valor != null ? e.valor : (venda ? venda.valor : null),
      ultima_mensagem_em: iso(ult && ult.ts), ultima_previa: ult ? String(ult.content || "").slice(0, 120) : null, nao_lidas: c.naoLidas || 0,
      temperatura: e.temperatura || (e.nota ? ({ alto: "quente", medio: "morno", baixo: "frio" })[e.nota.interesse] : null) || null,
      nota_lead: e.notaLead != null ? e.notaLead : null, produto_interesse: e.produtoInteresse || null, forma_pagamento: e.formaPagamento || null,
      tarefa_texto: e.tarefa ? e.tarefa.texto : null, tarefa_em: e.tarefa ? e.tarefa.em : null, tarefa_feita: !!(e.tarefa && e.tarefa.feita),
      motivo_perda: e.motivoPerda || null, recorrente: false, ultima_captacao_em: null, origem: camp ? "campanha" : "whatsapp",
      criado_em: iso(e.respondeuEm || e.disparadoEm || c.atualizadoEm), atualizado_em: iso(c.atualizadoEm), atribuido_a: c.vendedorId || null,
      ultima_entrada_em: iso(ultimaEntrada(c)), lista_id: null,
      contato_id: c.id, contato_nome: ct.nome || ct.nome_perfil || ct.telefone, telefone: ct.telefone, email: ct.email, etiquetas: ct.etiquetas, optout_em: ct.optout_em,
      atribuido_nome: u ? u.nome : null, lista_nome: camp ? camp.nome : null, notas, followups_enviados: 0, followup_pausado: false,
      ultima_direcao: ult ? (ult.role === "them" ? "entrada" : "saida") : null,
      // extras do CRM (o funil da Clara ignora o que não conhece)
      estado_ia: e.estado, prazo_em: iso(e.prazoEm), atendido: !!e.primeiraRespostaVendedorEm,
    };
  }
  app.get("/api/ia/pipeline/etapas", auth, (req, res) => {
    const conta = new Map();
    for (const c of Object.values(db.waChats || {})) if (NA_IA(c) && podeVerChat(req.user, c)) { const id = (eng.etapaDe(c) || {}).id; conta.set(id, (conta.get(id) || 0) + 1); }
    res.json(eng.etapasIA().map((e) => ({ ...e, pipeline_id: "ia", contatos: conta.get(e.id) || 0 })));
  });
  app.get("/api/ia/pipeline/quadro", auth, (req, res) => {
    const q = req.query || {};
    const busca = String(q.busca || "").trim().toLowerCase();
    const etapas = eng.etapasIA();
    const vendasMap = eng.vendasPorFone(Date.now() - 400 * 86400000);
    const diasEntrada = { hoje: 0, "7d": 6, "30d": 29 }[q.entrada];
    const inicioDia = new Date(); inicioDia.setHours(0, 0, 0, 0);
    let cards = [];
    for (const c of Object.values(db.waChats || {})) {
      if (!NA_IA(c) || !podeVerChat(req.user, c)) continue;
      if (q.canal_id && c.numeroOficialId !== q.canal_id) continue;
      if (q.responsavel === "eu" && c.vendedorId !== req.user.id) continue;
      if (q.responsavel === "sem_dono" && c.vendedorId) continue;
      if (q.responsavel && !["eu", "sem_dono"].includes(q.responsavel) && c.vendedorId !== q.responsavel) continue;
      const card = cardDe(c, vendasMap);
      if (diasEntrada != null && Date.parse(card.criado_em || 0) < inicioDia.getTime() - diasEntrada * 86400000) continue;
      if (q.tarefas === "pendentes" && !(card.tarefa_em && !card.tarefa_feita && Date.parse(card.tarefa_em) < inicioDia.getTime() + 86400000)) continue;
      if (q.etiqueta && !(card.etiquetas || []).includes(q.etiqueta)) continue;
      if (busca && !`${card.contato_nome} ${card.telefone} ${card.email || ""} ${card.produto_interesse || ""}`.toLowerCase().includes(busca)) continue;
      cards.push(card);
    }
    cards.sort((a, b) => String(b.ultima_mensagem_em || "").localeCompare(String(a.ultima_mensagem_em || "")));
    const limite = cards.length >= 3000;
    cards = cards.slice(0, 3000);
    const entrada = eng.etapaEntradaIA();
    const porEtapa = new Map(etapas.map((e) => [e.id, []]));
    for (const c of cards) (porEtapa.get(c.etapa_id) || porEtapa.get(entrada && entrada.id)).push(c);
    res.json({
      pipeline: { id: "ia", nome: "IA", padrao: true },
      etapas: etapas.map((e) => ({ ...e, pipeline_id: "ia", cards: porEtapa.get(e.id), total_valor: porEtapa.get(e.id).reduce((s, c) => s + (Number(c.valor) || 0), 0) })),
      total: cards.length, limite_atingido: limite,
    });
  });
  // colunas
  function corOk(c) { return /^#[0-9a-fA-F]{6}$/.test(String(c || "")); }
  app.post("/api/ia/pipeline/etapas", auth, gerenteOnly, (req, res) => {
    const b = req.body || {};
    const nome = String(b.nome || "").trim().slice(0, 60);
    if (!nome) return erro(res, 400, "Dê um nome à coluna");
    const ets = eng.cfg().etapas;
    if (b.inicial) ets.forEach((e) => { e.inicial = false; });
    const e = { id: "et_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nome, cor: corOk(b.cor) ? b.cor : "#64748b", tipo: ["aberta", "ganho", "perdido"].includes(b.tipo) ? b.tipo : "aberta", criterio_ia: String(b.criterio_ia || "").slice(0, 1000), inicial: !!b.inicial, ia_move: b.ia_move !== false, ordem: ets.reduce((m, x) => Math.max(m, x.ordem || 0), -1) + 1 };
    ets.push(e); salvar();
    res.json({ ...e, pipeline_id: "ia" });
  });
  app.patch("/api/ia/pipeline/etapas/:id", auth, gerenteOnly, (req, res) => {
    const e = eng.etapaPorId(req.params.id);
    if (!e) return erro(res, 404, "Etapa não encontrada");
    const b = req.body || {};
    if (b.inicial) eng.cfg().etapas.forEach((x) => { x.inicial = false; });
    if (typeof b.nome === "string" && b.nome.trim()) e.nome = b.nome.trim().slice(0, 60);
    if (corOk(b.cor)) e.cor = b.cor;
    if (["aberta", "ganho", "perdido"].includes(b.tipo)) e.tipo = b.tipo;
    if (typeof b.criterio_ia === "string") e.criterio_ia = b.criterio_ia.slice(0, 1000);
    if (b.inicial !== undefined) e.inicial = !!b.inicial;
    if (b.ia_move !== undefined) e.ia_move = !!b.ia_move;
    salvar();
    res.json({ ...e, pipeline_id: "ia" });
  });
  app.put("/api/ia/pipeline/etapas/ordem", auth, gerenteOnly, (req, res) => {
    const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids : [];
    ids.forEach((id, i) => { const e = eng.etapaPorId(id); if (e) e.ordem = i; });
    salvar();
    res.json({ ok: true });
  });
  app.delete("/api/ia/pipeline/etapas/:id", auth, gerenteOnly, (req, res) => {
    const e = eng.etapaPorId(req.params.id);
    if (!e) return erro(res, 404, "Etapa não encontrada");
    const n = Object.values(db.waChats || {}).filter((c) => NA_IA(c) && (eng.etapaDe(c) || {}).id === e.id).length;
    if (n) return erro(res, 400, `Há ${n} contato(s) nesta coluna. Mova-os antes de excluir.`);
    if (e.inicial) return erro(res, 400, "Esta é a coluna de entrada dos contatos novos. Escolha outra como entrada antes de excluir.");
    const ets = eng.cfg().etapas;
    ets.splice(ets.indexOf(e), 1);
    salvar();
    res.json({ ok: true });
  });
  app.get("/api/ia/pipeline/padrao-comercial", auth, gerenteOnly, (req, res) => res.json({ pipeline: { id: "ia", nome: "IA" }, mudancas: eng.etapasIA().map((e) => ({ etapa_id: e.id, de: e.nome, para: e.nome, acao: "manter", contatos: 0 })), novas: [], ja_no_padrao: true }));
  app.post("/api/ia/pipeline/padrao-comercial", auth, gerenteOnly, (req, res) => res.json({ ok: true }));
  app.post("/api/ia/pipeline/leads", auth, (req, res) => erro(res, 400, "No funil da IA os leads entram pelo disparo com a IA. Para cadastrar um lead à mão, use o Pipeline Comercial."));
  app.post("/api/ia/pipeline/importar", auth, gerenteOnly, (req, res) => erro(res, 400, "Para importar planilha, use o Disparo (com a IA) ou o Pipeline Comercial."));
  app.post("/api/ia/pipeline/massa", auth, (req, res) => {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.slice(0, 2000) : [];
    const chats = ids.map((id) => db.waChats[id]).filter((c) => NA_IA(c) && podeVerChat(req.user, c));
    if (b.acao === "mover") {
      if (!eng.etapaPorId(b.etapa_id)) return erro(res, 400, "Escolha a coluna");
      for (const c of chats) eng.moverEtapa(c, b.etapa_id, "movido em massa", "humano", req.user, b.motivo_perda || null);
    } else if (b.acao === "atribuir") {
      const v = b.atribuido_a ? usuario(b.atribuido_a) : null;
      if (b.atribuido_a && !v) return erro(res, 400, "Pessoa não é da equipe");
      for (const c of chats) atribuirManual(c, v, req.user);
    } else if (b.acao === "encerrar") {
      for (const c of chats) { c.encerrado = true; eng.registrarAtividade(c, { tipo: "conversa_fechada", autor: "humano", usuario: req.user, descricao: "Conversa encerrada" }); }
    } else if (b.acao === "etiqueta") {
      const t = String(b.etiqueta || "").trim().slice(0, 60);
      if (!t) return erro(res, 400, "Informe a etiqueta");
      for (const c of chats) { c.eng.contato = { ...(c.eng.contato || {}) }; c.eng.contato.etiquetas = Array.from(new Set([...(c.eng.contato.etiquetas || []), t])); }
    } else return erro(res, 400, "Ação desconhecida");
    salvar();
    res.json({ ok: true, afetados: chats.length });
  });
  // passar o lead à mão (a pessoa recebe o aviso e o prazo começa)
  function atribuirManual(c, v, por) {
    if ((c.vendedorId || null) === (v ? v.id : null)) return;
    if (v) {
      if (c.eng.estado !== "com_vendedor") c.eng.estado = "com_vendedor";
      eng.atribuir(c, v, "manual");
      eng.avisarVendedor(c);
      eng.registrarAtividade(c, { tipo: "distribuido", autor: "humano", usuario: por, descricao: `${por.nome} passou o lead para ${v.nome}`, dados: { vendedor_id: v.id } });
    } else {
      c.vendedorId = null; c.vendedorNome = "";
      eng.registrarAtividade(c, { tipo: "distribuido", autor: "humano", usuario: por, descricao: `${por.nome} deixou o lead sem dono`, dados: { vendedor_id: null } });
    }
  }

  /* ---------------- conversa (ficha do lead) ---------------- */
  function chatVisivel(req, res) {
    const c = db.waChats[req.params.id];
    if (!c || !c.eng) { erro(res, 404, "Conversa não encontrada"); return null; }
    if (!podeVerChat(req.user, c)) { erro(res, 403, "Esse lead não é seu"); return null; }
    return c;
  }
  function conversaCompleta(c) {
    const card = cardDe(c, eng.vendasPorFone(Date.now() - 400 * 86400000));
    const et = eng.etapaDe(c), ag = eng.agenteDe(c), n = (db.oficial.numeros || []).find((x) => x.id === c.numeroOficialId);
    const ue = ultimaEntrada(c);
    return {
      ...card, status: c.encerrado ? "fechada" : "aberta", resumo: c.eng.resumo || (c.eng.nota ? c.eng.nota.resumo : null),
      analise: c.eng.analise || null, analisada_em: iso(c.eng.analisadaEm), agente_id: c.eng.agenteId || null,
      contato: eng.contatoDe(c),
      canal: { id: n ? n.id : null, nome: n ? (n.apelido || n.numero) : "", numero_exibicao: n ? n.numero : "" },
      etapa: et ? { id: et.id, nome: et.nome, cor: et.cor, tipo: et.tipo } : null,
      agente_atual_id: ag ? ag.id : null, agente_nome: ag ? ag.nome : null, agente_persona: ag && ag.config && ag.config.persona ? ag.config.persona.nome : null, agente_ativo: !!(ag && ag.ativo),
      ia_pausada_motivo: c.eng.estado === "com_vendedor" ? "Com " + (c.vendedorNome || "vendedor") : c.eng.estado === "fila" ? "Na fila: " + (c.eng.filaMotivo || "") : null,
      janela_aberta: !!ue && Date.now() - ue < 24 * 3600000,
      nota_ia: c.eng.nota || null,
    };
  }
  app.get("/api/ia/conversas/:id", auth, (req, res) => { const c = chatVisivel(req, res); if (c) res.json(conversaCompleta(c)); });
  // v3.8: a conversa inteira só pra ler (o gerente da outra unidade abre por aqui; não marca como lida)
  app.get("/api/ia/conversas/:id/mensagens", auth, (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    const campos = ["role", "content", "ts", "tipo", "mid", "caption", "filename", "transcricao", "porIA", "iaNome", "template", "status"];
    const mensagens = (c.mensagens || []).slice(-300).map((m) => { const o = {}; for (const k of campos) if (m[k] !== undefined) o[k] = m[k]; return o; });
    res.json({
      id: c.id, nome: c.nome || "", numero: c.numero || "", vendedorNome: c.vendedorNome || "", estado: c.eng.estado || null,
      nota: c.eng.nota || null, encerrado: !!c.encerrado, mensagens, notas: (c.notas || []).slice(-40).map((n) => ({ tipo: n.tipo, texto: n.texto, ts: n.ts, por: n.por })),
    });
  });
  app.get("/api/ia/conversas/:id/atividades", auth, (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    const lista = [...(c.eng.atividades || [])];
    // observações antigas do CRM (anotadas na caixa de entrada) também aparecem como nota
    for (const n of (c.notas || [])) if (n && n.tipo === "obs" && !n.viaClara) lista.push({ id: "obs_" + n.ts, tipo: "nota", autor: "humano", descricao: n.texto, dados: {}, usuario_id: null, usuario_nome: n.por || null, criado_em: iso(n.ts) });
    lista.sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
    res.json(lista.slice(0, 100));
  });
  app.patch("/api/ia/conversas/:id", auth, (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    const b = req.body || {}, e = c.eng;
    if (b.etapa_id) { if (!eng.etapaPorId(b.etapa_id)) return erro(res, 400, "Coluna não encontrada"); eng.moverEtapa(c, b.etapa_id, "movido manualmente", "humano", req.user, b.motivo_perda || null); }
    else if (b.motivo_perda !== undefined) e.motivoPerda = b.motivo_perda || null;
    if (b.etapa_travada !== undefined) e.etapaTravada = !!b.etapa_travada;
    if (b.status === "fechada") { c.encerrado = true; eng.registrarAtividade(c, { tipo: "conversa_fechada", autor: "humano", usuario: req.user, descricao: "Conversa encerrada" }); }
    if (b.status === "aberta") c.encerrado = false;
    if (b.atribuido_a !== undefined) { const v = b.atribuido_a ? usuario(b.atribuido_a) : null; if (b.atribuido_a && !v) return erro(res, 400, "Usuário não é da equipe"); atribuirManual(c, v, req.user); }
    if (b.valor !== undefined) e.valor = b.valor == null ? null : Number(b.valor) || 0;
    if (b.agente_id !== undefined) e.agenteId = b.agente_id && eng.agentePorId(b.agente_id) ? b.agente_id : null;
    if (b.produto_interesse !== undefined) e.produtoInteresse = b.produto_interesse ? String(b.produto_interesse).slice(0, 200) : null;
    if (b.forma_pagamento !== undefined) e.formaPagamento = b.forma_pagamento ? String(b.forma_pagamento).slice(0, 60) : null;
    if (b.tarefa !== undefined) e.tarefa = b.tarefa ? { texto: String(b.tarefa.texto || "").slice(0, 500), em: b.tarefa.em, feita: !!b.tarefa.feita } : null;
    c.atualizadoEm = c.atualizadoEm || Date.now();
    salvar();
    res.json(conversaCompleta(c));
  });
  app.post("/api/ia/conversas/:id/analisar", auth, async (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    try {
      const r = await eng.analisar(c);
      if (r.erro) return erro(res, 424, r.erro);
      if (r.pulado) return erro(res, 400, "O lead ainda não respondeu: não há o que analisar.");
      res.json(r);
    } catch (e) { erro(res, 424, e.message); }
  });
  app.post("/api/ia/conversas/:id/ia", auth, (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    c.eng.iaPausada = !(req.body && req.body.ativa);
    if (!c.eng.iaPausada && c.eng.estado !== "qualificando") c.eng.estado = "qualificando";
    salvar();
    res.json({ ok: true, ia_ativa: !c.eng.iaPausada });
  });

  /* ---------------- contato ---------------- */
  app.get("/api/ia/contatos/:id", auth, (req, res) => { const c = chatVisivel(req, res); if (c) res.json(eng.contatoDe(c)); });
  app.patch("/api/ia/contatos/:id", auth, (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    const b = req.body || {}, e = c.eng;
    e.contato = { ...(e.contato || {}) };
    if (b.nome !== undefined) e.contato.nome = b.nome ? String(b.nome).slice(0, 120) : null;
    if (b.email !== undefined) e.contato.email = b.email ? String(b.email).slice(0, 160) : null;
    if (Array.isArray(b.etiquetas)) e.contato.etiquetas = b.etiquetas.map((x) => String(x).slice(0, 60)).slice(0, 20);
    if (b.campos && typeof b.campos === "object") e.campos = { ...(e.campos || {}), ...b.campos };
    const optout = b.optout !== undefined ? !!b.optout : b.recebe_campanhas !== undefined ? !b.recebe_campanhas : undefined;
    if (optout === true) eng.marcarSaiu(c.numero, "equipe");
    if (optout === false) { const k = eng.chaveFone(c.numero); delete eng.cfg().optout[k]; }
    salvar();
    res.json(eng.contatoDe(c));
  });
  app.post("/api/ia/contatos/:id/notas", auth, (req, res) => {
    const c = chatVisivel(req, res); if (!c) return;
    const texto = String((req.body && req.body.texto) || "").trim().slice(0, 2000);
    if (!texto) return erro(res, 400, "Escreva a nota");
    eng.registrarAtividade(c, { tipo: "nota", autor: "humano", usuario: req.user, descricao: texto });
    // a nota também aparece nas observações da caixa de entrada do CRM
    if (!Array.isArray(c.notas)) c.notas = [];
    c.notas.push({ tipo: "obs", texto, ts: Date.now(), por: req.user.nome, viaClara: true });
    salvar();
    res.json({ ok: true });
  });

  /* ---------------- registrar venda pelo funil (vai pras Vendas do CRM) ---------------- */
  app.post("/api/ia/resultados/vendas", auth, (req, res) => {
    const b = req.body || {};
    if (!vendas || !vendas.criarVendaInterna) return erro(res, 400, "Lance a venda em Vendas.");
    const vendedorId = b.vendedor_id || (b.conversa_id && db.waChats[b.conversa_id] && db.waChats[b.conversa_id].vendedorId) || req.user.id;
    const v = vendas.criarVendaInterna({ vendedorUserId: vendedorId, cliente: b.cliente_nome, telefone: b.cliente_tel || (b.conversa_id && db.waChats[b.conversa_id] ? db.waChats[b.conversa_id].numero : ""), email: b.cliente_email, curso: b.produto, valor: b.valor, recebido: b.valor_recebido, forma: b.forma_pagamento, parcelas: b.parcelas, data: b.data, obs: b.observacao }, req.user);
    if (v.erro) return erro(res, 400, v.erro);
    const c = b.conversa_id ? db.waChats[b.conversa_id] : null;
    if (c && c.eng) {
      const ganho = eng.etapasIA().find((x) => x.tipo === "ganho");
      if (ganho) eng.moverEtapa(c, ganho.id, "venda registrada", "humano", req.user);
      c.eng.vendaEm = Date.now(); c.eng.valor = Number(b.valor) || c.eng.valor;
      eng.registrarAtividade(c, { tipo: "venda", autor: "humano", usuario: req.user, descricao: `Venda registrada: ${b.produto || ""}`, dados: { valor: Number(b.valor) || 0 } });
      salvar();
    }
    res.json({ ok: true, id: v.venda && v.venda.id, valor: Number(b.valor) || 0 });
  });
}
