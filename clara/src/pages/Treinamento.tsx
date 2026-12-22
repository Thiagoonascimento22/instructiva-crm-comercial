// Treinar a IA: tudo num lugar só. Quem ela é, o que sabe, como vende, automações e ajustes,
// com o nível do treinamento, sugestões prontas e o simulador sempre ao lado.
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bot, UserRound, MessageCircleHeart, GraduationCap, BookOpen, HelpCircle, Route, ShieldCheck, MessagesSquare, Users, Repeat, SlidersHorizontal,
  CheckCircle2, ArrowLeft, ArrowRight, Eye, Loader2, Check, Lock, MessageSquare, Lightbulb, Wand2, Sparkles, Search, School,
  Plus, Smartphone, Megaphone, Star, Trash2, Brain,
} from 'lucide-react';
import Cerebro from '../components/Cerebro';
import PreencherComIA, { CAMPOS_ESCOLA } from '../components/PreencherComIA';
import { api } from '../api';
import { Modal, useToast, LinkCrm } from '../util';
import { Pagina, Selo, Campo, Aviso, Vazio, Esqueleto, Interruptor } from '../ui';
import { PLAYBOOK, partesModelo, validar, Grupo, Chave, ListaPares, FollowupEAudio, Simulador } from './Agentes';
import { AbaConteudo, Produtos, Lacunas, Testar, ModalSite, ModalTexto, MenuAdicionar, type Opcao } from './Conhecimento';
import type { Ctx } from '../App';

type Icone = ComponentType<{ size?: number; className?: string }>;
type IdEtapa = 'identidade' | 'tom' | 'escola' | 'cursos' | 'materiais' | 'lacunas' | 'vender' | 'regras' | 'exemplos' | 'sdr' | 'automacao' | 'cerebro' | 'avancado';
type Etapa = { id: IdEtapa; nome: string; icone: Icone; resumo: string; titulo: string; explicacao: string };

const GRUPOS: { titulo: string; etapas: Etapa[] }[] = [
  { titulo: 'Quem ela é', etapas: [
    { id: 'identidade', nome: 'Identidade', icone: UserRound, resumo: 'Nome, empresa e objetivo', titulo: 'Quem é a sua IA',
      explicacao: 'O nome que ela usa com o cliente, de qual empresa ela é e aonde ela tenta levar cada conversa.' },
    { id: 'tom', nome: 'Jeito de falar', icone: MessageCircleHeart, resumo: 'Tom de voz e escrita', titulo: 'Jeito de falar',
      explicacao: 'Como ela escreve no WhatsApp: tom, tamanho das mensagens, emojis. É o que faz parecer gente do seu time.' },
  ] },
  { titulo: 'O que ela sabe', etapas: [
    { id: 'escola', nome: 'Sobre a escola', icone: School, resumo: 'Aulas, pagamento, matrícula, FAQ', titulo: 'Tudo sobre a escola',
      explicacao: 'A ficha oficial que a IA sabe de cor: quem vocês são, como são as aulas, pagamento, matrícula, políticas, links e as perguntas mais comuns. Não precisa de arquivo.' },
    { id: 'cursos', nome: 'Cursos e preços', icone: GraduationCap, resumo: 'Catálogo oficial', titulo: 'Cursos, preços e ofertas',
      explicacao: 'A fonte oficial de preço, parcelamento e link de pagamento. A IA nunca fala um valor que não esteja aqui.' },
    { id: 'materiais', nome: 'Materiais da escola', icone: BookOpen, resumo: 'Arquivos, site e FAQ', titulo: 'Materiais da escola',
      explicacao: 'Tudo que ela pode consultar antes de responder: apostilas, conteúdo dos cursos, perguntas frequentes, políticas e o site.' },
    { id: 'lacunas', nome: 'Dúvidas sem resposta', icone: HelpCircle, resumo: 'O que ela não soube', titulo: 'Dúvidas que ela não soube responder',
      explicacao: 'Perguntas reais de clientes que não estavam na base. Responda uma vez e ela aprende para todas as conversas.' },
  ] },
  { titulo: 'Como ela vende', etapas: [
    { id: 'vender', nome: 'Roteiro de vendas', icone: Route, resumo: 'Da abertura ao fechamento', titulo: 'Roteiro de vendas',
      explicacao: 'Como conduzir a venda, etapa por etapa, do primeiro “oi” até a matrícula. Escreva como você explicaria para um vendedor novo.' },
    { id: 'regras', nome: 'Regras e limites', icone: ShieldCheck, resumo: 'Sempre, nunca e humano', titulo: 'Regras e limites',
      explicacao: 'O que ela faz em toda conversa, o que ela nunca faz, quando chamar alguém da equipe e o que anotar no CRM.' },
    { id: 'exemplos', nome: 'Exemplos de conversa', icone: MessagesSquare, resumo: 'Respostas ideais', titulo: 'Exemplos de conversa',
      explicacao: 'Mensagens de cliente com a resposta ideal. A IA imita o estilo dessas respostas, então use conversas boas do seu time.' },
  ] },
  { titulo: 'Automação', etapas: [
    { id: 'sdr', nome: 'SDR e vendedores', icone: Users, resumo: 'Qualificar e passar', titulo: 'SDR: qualificar e passar para vendedores',
      explicacao: 'A IA faz as perguntas de qualificação, dá nota a cada lead e passa os interessados para um vendedor da fila, que continua a conversa.' },
    { id: 'automacao', nome: 'Follow-up e áudio', icone: Repeat, resumo: 'Retomar e responder com voz', titulo: 'Follow-up e áudio',
      explicacao: 'Retomar sozinha quem parou de responder e responder áudio com áudio.' },
  ] },
  { titulo: 'Ajustes', etapas: [
    { id: 'cerebro', nome: 'Cérebro da IA', icone: Brain, resumo: 'GPT, Gemini, Claude e outras', titulo: 'Cérebro da IA',
      explicacao: 'Qual inteligência esta IA usa para conversar (GPT, Gemini, Claude, DeepSeek, Grok…), qual faz as análises, as chaves e quanto já foi gasto no mês. Pode trocar quando quiser.' },
    { id: 'avancado', nome: 'Avançado', icone: SlidersHorizontal, resumo: 'Ligar, ritmo e horário', titulo: 'Ajustes avançados',
      explicacao: 'Ligar e desligar a IA, tempo para juntar mensagens, horário de silêncio e instruções extras.' },
  ] },
];
const ETAPAS = GRUPOS.flatMap(g => g.etapas.map(e => ({ ...e, grupo: g.titulo })));

