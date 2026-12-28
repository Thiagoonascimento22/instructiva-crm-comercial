const TOKEN_KEY = "instructiva_crm_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}
export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

// v3.2: pipeline aberto no momento (o Pipeline tem vários, como na Clint)
let _pipeline = "principal";
export function setPipelineAtual(id) { _pipeline = id || "principal"; }
const qp = (p) => "?pipeline=" + encodeURIComponent(p || _pipeline);

async function req(method, url, body) {
  const headers = { "Content-Type": "application/json" };
  const t = getToken();
  if (t) headers.Authorization = "Bearer " + t;
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {}
  if (!res.ok) {
    const msg = (data && data.error) || "Erro " + res.status;
    const err = new Error(msg);
    err.status = res.status;
    err.dados = data;          // corpo da resposta (ex.: aviso de venda repetida)
    throw err;
  }
  return data;
}

export const api = {
  login: (login, senha) => req("POST", "/api/login", { login, senha }),
  me: () => req("GET", "/api/me"),
  getModulos: () => req("GET", "/api/modulos"),
  setModulos: (modulos) => req("PUT", "/api/modulos", { modulos }),
  updateMe: (dados) => req("PUT", "/api/me", dados),
  marcarNovidades: (versao) => req("POST", "/api/me/novidades", { versao }),

  listUsers: () => req("GET", "/api/users"),
  createUser: (dados) => req("POST", "/api/users", dados),
  updateUser: (id, dados) => req("PUT", "/api/users/" + id, dados),
  deleteUser: (id) => req("DELETE", "/api/users/" + id),
  desligarPrevia: (id) => req("GET", "/api/equipe/" + id + "/desligar"), // v3.9.2
  desligar: (id, paraId) => req("POST", "/api/equipe/" + id + "/desligar", { paraId }),

  listCards: (responsavel) =>
    req("GET", "/api/cards" + (responsavel ? "?responsavel=" + responsavel : "")),
  createCard: (dados) => req("POST", "/api/cards", dados),
  updateCard: (id, dados) => req("PUT", "/api/cards/" + id, dados),
  deleteCard: (id) => req("DELETE", "/api/cards/" + id),
  importCards: (dados) => req("POST", "/api/cards/import", dados),
  bulkCards: (dados) => req("POST", "/api/cards/bulk", dados),
  listVendedores: () => req("GET", "/api/vendedores"),

  // WhatsApp
  waConfig: () => req("GET", "/api/wa/config"),
  waSetConfig: (dados) => req("PUT", "/api/wa/config", dados),
  waMinha: () => req("GET", "/api/wa/minha"),
  waChats: (instance, q, arquivadas) =>
    req("GET", "/api/wa/chats" + (() => {
      const p = [instance ? "instance=" + encodeURIComponent(instance) : "", q ? "q=" + encodeURIComponent(q) : "", arquivadas ? "arquivadas=1" : ""].filter(Boolean);
      return p.length ? "?" + p.join("&") : "";
    })()),
  // v: carimbo da última versão vista — se nada mudou, volta só { mesmo: true }
  waChat: (id, v) => req("GET", "/api/wa/chats/" + id + (v ? "?v=" + encodeURIComponent(v) : "")),
  waChatsVersao: () => req("GET", "/api/wa/chats-versao"),
  waSendMidia: (id, dados) => req("POST", "/api/wa/chats/" + id + "/send-midia", dados),
  waArquivar: (id, arquivar) => req("POST", "/api/wa/chats/" + id + "/arquivar", { arquivar }),
  midiaUrl: (chatId, mid) => "/api/wa/midia/" + encodeURIComponent(chatId) + "/" + encodeURIComponent(mid),
  midiaBlob: async (chatId, mid) => {
    const t = getToken();
    const res = await fetch(api.midiaUrl(chatId, mid), { headers: t ? { Authorization: "Bearer " + t } : {} });
    if (!res.ok) { let e = "Erro " + res.status; try { const j = await res.json(); e = j.error || e; } catch (_) {} throw new Error(e); }
    return URL.createObjectURL(await res.blob());
  },
  waSend: (id, texto) => req("POST", "/api/wa/chats/" + id + "/send", { texto }),
  waEncerrar: (id, encerrar) => req("POST", "/api/wa/chats/" + id + "/encerrar", { encerrar }),
  nps: (desde, ate, vendedorId) => req("GET", `/api/nps?desde=${desde || 0}&ate=${ate || Date.now()}` + (vendedorId ? `&vendedorId=${encodeURIComponent(vendedorId)}` : "")),
  waIniciar: (dados) => req("POST", "/api/wa/iniciar", dados),
  waConnect: (instance) =>
    req("POST", "/api/wa/connect", { instance, publicUrl: window.location.origin }),
  waStatus: (instance) => req("GET", "/api/wa/status/" + instance),
  waInstanciasEvolution: () => req("GET", "/api/wa/instancias-evolution"),
  waLogout: (instance) => req("POST", "/api/wa/logout/" + instance),
  waDeleteInstance: (instance) => req("DELETE", "/api/wa/instance/" + instance),

  // IA
  iaEquipe: (desde, ate) => req("POST", "/api/ia/equipe", { desde: desde || 0, ate: ate || Date.now() }),
  iaVendedor: (id, desde, ate) => req("POST", "/api/ia/vendedor/" + id, { desde: desde || 0, ate: ate || Date.now() }),

  // Canal Oficial (WhatsApp Cloud API)
  ofNumeros: () => req("GET", "/api/oficial/numeros"),
  ofTokenGlobalStatus: () => req("GET", "/api/oficial/token-global"),
  ofSetTokenGlobal: (token) => req("POST", "/api/oficial/token-global", { token }),
  ofMetricas: (dias) => req("GET", "/api/oficial/metricas" + (dias ? "?dias=" + dias : "")),
  ofSalvarMetricas: (id, dados) => req("POST", "/api/oficial/numeros/" + id + "/metricas", dados),
  ofPuxarGastoMeta: (id, dias) => req("POST", "/api/oficial/numeros/" + id + "/gasto-meta", { dias }),
  ofLimites: () => req("GET", "/api/oficial/limites"),
  ofSetLimite: (id, dados) => req("POST", "/api/oficial/vendedores/" + id + "/limite", dados),
  ofMeuLimite: () => req("GET", "/api/oficial/meu-limite"),
  ofTemperatura: (dias) => req("GET", "/api/oficial/temperatura" + (dias ? "?dias=" + dias : "")),
  ofPuxarQualidade: (id) => req("POST", "/api/oficial/numeros/" + id + "/qualidade"),
  ofQualidadeTodos: () => req("POST", "/api/oficial/qualidade-todos"),
  ofCriarNumero: (dados) => req("POST", "/api/oficial/numeros", dados),
  ofEditarNumero: (id, dados) => req("PUT", "/api/oficial/numeros/" + id, dados),
  ofExcluirNumero: (id) => req("DELETE", "/api/oficial/numeros/" + id),
  ofRegistrarNumero: (id, pin) => req("POST", "/api/oficial/numeros/" + id + "/registrar", { pin }),
  ofAssinarWebhook: (id) => req("POST", "/api/oficial/numeros/" + id + "/assinar-webhook"),
  ofAssinarTodos: () => req("POST", "/api/oficial/assinar-todos"),
  ofDiagnostico: () => req("GET", "/api/oficial/diagnostico"),
  ofTemplates: (id) => req("GET", "/api/oficial/numeros/" + id + "/templates"),
  ofEnviarTemplate: (dados) => req("POST", "/api/oficial/enviar-template", dados),
  ofMeusNumeros: () => req("GET", "/api/oficial/meus-numeros"),
  // ---- Vendas (metas e lançamentos) ----
  vdPainel: (mes, pessoaId) => req("GET", "/api/vendas/painel?mes=" + (mes || "") + (pessoaId ? "&pessoaId=" + pessoaId : "")),
  vdLista: (mes, pessoaId) => req("GET", "/api/vendas?mes=" + (mes || "") + (pessoaId ? "&pessoaId=" + pessoaId : "")),
  vdPorPeriodo: (de, ate) => req("GET", "/api/vendas/por-periodo?de=" + de + "&ate=" + ate),
  vdCriar: (d) => req("POST", "/api/vendas", d),
  vdEditar: (id, d) => req("PUT", "/api/vendas/" + id, d),
  vdExcluir: (id) => req("DELETE", "/api/vendas/" + id),
  vdPessoas: () => req("GET", "/api/vendas/pessoas"),
  vdCursos: () => req("GET", "/api/vendas/cursos"),
  vdCriarCurso: (d) => req("POST", "/api/vendas/cursos", d),
  vdEditarCurso: (id, d) => req("PUT", "/api/vendas/cursos/" + id, d),
  vdRevisaoCursos: () => req("GET", "/api/vendas/cursos/revisao"),
  vdAplicarCursos: (mapa) => req("POST", "/api/vendas/cursos/aplicar", { mapa }),
  vdPessoaCriar: (d) => req("POST", "/api/vendas/pessoas", d),
  vdPessoaEditar: (id, d) => req("PUT", "/api/vendas/pessoas/" + id, d),
  vdPessoaExcluir: (id) => req("DELETE", "/api/vendas/pessoas/" + id),
  vdImportar: (d) => req("POST", "/api/vendas/importar", d),
  vdJuntarPessoas: (deId, paraId) => req("POST", "/api/vendas/pessoas/juntar", { deId, paraId }),
  vdIntegracao: () => req("GET", "/api/vendas/integracao"),
  vdNovaChave: () => req("POST", "/api/vendas/integracao/nova-chave"),
  aviso: () => req("GET", "/api/aviso"),
  salvarAviso: (d) => req("PUT", "/api/aviso", d),
  vdDuplicadas: (mes) => req("GET", "/api/vendas/duplicadas" + (mes ? "?mes=" + mes : "")),
  vdApelidos: () => req("GET", "/api/vendas/apelidos"),
  vdSalvarApelido: (nomeFora, pessoaId) => req("POST", "/api/vendas/apelidos", { nomeFora, pessoaId }),
  vdLimparMes: (mes) => req("POST", "/api/vendas/limpar-mes", { mes }),
  vdLimparMes: (mes) => req("POST", "/api/vendas/limpar-mes", { mes }),
  ofCriarTemplate: (id, dados) => req("POST", "/api/oficial/numeros/" + id + "/templates", dados),
  ofVendedoresLista: () => req("GET", "/api/oficial/vendedores-lista"),
  ofTransferirOutraUnidade: () => req("GET", "/api/ponte/transferir-lista"),
  ofLimparChats: (modo) => req("POST", "/api/oficial/chats/limpar", { modo }),
  ofVendedores: () => req("GET", "/api/oficial/vendedores"),
  ofEditarVendedor: (id, dados) => req("PUT", "/api/oficial/vendedores/" + id, dados),
  ofZerarContadores: () => req("POST", "/api/oficial/vendedores/zerar"),
  ofDisparar: (dados) => req("POST", "/api/oficial/disparar", dados),
  ofMidiaDisparo: (dados) => req("POST", "/api/oficial/midia-disparo", dados),
  ofCampanhas: (de, ate) => req("GET", "/api/oficial/campanhas" + ((de || ate) ? ("?de=" + (de || 0) + "&ate=" + (ate || 0)) : "")),
  ofRecontar: () => req("POST", "/api/oficial/campanhas/recontar"),
  ofExcluirCampanha: (id, apagarConversas) => req("DELETE", "/api/oficial/campanhas/" + id + (apagarConversas ? "?conversas=1" : "")),
  // v3.1: Engenharia de Vendas
  engConfig: () => req("GET", "/api/eng/config"),
  // v3.9: lista negra (quem xingou não recebe mais disparo)
  listaNegra: () => req("GET", "/api/lista-negra"),
  listaNegraPor: (telefone, nome, motivo) => req("POST", "/api/lista-negra", { telefone, nome, motivo }),
  listaNegraTirar: (chave) => req("DELETE", "/api/lista-negra/" + encodeURIComponent(chave)),
  listaNegraVarrer: (aplicar) => req("POST", "/api/lista-negra/varrer", { aplicar: !!aplicar }),
  engDistribuicao: () => req("GET", "/api/eng/distribuicao"),
  engPonte: () => req("GET", "/api/eng/ponte"),
  engPonteVendedor: (id, dados) => req("POST", "/api/eng/ponte/vendedor/" + encodeURIComponent(id), dados),
  iaAgentes: () => req("GET", "/api/ia/agentes"),
  engSalvarConfig: (dados) => req("PUT", "/api/eng/config", dados),
  engVendedores: () => req("GET", "/api/eng/vendedores"),
  engSalvarVendedor: (id, dados) => req("PUT", "/api/eng/vendedores/" + encodeURIComponent(id), dados),
  engMeusAvisos: () => req("GET", "/api/eng/meus-avisos"),
  engMinhaFila: () => req("GET", "/api/eng/minha-fila"),
  ondeIA: () => req("GET", "/api/eng/onde-ia"),
  // v3.8: conversa da IA da outra unidade (pela ponte), só pra ler
  iaConversa: (id) => req("GET", "/api/ia/conversas/" + encodeURIComponent(id) + "/mensagens"),
  iaMidiaBlob: async (chatId, mid) => {
    const t = getToken();
    const res = await fetch("/api/ia/conversas/" + encodeURIComponent(chatId) + "/midia/" + encodeURIComponent(mid), { headers: t ? { Authorization: "Bearer " + t } : {} });
    if (!res.ok) { let e = "Erro " + res.status; try { const j = await res.json(); e = j.error || e; } catch (_) {} throw new Error(e); }
    return URL.createObjectURL(await res.blob());
  },
  engAvisoLido: (id) => req("POST", "/api/eng/avisos/" + encodeURIComponent(id) + "/lido"),
  engPipeline: (dias, campanhaId) => req("GET", "/api/eng/pipeline?dias=" + (dias || 30) + (campanhaId ? "&campanhaId=" + encodeURIComponent(campanhaId) : "")),
  engMetricas: (dias, campanhaId) => req("GET", "/api/eng/metricas?dias=" + (dias || 30) + (campanhaId ? "&campanhaId=" + encodeURIComponent(campanhaId) : "")),
  // v3.3: análise completa pela IA e Cérebro da IA
  engRelatorio: (dados) => req("POST", "/api/eng/relatorio", dados),
  engRelatorios: () => req("GET", "/api/eng/relatorios"),
  engCerebro: () => req("GET", "/api/eng/cerebro"),
  engSalvarCerebro: (dados) => req("PUT", "/api/eng/cerebro", dados),
  engTestarModelo: (modelo) => req("POST", "/api/eng/cerebro/testar", { modelo }),
  engCatalogo: (q) => req("GET", "/api/eng/cerebro/catalogo?q=" + encodeURIComponent(q || "")),
  engSimular: (dados) => req("POST", "/api/eng/simular", dados),
  ofChats: (q, numeroId, campanhaId, vendedorId) =>
    req("GET", "/api/oficial/chats" + (() => {
      const p = [q ? "q=" + encodeURIComponent(q) : "", numeroId ? "numeroId=" + encodeURIComponent(numeroId) : "", campanhaId ? "campanhaId=" + encodeURIComponent(campanhaId) : "", vendedorId ? "vendedorId=" + encodeURIComponent(vendedorId) : ""].filter(Boolean);
      return p.length ? "?" + p.join("&") : "";
    })()),
  ofChatsVersao: () => req("GET", "/api/oficial/chats-versao"),
  iaCaixa: (q, grupo) => req("GET", "/api/ia/caixa?grupo=" + encodeURIComponent(grupo || "ia") + (q ? "&q=" + encodeURIComponent(q) : "")), // v3.8.1
  // v2.6: agenda + Google Agenda
  agendaConfig: () => req("GET", "/api/agenda/config"),
  agendaSalvarConfig: (dados) => req("PUT", "/api/agenda/config", dados),
  agendaConectar: () => req("GET", "/api/agenda/google/conectar"),
  agendaDesconectar: () => req("POST", "/api/agenda/google/desconectar"),
  agendaEventos: (de, ate, quem) => req("GET", "/api/agenda/eventos?de=" + de + "&ate=" + ate + "&quem=" + encodeURIComponent(quem || "eu")),
  agendaDoLead: (leadId) => req("GET", "/api/agenda/eventos?leadId=" + encodeURIComponent(leadId)),
  agendaProximos: () => req("GET", "/api/agenda/proximos"),
  agendaLeads: (q) => req("GET", "/api/agenda/leads?q=" + encodeURIComponent(q)),
  agendaCriar: (dados) => req("POST", "/api/agenda/eventos", dados),
  agendaEditar: (id, dados) => req("PUT", "/api/agenda/eventos/" + encodeURIComponent(id), dados),
  agendaExcluir: (id) => req("DELETE", "/api/agenda/eventos/" + encodeURIComponent(id)),
  ofChat: (id, v) => req("GET", "/api/oficial/chats/" + encodeURIComponent(id) + (v ? "?v=" + encodeURIComponent(v) : "")),
  // busca dentro das mensagens (igual ao WhatsApp)
  ofBusca: (q, numeroId, vendedorId) => req("GET", "/api/oficial/busca?q=" + encodeURIComponent(q) + (numeroId ? "&numeroId=" + encodeURIComponent(numeroId) : "") + (vendedorId ? "&vendedorId=" + encodeURIComponent(vendedorId) : "")),
  ofEnviar: (id, texto) => req("POST", "/api/oficial/chats/" + encodeURIComponent(id) + "/send", { texto }),
  ofEnviarMidia: (id, dados) => req("POST", "/api/oficial/chats/" + encodeURIComponent(id) + "/midia", dados),
  ofStats: (desde, ate) => req("GET", "/api/oficial/stats?desde=" + (desde || 0) + "&ate=" + (ate || Date.now())),
  ofIAPendentes: () => req("GET", "/api/oficial/ia-pendentes"),
  ofResponderPendentes: () => req("POST", "/api/oficial/ia-responder-pendentes", {}),
  ofMidiaUrl: (chatId, mid) => "/api/oficial/chats/" + encodeURIComponent(chatId) + "/midia/" + encodeURIComponent(mid),
  ofMidiaBlob: async (chatId, mid) => {
    const t = getToken();
    const res = await fetch(api.ofMidiaUrl(chatId, mid), { headers: t ? { Authorization: "Bearer " + t } : {} });
    if (!res.ok) { let e = "Erro " + res.status; try { const j = await res.json(); e = j.error || e; } catch (_) {} throw new Error(e); }
    return URL.createObjectURL(await res.blob());
  },
  ofAtribuir: (id, vendedorId) => req("POST", "/api/oficial/chats/" + encodeURIComponent(id) + "/atribuir", { vendedorId }),
  ofEncerrar: (id) => req("POST", "/api/oficial/chats/" + encodeURIComponent(id) + "/encerrar", { encerrar: true }),
  ofWebhookInfo: (base) => req("GET", "/api/oficial/webhook-info?base=" + encodeURIComponent(base || "")),
  ofGetReenvio: () => req("GET", "/api/oficial/webhook-reenvio"),
  ofSetReenvio: (urls) => req("PUT", "/api/oficial/webhook-reenvio", { urls }),
  ofInstagram: () => req("GET", "/api/oficial/instagram"),
  ofSalvarInstagram: (dados) => req("PUT", "/api/oficial/instagram", dados),

  // IAs do Canal Oficial (cérebro)
  ofRetomarCampanha: (id) => req("POST", "/api/oficial/campanhas/" + id + "/retomar"),
  ofRedispararCampanha: (id) => req("POST", "/api/oficial/campanhas/" + id + "/redisparar"),
  ofCRM: (p) => req("GET", "/api/oficial/crm" + qp(p)),
  ofCRMDesde: (desde) => req("GET", "/api/oficial/crm" + qp() + "&desde=" + (Number(desde) || 0)), // v3.3: só o que mudou
  ofPipelines: () => req("GET", "/api/oficial/pipelines"),
  ofPipelineCriar: (nome) => req("POST", "/api/oficial/pipelines", { nome }),
  ofPipelineRenomear: (id, nome) => req("PUT", "/api/oficial/pipelines/" + encodeURIComponent(id), { nome }),
  ofPipelineApagar: (id) => req("DELETE", "/api/oficial/pipelines/" + encodeURIComponent(id)),
  ofCrmCriar: (dados) => req("POST", "/api/oficial/crm/lead" + qp(), dados),
  ofCrmEditar: (id, dados) => req("PUT", "/api/oficial/crm/lead/" + id, dados),
  ofRespostasRapidas: () => req("GET", "/api/oficial/respostas-rapidas"),
  ofSalvarRespostasRapidas: (lista) => req("PUT", "/api/oficial/respostas-rapidas", { lista }),
  ofLeadPorTelefone: (tel) => req("GET", "/api/oficial/crm/lead-por-telefone?tel=" + encodeURIComponent(tel || "")),
  ofCrmLead: (id) => req("GET", "/api/oficial/crm/lead/" + id),
  ofCrmVersao: () => req("GET", "/api/oficial/crm/versao" + qp()),
  ofCrmNota: (id, texto) => req("POST", "/api/oficial/crm/lead/" + id + "/nota", { texto }),
  ofCrmExcluir: (id) => req("DELETE", "/api/oficial/crm/lead/" + id),
  ofCrmVendedores: (ids) => req("POST", "/api/oficial/crm/vendedores", { ids }),
  // Leads da base (v2.9)
  ofBaseDistribuir: (dados) => req("POST", "/api/oficial/base/distribuir", dados),
  ofBaseRendimento: (semana) => req("GET", "/api/oficial/base/rendimento" + (semana ? "?semana=" + encodeURIComponent(semana) : "")),
  ofBaseLeads: (semana, vendedorId) => {
    const p = [semana ? "semana=" + encodeURIComponent(semana) : "", vendedorId ? "vendedorId=" + encodeURIComponent(vendedorId) : ""].filter(Boolean);
    return req("GET", "/api/oficial/base/leads" + (p.length ? "?" + p.join("&") : ""));
  },
  ofBaseRemover: (ids, excluir) => req("POST", "/api/oficial/base/remover", { ids, excluir }),
  ofAcessoVend: () => req("GET", "/api/oficial/acesso-vendedor"),
  // v3.3: telas de cada vendedor
  minhasTelas: () => req("GET", "/api/oficial/minhas-telas"),
  telasVendedores: () => req("GET", "/api/oficial/telas-vendedores"),
  salvarTelasVendedor: (id, telas) => req("PUT", "/api/oficial/telas-vendedores/" + id, { telas }),
  salvarTelaTodos: (tela, valor) => req("PUT", "/api/oficial/telas-vendedores", { tela, valor }),
  ofSetAcessoVend: (acessoVend) => req("PUT", "/api/oficial/acesso-vendedor", { acessoVend }),
  ofReservaListas: () => req("GET", "/api/oficial/reserva"),
  ofReservaCriar: (dados) => req("POST", "/api/oficial/reserva", dados),
  ofReservaEditar: (id, dados) => req("PUT", "/api/oficial/reserva/" + id, dados),
  ofReservaExcluir: (id) => req("DELETE", "/api/oficial/reserva/" + id),
  ofReservaHistorico: (id) => req("GET", "/api/oficial/reserva/" + id + "/historico"),
  ofAtendeCfg: () => req("GET", "/api/oficial/atende"),
  ofAtendeSalvar: (dados) => req("PUT", "/api/oficial/atende", dados),
  ofAtendeLigar: (dados) => req("POST", "/api/oficial/atende/ligar", dados),
  ofAtendeSincronizar: (desde) => req("POST", "/api/oficial/atende/sincronizar", { desde }),
  ofAtendeSincronizarAuto: () => req("POST", "/api/oficial/atende/sincronizar-auto", {}),
  ofAtendeResumoLigacao: (chatId, callid) => req("POST", "/api/oficial/atende/resumo-ligacao", { chatId, callid }),
  ofAtendeDiagnostico: () => req("GET", "/api/oficial/atende/diagnostico"),
  ofDiagnosticoLeads: () => req("GET", "/api/oficial/diagnostico-leads"),
  ofAtendeVoipStatus: () => req("GET", "/api/oficial/atende/voip-status"),
  ofChatObsAdd: (id, texto) => req("POST", "/api/oficial/chats/" + id + "/observacao", { texto }),
  ofChatObsList: (id) => req("GET", "/api/oficial/chats/" + id + "/observacoes"),
  ofAtendeTestar: (dados) => req("POST", "/api/oficial/atende/testar", dados),
  ofCrmEtapaCriar: (dados) => req("POST", "/api/oficial/crm/etapa" + qp(), dados),
  ofCrmEtapaEditar: (k, dados) => req("PUT", "/api/oficial/crm/etapa/" + k + qp(), dados),
  ofCrmEtapaExcluir: (k) => req("DELETE", "/api/oficial/crm/etapa/" + k + qp()),
  ofCrmImportar: (dados) => req("POST", "/api/oficial/crm/importar", dados),
  ofCrmLoteAtribuir: (dados) => req("POST", "/api/oficial/crm/lote/atribuir", dados),
  ofCrmLoteEtapa: (dados) => req("POST", "/api/oficial/crm/lote/etapa", dados),
  ofCrmLoteExcluir: (dados) => req("POST", "/api/oficial/crm/lote/excluir", dados),
  ofDesempenho: (mes, inclui) => req("GET", "/api/oficial/desempenho?" + (mes ? "mes=" + mes : "") + (inclui ? "&incluirOcultos=1" : "")),
  ofSetCargoFaixa: (id, dados) => req("PUT", "/api/oficial/desempenho/" + id + "/cargo-faixa", dados),
  ofSetPontos: (id, dados) => req("PUT", "/api/oficial/desempenho/" + id + "/pontos", dados),
  ofOcultarVend: (id, oculto) => req("PUT", "/api/oficial/desempenho/" + id + "/ocultar", { oculto }),
  ofSetComissao: (id, dados) => req("PUT", "/api/oficial/desempenho/" + id + "/comissao", dados),
  ofLigarPessoa: (id, pessoaId) => req("PUT", "/api/oficial/desempenho/" + id + "/pessoa", { pessoaId }),
  ofEtapas: () => req("GET", "/api/oficial/etapas"),
  ofSetEtapaChat: (id, etapa) => req("POST", "/api/oficial/chats/" + id + "/etapa", { etapa }),
  ofReordenarEtapas: (ordem) => req("POST", "/api/oficial/crm/etapas/ordem" + qp(), { ordem }),
  ofDisparoMetricas: (de, ate) => req("GET", "/api/oficial/disparo-metricas" + (de || ate ? "?de=" + (de || 0) + "&ate=" + (ate || 0) : "")),
  ofLimparDisparos: () => req("POST", "/api/oficial/limpar-disparos", {}),
  ofCustos: (modo, ref) => req("GET", "/api/oficial/custos?modo=" + encodeURIComponent(modo || "dia") + (ref ? "&ref=" + encodeURIComponent(ref) : "")),
  ofCustosPreco: (body) => req("PUT", "/api/oficial/custos/preco", body),
  ofAnaliseIA: (vendedorId, de, ate) => req("POST", "/api/oficial/analise-ia", { vendedorId, de, ate }),
  ofRelatorioIA: (tipo, de, ate, vendedorId, vendedorIds) => req("POST", "/api/oficial/relatorio-ia", { tipo, de, ate, vendedorId, vendedorIds }),
  ofAutoavaliacoes: () => req("GET", "/api/oficial/autoavaliacoes"),
  ofIAGlobal: () => req("GET", "/api/oficial/ia-global"),
  ofSetIAGlobal: (ativa) => req("POST", "/api/oficial/ia-global", { ativa }),
  ofPausarTodasAtuais: () => req("POST", "/api/oficial/chats/pausar-todas-atuais"),
  // monta a URL de download da base de conhecimento (token vai na query)

  // Monitoria
  horario: () => req("GET", "/api/horario"),
  setHorario: (h) => req("PUT", "/api/horario", h),
  monitoria: (desde, ate) => req("GET", `/api/monitoria?desde=${desde || 0}&ate=${ate || Date.now()}`),
  monitoriaVendedor: (id, desde, ate) => req("GET", `/api/monitoria/vendedor/${id}?desde=${desde || 0}&ate=${ate || Date.now()}`),
  monitoriaEvolucao: (desde, ate, vendedorId) => req("GET", `/api/monitoria/evolucao?desde=${desde || 0}&ate=${ate || Date.now()}${vendedorId ? "&vendedorId=" + vendedorId : ""}`),

  // Solicitações de suporte
  solicitacoes: (status) => req("GET", "/api/solicitacoes" + (status ? "?status=" + encodeURIComponent(status) : "")),
  criarSolicitacao: (dados) => req("POST", "/api/solicitacoes", dados),
  enviarMensagemSolic: (id, texto, anexo) => req("POST", "/api/solicitacoes/" + id + "/mensagem", { texto, anexo }),
  abrirChatAnexo: async (id, anexoId) => {
    const win = window.open("", "_blank");
    try {
      const t = getToken();
      const r = await fetch("/api/solicitacoes/" + id + "/chat-anexo/" + anexoId, { headers: t ? { Authorization: "Bearer " + t } : {} });
      if (!r.ok) { let msg = ""; try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (_) {} if (!msg) msg = "não foi possível abrir o anexo (erro " + r.status + ")"; throw new Error(msg); }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      if (win) { win.location.href = url; }
      else {
        const cd = r.headers.get("content-disposition") || "";
        const mm = cd.match(/filename="?([^"]+)"?/);
        const a = document.createElement("a");
        a.href = url; a.download = mm ? mm[1] : "arquivo";
        document.body.appendChild(a); a.click(); a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { if (win) win.close(); throw e; }
  },
  marcarChatVisto: (id) => req("POST", "/api/solicitacoes/" + id + "/visto"),
  sincronizarSolic: (id) => req("GET", "/api/solicitacoes/" + id + "/sync"),
  excluirSolicitacao: (id) => req("DELETE", "/api/solicitacoes/" + id),
  statusSolicitacao: (id, status, resposta) => req("PATCH", "/api/solicitacoes/" + id, { status, resposta }),
  marcarSolicitacoesVistas: () => req("POST", "/api/solicitacoes/marcar-vistas"),
  solicitacoesRelatorio: (desde, ate) => req("GET", `/api/solicitacoes/relatorio?desde=${desde || 0}&ate=${ate || Date.now()}`),
  solicitacoesIA: (desde, ate) => req("GET", `/api/solicitacoes/ia?desde=${desde || 0}&ate=${ate || Date.now()}`),

  vdAnalise: (mes, de, ate) => req("GET", "/api/vendas/analise?mes=" + encodeURIComponent(mes || "") +
    (de && ate ? "&de=" + de + "&ate=" + ate : "")),

  /* Repasse de leads em massa */
  ofRepassePrevia: (todos) => req("GET", "/api/oficial/repasse/previa" + (todos ? "?todos=1" : "")),
  ofRepasse: (dados) => req("POST", "/api/oficial/repasse", dados),
  ofCampDonos: (id) => req("GET", "/api/oficial/campanhas/" + id + "/donos"),
  ofCampTransferir: (id, vendedorId, soSemDono) => req("POST", "/api/oficial/campanhas/" + id + "/transferir", { vendedorId, soSemDono }),

  /* Análise de atendimento (só dono) */
  atdMetricas: (dias, de, ate) => req("GET", "/api/atendimento/metricas?dias=" + dias + (de && ate ? "&de=" + de + "&ate=" + ate : "")),
  atdAnalisar: (id, dias, de, ate) => req("POST", "/api/atendimento/analisar/" + id + "?dias=" + dias + (de && ate ? "&de=" + de + "&ate=" + ate : "")),
  atdAnalises: () => req("GET", "/api/atendimento/analises"),
  atdAnalisarEquipe: (dias, de, ate) => req("POST", "/api/atendimento/analisar-equipe?dias=" + dias + (de && ate ? "&de=" + de + "&ate=" + ate : "")),

  /* Recados do time */
  recadoMeu: () => req("GET", "/api/recados/meu"),
  recadoVisto: () => req("POST", "/api/recados/visto"),
  recadosConfig: () => req("GET", "/api/recados/config"),
  recadoSalvar: (userId, dados) => req("PUT", "/api/recados/config/" + userId, dados),
  recadosAtivo: (ativo) => req("PUT", "/api/recados/ativo", { ativo }),
  recadoReenviar: (userId) => req("POST", "/api/recados/reenviar", { userId }),
};
