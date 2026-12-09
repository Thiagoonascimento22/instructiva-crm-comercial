import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Send, RotateCcw, Plus, Trash2, Upload, FileText, Search, Eye, Loader2, Wrench, Repeat, AudioLines, Play, X, Check, ArrowRight, MessageSquare, SlidersHorizontal, BookOpen, Lock, AlertTriangle } from 'lucide-react';
import { api, sessao, caminhoApi } from '../api';
import { Modal, useToast, LinkCrm } from '../util';
import { Pagina, Abas, Selo, Interruptor, Campo, Aviso, Vazio, Esqueleto } from '../ui';
import type { Ctx } from '../App';

type Icone = ComponentType<{ size?: number; className?: string }>;

const ABAS = [
  { id: 'identidade', nome: 'Identidade' }, { id: 'tom', nome: 'Tom e regras' }, { id: 'playbook', nome: 'Playbook' },
  { id: 'sdr', nome: 'SDR e vendedores' }, { id: 'automacao', nome: 'Follow-up e áudio' }, { id: 'conhecimento', nome: 'Base de conhecimento' },
  { id: 'coleta', nome: 'Coleta e humano' }, { id: 'exemplos', nome: 'Exemplos' }, { id: 'avancado', nome: 'Avançado' },
] as const;
type IdAba = typeof ABAS[number]['id'];

export const PLAYBOOK = [
  ['abertura', 'Abertura', 'A primeira resposta: como cumprimentar e puxar a conversa.'],
  ['qualificacao', 'Qualificação', 'O que perguntar para entender o momento e o interesse do lead.'],
  ['apresentacao', 'Apresentação', 'Como mostrar o curso ligando ao que o lead contou.'],
  ['preco', 'Preço', 'Quando e como falar de valores e formas de pagamento.'],
  ['objecoes', 'Objeções', 'Como responder a "está caro", "vou pensar", "não tenho tempo".'],
  ['fechamento', 'Fechamento', 'Como levar o lead até a matrícula.'],
  ['recuperacao', 'Recuperação', 'O que fazer quando o lead esfria ou para de responder.'],
] as const;

/** "Claude Sonnet 5.5 (equilibrado — recomendado)" → ["Claude Sonnet 5.5", "Equilibrado — recomendado"] */
export function partesModelo(nome: string): [string, string] {
  const m = nome.match(/^(.*?)\s*\((.*)\)\s*$/);
  return m ? [m[1], m[2].charAt(0).toUpperCase() + m[2].slice(1)] : [nome, ''];
}

/** Mesmas regras do servidor, com a mensagem dizendo o que corrigir e em qual aba */
export function validar(a: any): { aba: IdAba; texto: string } | null {
  const inteiro = (x: any, min: number, max: number) => { const n = Number(x); return Number.isInteger(n) && n >= min && n <= max; };
  const hora = (x: any) => x === '' || x == null || inteiro(x, 0, 23);
  if (!String(a.nome ?? '').trim()) return { aba: 'identidade', texto: 'Dê um nome interno ao agente.' };
  if (!inteiro(a.buffer_segundos, 0, 120)) return { aba: 'avancado', texto: 'A espera para juntar mensagens vai de 0 a 120 segundos, sem casas decimais.' };
  if (!inteiro(a.max_historico, 4, 100)) return { aba: 'avancado', texto: 'As mensagens de histórico vão de 4 a 100.' };
  if (!hora(a.silencio_inicio) || !hora(a.silencio_fim)) return { aba: 'avancado', texto: 'As horas de silêncio vão de 0 a 23. Deixe em branco para não usar.' };
  return null;
}