/** Sugestões prontas para uma escola de cursos técnicos (só preenchem o que estiver vazio) */
const SUGESTOES: Record<string, string> = {
  'config.tom': 'Próxima, animada e confiante. Trata por “você” e fala como uma consultora que entende de eletrônica, sem gírias exageradas.',
  'config.como_escreve': 'Mensagens curtas, como no WhatsApp: no máximo 3 frases por mensagem e 1 pergunta por vez. No máximo 1 emoji por mensagem. Sem listas longas.',
  'config.playbook.abertura': 'Cumprimente pelo nome (se souber), apresente-se e pergunte o que a pessoa procura ou qual equipamento quer aprender a consertar. Uma pergunta só.',
  'config.playbook.qualificacao': 'Descubra, uma coisa por vez: se já trabalha com eletrônica ou está começando; qual equipamento ou área quer dominar; se quer renda extra ou abrir o próprio negócio; quando quer começar. Comente cada resposta antes da próxima pergunta.',
  'config.playbook.apresentacao': 'Ligue o curso ao que a pessoa contou: o que ela vai conseguir fazer, quanto pode ganhar com consertos, aulas práticas e suporte. Use só dados do catálogo e da base. No máximo 3 benefícios por mensagem.',
  'config.playbook.preco': 'Fale de preço só depois de entender o interesse e mostrar o valor do curso. Mostre primeiro o parcelado, depois o à vista, e mande o link de pagamento do catálogo. Nunca invente preço nem condição.',
  'config.playbook.objecoes': '“Está caro”: compare com quanto ela ganha em 1 ou 2 consertos e lembre do parcelamento. “Vou pensar”: pergunte qual dúvida ficou. “Não tenho tempo”: as aulas são gravadas e no ritmo dela. Sempre termine com uma pergunta.',
  'config.playbook.fechamento': 'Quando a pessoa mostrar interesse, mande o link de pagamento do curso certo e ofereça ajuda para concluir. Confirme a forma de pagamento e avise que o acesso chega no e-mail.',
  'config.playbook.recuperacao': 'Se a pessoa parou de responder, retome com uma pergunta curta sobre o que ela tinha contado, sem pressão. Se ela recusou, agradeça e deixe a porta aberta.',
  'config.sempre': 'Perguntar o objetivo da pessoa antes de falar de preço.\nUsar só preços, links e condições do catálogo.\nTerminar cada mensagem com uma pergunta ou um próximo passo.',
  'config.nunca': 'Inventar preço, desconto, prazo ou condição que não esteja no catálogo.\nPrometer emprego ou renda garantida.\nFalar mal de outras escolas.',
  'config.escalacao.quando': 'Pedido de boleto ou nota fiscal, reclamação, aluno já matriculado com problema de acesso, pedido de reembolso, ou quando a pessoa pedir para falar com alguém.',
  'config.escalacao.mensagem': 'Vou chamar alguém do nosso time para te ajudar com isso agora mesmo, tá? 😊',
};
const SUGESTOES_DA_ETAPA: Partial<Record<IdEtapa, string[]>> = {
  tom: ['config.tom', 'config.como_escreve'],
  vender: PLAYBOOK.map(([k]) => `config.playbook.${k}`),
  regras: ['config.sempre', 'config.nunca', 'config.escalacao.quando', 'config.escalacao.mensagem'],
};
const TONS_PRONTOS = [
  ['Próxima e animada', 'Próxima, animada e confiante. Trata por “você”, usa linguagem simples e um emoji de vez em quando.'],
  ['Profissional e direta', 'Profissional, educada e objetiva. Trata por “você”, vai direto ao ponto e evita emojis.'],
  ['Técnica e didática', 'Didática, paciente e técnica na medida certa. Explica termos de eletrônica com exemplos do dia a dia.'],
] as const;

const preenchido = (x: any) => String(x ?? '').trim().length > 0;

/** Quanto cada parte está treinada (0 a máximo) e o que falta */
function avaliar(sel: any, resumo: any) {
  const c = sel?.config || {};
  const playbook = PLAYBOOK.filter(([k]) => preenchido(c.playbook?.[k])).length;
  const produtos = resumo?.produtos ?? 0;
  const materiais = Math.max(0, (resumo?.documentos ?? 0) - (produtos > 0 ? 1 : 0));
  const exemplos = (c.exemplos || []).filter((x: any) => preenchido(x.contato) && preenchido(x.resposta)).length;
  const lacunas = resumo?.lacunas ?? 0;
  const escola = ['sobre', 'modalidade', 'certificado', 'pagamento', 'matricula', 'garantia', 'unidades', 'horario', 'links'].filter(k => preenchido(c.escola?.[k])).length;
  const faq = (c.faq || []).filter((x: any) => preenchido(x.pergunta) && preenchido(x.resposta)).length;
  const r: Partial<Record<IdEtapa, { pontos: number; max: number; dica: string }>> = {
    identidade: { pontos: (preenchido(c.persona?.nome) ? 3 : 0) + (preenchido(c.persona?.quem_e) ? 3 : 0) + (preenchido(c.persona?.objetivo) ? 4 : 0), max: 10, dica: 'Diga quem ela é e qual o objetivo de cada conversa.' },
    tom: { pontos: (preenchido(c.tom) ? 5 : 0) + (preenchido(c.como_escreve) ? 5 : 0), max: 10, dica: 'Defina o tom de voz e como ela escreve.' },
    escola: { pontos: Math.round((Math.min(6, escola) / 6) * 11) + (faq >= 3 ? 4 : faq >= 1 ? 2 : 0), max: 15, dica: escola < 6 ? 'Preencha a ficha da escola: aulas, certificado, pagamento e matrícula.' : 'Cadastre pelo menos 3 perguntas frequentes.' },
    cursos: { pontos: produtos >= 3 ? 15 : produtos >= 1 ? 10 : 0, max: 15, dica: produtos ? 'Cadastre os outros cursos que vocês vendem.' : 'Cadastre os cursos com preço e link de pagamento.' },
    materiais: { pontos: materiais >= 3 ? 10 : materiais >= 1 ? 6 : 0, max: 10, dica: materiais ? 'Adicione mais materiais: FAQ, políticas, conteúdo dos cursos.' : 'Suba apostilas, FAQ ou importe o site da escola.' },
    lacunas: { pontos: lacunas === 0 ? 5 : 0, max: 5, dica: `Responda ${lacunas} ${lacunas === 1 ? 'dúvida' : 'dúvidas'} que ela não soube.` },
    vender: { pontos: Math.round((playbook / PLAYBOOK.length) * 15), max: 15, dica: 'Complete o roteiro de vendas, principalmente preço e objeções.' },
    regras: { pontos: (preenchido(c.sempre) ? 3 : 0) + (preenchido(c.nunca) ? 3 : 0) + (preenchido(c.escalacao?.quando) ? 4 : 0), max: 10, dica: 'Diga o que ela sempre faz, o que nunca faz e quando chamar alguém.' },
    exemplos: { pontos: Math.round((Math.min(3, exemplos) / 3) * 10), max: 10, dica: 'Cole pelo menos 3 boas respostas do seu time.' },
  };
  const total = Object.values(r).reduce((s, x) => s + (x?.pontos || 0), 0);
  const falta = (Object.entries(r) as [IdEtapa, { pontos: number; max: number; dica: string }][])
    .filter(([, x]) => x.pontos < x.max).sort((a, b) => (b[1].max - b[1].pontos) - (a[1].max - a[1].pontos));
  return { etapas: r, total, proxima: falta[0] ? { id: falta[0][0], dica: falta[0][1].dica } : null };
}
const NIVEIS = [[90, 'Pronta para vender'], [70, 'Bem treinada'], [40, 'Aprendendo'], [0, 'Começando']] as const;
const nivel = (p: number) => NIVEIS.find(([m]) => p >= m)![1];

export default function Treinamento({ ctx }: { ctx: Ctx }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [agentes, setAgentes] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [alterado, setAlterado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [modelos, setModelos] = useState<any[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState('');
  const [resumo, setResumo] = useState<any>(null);
  const [testando, setTestando] = useState(false); // simulador em telas menores
  const [preencher, setPreencher] = useState(false);
  const [versaoCursos, setVersaoCursos] = useState(0);
  const [novaIA, setNovaIA] = useState(false);
  const admin = ctx.empresa.papel === 'admin';
  // v3.8: gerente da outra unidade (pela ponte): muda o treino, mas não liga/desliga, não cria/apaga IA nem mexe no cérebro
  const visitante = !!ctx.empresa.visitante;
  const rolagem = useRef<HTMLDivElement>(null);

  const carregarResumo = useCallback(() => api('/api/conhecimento/resumo/geral').then(setResumo).catch(() => {}), []);
  /** Recarrega as IAs (com onde cada uma atende) e abre a pedida, senão a padrão */
  const carregarAgentes = useCallback((abrir?: string) => api('/api/agentes').then((l: any[]) => {
    setAgentes(l); setSel(l.find(a => a.id === abrir) || l.find(a => a.padrao) || l[0]); setAlterado(false);
  }), []);
  useEffect(() => {
    carregarAgentes().catch(e => setErro(e.message)).finally(() => setCarregado(true));
    api('/api/agentes/modelos').then(setModelos).catch(() => {});
    carregarResumo();
  }, [carregarResumo, carregarAgentes]);
  useEffect(() => {
    if (!alterado) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [alterado]);

  const avaliacao = useMemo(() => avaliar(sel, resumo), [sel, resumo]);
  const pedida = params.get('etapa') as IdEtapa | null;
  const etapa: IdEtapa = pedida && ETAPAS.some(e => e.id === pedida) && !(visitante && pedida === 'cerebro') ? pedida : 'identidade';
  const irPara = (id: IdEtapa) => { setParams(p => { const n = new URLSearchParams(p); n.set('etapa', id); return n; }, { replace: true }); rolagem.current?.scrollTo({ top: 0 }); };

  const mudar = (caminho: string, valor: any) => {
    setAlterado(true);
    setSel((a: any) => {
      const novo = structuredClone(a);
      const partes = caminho.split('.');
      let o = novo; for (const p of partes.slice(0, -1)) o = o[p] ??= {};
      o[partes.at(-1)!] = valor;
      return novo;
    });
  };
  const v = (caminho: string) => caminho.split('.').reduce((o: any, p) => o?.[p], sel) ?? '';

  async function salvar() {
    const problema = validar(sel);
    if (problema) { irPara(problema.aba === 'identidade' ? 'identidade' : 'avancado'); toast({ titulo: 'Confira antes de salvar', texto: problema.texto, tipo: 'erro' }); return; }
    setSalvando(true);
    try {
      const { nome, modelo, config, instrucoes_extra, buffer_segundos, max_historico, silencio_inicio, silencio_fim, ativo } = sel;
      const a = await api(`/api/agentes/${sel.id}`, { metodo: 'PATCH', corpo: { nome, modelo, config, instrucoes_extra, buffer_segundos: Number(buffer_segundos), max_historico: Number(max_historico),
        silencio_inicio: silencio_inicio === '' || silencio_inicio == null ? null : Number(silencio_inicio), silencio_fim: silencio_fim === '' || silencio_fim == null ? null : Number(silencio_fim), ativo } });
      setSel(a); setAgentes(l => l.map(x => x.id === a.id ? { ...x, ...a } : x)); setAlterado(false);
      toast({ titulo: 'Treinamento salvo', texto: 'A IA já usa a nova versão nas próximas respostas.', tipo: 'ok' });
    } catch (e: any) { toast({ titulo: 'Não deu para salvar', texto: e.message, tipo: 'erro' }); }
    finally { setSalvando(false); }
  }
  async function verPrompt() {
    try { setPrompt((await api(`/api/agentes/${sel.id}/prompt`)).prompt); }
    catch (e: any) { toast({ titulo: 'Não deu para montar o prompt', texto: e.message, tipo: 'erro' }); }
  }
  function trocarAgente(id: string) {
    if (alterado && !confirm('Esta IA tem alterações não salvas. Trocar e descartar as alterações?')) return;
    setSel(agentes.find(a => a.id === id)); setAlterado(false);
  }
  function abrirNovaIA() {
    if (alterado && !confirm('Esta IA tem alterações não salvas. Criar outra e descartar as alterações?')) return;
    setNovaIA(true);
  }
  /** Liga/desliga NA HORA (não depende de salvar o treinamento) */
  async function ligarIA(a: any, valor: boolean) {
    if (!admin) return;
    const texto = valor
      ? `Ligar a IA "${a.nome}"?\n\nEla passa a conversar com quem responder aos disparos feitos com ela. As outras conversas não mudam.`
      : `Desligar a IA "${a.nome}"?\n\nEla para de responder na hora. Quem escrever depois segue para o rodízio normal dos vendedores.`;
    if (!confirm(texto)) return;
    try {
      const r = await api(`/api/agentes/${a.id}`, { metodo: 'PATCH', corpo: { ativo: valor } });
      setAgentes(l => l.map(x => x.id === a.id ? { ...x, ativo: r.ativo } : x));
      setSel((s: any) => s && s.id === a.id ? { ...s, ativo: r.ativo } : s);
      toast({ titulo: r.ativo ? `${a.nome} está ligada` : `${a.nome} está desligada`, texto: r.ativo ? 'Agora ela aparece para escolher no disparo com a IA.' : undefined, tipo: 'ok' });
    } catch (e: any) { toast({ titulo: 'Não deu para mudar', texto: e.message, tipo: 'erro' }); }
  }
  async function tornarPadrao() {
    if (alterado) return toast({ titulo: 'Salve o treinamento antes', texto: 'Depois torne esta IA a principal.', tipo: 'info' });
    if (!confirm(`Tornar "${sel.nome}" a IA principal? Ela vem marcada primeiro na hora de disparar com a IA.`)) return;
    try { await api(`/api/agentes/${sel.id}`, { metodo: 'PATCH', corpo: { padrao: true } }); await carregarAgentes(sel.id); toast({ titulo: `${sel.nome} agora é a IA principal`, tipo: 'ok' }); }
    catch (e: any) { toast({ titulo: 'Não deu para trocar a IA principal', texto: e.message, tipo: 'erro' }); }
  }
  async function excluirIA() {
    const padrao = agentes.find(a => a.padrao);
    if (!confirm(`Excluir a IA "${sel.nome}"?\n\nAs conversas dela passam para a IA principal (${padrao?.nome || 'principal'}). Os materiais que eram só dela são apagados. Não dá para desfazer.`)) return;
    try { await api(`/api/agentes/${sel.id}`, { metodo: 'DELETE' }); await carregarAgentes(); toast({ titulo: 'IA excluída', tipo: 'ok' }); }
    catch (e: any) { toast({ titulo: 'Não deu para excluir', texto: e.message, tipo: 'erro' }); }
  }
  /** Preenche com a sugestão só os campos vazios da etapa */
  function usarSugestoes(id: IdEtapa) {
    const campos = (SUGESTOES_DA_ETAPA[id] || []).filter(c => !preenchido(v(c)));
    campos.forEach(c => mudar(c, SUGESTOES[c]));
    toast({ titulo: campos.length ? `${campos.length} ${campos.length === 1 ? 'campo preenchido' : 'campos preenchidos'} com a sugestão` : 'Tudo já estava preenchido',
      texto: campos.length ? 'Ajuste com o jeito da sua escola e salve.' : undefined, tipo: 'info' });
  }

  if (!sel) return <Pagina titulo="Treinar a IA" descricao={carregado ? undefined : 'Carregando o treinamento…'} largura="estreita">
    {erro ? <Aviso tom="perigo" titulo="Não deu para carregar a IA">{erro}</Aviso>
      : carregado ? <Vazio icone={Bot} titulo="Nenhum agente de IA nesta empresa" texto="Quando um agente for criado, o treinamento e o simulador aparecem aqui." />
      : <div className="space-y-4"><Esqueleto className="h-10" /><Esqueleto className="h-48" /><Esqueleto className="h-48" /></div>}
  </Pagina>;

  const T = (caminho: string, rotulo: string, ajuda?: string, linhas = 4, oculto = false) => <label className="block"><span className={oculto ? 'sr-only' : 'rotulo'}>{rotulo}</span>
    <textarea className="campo fino resize-y leading-relaxed" rows={linhas} disabled={!admin} value={v(caminho)} onChange={e => mudar(caminho, e.target.value)} placeholder={ajuda} /></label>;
  const I = (caminho: string, rotulo: string, ajuda?: string, oculto = false) => <label className="block"><span className={oculto ? 'sr-only' : 'rotulo'}>{rotulo}</span>
    <input className="campo" disabled={!admin} value={v(caminho)} onChange={e => mudar(caminho, e.target.value)} placeholder={ajuda} /></label>;

  const salvo = agentes.find(a => a.id === sel.id) ?? sel;
  const modeloAtual = modelos.find(m => m.id === sel.modelo);
  const nomeModelo = modeloAtual ? (modeloAtual.nomeCurto || partesModelo(modeloAtual.nome)[0]) : sel.modelo;
  const nomeIa = String(v('config.persona.nome') || '').trim() || 'Clara';
  const info = ETAPAS.find(e => e.id === etapa)!;
  const indice = ETAPAS.findIndex(e => e.id === etapa);
  const notaEtapa = avaliacao.etapas[etapa];
  const temSugestoes = admin && !!SUGESTOES_DA_ETAPA[etapa]?.some(c => !preenchido(v(c)));

  return <Pagina titulo="Treinar a IA" descricao={`Treinando: ${sel.nome}${nomeIa && nomeIa !== sel.nome ? ` (com o cliente ela se chama ${nomeIa})` : ''} · cérebro ${nomeModelo}`}
    acoes={<>
      {admin && <button className="btn-s" onClick={() => setPreencher(true)} title="Cole tudo o que tem sobre a escola e a IA organiza em cada parte"><Wand2 size={14} />Preencher com IA</button>}
      <button className="btn-g max-md:hidden" onClick={verPrompt}><Eye size={14} />Ver prompt</button>
      <button className="btn-s xl:hidden" onClick={() => setTestando(true)}><MessageSquare size={14} />Testar</button>
      {admin && alterado && !salvando && <span className="text-xs font-medium text-alerta max-md:hidden">Alterações não salvas</span>}
      {admin && <button className="btn-p" onClick={salvar} disabled={!alterado || salvando}>
        {salvando ? <><Loader2 size={14} className="animate-spin" /> Salvando…</> : alterado ? <>Salvar<span className="max-sm:hidden"> treinamento</span></> : <><Check size={14} /> Salvo</>}
      </button>}
    </>}
    largura="cheia">

    <div className="flex h-full min-h-0 flex-col">
    <BarraIAs agentes={agentes} selId={sel.id} modelos={modelos} admin={admin && !visitante} trocar={trocarAgente} ligar={ligarIA} nova={abrirNovaIA} />
    <div className="flex min-h-0 flex-1">
      {/* Trilha do treinamento */}
      <nav aria-label="Etapas do treinamento" className="fino relative w-[276px] shrink-0 overflow-y-auto border-r border-linha bg-painel px-3.5 py-5 max-lg:hidden">
        <Nivel total={avaliacao.total} proxima={avaliacao.proxima} irPara={irPara} />
        <div className="mt-5 space-y-5">
          {(visitante ? GRUPOS.map(g => ({ ...g, etapas: g.etapas.filter(e => e.id !== 'cerebro') })) : GRUPOS).map(g => <div key={g.titulo}>
            <div className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-[0.1em] text-apagado uppercase">{g.titulo}</div>
            <div className="space-y-0.5">{g.etapas.map(e => <ItemEtapa key={e.id} e={e} ativa={e.id === etapa} nota={avaliacao.etapas[e.id]} lacunas={e.id === 'lacunas' ? resumo?.lacunas : undefined} irPara={() => irPara(e.id)} />)}</div>
          </div>)}
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Celular e tablet: etapas em linha */}
        <div className="fino flex shrink-0 gap-1.5 overflow-x-auto border-b border-linha bg-painel px-4 py-2.5 lg:hidden">
          <span className="num flex shrink-0 items-center rounded-full px-2.5 text-xs font-semibold text-white" style={{ background: 'var(--grad-marca)' }}>{avaliacao.total}%</span>
          {ETAPAS.filter(e => !(visitante && e.id === 'cerebro')).map(e => { const n = avaliacao.etapas[e.id]; return <button key={e.id} onClick={() => irPara(e.id)}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${e.id === etapa ? 'border-acento/50 bg-acento/10 text-acento' : 'border-linha text-suave'}`}>
            {n && n.pontos >= n.max ? <CheckCircle2 size={13} className="text-ok" /> : <e.icone size={13} />}{e.nome}</button>; })}
        </div>

        <div ref={rolagem} className="fino relative min-h-0 flex-1 overflow-y-auto">
          <div className="@container mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-8">
            {!admin && <div className="mb-6"><Aviso icone={Lock} titulo="Somente leitura">Só administradores alteram o treinamento. Você pode testar a IA no simulador.</Aviso></div>}

            {/* Cabeçalho da etapa */}
            <header className="mb-7 flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white" style={{ background: 'var(--grad-marca)', boxShadow: 'var(--brilho-marca)' }}><info.icone size={22} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-apagado">Passo {indice + 1} de {ETAPAS.length} · {info.grupo}</div>
                <h2 className="mt-0.5 text-[21px] leading-tight font-bold tracking-[-0.03em]">{info.titulo}</h2>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-suave">{info.explicacao}</p>
              </div>
              {notaEtapa && <div className="shrink-0 text-right max-sm:hidden">
                <div className={`num text-[15px] font-semibold ${notaEtapa.pontos >= notaEtapa.max ? 'text-ok' : ''}`}>{notaEtapa.pontos}/{notaEtapa.max}</div>
                <div className="text-[11px] text-apagado">pontos</div>
              </div>}
            </header>

            {notaEtapa && notaEtapa.pontos < notaEtapa.max && <div className="mb-7 flex items-start gap-3 rounded-xl border border-acento/25 bg-acento/[0.06] px-4 py-3">
              <Lightbulb size={16} className="mt-0.5 shrink-0 text-acento" />
              <div className="min-w-0 flex-1 text-[13px] text-suave"><span className="font-medium text-tinta">Para completar: </span>{notaEtapa.dica}</div>
              {temSugestoes && <button className="btn-s h-8 shrink-0 px-3 text-xs" onClick={() => usarSugestoes(etapa)}><Wand2 size={13} />Usar sugestão</button>}
            </div>}

            {etapa === 'identidade' && <>
              <Grupo titulo="Persona" texto="Como a IA se apresenta. Ela usa esse nome e essa empresa em todas as conversas.">
                <div className="grid gap-4 @md:grid-cols-2">{I('config.persona.nome', 'Nome que a IA usa com o cliente', 'Ex.: Clara')}{I('config.persona.empresa', 'Empresa', 'Ex.: Escola Instructiva')}</div>
                {I('config.persona.quem_e', 'Quem ela é', 'Ex.: consultora de matrículas, especialista em cursos de eletrônica')}
              </Grupo>
              <Grupo titulo="Objetivo da conversa" texto="Aonde a IA tenta levar cada conversa. As perguntas e o ritmo partem daqui.">
                {sel.config?.sdr?.ativo && sel.config?.sdr?.so_qualifica !== false && <div className="rounded-lg border border-acento/25 bg-acento/[0.06] px-3 py-2.5 text-[12.5px] leading-relaxed text-suave">
                  <b className="font-medium text-tinta">Esta IA está no modo “Só qualifica”.</b> Ela faz as perguntas e passa para o vendedor, sem vender, mesmo que o texto abaixo fale em vender.
                  Para mudar, vá em <button type="button" className="font-medium text-acento hover:underline" onClick={() => irPara('sdr')}>SDR e vendedores</button>.
                </div>}
                {T('config.persona.objetivo', 'Objetivo da conversa', 'Ex.: entender o momento do aluno, tirar dúvidas e levar até a matrícula', 3, true)}
              </Grupo>
              <Grupo titulo="Esta IA no painel" texto="O nome interno só aparece aqui, para diferenciar as IAs. O cliente não vê.">
                {I('nome', 'Nome interno da IA', 'Ex.: IA Vendas, IA Black Friday', true)}
                <OndeAtende ia={salvo} total={agentes.length} admin={admin && !visitante} tornarPadrao={tornarPadrao} excluir={excluirIA} novaIA={abrirNovaIA} />
              </Grupo>
            </>}

            {etapa === 'tom' && <>
              <Grupo titulo="Tom de voz" texto="O jeito de falar: mais formal ou mais próximo, animado ou sóbrio.">
                {admin && <div className="flex flex-wrap gap-1.5">{TONS_PRONTOS.map(([n, t]) => <button key={n} type="button" onClick={() => mudar('config.tom', t)}
                  className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${v('config.tom') === t ? 'border-acento/50 bg-acento/10 text-acento' : 'border-linha text-suave hover:border-linha-forte hover:text-tinta'}`}><Sparkles size={11} className="mr-1 inline" />{n}</button>)}</div>}
                {T('config.tom', 'Tom de voz', 'Ex.: próxima, animada e direta; trata por "você"', 3, true)}
              </Grupo>
              <Grupo titulo="Como escreve" texto="Tamanho das mensagens, quantas perguntas por vez, uso de emojis.">
                {T('config.como_escreve', 'Como escreve', 'Ex.: frases curtas, no máximo 3 parágrafos, 1 pergunta por vez', 4, true)}
              </Grupo>
              <Grupo titulo="Mensagens quebradas" texto="Em vez de um textão, a IA manda até 3 mensagens curtas seguidas, com “digitando…” entre elas. Se o lead escrever no meio, ela para e responde o que ele disse.">
                <Chave ligado={sel.config?.quebrar_mensagens !== false} mudar={x => mudar('config.quebrar_mensagens', x)} desabilitado={!admin} rotulo="Mandar em várias mensagens curtas"
                  descricao={sel.config?.quebrar_mensagens !== false ? 'Até 3 mensagens seguidas, como uma pessoa no WhatsApp.' : 'Desligado: cada resposta vai numa mensagem só.'} />
              </Grupo>
            </>}

            {etapa === 'escola' && <>
              {admin && !CAMPOS_ESCOLA.some(x => preenchido(v(`config.escola.${x.k}`))) && <div className="mb-7 flex flex-wrap items-center gap-3 rounded-xl border border-linha bg-elevado px-4 py-3">
                <Wand2 size={16} className="shrink-0 text-acento" />
                <div className="min-w-0 flex-1 basis-[220px] text-[13px] text-suave"><span className="font-medium text-tinta">Tem isso num texto, site ou script? </span>Cole tudo de uma vez e a IA preenche para você.</div>
                <button className="btn-p h-8 px-3 text-xs" onClick={() => setPreencher(true)}>Preencher com IA</button>
              </div>}
              <Grupo titulo="A escola" texto="Quem vocês são, o que diferencia a escola, onde ficam e quando atendem.">
                {CAMPOS_ESCOLA.slice(0, 2).map(x => <div key={x.k}>{T(`config.escola.${x.k}`, x.nome, x.ex, x.linhas)}</div>)}
                <div className="grid gap-4 @md:grid-cols-2">{CAMPOS_ESCOLA.slice(2, 4).map(x => <div key={x.k}>{T(`config.escola.${x.k}`, x.nome, x.ex, x.linhas)}</div>)}</div>
              </Grupo>
              <Grupo titulo="Aulas e certificado" texto="Formato das aulas, duração, acesso, certificado e o suporte que o aluno recebe.">
                {CAMPOS_ESCOLA.slice(4, 7).map(x => <div key={x.k}>{T(`config.escola.${x.k}`, x.nome, x.ex, x.linhas)}</div>)}
              </Grupo>
              <Grupo titulo="Pagamento e matrícula" texto="Como pagar, o que pode de desconto, como a matrícula acontece e as políticas. Preço de cada curso fica em Cursos e preços.">
                {CAMPOS_ESCOLA.slice(7, 11).map(x => <div key={x.k}>{T(`config.escola.${x.k}`, x.nome, x.ex, x.linhas)}</div>)}
              </Grupo>
              <Grupo titulo="Links oficiais" texto="Site, Instagram, localização. A IA só manda links que estiverem aqui ou no catálogo.">
                {T('config.escola.links', 'Links oficiais', CAMPOS_ESCOLA[11].ex, 3, true)}
              </Grupo>
              <Grupo titulo="Perguntas frequentes" texto="As perguntas que mais chegam, com a resposta oficial. A IA responde no jeito dela, mas com essa informação.">
                <ListaPares itens={sel.config?.faq || []} campos={[['pergunta', 'Pergunta do cliente (ex.: tem certificado?)'], ['resposta', 'Resposta oficial']]} multilinha
                  mudar={l => mudar('config.faq', l)} admin={admin} item="pergunta" vazio="Nenhuma pergunta ainda. Adicione as que mais chegam no WhatsApp." />
              </Grupo>
            </>}

            {etapa === 'cursos' && <Produtos key={versaoCursos} admin={admin} aoMudar={carregarResumo} pedirNovo={false} consumirPedido={() => {}} />}

            {etapa === 'materiais' && <EtapaMateriais admin={admin} resumo={resumo} aoMudar={carregarResumo} irPara={irPara} />}

            {etapa === 'lacunas' && <Lacunas admin={admin} aoMudar={carregarResumo} />}

            {etapa === 'vender' && PLAYBOOK.map(([k, nome, texto], i) =>
              <Grupo key={k} titulo={<><span className={`num inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${preenchido(v(`config.playbook.${k}`)) ? 'bg-ok/15 text-ok' : 'border border-linha bg-elevado text-suave'}`}>{i + 1}</span>{nome}</>} texto={texto}>
                {T(`config.playbook.${k}`, `${i + 1}. ${nome}`, SUGESTOES[`config.playbook.${k}`] ? `Ex.: ${SUGESTOES[`config.playbook.${k}`].slice(0, 110)}…` : undefined, 4, true)}
              </Grupo>)}

            {etapa === 'regras' && <>
              <Grupo titulo="Sempre e nunca" texto="O que a IA faz em toda conversa e o que ela nunca faz, mesmo se o cliente pedir. Uma regra por linha.">
                {T('config.sempre', 'Sempre', 'Ex.: perguntar o objetivo profissional antes de falar de preço')}
                {T('config.nunca', 'Nunca', 'Ex.: dar desconto fora das ofertas do catálogo; prometer emprego')}
              </Grupo>
              <Grupo titulo="Passar para um humano" texto="Quando a IA para de responder e chama alguém da equipe, e o que ela diz ao cliente nessa hora.">
                {T('config.escalacao.quando', 'Quando passar para um humano', 'Ex.: pedido de boleto, reclamação, aluno já matriculado com problema de acesso', 3)}
                {I('config.escalacao.mensagem', 'Mensagem ao transferir', 'Ex.: Vou chamar alguém do nosso time, que te ajuda com isso agora 😊')}
              </Grupo>
              <Grupo titulo="Dados para o CRM" texto="O que a IA descobre na conversa e salva no contato. A descrição diz a ela o que procurar.">
                <ListaPares itens={sel.config?.campos_coletar || []} campos={[['chave', 'Campo (ex.: cidade)'], ['descricao', 'Descrição (ex.: cidade onde mora)']]}
                  mudar={l => mudar('config.campos_coletar', l)} admin={admin} item="campo" vazio="Nenhum campo. Adicione o que a IA deve anotar, como cidade ou profissão." />
              </Grupo>
            </>}

            {etapa === 'exemplos' && <Grupo titulo="Exemplos de conversa" texto="Mensagens de cliente com a resposta ideal. A IA imita o estilo dessas respostas.">
              <ListaPares itens={sel.config?.exemplos || []} campos={[['contato', 'O cliente diz…'], ['resposta', 'A IA responde…']]} multilinha
                mudar={l => mudar('config.exemplos', l)} admin={admin} item="exemplo" vazio="Nenhum exemplo. Cole conversas boas da sua equipe para a IA pegar o jeito." />
            </Grupo>}

            {etapa === 'sdr' && <>
              <Grupo titulo="Modo SDR" texto="A IA faz o primeiro contato, qualifica cada lead (quente, morno ou frio, com nota de 0 a 100 e um resumo) e passa para um vendedor da fila, que continua a conversa.">
                <Chave ligado={!!sel.config?.sdr?.ativo} mudar={x => mudar('config.sdr.ativo', x)} desabilitado={!admin} rotulo="A IA trabalha como SDR"
                  descricao={sel.config?.sdr?.ativo ? 'Os leads qualificados vão para a equipe de vendas.' : 'Desligado: a IA não passa leads para vendedores.'} />
                {!!sel.config?.sdr?.ativo && <>
                  <Chave ligado={sel.config?.sdr?.so_qualifica !== false} mudar={x => mudar('config.sdr.so_qualifica', x)} desabilitado={!admin} rotulo="Só qualifica, não vende"
                    descricao={sel.config?.sdr?.so_qualifica !== false ? 'A IA faz as perguntas e passa o lead. Preço, condições e matrícula ficam com o vendedor.' : 'Desligado: a IA também tira dúvidas de preço e tenta vender antes de passar.'} />
                  <Chave ligado={sel.config?.sdr?.passagem_silenciosa !== false} mudar={x => mudar('config.sdr.passagem_silenciosa', x)} desabilitado={!admin} rotulo="Passar sem avisar o cliente"
                    descricao={sel.config?.sdr?.passagem_silenciosa !== false ? 'O cliente não recebe "vou te passar para…": o vendedor só continua a conversa pelo mesmo número.' : 'Desligado: a IA manda uma mensagem apresentando o vendedor.'} />
                </>}
              </Grupo>
              <Grupo titulo="Perguntas de qualificação" texto="O que a IA pergunta, uma por vez, antes de passar o lead.">
                {T('config.sdr.perguntas', 'Perguntas de qualificação', 'Ex.: Você já trabalha como técnico? Já tem assistência? Pretende ter a sua? De qual cidade você é?', 4, true)}
              </Grupo>
              <Grupo titulo={sel.config?.sdr?.so_qualifica !== false ? 'Sinais de interesse' : 'Lead quente'} texto={sel.config?.sdr?.so_qualifica !== false ? 'Com as perguntas respondidas e um desses sinais, a IA passa o lead. Se a pessoa insistir em preço ou pedir para falar com alguém, passa na hora.' : 'O que faz a IA considerar o lead pronto para falar com um vendedor.'}>
                {T('config.sdr.criterio_quente', sel.config?.sdr?.so_qualifica !== false ? 'Sinais de interesse' : 'O que é um lead quente', 'Ex.: respondeu com interesse, perguntou como funciona, contou que quer trabalhar na área ou montar assistência', 3, true)}
              </Grupo>
              {sel.config?.sdr?.passagem_silenciosa === false && <Grupo titulo="Passagem para o vendedor" texto="Modelo da mensagem que apresenta o vendedor. A IA troca {vendedor} pelo primeiro nome de quem recebe.">
                {I('config.sdr.mensagem_passagem', 'Como apresentar o vendedor', 'Ex.: Vou te passar para {vendedor}, nosso especialista, que vai cuidar da sua matrícula 😊', true)}
              </Grupo>}
              <Grupo titulo="Quem recebe os leads" texto="Os vendedores, o prazo de resposta e a forma de dividir os leads ficam em Equipe.">
                <div><LinkCrm destino="equipe" className="btn-s">Abrir Equipe <ArrowRight size={14} /></LinkCrm></div>
              </Grupo>
            </>}

            {etapa === 'automacao' && <FollowupEAudio sel={sel} mudar={mudar} admin={admin} />}

            {etapa === 'cerebro' && <Cerebro modelo={sel.modelo} mudarModelo={id => mudar('modelo', id)} admin={admin} nomeIa={nomeIa} totalIAs={agentes.length} />}

            {etapa === 'avancado' && <>
              <Grupo titulo="Ligada ou desligada" texto="Muda na hora, sem precisar salvar. Também dá para ligar e desligar no cartão da IA, lá no topo.">
                <Chave ligado={!!salvo.ativo} mudar={x => ligarIA(salvo, x)} desabilitado={!admin || visitante} rotulo={salvo.ativo ? `${salvo.nome} está ligada` : `${salvo.nome} está desligada`}
                  descricao={salvo.ativo ? 'Conversa com quem responder aos disparos feitos com ela.' : 'Não responde ninguém e não aparece para escolher no disparo.'} />
              </Grupo>
              <Grupo titulo="Cérebro da IA" texto="Qual inteligência ela usa agora fica no passo Cérebro da IA, com preço, teste e chaves.">
                <div className="flex flex-wrap items-center gap-3"><span className="text-[13px]">Agora: <b className="font-semibold">{nomeModelo}</b></span><button className="btn-s" onClick={() => irPara('cerebro')}><Brain size={14} />Trocar o cérebro</button></div>
              </Grupo>
              <Grupo titulo="Ritmo das respostas" texto="Quanto a IA espera para juntar mensagens seguidas e quantas mensagens anteriores ela relê.">
                <div className="grid gap-4 @md:grid-cols-2">
                  <Campo rotulo="Espera para juntar mensagens" ajuda="Em segundos, de 0 a 120."><input type="number" min={0} max={120} className="campo num" disabled={!admin} value={sel.buffer_segundos} onChange={e => mudar('buffer_segundos', e.target.value)} /></Campo>
                  <Campo rotulo="Mensagens de histórico que a IA lê" ajuda="De 4 a 100."><input type="number" min={4} max={100} className="campo num" disabled={!admin} value={sel.max_historico} onChange={e => mudar('max_historico', e.target.value)} /></Campo>
                </div>
              </Grupo>
              <Grupo titulo="Horário de silêncio" texto="Faixa de horas em que a IA não responde. Em branco, ela responde a qualquer hora.">
                <div className="grid gap-4 @md:grid-cols-2">
                  <Campo rotulo="Parar de responder às" ajuda="Hora de 0 a 23."><input type="number" min={0} max={23} className="campo num" placeholder="Ex.: 0" disabled={!admin} value={sel.silencio_inicio ?? ''} onChange={e => mudar('silencio_inicio', e.target.value)} /></Campo>
                  <Campo rotulo="Voltar a responder às" ajuda="Hora de 0 a 23."><input type="number" min={0} max={23} className="campo num" placeholder="Ex.: 5" disabled={!admin} value={sel.silencio_fim ?? ''} onChange={e => mudar('silencio_fim', e.target.value)} /></Campo>
                </div>
              </Grupo>
              <Grupo titulo="Instruções adicionais" texto="Regras extras em texto livre, que valem em toda conversa.">
                {T('instrucoes_extra', 'Instruções adicionais', 'Qualquer regra extra, em texto livre.', 10, true)}
              </Grupo>
              <Grupo titulo="Prompt final" texto="Tudo o que a IA recebe, montado a partir do treinamento salvo, das colunas do funil e dos cursos.">
                <div><button className="btn-s" onClick={verPrompt}><Eye size={14} />Ver o prompt completo</button></div>
              </Grupo>
            </>}

            {/* Navegação entre etapas */}
            <div className="mt-10 flex items-center gap-3 border-t border-linha pt-5">
              {indice > 0 ? <button className="btn-g" onClick={() => irPara(ETAPAS[indice - 1].id)}><ArrowLeft size={14} />{ETAPAS[indice - 1].nome}</button> : <span />}
              <span className="flex-1" />
              {admin && alterado && <button className="btn-s" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>}
              {indice < ETAPAS.length - 1 && <button className="btn-p" onClick={() => irPara(ETAPAS[indice + 1].id)}>Próximo: {ETAPAS[indice + 1].nome}<ArrowRight size={14} /></button>}
            </div>
          </div>
        </div>
      </div>

      {/* Simulador: fixo ao lado em telas largas; por cima nas menores */}
      {testando && <div className="fixed inset-0 z-40 bg-black/40 xl:hidden" onClick={() => setTestando(false)} />}
      <Simulador agenteId={sel.id} nomeIa={nomeIa} rascunho={alterado ? { config: sel.config, instrucoes_extra: sel.instrucoes_extra, modelo: sel.modelo } : undefined}
        fechar={testando ? () => setTestando(false) : undefined}
        className={testando ? 'max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-50 max-xl:max-w-[420px] max-xl:shadow-flutua' : 'max-xl:hidden'} />
    </div>
    </div>

    {admin && <PreencherComIA aberto={preencher} fechar={() => setPreencher(false)} agenteId={sel.id} valor={v} mudar={mudar} aoCriarCursos={() => { carregarResumo(); setVersaoCursos(x => x + 1); }} />}
    {admin && !visitante && <ModalNovaIA aberto={novaIA} fechar={() => setNovaIA(false)} base={salvo}
      criada={a => { setNovaIA(false); carregarAgentes(a.id); irPara('identidade');
        toast({ titulo: `${a.nome} criada`, texto: 'Treine ela, ligue no cartão do topo e escolha ela na hora de disparar com a IA.', tipo: 'ok' }); }} />}

    <Modal aberto={prompt !== null} fechar={() => setPrompt(null)} titulo="Prompt que a IA recebe" largo>
      <p className="mb-3 text-xs text-apagado">Montado a partir do treinamento salvo, com as colunas do funil e os cursos.{alterado && ' As alterações ainda não salvas não aparecem aqui.'}</p>
      <pre className="fino max-h-[65vh] overflow-auto rounded-lg border border-linha bg-elevado p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-suave">{prompt}</pre>
    </Modal>
  </Pagina>;
}