export default function Agentes({ ctx }: { ctx: Ctx }) {
  const toast = useToast();
  const [agentes, setAgentes] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [aba, setAba] = useState<IdAba>('identidade');
  const [alterado, setAlterado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [modelos, setModelos] = useState<any[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState('');
  const [verSimulador, setVerSimulador] = useState(false); // celular: uma coluna por vez
  const admin = ctx.empresa.papel === 'admin';

  useEffect(() => {
    api('/api/agentes').then(l => { setAgentes(l); setSel(l.find((a: any) => a.padrao) || l[0]); }).catch(e => setErro(e.message)).finally(() => setCarregado(true));
    api('/api/agentes/modelos').then(setModelos).catch(() => {});
  }, []);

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
    if (problema) { setAba(problema.aba); setVerSimulador(false); toast({ titulo: 'Confira antes de salvar', texto: problema.texto, tipo: 'erro' }); return; }
    setSalvando(true);
    try {
      const { nome, modelo, config, instrucoes_extra, buffer_segundos, max_historico, silencio_inicio, silencio_fim, ativo } = sel;
      const a = await api(`/api/agentes/${sel.id}`, { metodo: 'PATCH', corpo: { nome, modelo, config, instrucoes_extra, buffer_segundos: Number(buffer_segundos), max_historico: Number(max_historico),
        silencio_inicio: silencio_inicio === '' || silencio_inicio == null ? null : Number(silencio_inicio), silencio_fim: silencio_fim === '' || silencio_fim == null ? null : Number(silencio_fim), ativo } });
      setSel(a); setAgentes(l => l.map(x => x.id === a.id ? a : x)); setAlterado(false);
      toast({ titulo: 'Treinamento salvo', texto: 'A IA já usa a nova versão nas próximas respostas.', tipo: 'ok' });
    } catch (e: any) { toast({ titulo: 'Não deu para salvar', texto: e.message, tipo: 'erro' }); }
    finally { setSalvando(false); }
  }

  async function verPrompt() {
    try { setPrompt((await api(`/api/agentes/${sel.id}/prompt`)).prompt); }
    catch (e: any) { toast({ titulo: 'Não deu para montar o prompt', texto: e.message, tipo: 'erro' }); }
  }

  function trocarAgente(id: string) {
    if (alterado && !confirm('Este agente tem alterações não salvas. Trocar e descartar as alterações?')) return;
    setSel(agentes.find(a => a.id === id)); setAlterado(false);
  }

  if (!sel) return <Pagina titulo="Agente de IA" descricao={carregado ? undefined : 'Carregando o treinamento…'} largura="estreita">
    {erro ? <Aviso tom="perigo" titulo="Não deu para carregar o agente">{erro}</Aviso>
      : carregado ? <Vazio icone={Bot} titulo="Nenhum agente de IA nesta empresa" texto="Quando um agente for criado, o treinamento e o simulador aparecem aqui." />
      : <div className="space-y-4"><Esqueleto className="h-10" /><Esqueleto className="h-48" /><Esqueleto className="h-48" /></div>}
  </Pagina>;

  // Campos de texto ligados ao treinamento. `oculto`: o título do grupo já nomeia o campo.
  const T = (caminho: string, rotulo: string, ajuda?: string, linhas = 4, oculto = false) => <label className="block"><span className={oculto ? 'sr-only' : 'rotulo'}>{rotulo}</span>
    <textarea className="campo fino resize-y leading-relaxed" rows={linhas} disabled={!admin} value={v(caminho)} onChange={e => mudar(caminho, e.target.value)} placeholder={ajuda} /></label>;
  const I = (caminho: string, rotulo: string, ajuda?: string, oculto = false) => <label className="block"><span className={oculto ? 'sr-only' : 'rotulo'}>{rotulo}</span>
    <input className="campo" disabled={!admin} value={v(caminho)} onChange={e => mudar(caminho, e.target.value)} placeholder={ajuda} /></label>;

  const salvo = agentes.find(a => a.id === sel.id) ?? sel;
  const modeloAtual = modelos.find(m => m.id === sel.modelo);
  const nomeModelo = modeloAtual ? partesModelo(modeloAtual.nome)[0] : sel.modelo;
  const nomeIa = String(v('config.persona.nome') || '').trim() || 'Clara';

  return <Pagina titulo="Agente de IA" descricao={[sel.nome, nomeModelo].filter(Boolean).join(' · ')}
    acoes={<>
      {agentes.length > 1 && <select className="campo w-auto max-w-52 py-1" aria-label="Agente" value={sel.id} onChange={e => trocarAgente(e.target.value)}>
        {agentes.map(a => <option key={a.id} value={a.id}>{a.nome}{a.padrao ? ' (padrão)' : ''}</option>)}</select>}
      {salvo.ativo ? <Selo tom="ok" ponto>IA ligada</Selo> : <Selo ponto>IA desligada</Selo>}
      <button className="btn-g" onClick={verPrompt} aria-label="Ver prompt"><Eye size={14} /><span className="max-sm:hidden">Ver prompt</span></button>
      <button className="btn-s lg:hidden" onClick={() => setVerSimulador(s => !s)}>
        {verSimulador ? <><SlidersHorizontal size={14} /> Ajustes</> : <><MessageSquare size={14} /> Testar</>}
      </button>
      {admin && alterado && !salvando && <span className="text-xs text-alerta max-md:hidden">Alterações não salvas</span>}
      {admin && <button className="btn-p" onClick={salvar} disabled={!alterado || salvando}>
        {salvando ? <><Loader2 size={14} className="animate-spin" /> Salvando…</> : alterado ? <>Salvar<span className="max-sm:hidden"> treinamento</span></> : <><Check size={14} /> Salvo</>}
      </button>}
    </>}
    abas={<Abas abas={ABAS} valor={aba} mudar={id => { setAba(id); setVerSimulador(false); }} />}
    largura="cheia">

    <div className="flex h-full min-h-0">
      {/* Ajustes: um grupo por linha, explicação à esquerda e campos à direita */}
      <div className={`fino min-h-0 min-w-0 flex-1 overflow-y-auto ${verSimulador ? 'max-lg:hidden' : ''}`}>
        <div className="@container mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">
          {!admin && <div className="mb-8"><Aviso icone={Lock} titulo="Somente leitura">Só administradores alteram o treinamento. Você pode testar a IA no simulador.</Aviso></div>}
          {aba === 'playbook' && <div className="mb-8"><Aviso>Como conduzir a venda, etapa por etapa. Preços, links e conteúdo do curso ficam melhor na Base de conhecimento.</Aviso></div>}
          {aba === 'conhecimento' && <div className="mb-8"><Aviso tom="acento" icone={BookOpen} titulo="A base de conhecimento tem uma página própria"
            acao={<Link to="/conhecimento" className="btn-s">Abrir <ArrowRight size={14} /></Link>}>Arquivos, sites, catálogo de produtos e perguntas que a IA não soube responder.</Aviso></div>}

          <div>
            {aba === 'identidade' && <>
              <Grupo titulo="Nome do agente" texto="Só aparece aqui no painel, para diferenciar os agentes. O cliente não vê.">
                {I('nome', 'Nome interno do agente', 'Ex.: Clara Vendas', true)}
              </Grupo>
              <Grupo titulo="Persona" texto="Como a IA se apresenta. Ela usa esse nome e essa empresa em todas as conversas.">
                <div className="grid gap-4 @md:grid-cols-2">{I('config.persona.nome', 'Nome que a IA usa com o cliente', 'Ex.: Clara')}{I('config.persona.empresa', 'Empresa', 'Ex.: Escola Instructiva')}</div>
                {I('config.persona.quem_e', 'Quem ela é', 'Ex.: consultora de matrículas, especialista em cursos de eletrônica')}
              </Grupo>
              <Grupo titulo="Objetivo da conversa" texto="Aonde a IA tenta levar cada conversa. As perguntas e o ritmo partem daqui.">
                {T('config.persona.objetivo', 'Objetivo da conversa', 'Ex.: entender o momento do aluno, tirar dúvidas e levar até a matrícula', 3, true)}
              </Grupo>
            </>}

            {aba === 'tom' && <>
              <Grupo titulo="Tom de voz" texto="O jeito de falar: mais formal ou mais próximo, animado ou sóbrio.">
                {T('config.tom', 'Tom de voz', 'Ex.: próxima, animada e direta; trata por "você"', 3, true)}
              </Grupo>
              <Grupo titulo="Como escreve" texto="Tamanho das mensagens, quantas perguntas por vez, uso de emojis.">
                {T('config.como_escreve', 'Como escreve', 'Ex.: frases curtas, no máximo 3 parágrafos, 1 pergunta por vez', 4, true)}
              </Grupo>
              <Grupo titulo="Regras" texto="O que a IA faz em toda conversa e o que ela nunca faz, mesmo se o cliente pedir.">
                {T('config.sempre', 'Sempre', 'Ex.: perguntar o objetivo profissional antes de falar de preço')}
                {T('config.nunca', 'Nunca', 'Ex.: dar desconto fora das ofertas da base; prometer emprego')}
              </Grupo>
            </>}

            {aba === 'playbook' && PLAYBOOK.map(([k, nome, texto], i) =>
              <Grupo key={k} titulo={<><span className="num inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-linha bg-elevado text-[11px] font-medium text-suave">{i + 1}</span>{nome}</>} texto={texto}>
                {T(`config.playbook.${k}`, `${i + 1}. ${nome}`, undefined, 4, true)}
              </Grupo>)}

            {aba === 'sdr' && <>
              <Grupo titulo="Modo SDR" texto="A IA qualifica cada lead como quente, morno ou frio, com nota de 0 a 100 e um resumo. Os quentes vão para um vendedor da fila, que continua a conversa. Mornos e frios ela segue acompanhando.">
                <Chave ligado={!!sel.config?.sdr?.ativo} mudar={x => mudar('config.sdr.ativo', x)} desabilitado={!admin} rotulo="A IA trabalha como SDR"
                  descricao={sel.config?.sdr?.ativo ? 'Leads quentes vão para a equipe de vendas.' : 'Desligado: a IA não passa leads para vendedores.'} />
              </Grupo>
              <Grupo titulo="Lead quente" texto="O que faz a IA considerar o lead pronto para falar com um vendedor.">
                {T('config.sdr.criterio_quente', 'O que é um lead quente', 'Ex.: quer começar este mês, tem como pagar à vista ou parcelado, ou pediu para falar com um consultor', 3, true)}
              </Grupo>
              <Grupo titulo="Perguntas de qualificação" texto="O que a IA precisa descobrir para dar a nota.">
                {T('config.sdr.perguntas', 'Perguntas de qualificação', 'Ex.: Já trabalha com eletrônica? O que quer consertar ou montar? Quando quer começar? Prefere à vista ou parcelado?', 4, true)}
              </Grupo>
              <Grupo titulo="Passagem para o vendedor" texto="Modelo da mensagem que apresenta o vendedor. A IA troca {vendedor} pelo primeiro nome de quem recebe.">
                {I('config.sdr.mensagem_passagem', 'Como apresentar o vendedor', 'Ex.: Vou te passar para {vendedor}, nosso especialista, que vai cuidar da sua matrícula 😊', true)}
              </Grupo>
              <Grupo titulo="Quem recebe os leads" texto="Os vendedores, o prazo de resposta e a forma de dividir os leads ficam em Equipe.">
                <div><LinkCrm destino="equipe" className="btn-s">Abrir Equipe <ArrowRight size={14} /></LinkCrm></div>
              </Grupo>
            </>}

            {aba === 'automacao' && <FollowupEAudio sel={sel} mudar={mudar} admin={admin} />}

            {aba === 'conhecimento' && <BaseConhecimento agenteId={sel.id} admin={admin} />}

            {aba === 'coleta' && <>
              <Grupo titulo="Dados para o CRM" texto="O que a IA descobre na conversa e salva no contato. A descrição diz a ela o que procurar.">
                <ListaPares itens={sel.config?.campos_coletar || []} campos={[['chave', 'Campo (ex.: cidade)'], ['descricao', 'Descrição (ex.: cidade onde mora)']]}
                  mudar={l => mudar('config.campos_coletar', l)} admin={admin} item="campo" vazio="Nenhum campo. Adicione o que a IA deve anotar, como cidade ou profissão." />
              </Grupo>
              <Grupo titulo="Passar para um humano" texto="Quando a IA para de responder e chama alguém da equipe, e o que ela diz ao cliente nessa hora.">
                {T('config.escalacao.quando', 'Quando passar para um humano', 'Ex.: pedido de boleto, reclamação, aluno já matriculado com problema de acesso', 3)}
                {I('config.escalacao.mensagem', 'Mensagem ao transferir', 'Ex.: Vou chamar a Thalia, do nosso time, que te ajuda com isso agora 😊')}
              </Grupo>
            </>}

            {aba === 'exemplos' && <Grupo titulo="Exemplos de conversa" texto="Mensagens de cliente com a resposta ideal. A IA imita o estilo dessas respostas.">
              <ListaPares itens={sel.config?.exemplos || []} campos={[['contato', 'O contato diz…'], ['resposta', 'A IA responde…']]} multilinha
                mudar={l => mudar('config.exemplos', l)} admin={admin} item="exemplo" vazio="Nenhum exemplo. Cole conversas boas da sua equipe para a IA pegar o jeito." />
            </Grupo>}

            {aba === 'avancado' && <>
              <Grupo titulo="Status do agente" texto="Desligado, este agente para de responder os clientes. Vale depois de salvar.">
                <Chave ligado={!!sel.ativo} mudar={x => mudar('ativo', x)} desabilitado={!admin} rotulo="Agente ativo"
                  descricao={sel.ativo ? 'A IA responde as conversas.' : 'A IA não responde ninguém.'} />
              </Grupo>
              <Grupo titulo="Modelo de IA" texto="O mais capaz responde melhor; o mais rápido custa menos. Vale para todas as conversas deste agente.">
                {modelos.length === 0 ? <Esqueleto className="h-32" />
                  : <div role="radiogroup" aria-label="Modelo de IA" className="divide-y divide-linha overflow-hidden rounded-lg border border-linha bg-painel">
                    {modelos.map(m => {
                      const [nome, desc] = partesModelo(m.nome);
                      const escolhido = sel.modelo === m.id;
                      return <label key={m.id} className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${admin ? 'cursor-pointer hover:bg-realce/50' : ''} ${escolhido ? 'bg-acento/5' : ''}`}>
                        <input type="radio" name="modelo-ia" className="h-4 w-4 shrink-0" disabled={!admin} checked={escolhido} onChange={() => mudar('modelo', m.id)} />
                        <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{nome}</span>{desc && <span className="block text-xs text-apagado">{desc}</span>}</span>
                      </label>;
                    })}
                  </div>}
                {modelos.length > 0 && !modeloAtual && <p className="text-xs text-alerta">O modelo atual ({sel.modelo}) não está mais na lista. Escolha um acima e salve.</p>}
              </Grupo>
              <Grupo titulo="Ritmo das respostas" texto="Quanto a IA espera para juntar mensagens seguidas do cliente e quantas mensagens anteriores ela relê antes de responder.">
                <div className="grid gap-4 @md:grid-cols-2">
                  <Campo rotulo="Espera para juntar mensagens" ajuda="Em segundos, de 0 a 120.">
                    <input type="number" min={0} max={120} className="campo num" disabled={!admin} value={sel.buffer_segundos} onChange={e => mudar('buffer_segundos', e.target.value)} />
                  </Campo>
                  <Campo rotulo="Mensagens de histórico que a IA lê" ajuda="De 4 a 100.">
                    <input type="number" min={4} max={100} className="campo num" disabled={!admin} value={sel.max_historico} onChange={e => mudar('max_historico', e.target.value)} />
                  </Campo>
                </div>
              </Grupo>
              <Grupo titulo="Horário de silêncio" texto="Faixa de horas em que a IA não responde. Preencha as duas; em branco, ela responde a qualquer hora.">
                <div className="grid gap-4 @md:grid-cols-2">
                  <Campo rotulo="Parar de responder às" ajuda="Hora de 0 a 23.">
                    <input type="number" min={0} max={23} className="campo num" placeholder="Ex.: 0" disabled={!admin} value={sel.silencio_inicio ?? ''} onChange={e => mudar('silencio_inicio', e.target.value)} />
                  </Campo>
                  <Campo rotulo="Voltar a responder às" ajuda="Hora de 0 a 23.">
                    <input type="number" min={0} max={23} className="campo num" placeholder="Ex.: 5" disabled={!admin} value={sel.silencio_fim ?? ''} onChange={e => mudar('silencio_fim', e.target.value)} />
                  </Campo>
                </div>
              </Grupo>
              <Grupo titulo="Instruções adicionais" texto="Regras extras em texto livre, que valem em toda conversa.">
                {T('instrucoes_extra', 'Instruções adicionais', 'Qualquer regra extra, em texto livre.', 10, true)}
              </Grupo>
            </>}
          </div>
        </div>
      </div>

      <Simulador agenteId={sel.id} nomeIa={nomeIa} className={verSimulador ? '' : 'max-lg:hidden'} />
    </div>

    <Modal aberto={prompt !== null} fechar={() => setPrompt(null)} titulo="Prompt que a IA recebe" largo>
      <p className="mb-3 text-xs text-apagado">Montado a partir do treinamento salvo, com as etapas do funil e os produtos.{alterado && ' As alterações ainda não salvas não aparecem aqui.'}</p>
      <pre className="fino max-h-[65vh] overflow-auto rounded-lg border border-linha bg-elevado p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-suave">{prompt}</pre>
    </Modal>
  </Pagina>;
}

/** Linha de ajuste: título e explicação à esquerda, campos à direita (empilha em telas estreitas) */
export function Grupo({ titulo, texto, icone: I, children }: { titulo: ReactNode; texto?: ReactNode; icone?: Icone; children: ReactNode }) {
  return <section className="grid gap-x-10 gap-y-4 border-t border-linha py-8 first:border-t-0 first:pt-0 last:pb-0 @2xl:grid-cols-[13rem_minmax(0,1fr)]">
    <div className="min-w-0">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold">{I && <I size={14} className="shrink-0 text-apagado" />}{titulo}</h2>
      {texto && <p className="mt-1 text-[13px] leading-relaxed text-apagado">{texto}</p>}
    </div>
    <div className="min-w-0 space-y-4">{children}</div>
  </section>;
}

/** Interruptor numa caixa de linha fina */
export function Chave(p: { ligado: boolean; mudar: (v: boolean) => void; rotulo: ReactNode; descricao?: ReactNode; desabilitado?: boolean }) {
  return <div className="rounded-lg border border-linha bg-painel px-4 py-3"><Interruptor {...p} /></div>;
}

export function ListaPares({ itens, campos, mudar, admin, multilinha, item, vazio }: {
  itens: any[]; campos: [string, string][]; mudar: (l: any[]) => void; admin: boolean; multilinha?: boolean; item: string; vazio: string;
}) {
  const editar = (i: number, k: string, valor: string) => mudar(itens.map((x, j) => j === i ? { ...x, [k]: valor } : x));
  return <div className="space-y-2">
    {itens.length === 0
      ? <div className="rounded-lg border border-dashed border-linha-forte px-4 py-6 text-center text-[13px] text-apagado">{vazio}</div>
      : <ol className="divide-y divide-linha overflow-hidden rounded-lg border border-linha bg-painel">
        {itens.map((it, i) => <li key={i} className="flex items-start gap-2 py-2 pr-1.5 pl-3">
          <span className="num mt-2 w-4 shrink-0 text-[11px] text-apagado">{i + 1}</span>
          <div className={`grid min-w-0 flex-1 gap-2 ${multilinha ? '' : '@md:grid-cols-2'}`}>
            {campos.map(([k, r]) => multilinha
              ? <textarea key={k} rows={2} className="campo fino resize-y leading-relaxed" aria-label={r} placeholder={r} disabled={!admin} value={it[k] ?? ''} onChange={e => editar(i, k, e.target.value)} />
              : <input key={k} className="campo" aria-label={r} placeholder={r} disabled={!admin} value={it[k] ?? ''} onChange={e => editar(i, k, e.target.value)} />)}
          </div>
          {admin && <button type="button" className="btn-icone" title="Remover" aria-label={`Remover ${item} ${i + 1}`} onClick={() => mudar(itens.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}
        </li>)}
      </ol>}
    {admin && <button type="button" className="btn-g -ml-2" onClick={() => mudar([...itens, Object.fromEntries(campos.map(([k]) => [k, '']))])}><Plus size={14} /> Adicionar {item}</button>}
  </div>;
}

function BaseConhecimento({ agenteId, admin }: { agenteId: string; admin: boolean }) {
  const toast = useToast();
  const [docs, setDocs] = useState<any[] | null>(null);
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ titulo: '', conteudo: '', todos: true });
  const [consulta, setConsulta] = useState('');
  const [achados, setAchados] = useState<any[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const arq = useRef<HTMLInputElement>(null);
  const carregar = useCallback(() => api(`/api/conhecimento?agente_id=${agenteId}`).then(setDocs), [agenteId]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { if (!docs?.some(d => d.status === 'processando')) return; const t = setInterval(carregar, 2000); return () => clearInterval(t); }, [docs, carregar]);

  async function subir(file: File) {
    const form = new FormData(); form.append('arquivo', file); form.append('agente_id', agenteId);
    setEnviando(true);
    try { await api('/api/conhecimento/arquivo', { form }); carregar(); toast({ titulo: 'Arquivo recebido', texto: 'Processando para a busca da IA…', tipo: 'ok' }); }
    catch (e: any) { toast({ titulo: 'Não deu para enviar o arquivo', texto: e.message, tipo: 'erro' }); } finally { setEnviando(false); }
  }
  async function criar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/conhecimento', { corpo: { titulo: f.titulo, conteudo: f.conteudo, agente_id: f.todos ? null : agenteId } });
      setNovo(false); setF({ titulo: '', conteudo: '', todos: true }); carregar();
      toast({ titulo: 'Conteúdo adicionado', texto: 'A IA já pode usar na busca.', tipo: 'ok' });
    } catch (x: any) { toast({ titulo: 'Não deu para adicionar', texto: x.message, tipo: 'erro' }); }
  }
  async function excluir(d: any) {
    if (!confirm(`Excluir "${d.titulo}"?`)) return;
    try { await api(`/api/conhecimento/${d.id}`, { metodo: 'DELETE' }); carregar(); }
    catch (e: any) { toast({ titulo: 'Não deu para excluir', texto: e.message, tipo: 'erro' }); }
  }
  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    if (!consulta.trim()) return;
    setBuscando(true);
    try { setAchados(await api('/api/conhecimento/testar-busca', { corpo: { consulta, agente_id: agenteId } })); }
    catch (x: any) { toast({ titulo: 'Não deu para testar a busca', texto: x.message, tipo: 'erro' }); }
    finally { setBuscando(false); }
  }

  return <>
    <Grupo titulo="Documentos deste agente" texto="Tudo que a IA pode afirmar sobre produtos, preços, ofertas, links e políticas. Ela busca aqui antes de responder e não inventa o que não estiver na base.">
      {admin && <div className="flex flex-wrap gap-2">
        <input ref={arq} type="file" accept=".pdf,.docx,.txt,.md,.csv" className="hidden" onChange={e => { const x = e.target.files?.[0]; if (x) subir(x); e.target.value = ''; }} />
        <button className="btn-s" onClick={() => arq.current?.click()} disabled={enviando}>{enviando ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Enviar PDF, Word ou TXT</button>
        <button className="btn-s" onClick={() => setNovo(true)}><Plus size={14} /> Escrever texto ou FAQ</button>
      </div>}
      {docs === null ? <Esqueleto className="h-28" />
        : docs.length === 0 ? <Vazio icone={FileText} titulo="A base está vazia" texto="Comece pelo material do curso, a tabela de preços e as perguntas frequentes." className="py-8" />
        : <ul className="divide-y divide-linha overflow-hidden rounded-lg border border-linha bg-painel">
          {docs.map(d => <li key={d.id} className="flex items-center gap-3 py-2.5 pr-1.5 pl-3 transition-colors hover:bg-realce/50">
            <FileText size={16} className="shrink-0 text-apagado" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium" title={d.titulo}>{d.titulo}</div>
              <div className="truncate text-xs text-apagado">
                {d.tipo?.toUpperCase()} · <span className="num">{(d.caracteres / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span> mil caracteres · {d.agente_id ? 'só este agente' : 'todos os agentes'}
              </div>
              {d.status === 'erro' && d.erro && <div className="mt-0.5 text-xs text-perigo">{d.erro}</div>}
            </div>
            {d.status === 'pronto' ? <Selo tom="ok"><span className="num">{d.total_trechos}</span> trechos</Selo>
              : d.status === 'erro' ? <Selo tom="perigo" ponto>Erro</Selo>
              : <Selo tom="alerta" ponto>Processando…</Selo>}
            {admin ? <button className="btn-icone" title="Excluir" aria-label={`Excluir ${d.titulo}`} onClick={() => excluir(d)}><Trash2 size={14} /></button> : <span className="w-1.5" />}
          </li>)}
        </ul>}
    </Grupo>

    <Grupo titulo="Testar a busca" texto="Veja o que a IA encontra na base para uma pergunta. Se nada aparecer, ela diz que vai confirmar e chama um humano.">
      <form className="flex gap-2" onSubmit={buscar}>
        <input className="campo" aria-label="Pergunta para testar a busca" placeholder="Ex.: quanto custa o curso? tem certificado?" value={consulta} onChange={e => setConsulta(e.target.value)} />
        <button className="btn-s" disabled={buscando || !consulta.trim()}>{buscando ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}<span className="max-sm:hidden">Buscar</span></button>
      </form>
      {achados && (achados.length === 0
        ? <p className="text-[13px] text-apagado">Nada encontrado. Nesse caso a IA diz que vai confirmar e chama um humano.</p>
        : <ul className="space-y-2">{achados.map((a, i) => <li key={i} className="rounded-lg border border-linha bg-elevado px-3 py-2.5">
          <div className="mb-1 truncate text-xs font-medium text-acento">{a.titulo}</div>
          <div className="line-clamp-4 text-[13px] leading-relaxed whitespace-pre-wrap text-suave">{a.conteudo}</div>
        </li>)}</ul>)}
    </Grupo>

    <Modal aberto={novo} fechar={() => setNovo(false)} titulo="Novo conteúdo na base" largo>
      <form onSubmit={criar} className="space-y-4">
        <Campo rotulo="Título"><input className="campo" required value={f.titulo} onChange={e => setF({ ...f, titulo: e.target.value })} placeholder="Ex.: Tabela de preços e ofertas" /></Campo>
        <Campo rotulo="Conteúdo"><textarea className="campo fino font-mono text-xs leading-relaxed" rows={14} required value={f.conteudo} onChange={e => setF({ ...f, conteudo: e.target.value })}
          placeholder={'Escreva livremente. Para FAQ, use:\n\nPergunta: Tem certificado?\nResposta: Sim, certificado digital ao concluir.'} /></Campo>
        <Interruptor ligado={f.todos} mudar={x => setF({ ...f, todos: x })} rotulo="Disponível para todos os agentes da empresa" descricao="Desligado, só este agente usa este conteúdo." />
        <div className="flex justify-end gap-2 border-t border-linha pt-4"><button type="button" className="btn-s" onClick={() => setNovo(false)}>Cancelar</button><button className="btn-p">Adicionar à base</button></div>
      </form>
    </Modal>
  </>;
}

const SUGESTOES = ['Oi! Quero saber do curso', 'Quanto custa?', 'Tem certificado?'];

export function Simulador({ agenteId, nomeIa, className = '', rascunho, fechar }: { agenteId: string; nomeIa: string; className?: string; rascunho?: any; fechar?: () => void }) {
  const toast = useToast();
  const [msgs, setMsgs] = useState<{ papel: 'user' | 'assistant'; texto: string; acoes?: any[]; fontes?: string[] }[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [falha, setFalha] = useState('');
  const lista = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  useEffect(() => { setMsgs([]); setFalha(''); }, [agenteId]);
  // Rola só a conversa (scrollIntoView rolava a página inteira junto)
  useEffect(() => { const el = lista.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }, [msgs, pensando]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!texto.trim() || pensando) return;
    const novas = [...msgs, { papel: 'user' as const, texto }];
    setMsgs(novas); setTexto(''); setPensando(true); setFalha('');
    try {
      const r = await api(`/api/agentes/${agenteId}/simular`, { corpo: { mensagens: novas.map(({ papel, texto }) => ({ papel, texto })), ...(rascunho ? { rascunho } : {}) } });
      // Em várias bolhas, como chega no WhatsApp (ferramentas e fontes ficam na última)
      const partes: string[] = r.partes?.length ? r.partes : [r.resposta || (r.semAviso ? '(nada é enviado ao cliente: o vendedor assume a conversa daqui)' : '(sem resposta)')];
      setMsgs([...novas, ...partes.map((texto, i) => ({ papel: 'assistant' as const, texto, ...(i === partes.length - 1 ? { acoes: r.acoes, fontes: r.fontes } : {}) }))]);
    } catch (x: any) { setFalha(x.message || 'Erro desconhecido'); setMsgs(msgs); setTexto(texto); }
    finally { setPensando(false); }
  }
  const rotuloAcao = (a: any) => ({
    buscar_conhecimento: `Buscou na base: "${a.entrada?.consulta}"`, mover_etapa: `Moveu para "${a.entrada?.etapa}"`,
    atualizar_contato: `Salvou no CRM: ${Object.entries({ ...a.entrada, ...(a.entrada?.campos || {}) }).filter(([k]) => k !== 'campos').map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(',') : v}`).join(', ')}`,
    transferir_para_humano: `Transferiu para humano: ${a.entrada?.motivo}`, registrar_nota: `Nota: ${a.entrada?.texto}`,
    passar_para_vendedor: `Passou para o vendedor: ${a.entrada?.motivo}`, qualificar_lead: `Qualificou: ${a.entrada?.temperatura} (${a.entrada?.nota})`,
  } as Record<string, string>)[a.ferramenta] || a.ferramenta;
  const rotuloIa = <div className="mb-1 flex items-center gap-1 text-[11px] text-apagado"><Bot size={11} />{nomeIa} · IA</div>;

  return <aside className={`flex min-h-0 w-full flex-col bg-painel lg:w-[380px] lg:shrink-0 lg:border-l lg:border-linha xl:w-[400px] ${className}`} aria-label="Simulador">
    <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-linha py-2.5 pr-2 pl-4">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: 'var(--grad-marca)' }}><Bot size={17} />
        <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-painel bg-[#34d399]" /></div>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[13.5px] font-semibold">Testar a {nomeIa}</h2>
        <p className="mt-0.5 truncate text-xs text-apagado">{rascunho ? <span className="font-medium text-alerta">Testando as alterações ainda não salvas</span> : 'Fale como um cliente. Nada é enviado.'}</p>
      </div>
      <button className="btn-g h-8 px-2 text-xs" title="Apagar a conversa de teste e começar de novo" onClick={() => setMsgs([])} disabled={msgs.length === 0 || pensando}><RotateCcw size={13} /> Reiniciar</button>
      {fechar && <button className="btn-icone h-8 w-8" onClick={fechar} aria-label="Fechar teste"><X size={15} /></button>}
    </div>

    <div ref={lista} className="fino min-h-0 flex-1 overflow-y-auto bg-[#efeae2] px-4 py-4 dark:bg-[#0b141a]">
      {msgs.length === 0 && !pensando
        ? <div className="flex h-full flex-col items-center justify-center py-8 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-linha bg-elevado text-suave"><Bot size={18} /></div>
          <div className="text-[13px] font-medium">Converse com a {nomeIa}</div>
          <p className="mt-1 max-w-64 text-xs text-apagado">Mande uma mensagem como se fosse um lead. Vale até o que você ainda não salvou.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {SUGESTOES.map(s => <button key={s} type="button" className="h-8 rounded-md border border-linha bg-elevado px-2.5 text-xs text-suave transition-colors hover:border-linha-forte hover:text-tinta"
              onClick={() => { setTexto(s); entrada.current?.focus(); }}>{s}</button>)}
          </div>
        </div>
        : <div className="space-y-3">
          {msgs.map((m, i) => m.papel === 'user'
            ? <div key={i} className="flex justify-start"><div className="max-w-[85%] rounded-2xl rounded-bl-md border border-linha bg-painel px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap shadow-[0_1px_1px_rgb(16_24_40/0.05)]">{m.texto}</div></div>
            : <div key={i} className={`flex flex-col items-end ${i > 0 && msgs[i - 1].papel === 'assistant' ? '!-mt-1.5' : ''}`}>
              {!(i > 0 && msgs[i - 1].papel === 'assistant') && rotuloIa}
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#d9fdd3] px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-[#111b21] shadow-[0_1px_1px_rgb(16_24_40/0.06)] dark:bg-[#005c4b] dark:text-[#e9edef]">{m.texto}</div>
              {!!m.fontes?.length && <div className="mt-1.5 flex max-w-[85%] flex-wrap justify-end gap-1">
                {m.fontes.map(f => <span key={f} className="flex max-w-full items-center gap-1 rounded-full border border-acento/25 bg-acento/10 px-2 py-0.5 text-[11px] text-acento" title={`A IA leu “${f}” antes de responder`}>
                  <BookOpen size={10} className="shrink-0" /><span className="truncate">{f}</span></span>)}
              </div>}
              {!!m.acoes?.length && <div className="mt-1.5 flex max-w-[85%] flex-col items-end gap-1">
                {m.acoes.map((a, j) => <div key={j} className="flex max-w-full items-center gap-1.5 rounded border border-linha bg-elevado px-1.5 py-0.5 text-[11px] text-suave" title={rotuloAcao(a)}>
                  <Wrench size={11} className="shrink-0 text-apagado" /><span className="truncate">{rotuloAcao(a)}</span>
                </div>)}
              </div>}
            </div>)}
          {pensando && <div className="flex flex-col items-end">
            {rotuloIa}
            <div className="flex items-center gap-1.5 rounded-2xl rounded-br-md bg-[#d9fdd3] px-3.5 py-2 text-xs text-[#3b4a54] dark:bg-[#005c4b] dark:text-[#e9edef]"><Loader2 size={12} className="animate-spin" /> digitando…</div>
          </div>}
        </div>}
    </div>

    {falha && <div role="alert" className="flex shrink-0 items-start gap-2 border-t border-perigo/25 bg-perigo/[0.07] px-4 py-3 text-[12.5px] leading-relaxed">
      <AlertTriangle size={15} className="mt-0.5 shrink-0 text-perigo" />
      <div className="min-w-0 flex-1"><div className="font-semibold text-perigo">A IA não respondeu</div><div className="text-suave">{falha}</div></div>
      <button className="btn-icone h-7 w-7 shrink-0" onClick={() => setFalha('')} aria-label="Fechar aviso"><X size={13} /></button>
    </div>}
    <form onSubmit={enviar} className="flex shrink-0 items-center gap-2 border-t border-linha p-3">
      <input ref={entrada} className="campo" aria-label="Mensagem do cliente" placeholder="Escreva como se fosse o cliente…" value={texto} onChange={e => setTexto(e.target.value)} />
      <button className="btn-p w-9 px-0" aria-label="Enviar mensagem de teste" disabled={!texto.trim() || pensando}><Send size={15} /></button>
    </form>
  </aside>;
}

const rotuloHoras = (h: number) => h < 1 ? `${Math.round(h * 60)} min` : h < 24 ? `${h}h` : h % 24 === 0 ? `${h / 24} ${h === 24 ? 'dia' : 'dias'}` : `${h}h`;
const VOZES_OPENAI = [['nova', 'Nova — feminina, simpática'], ['shimmer', 'Shimmer — feminina, suave'], ['coral', 'Coral — feminina, calorosa'], ['sage', 'Sage — feminina, calma'], ['alloy', 'Alloy — neutra'], ['echo', 'Echo — masculina'], ['onyx', 'Onyx — masculina, grave'], ['fable', 'Fable — masculina, expressiva']];

export function FollowupEAudio({ sel, mudar, admin }: { sel: any; mudar: (c: string, v: any) => void; admin: boolean }) {
  const toast = useToast();
  const fu = sel.config?.followup || {};
  const au = sel.config?.audio || {};
  const intervalos: number[] = fu.intervalos_horas?.length ? fu.intervalos_horas : [2, 24];
  const [templates, setTemplates] = useState<any[] | null>(null);
  const [novoIntervalo, setNovoIntervalo] = useState('72');
  const [tocando, setTocando] = useState(false);
  useEffect(() => { api('/api/templates').then(r => setTemplates(r.templates.filter((t: any) => t.status === 'APPROVED'))).catch(() => setTemplates([])); }, []);
  const tpl = templates?.find(t => t.nome === fu.template?.nome);
  const definirTemplate = (nome: string) => {
    const t = templates?.find(x => x.nome === nome);
    mudar('config.followup.template', t ? { nome: t.nome, idioma: t.idioma, variaveis: Array.from({ length: t.variaveis }, (_, i) => i === 0 ? '{primeiro_nome}' : '') } : null);
  };
  async function ouvir() {
    setTocando(true);
    try {
      const r = await fetch(caminhoApi(`/api/agentes/${sel.id}/voz-teste`), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessao.token}` },
        body: JSON.stringify({ provedor: au.provedor || 'openai', voz: au.voz || undefined, modelo: au.modelo, naturalidade: au.naturalidade, velocidade: au.velocidade,
          texto: `Oi, tudo bem? Aqui é a ${sel.config?.persona?.nome || 'Clara'}, da Escola Instructiva. Olha, eu vi que você se interessou pelo curso, né? Me conta rapidinho o que você quer aprender, que aí eu já te passo certinho como funciona, tá bom?` }) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.erro || 'Não consegui gerar a voz');
      const audio = new Audio(URL.createObjectURL(await r.blob()));
      audio.onended = () => setTocando(false); await audio.play();
    } catch (e: any) { toast({ titulo: 'Voz indisponível', texto: e.message, tipo: 'erro' }); setTocando(false); }
  }
  const variaveis: string[] = fu.template?.variaveis || [];
  const podeRemover = admin && intervalos.length > 1;

  return <>
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-acento/25 bg-acento/[0.06] px-4 py-3 text-[13px]">
      <Repeat size={16} className="shrink-0 text-acento" />
      <span className="min-w-0 flex-1 basis-[240px] text-suave"><span className="font-medium text-tinta">Agora tem cadência por coluna do funil</span> (IA, template e tarefa de ligar). Onde a coluna tem cadência, ela vale no lugar deste follow-up simples.</span>
      <LinkCrm destino="follow-up" className="btn-s h-8 px-3 text-xs">Abrir Follow-up</LinkCrm>
    </div>
    <Grupo icone={Repeat} titulo="Follow-up automático" texto="Quando o lead para de responder, a IA retoma a conversa de onde parou: curta, sem pressão e só das 8h às 21h. Se ele recusou ou já comprou, ela não insiste.">
      <Chave ligado={!!fu.ativo} desabilitado={!admin} rotulo="Retomar conversas paradas"
        mudar={x => { mudar('config.followup.ativo', x); if (!fu.intervalos_horas) mudar('config.followup.intervalos_horas', intervalos); }}
        descricao={fu.ativo ? `${intervalos.length} ${intervalos.length === 1 ? 'tentativa' : 'tentativas'} depois que o lead some.` : 'Desligado: a IA só responde quando o lead escreve.'} />
    </Grupo>

    {fu.ativo && <>
      <Grupo titulo="Tentativas" texto="Tempo sem resposta, contado da última mensagem, até cada nova tentativa. No máximo 6.">
        <div className="flex flex-wrap items-center gap-2">
          {intervalos.map((h, i) => <span key={i} className={`inline-flex h-8 items-center gap-2 rounded-md border border-linha bg-elevado pl-2.5 text-[13px] ${podeRemover ? 'pr-1' : 'pr-2.5'}`}>
            <span className="num text-[11px] font-medium text-acento">{i + 1}ª</span><span className="num font-medium">{rotuloHoras(h)}</span>
            {podeRemover && <button type="button" className="flex h-6 w-6 items-center justify-center rounded text-apagado transition-colors hover:bg-realce hover:text-tinta" aria-label={`Remover a ${i + 1}ª tentativa`}
              onClick={() => mudar('config.followup.intervalos_horas', intervalos.filter((_, j) => j !== i))}><X size={13} /></button>}
          </span>)}
        </div>
        {admin && intervalos.length < 6 && <div className="flex flex-wrap items-center gap-2">
          <select className="campo num w-auto" aria-label="Tempo da nova tentativa" value={novoIntervalo} onChange={e => setNovoIntervalo(e.target.value)}>
            {[0.5, 1, 2, 4, 6, 12, 24, 48, 72, 120, 168].map(h => <option key={h} value={h}>{rotuloHoras(h)}</option>)}</select>
          <button type="button" className="btn-s" onClick={() => mudar('config.followup.intervalos_horas', [...intervalos, Number(novoIntervalo)].sort((a, b) => a - b))}><Plus size={14} /> Adicionar tentativa</button>
        </div>}
      </Grupo>

      <Grupo titulo="Depois de 24 horas" texto="Fora da janela de 24h, a Meta só deixa mandar template aprovado. Sem template, os follow-ups param aí.">
        {templates === null ? <Esqueleto className="h-9" />
          : <Campo rotulo="Template aprovado" ajuda={templates.length === 0 ? <>Nenhum template aprovado ainda. Crie um em <LinkCrm destino="campanhas" className="text-acento hover:underline">Campanhas</LinkCrm>.</> : undefined}>
            <select className="campo" disabled={!admin} value={fu.template?.nome || ''} onChange={e => definirTemplate(e.target.value)}>
              <option value="">Não usar template (parar em 24h)</option>{templates.map(t => <option key={t.nome} value={t.nome}>{t.nome}</option>)}</select>
          </Campo>}
        {tpl && variaveis.length > 0 && <div>
          <span className="rotulo">Variáveis do template</span>
          <div className="space-y-2">
            {variaveis.map((val, i) => <label key={i} className="flex items-center gap-2"><span className="w-10 shrink-0 font-mono text-xs text-apagado">{`{{${i + 1}}}`}</span>
              <input className="campo" disabled={!admin} value={val} placeholder="{primeiro_nome}" onChange={e => { const x = [...fu.template.variaveis]; x[i] = e.target.value; mudar('config.followup.template', { ...fu.template, variaveis: x }); }} /></label>)}
          </div>
          <span className="mt-1 block text-xs text-apagado">{'{primeiro_nome}'} vira o primeiro nome do lead.</span>
        </div>}
        {tpl && <div>
          <span className="rotulo">Texto do template</span>
          <div className="rounded-lg border border-linha bg-elevado px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-suave">{tpl.corpo}</div>
        </div>}
      </Grupo>
    </>}

    <Grupo icone={AudioLines} titulo="Resposta em áudio" texto="A IA ouve os áudios do lead (transcreve) e responde com mensagem de voz. Se a resposta tiver link, ela fala a mensagem e manda o link escrito logo depois. A chave da ElevenLabs sozinha já faz a IA ouvir e falar.">
      <Chave ligado={!!au.ativo} desabilitado={!admin} rotulo="Responder com voz" mudar={x => mudar('config.audio.ativo', x)}
        descricao={au.ativo ? (au.quando === 'sempre' ? 'Responde em voz sempre que a resposta for curta, e sempre que o lead mandar ou pedir áudio.' : 'Responde em voz quando o lead manda áudio ou pede áudio (“me manda um áudio”).') : 'Desligado: a IA sempre responde em texto.'} />
      {au.ativo && <div role="radiogroup" aria-label="Quando responder em voz" className="grid gap-2 @md:grid-cols-2">
        {([['pedido', 'Quando o lead manda ou pede áudio', 'O mais natural: conversa em áudio com quem prefere áudio.'], ['sempre', 'Sempre que der', 'Também em respostas curtas por texto. Passa mais proximidade, gasta mais créditos de voz.']] as const).map(([k, t, d]) =>
          <label key={k} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${(au.quando || 'pedido') === k ? 'border-acento/50 bg-acento/[0.06]' : 'border-linha hover:border-linha-forte'}`}>
            <input type="radio" name="quando-audio" className="mt-0.5 h-4 w-4" disabled={!admin} checked={(au.quando || 'pedido') === k} onChange={() => mudar('config.audio.quando', k)} />
            <span><span className="block text-[13px] font-medium">{t}</span><span className="block text-xs text-apagado">{d}</span></span>
          </label>)}
      </div>}
    </Grupo>

    {au.ativo && <Grupo titulo="Voz" texto="O serviço e a voz que a IA usa nas respostas. Ouça antes de salvar.">
      <div className="grid gap-4 @md:grid-cols-2">
        <Campo rotulo="Serviço de voz">
          <select className="campo" disabled={!admin} value={au.provedor || 'openai'} onChange={e => { mudar('config.audio.provedor', e.target.value); mudar('config.audio.voz', e.target.value === 'openai' ? 'nova' : ''); }}>
            <option value="elevenlabs">ElevenLabs (voz mais natural)</option><option value="openai">OpenAI (precisa da chave da OpenAI)</option></select>
        </Campo>
        {(au.provedor || 'openai') === 'openai'
          ? <Campo rotulo="Voz"><select className="campo" disabled={!admin} value={au.voz || 'nova'} onChange={e => mudar('config.audio.voz', e.target.value)}>{VOZES_OPENAI.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
          : <VozesElevenLabs valor={au.voz || ''} mudar={v => mudar('config.audio.voz', v)} admin={admin} />}
        {au.provedor === 'elevenlabs' && <>
          <Campo rotulo="Modelo da voz">
            <select className="campo" disabled={!admin} value={au.modelo || 'v2'} onChange={e => mudar('config.audio.modelo', e.target.value)}>
              <option value="v3">Mais humana e expressiva (Eleven v3, recomendado)</option>
              <option value="v2">Padrão, mais estável (Multilingual v2)</option>
              <option value="flash">Mais rápida e barata (Flash v2.5)</option>
            </select>
          </Campo>
          <Campo rotulo="Velocidade">
            <select className="campo" disabled={!admin} value={String(au.velocidade || 1)} onChange={e => mudar('config.audio.velocidade', Number(e.target.value))}>
              <option value="0.9">Mais calma</option><option value="1">Normal</option><option value="1.05">Um pouco mais rápida</option><option value="1.1">Rápida</option>
            </select>
          </Campo>
          <div className="@md:col-span-2">
            <span className="rotulo">Jeito da voz</span>
            <div role="radiogroup" aria-label="Jeito da voz" className="grid gap-2 @md:grid-cols-3">
              {([['expressiva', 'Expressiva', 'Varia a entonação como gente. Soa menos robótica.'], ['equilibrada', 'Equilibrada', 'Natural, com pouca variação.'], ['estavel', 'Estável', 'Sempre igual. Mais “locutora”.']] as const).map(([k, t, d]) =>
                <label key={k} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${(au.naturalidade || 'expressiva') === k ? 'border-acento/50 bg-acento/[0.06]' : 'border-linha hover:border-linha-forte'}`}>
                  <input type="radio" name="naturalidade-voz" className="mt-0.5 h-4 w-4" disabled={!admin} checked={(au.naturalidade || 'expressiva') === k} onChange={() => mudar('config.audio.naturalidade', k)} />
                  <span><span className="block text-[13px] font-medium">{t}</span><span className="block text-xs text-apagado">{d}</span></span>
                </label>)}
            </div>
          </div>
        </>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-s" disabled={tocando} onClick={ouvir}>{tocando ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Ouvir a voz</button>
        <span className="text-xs text-apagado">A IA fala uma frase de teste com a voz, o modelo e o jeito escolhidos.</span>
      </div>
      {au.provedor === 'elevenlabs' && <div className="rounded-xl border border-linha bg-elevado/60 p-4 text-[12.5px] leading-relaxed text-suave">
        <div className="mb-1.5 font-semibold text-tinta">Para soar como gente do time</div>
        <ul className="list-disc space-y-1 pl-4">
          <li><b className="font-medium text-tinta">Use uma voz brasileira de verdade:</b> na ElevenLabs, abra <b>Voice Library</b>, filtre por <b>Portuguese</b> e sotaque <b>Brazilian</b>, clique em <b>Add to my voices</b>. Ela aparece aqui na lista.</li>
          <li><b className="font-medium text-tinta">Ou clone a voz de alguém da equipe</b> (com autorização): em <b>Voices → Add a new voice → Instant Voice Clone</b>, suba 1 a 2 minutos de áudio limpo dessa pessoa falando natural. É o que mais tira a cara de IA.</li>
          <li>A IA já escreve os áudios do jeito que se fala (“pra”, “tá”, “né”), sem listas nem números soltos.</li>
        </ul>
      </div>}
    </Grupo>}
  </>;
}

/** Escolher a voz da ElevenLabs: as vozes da conta (ou as prontas), com prévia, ou colar o ID de outra voz */
function VozesElevenLabs({ valor, mudar, admin }: { valor: string; mudar: (v: string) => void; admin: boolean }) {
  const [d, setD] = useState<{ configurada: boolean; da_conta: boolean; aviso: string | null; vozes: any[] } | null>(null);
  const [erro, setErro] = useState('');
  const [tocando, setTocando] = useState('');
  const [outra, setOutra] = useState(false);
  const carregar = () => { setD(null); setErro(''); api('/api/agentes/vozes/elevenlabs').then(setD).catch(e => setErro(e.message)); };
  useEffect(carregar, []);
  if (erro) return <div className="space-y-2 @md:col-span-2"><Aviso tom="perigo" titulo="Não deu para carregar as vozes">{erro}</Aviso><button type="button" className="btn-s h-8 text-xs" onClick={carregar}>Tentar de novo</button></div>;
  if (!d) return <Esqueleto className="h-9 self-end" />;
  const atual = d.vozes.find(v => v.id === valor);
  const manual = outra || (!!valor && !atual);
  function previa() {
    if (!atual?.preview) return;
    setTocando(atual.id);
    const a = new Audio(atual.preview); a.onended = () => setTocando(''); a.play().catch(() => setTocando(''));
  }
  const rotulo = (v: any) => [v.nome, v.genero === 'female' ? 'feminina' : v.genero === 'male' ? 'masculina' : v.genero, v.descricao || v.sotaque, v.categoria && v.categoria !== 'premade' ? 'sua' : ''].filter(Boolean).join(' · ');
  return <div className="space-y-3 @md:col-span-2">
    {!d.configurada && <div className="space-y-2 rounded-xl border border-alerta/30 bg-alerta/[0.06] p-3 text-[12.5px] leading-relaxed">
      <div className="font-semibold text-alerta">Falta a chave da ElevenLabs</div>
      <ol className="list-decimal space-y-0.5 pl-4 text-suave">
        <li>Na ElevenLabs: perfil → <b>API Keys</b> → crie a chave com acesso a <b>Text to Speech</b> e <b>Voices</b> e copie.</li>
        <li>No Railway: serviço da Clara → <b>Variables</b> → <b>New Variable</b>. Nome <code className="font-mono text-tinta">ELEVENLABS_API_KEY</code>, valor: a chave.</li>
        <li>Espere o Railway reiniciar (1 a 2 minutos) e clique em Conferir.</li>
      </ol>
      <button type="button" className="btn-s h-8 text-xs" onClick={carregar}>Conferir</button>
    </div>}
    <div className="grid gap-3 @md:grid-cols-2">
      <Campo rotulo="Voz" ajuda={d.da_conta ? `${d.vozes.length} ${d.vozes.length === 1 ? 'voz' : 'vozes'} da sua conta. As marcadas "sua" você criou, clonou ou adicionou da biblioteca.` : 'Vozes prontas da ElevenLabs (todas falam português).'}>
        <div className="flex gap-2">
          <select className="campo min-w-0 flex-1" disabled={!admin} value={manual ? '__outra' : valor}
            onChange={e => { if (e.target.value === '__outra') { setOutra(true); } else { setOutra(false); mudar(e.target.value); } }}>
            <option value="">Escolha a voz…</option>
            {d.vozes.map(v => <option key={v.id} value={v.id}>{rotulo(v)}</option>)}
            <option value="__outra">Outra voz (colar o ID)…</option>
          </select>
          {atual?.preview && <button type="button" className="btn-icone shrink-0 border border-linha" onClick={previa} title="Ouvir a prévia da ElevenLabs" aria-label="Ouvir a prévia da voz">{tocando === atual.id ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}</button>}
        </div>
      </Campo>
      {manual && <Campo rotulo="ID da voz" ajuda="Na ElevenLabs, abra a voz (em My Voices) e copie o Voice ID. Tem uns 20 caracteres. Não é a chave da API.">
        <input className="campo font-mono" disabled={!admin} value={valor} placeholder="ex.: 21m00Tcm4TlvDq8ikWAM" onChange={e => mudar(e.target.value.trim())} />
      </Campo>}
    </div>
    {d.aviso && <p className="flex items-start gap-1.5 text-xs leading-relaxed text-alerta"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{d.aviso}{!d.da_conta && ' Mostrando as vozes prontas.'}</p>}
    {manual && valor.length > 40 && <p className="flex items-start gap-1.5 text-xs leading-relaxed text-perigo"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Isso parece a chave da API, não o ID de uma voz. Apague daqui: a chave vai só no Railway.</p>}
  </div>;
}