/** Nível do treinamento: anel com a pontuação e o próximo passo sugerido */
function Nivel({ total, proxima, irPara }: { total: number; proxima: { id: IdEtapa; dica: string } | null; irPara: (id: IdEtapa) => void }) {
  const r = 26, c = 2 * Math.PI * r;
  return <div className="rounded-2xl p-4 text-white" style={{ background: 'radial-gradient(120% 120% at 100% 0%, rgb(99 102 241 / 0.45), transparent 60%), var(--hero)' }}>
    <div className="flex items-center gap-3.5">
      <svg width="64" height="64" viewBox="0 0 64 64" className="shrink-0" role="img" aria-label={`Treinamento em ${total}%`}>
        <defs><linearGradient id="anel-ia" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#818cf8" /><stop offset="1" stopColor="#c4b5fd" /></linearGradient></defs>
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="7" />
        <circle cx="32" cy="32" r={r} fill="none" stroke="url(#anel-ia)" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - total / 100)} transform="rotate(-90 32 32)" style={{ transition: 'stroke-dashoffset .6s ease' }} />
        <text x="32" y="37" textAnchor="middle" className="num" fill="#fff" fontSize="15" fontWeight="700">{total}%</text>
      </svg>
      <div className="min-w-0">
        <div className="text-[11px] font-medium tracking-wide text-white/55 uppercase">Nível do treinamento</div>
        <div className="mt-0.5 text-[15px] leading-tight font-semibold">{nivel(total)}</div>
      </div>
    </div>
    {proxima ? <button onClick={() => irPara(proxima.id)} className="mt-3.5 flex w-full items-start gap-2 rounded-xl bg-white/[0.07] px-3 py-2.5 text-left text-xs leading-snug text-white/75 transition-colors hover:bg-white/[0.12]">
      <Lightbulb size={13} className="mt-0.5 shrink-0 text-marca-300" /><span className="min-w-0 flex-1">{proxima.dica}</span><ArrowRight size={13} className="mt-0.5 shrink-0" />
    </button> : <div className="mt-3.5 flex items-center gap-2 rounded-xl bg-white/[0.07] px-3 py-2.5 text-xs text-marca-200"><CheckCircle2 size={13} />Tudo preenchido. Teste no simulador.</div>}
  </div>;
}

function ItemEtapa({ e, ativa, nota, lacunas, irPara }: { e: Etapa; ativa: boolean; nota?: { pontos: number; max: number }; lacunas?: number; irPara: () => void }) {
  const feito = !!nota && nota.pontos >= nota.max;
  const fracao = nota ? nota.pontos / nota.max : 0;
  return <button onClick={irPara} aria-current={ativa ? 'step' : undefined}
    className={`group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${ativa ? 'bg-acento/10' : 'hover:bg-realce'}`}>
    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
      {nota ? <>
        <svg width="32" height="32" viewBox="0 0 32 32" className="absolute inset-0" aria-hidden>
          <circle cx="16" cy="16" r="14" fill="none" stroke="var(--c-linha)" strokeWidth="2.5" />
          {fracao > 0 && <circle cx="16" cy="16" r="14" fill="none" stroke={feito ? 'var(--c-ok)' : 'var(--c-acento)'} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={88} strokeDashoffset={88 * (1 - fracao)} transform="rotate(-90 16 16)" />}
        </svg>
        {feito ? <Check size={14} className="text-ok" strokeWidth={3} /> : <e.icone size={14} className={ativa ? 'text-acento' : 'text-apagado'} />}
      </> : <span className={`flex h-8 w-8 items-center justify-center rounded-full border border-dashed ${ativa ? 'border-acento/50 text-acento' : 'border-linha-forte text-apagado'}`}><e.icone size={14} /></span>}
    </span>
    <span className="min-w-0 flex-1">
      <span className={`block truncate text-[13px] font-medium ${ativa ? 'text-acento' : 'text-tinta'}`}>{e.nome}</span>
      <span className="block truncate text-[11.5px] text-apagado">{e.resumo}</span>
    </span>
    {lacunas ? <span className="num rounded-full bg-alerta/15 px-1.5 text-[10.5px] leading-[18px] font-semibold text-alerta">{lacunas}</span>
      : !nota ? <span className="text-[10.5px] text-apagado">opcional</span> : null}
  </button>;
}

/** Materiais da escola: arquivos, site, texto e perguntas frequentes, mais o teste da busca */
function EtapaMateriais({ admin, resumo, aoMudar, irPara }: { admin: boolean; resumo: any; aoMudar: () => void; irPara: (id: IdEtapa) => void }) {
  const toast = useToast();
  const [docs, setDocs] = useState<any[] | null>(null);
  const [categoria, setCategoria] = useState('Todas');
  const [enviando, setEnviando] = useState(false);
  const [modal, setModal] = useState<null | 'site' | 'texto' | 'faq'>(null);
  const [testar, setTestar] = useState(false);
  const arq = useRef<HTMLInputElement>(null);
  const carregar = useCallback(() => api('/api/conhecimento').then(d => { setDocs(d); aoMudar(); }), [aoMudar]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    if (!docs?.some(d => d.status === 'processando')) return;
    const t = setInterval(carregar, 2500);
    return () => clearInterval(t);
  }, [docs, carregar]);

  async function subir(arquivos: FileList | File[]) {
    const lista = [...arquivos].slice(0, 10);
    if (!lista.length) return;
    const form = new FormData(); lista.forEach(f => form.append('arquivo', f));
    if (categoria !== 'Todas') form.append('categoria', categoria);
    setEnviando(true);
    try {
      const r = await api('/api/conhecimento/arquivo', { form });
      toast({ titulo: `${r.criados.length} ${r.criados.length === 1 ? 'arquivo recebido' : 'arquivos recebidos'}`, texto: r.erros.length ? r.erros.join(' · ') : 'Preparando para a busca da IA…', tipo: r.erros.length ? 'info' : 'ok' });
      carregar();
    } catch (e: any) { toast({ titulo: 'Arquivo não aceito', texto: e.message, tipo: 'erro' }); }
    finally { setEnviando(false); }
  }
  function adicionar(o: Opcao) {
    if (o === 'arquivo') arq.current?.click();
    else if (o === 'produto') irPara('cursos');
    else setModal(o);
  }

  return <div className="space-y-6">
    <input ref={arq} type="file" multiple accept=".pdf,.docx,.txt,.md,.csv" className="hidden" onChange={e => { if (e.target.files) subir(e.target.files); e.target.value = ''; }} />
    {admin && <div className="flex flex-wrap items-center gap-2">
      <MenuAdicionar escolher={adicionar} enviando={enviando} />
      <button className={`btn-s ${testar ? 'border-acento/50 text-acento' : ''}`} onClick={() => setTestar(t => !t)} aria-pressed={testar}><Search size={14} />Testar a busca</button>
    </div>}
    {testar && <div className="cartao p-5"><Testar /></div>}
    <AbaConteudo docs={docs} admin={admin} resumo={resumo} carregar={carregar} categoria={categoria} setCategoria={setCategoria}
      enviando={enviando} escolherArquivos={() => arq.current?.click()} subir={subir} adicionar={adicionar} irParaLacunas={() => irPara('lacunas')} />
    <ModalSite aberto={modal === 'site'} fechar={() => setModal(null)} pronto={() => { setModal(null); setTimeout(carregar, 1500); }} />
    <ModalTexto tipo={modal === 'faq' ? 'faq' : 'texto'} aberto={modal === 'texto' || modal === 'faq'} fechar={() => setModal(null)} pronto={() => { setModal(null); carregar(); }} />
  </div>;
}


/** Todas as IAs à vista: qual está sendo treinada, qual está ligada, qual é a principal. Liga/desliga na hora. */
function BarraIAs({ agentes, selId, modelos, admin, trocar, ligar, nova }: {
  agentes: any[]; selId: string; modelos: any[]; admin: boolean; trocar: (id: string) => void; ligar: (a: any, v: boolean) => void; nova: () => void;
}) {
  const ligadas = agentes.filter(a => a.ativo).length;
  return <div className="shrink-0 border-b border-linha bg-painel px-4 py-3 md:px-6">
    <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="text-[11px] font-semibold tracking-[0.08em] text-apagado uppercase">Suas IAs</span>
      <span className="text-xs text-apagado">
        {ligadas ? `${ligadas} ligada${ligadas > 1 ? 's' : ''}` : 'Nenhuma ligada'} · clique numa IA para treinar · ligada = conversa com quem responder aos disparos feitos com ela
      </span>
    </div>
    <div className="fino flex gap-2 overflow-x-auto pb-1">
      {agentes.map(a => {
        const atual = a.id === selId;
        const m = modelos.find(x => x.id === a.modelo);
        const cerebro = m ? (m.nomeCurto || partesModelo(m.nome)[0]) : a.modelo;
        return <div key={a.id} role="button" tabIndex={0} aria-pressed={atual} onClick={() => !atual && trocar(a.id)}
          onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !atual) { e.preventDefault(); trocar(a.id); } }}
          className={`flex w-[272px] shrink-0 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${atual ? 'border-acento bg-acento/[0.07] ring-1 ring-acento/30' : 'border-linha hover:border-linha-forte hover:bg-realce/40'}`}>
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${a.ativo ? '' : 'opacity-40 grayscale'}`} style={{ background: 'var(--grad-marca)' }}><Bot size={17} /></span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <span className="truncate">{a.nome}</span>
              {a.padrao && <span className="shrink-0 rounded bg-acento/12 px-1 text-[10px] font-semibold text-acento" title="Vem marcada primeiro no disparo">PRINCIPAL</span>}
            </span>
            <span className="block truncate text-[11.5px] text-apagado">{atual ? <span className="font-medium text-acento">Treinando agora</span> : 'Clique para treinar'}</span>
            <span className="block truncate text-[11px] text-apagado">Cérebro: {cerebro}</span>
          </span>
          <span className="flex shrink-0 flex-col items-center gap-0.5" onClick={e => e.stopPropagation()}>
            <Interruptor ligado={!!a.ativo} mudar={x => ligar(a, x)} desabilitado={!admin} />
            <span className={`text-[10px] font-semibold ${a.ativo ? 'text-acento' : 'text-apagado'}`}>{a.ativo ? 'LIGADA' : 'DESLIGADA'}</span>
          </span>
        </div>;
      })}
      {admin && <button type="button" onClick={nova} title="Criar outra IA (uma por curso), com treinamento próprio"
        className="flex shrink-0 items-center gap-2 rounded-xl border border-dashed border-linha-forte px-4 text-[13px] font-medium text-suave transition-colors hover:border-acento/50 hover:text-acento"><Plus size={15} />Nova IA</button>}
    </div>
  </div>;
}

/** Onde esta IA trabalha agora, e o que fazer para ela atender mais gente */
function OndeAtende({ ia, total, admin, tornarPadrao, excluir, novaIA }: { ia: any; total: number; admin: boolean; tornarPadrao: () => void; excluir: () => void; novaIA: () => void }) {
  const uso = ia.uso || { numeros: [], campanhas: [], conversas: 0 };
  const nada = !uso.numeros.length && !uso.campanhas.length && !uso.conversas;
  return <div className="overflow-hidden rounded-xl border border-linha bg-painel">
    <div className="flex items-center gap-2 border-b border-linha px-4 py-2.5">
      <span className="min-w-0 flex-1 text-[13px] font-semibold">Onde ela atende</span>
      {ia.padrao && <Selo tom="ok" icone={Star}>Principal</Selo>}{ia.ativo ? <Selo tom="ok" ponto>Ligada</Selo> : <Selo ponto>Desligada</Selo>}
    </div>
    <ul className="divide-y divide-linha">
      {uso.numeros.length > 0 && <Linha icone={Smartphone}>
        {uso.numeros.length === 1 ? 'Número ' : 'Números '}{uso.numeros.map((n: any, i: number) => <span key={n.id}>{i > 0 && ', '}<span className="font-medium">{n.nome}</span>{!n.ia_ativa && <span className="text-apagado"> (IA desligada no número)</span>}</span>)}
      </Linha>}
      {uso.campanhas.length > 0 && <Linha icone={Megaphone}>
        Responde {uso.campanhas.length === 1 ? 'o disparo ' : 'os disparos '}{uso.campanhas.map((c: any, i: number) => <span key={c.id}>{i > 0 && ', '}<span className="font-medium">{c.nome}</span></span>)}
      </Linha>}
      <Linha icone={MessagesSquare}>
        {uso.conversas ? <><span className="num font-medium">{uso.conversas.toLocaleString('pt-BR')}</span> {uso.conversas === 1 ? 'conversa aberta' : 'conversas abertas'} com ela agora</> : 'Nenhuma conversa aberta com ela agora'}
      </Linha>
    </ul>
    <div className="border-t border-linha bg-elevado/60 px-4 py-3 text-xs leading-relaxed text-suave">
      {nada && <span className="font-medium text-tinta">Ainda não atende ninguém. </span>}
      Para pôr esta IA para trabalhar: <b className="font-medium text-tinta">1.</b> ligue ela no cartão do topo; <b className="font-medium text-tinta">2.</b> no disparo, em “Quem responder, vai pra quem?”, escolha “A IA qualifica e passa pro vendedor” e esta IA.
      {ia.padrao && <> Como é a <b className="font-medium text-tinta">principal</b>, ela já vem marcada no disparo.</>}
      {total === 1 && <> Para ter uma IA por curso, {admin ? <button type="button" className="font-medium text-acento hover:underline" onClick={novaIA}>crie uma nova IA</button> : 'peça a um administrador para criar uma nova IA'}.</>}
    </div>
    {admin && !ia.padrao && <div className="flex flex-wrap gap-2 border-t border-linha px-4 py-3">
      <button type="button" className="btn-s h-8 px-3 text-xs" onClick={tornarPadrao}><Star size={13} />Tornar principal</button>
      <button type="button" className="btn-g h-8 px-3 text-xs text-perigo" onClick={excluir}><Trash2 size={13} />Excluir esta IA</button>
    </div>}
  </div>;
}

function Linha({ icone: I, children }: { icone: Icone; children: ReactNode }) {
  return <li className="flex items-start gap-2.5 px-4 py-2.5 text-[13px]"><I size={14} className="mt-0.5 shrink-0 text-apagado" /><span className="min-w-0 flex-1">{children}</span></li>;
}

function OpcaoRadio({ marcada, marcar, titulo, texto }: { marcada: boolean; marcar: () => void; titulo: string; texto: string }) {
  return <label className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors hover:bg-realce/50 ${marcada ? 'bg-acento/5' : ''}`}>
    <input type="radio" name="nova-ia" className="mt-0.5 h-4 w-4 shrink-0" checked={marcada} onChange={marcar} />
    <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{titulo}</span><span className="block text-xs text-apagado">{texto}</span></span>
  </label>;
}

/** Nova IA: copiando o treinamento da atual (o comum) ou do zero */
function ModalNovaIA({ aberto, fechar, base, criada }: { aberto: boolean; fechar: () => void; base: any; criada: (a: any) => void }) {
  const toast = useToast();
  const [nome, setNome] = useState('');
  const [copiar, setCopiar] = useState(true);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (aberto) { setNome(''); setCopiar(true); } }, [aberto]);
  async function criar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try { criada(copiar ? await api(`/api/agentes/${base.id}/copiar`, { corpo: { nome } }) : await api('/api/agentes', { corpo: { nome } })); }
    catch (x: any) { toast({ titulo: 'Não deu para criar a IA', texto: x.message, tipo: 'erro' }); }
    finally { setEnviando(false); }
  }
  return <Modal aberto={aberto} fechar={fechar} titulo="Nova IA">
    <form onSubmit={criar} className="space-y-4">
      <p className="text-[13px] leading-relaxed text-suave">Cada IA tem o próprio treinamento e trabalha ao mesmo tempo que as outras. Depois você escolhe onde ela atende: um número, um disparo ou uma conversa.</p>
      <Campo rotulo="Nome interno" ajuda="Só aparece no painel. Ex.: IA Black Friday, IA Pós-venda, IA Jesuítas.">
        <input className="campo" required autoFocus maxLength={100} value={nome} onChange={e => setNome(e.target.value)} />
      </Campo>
      <div role="radiogroup" aria-label="Como começar" className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">
        <OpcaoRadio marcada={copiar} marcar={() => setCopiar(true)} titulo={`Copiar o treinamento de ${base?.nome || 'esta IA'}`} texto="Começa igual (tom, playbook, regras, FAQ, follow-up) e você muda só o que for diferente." />
        <OpcaoRadio marcada={!copiar} marcar={() => setCopiar(false)} titulo="Começar do zero" texto="Só o básico preenchido. Bom para um produto ou público bem diferente." />
      </div>
      <p className="text-xs text-apagado">Os cursos, os materiais da escola e as colunas do funil valem para todas as IAs.</p>
      <div className="-mx-5 mt-5 -mb-5 flex flex-wrap items-center justify-end gap-2 border-t border-linha bg-elevado/60 px-5 py-3">
        <button type="button" className="btn-s" onClick={fechar}>Cancelar</button>
        <button className="btn-p" disabled={enviando || !nome.trim()}>{enviando ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}Criar IA</button>
      </div>
    </form>
  </Modal>;
}
