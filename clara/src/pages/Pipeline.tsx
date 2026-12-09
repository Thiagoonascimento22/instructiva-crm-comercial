// Funil no padrão do CRM comercial: colunas com total em R$, cartões com curso, valor, tarefa,
// idade do lead e "parado há", ficha do lead, motivo de perda, seleção em massa e listas de captação.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot, User, Lock, Search, Plus, MoreHorizontal, ListPlus, Columns3, Upload, Download, CheckSquare, Square, X, Megaphone, ArrowRightLeft, UserCheck,
  Tag, Archive, StickyNote, RefreshCw, Hourglass, BellOff, PartyPopper, Receipt, ListFilter, ChevronDown, Repeat,
} from 'lucide-react';
import { Temperatura } from '../components/PecasContato';
import { api } from '../api';
import { moeda, useToast, Avatar, formatarTelefone, inteiro, abrirNoCrm } from '../util';
import { Pagina, Aviso, Esqueleto, Selo } from '../ui';
import { useEvento } from '../tempoReal';
import FichaLead from '../components/FichaLead';
import ModalVenda, { PAGAMENTO } from '../components/ModalVenda';
import { ModalNovoLead, ModalPerda, ModalColunas, ModalListas, ModalImportar } from '../components/FunilModais';
import { idadeLead, diasParado, situacaoTarefa, TAREFA, quandoTarefa, baixarCsv } from '../components/funil';
import type { Ctx } from '../App';

type Filtros = { busca: string; responsavel: string; entrada: string; tarefas: boolean; lista: { id: string; nome: string } | null };
const FILTROS_PADRAO: Filtros = { busca: '', responsavel: '', entrada: '', tarefas: false, lista: null };
const CHAVE_FILTROS = 'clara.funil.filtros';
const POR_COLUNA = 60;

function lerFiltros(): Filtros {
  try { return { ...FILTROS_PADRAO, ...JSON.parse(localStorage.getItem(CHAVE_FILTROS) || '{}'), busca: '' }; } catch { return FILTROS_PADRAO; }
}

export default function Pipeline({ ctx }: { ctx: Ctx }) {
  const toast = useToast();
  const [quadro, setQuadro] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [f, setF] = useState<Filtros>(lerFiltros);
  const [equipe, setEquipe] = useState<any[]>([]);
  const [produtos, setProdutos] = useState<any[]>([]);
  const [canais, setCanais] = useState<any[]>([]);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { tipo: 'novo'; etapaId?: string } | { tipo: 'colunas' | 'listas' | 'importar' }>(null);
  const [perda, setPerda] = useState<{ ids: string[]; etapaId: string; atual?: string | null } | null>(null);
  const [venda, setVenda] = useState<any>(null);
  const [festa, setFesta] = useState<any>(null);
  const [selecionando, setSelecionando] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [limite, setLimite] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState(false);
  const podeMover = ctx.empresa.papel !== 'observador';
  const admin = ctx.empresa.papel === 'admin';

  useEffect(() => {
    api('/api/equipe').then(setEquipe).catch(() => {});
    api('/api/produtos').then(setProdutos).catch(() => {});
    api('/api/canais').then(r => setCanais((r.canais || []).filter((c: any) => c.ativo !== false))).catch(() => {});
  }, []);
  useEffect(() => { try { const { busca: _b, ...resto } = f; localStorage.setItem(CHAVE_FILTROS, JSON.stringify(resto)); } catch { /* */ } }, [f]);

  const consulta = useMemo(() => {
    const p = new URLSearchParams();
    if (f.busca.trim()) p.set('busca', f.busca.trim());
    if (f.responsavel) p.set('responsavel', f.responsavel);
    if (f.entrada) p.set('entrada', f.entrada);
    if (f.tarefas) p.set('tarefas', 'pendentes');
    if (f.lista) p.set('lista_id', f.lista.id);
    return p.toString();
  }, [f]);
  const carregar = useCallback(() => api(`/api/pipeline/quadro${consulta ? `?${consulta}` : ''}`)
    .then(q => { setQuadro(q); setErro(''); })
    .catch((e: any) => setErro(e.message)), [consulta]);
  useEffect(() => { const t = setTimeout(carregar, f.busca ? 250 : 0); return () => clearTimeout(t); }, [carregar]);
  // Muitas mudanças chegam juntas (IA, webhook, ações em massa): junta numa recarga só
  const recarga = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agendarRecarga = useCallback(() => { if (recarga.current) clearTimeout(recarga.current); recarga.current = setTimeout(carregar, 700); }, [carregar]);
  useEvento('conversa:atualizada', agendarRecarga);
  // Cadência de follow-up de cada coluna (para o selo "Follow-up 1/3" no cartão)
  const [cadencias, setCadencias] = useState<Record<string, any>>({});
  useEffect(() => { api('/api/cadencias').then((l: any[]) => setCadencias(Object.fromEntries(l.filter(e => e.cadencia).map(e => [e.id, e.cadencia])))).catch(() => {}); }, []);

  const etapas: any[] = quadro?.etapas || [];
  const todos: any[] = useMemo(() => etapas.flatMap(e => e.cards), [etapas]);
  const porId = useMemo(() => new Map(todos.map(c => [c.id, c])), [todos]);
  const resumo = useMemo(() => ({
    abertos: etapas.filter(e => e.tipo === 'aberta').reduce((s, e) => s + e.cards.length, 0),
    valor: etapas.filter(e => e.tipo === 'aberta').reduce((s, e) => s + e.total_valor, 0),
    semDono: todos.filter(c => !c.atribuido_a).length,
    tarefas: todos.filter(c => { const s = situacaoTarefa(c.tarefa_em, c.tarefa_feita); return s === 'atrasada' || s === 'hoje'; }).length,
    atrasadas: todos.filter(c => situacaoTarefa(c.tarefa_em, c.tarefa_feita) === 'atrasada').length,
  }), [etapas, todos]);
  const filtrando = !!(f.busca.trim() || f.responsavel || f.entrada || f.tarefas || f.lista);

  // ── Mover ──
  function moverLocal(ids: string[], etapaId: string) {
    setQuadro((q: any) => {
      const mov = q.etapas.flatMap((e: any) => e.cards).filter((c: any) => ids.includes(c.id)).map((c: any) => ({ ...c, etapa_id: etapaId }));
      return { ...q, etapas: q.etapas.map((e: any) => {
        const cards = e.id === etapaId ? [...mov, ...e.cards.filter((c: any) => !ids.includes(c.id))] : e.cards.filter((c: any) => !ids.includes(c.id));
        return { ...e, cards, total_valor: cards.reduce((s: number, c: any) => s + (Number(c.valor) || 0), 0) };
      }) };
    });
  }
  async function mover(ids: string[], etapaId: string, motivo?: string) {
    const etapa = etapas.find(e => e.id === etapaId);
    if (!etapa) return;
    if (etapa.tipo === 'perdido' && motivo === undefined) return setPerda({ ids, etapaId, atual: ids.length === 1 ? porId.get(ids[0])?.motivo_perda : null });
    const primeiro = porId.get(ids[0]);
    moverLocal(ids, etapaId);
    try {
      if (ids.length === 1) await api(`/api/conversas/${ids[0]}`, { metodo: 'PATCH', corpo: { etapa_id: etapaId, ...(motivo ? { motivo_perda: motivo } : {}) } });
      else await api('/api/pipeline/massa', { corpo: { ids, acao: 'mover', etapa_id: etapaId, motivo_perda: motivo } });
      if (etapa.tipo === 'ganho' && ids.length === 1 && primeiro) setFesta({ ...primeiro, etapa_nome: etapa.nome });
      if (ids.length > 1) toast({ titulo: `${ids.length} leads movidos`, texto: `Para “${etapa.nome}”`, tipo: 'ok' });
      setSel(new Set());
    } catch (e: any) { toast({ titulo: 'Não deu para mover', texto: e.message, tipo: 'erro' }); }
    carregar();
  }
  function soltar(etapaId: string) {
    setSobre(null);
    const id = arrastando; setArrastando(null);
    if (!id) return;
    const ids = sel.has(id) && sel.size > 1 ? [...sel] : [id];
    const card = porId.get(id);
    if (!card || (ids.length === 1 && card.etapa_id === etapaId)) return;
    mover(ids, etapaId);
  }

  // ── Massa ──
  async function emMassa(corpo: any, ok: string) {
    try { const r = await api('/api/pipeline/massa', { corpo: { ids: [...sel], ...corpo } }); toast({ titulo: ok, texto: `${r.afetados} lead(s)`, tipo: 'ok' }); setSel(new Set()); carregar(); }
    catch (e: any) { toast({ titulo: 'Não deu para concluir', texto: e.message, tipo: 'erro' }); }
  }
  function enviarCampanha() {
    const contatos = [...new Set([...sel].map(id => porId.get(id)?.contato_id).filter(Boolean))];
    try { sessionStorage.setItem('clara.campanha.selecao', JSON.stringify({ contato_ids: contatos, rotulo: `${contatos.length} leads selecionados no funil` })); } catch { /* */ }
    abrirNoCrm('campanhas');
  }
  const alternar = (id: string) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const sairSelecao = () => { setSelecionando(false); setSel(new Set()); };

  function exportar() {
    const nomeEtapa = new Map(etapas.map(e => [e.id, e.nome]));
    baixarCsv(`funil-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Nome', 'WhatsApp', 'E-mail', 'Coluna', 'Curso', 'Valor', 'Pagamento', 'Responsável', 'Etiquetas', 'Entrou em', 'Tarefa', 'Tarefa em', 'Motivo da perda', 'Lista'],
      todos.map(c => [c.contato_nome, c.telefone, c.email, nomeEtapa.get(c.etapa_id), c.produto_interesse, c.valor != null ? String(c.valor).replace('.', ',') : '', PAGAMENTO[c.forma_pagamento] || c.forma_pagamento,
        c.atribuido_nome, (c.etiquetas || []).join(', '), new Date(c.criado_em).toLocaleString('pt-BR'), c.tarefa_feita ? '' : c.tarefa_texto,
        c.tarefa_em && !c.tarefa_feita ? new Date(c.tarefa_em).toLocaleString('pt-BR') : '', c.motivo_perda, c.lista_nome]));
    toast({ titulo: 'Planilha baixada', texto: `${inteiro(todos.length)} leads${filtrando ? ' (com os filtros atuais)' : ''}`, tipo: 'ok' });
  }

  const abrirVenda = (lead: any) => setVenda({
    conversa_id: lead.id, cliente_nome: lead.contato?.nome || lead.contato_nome || lead.contato?.nome_perfil || '', cliente_tel: formatarTelefone(lead.contato?.telefone || lead.telefone || ''),
    cliente_email: lead.contato?.email || lead.email || '', produto: lead.produto_interesse || '', valor: lead.valor, forma_pagamento: lead.forma_pagamento, vendedor_id: lead.atribuido_a || ctx.usuario.id,
  });
  const perdidoPadrao = etapas.find(e => e.tipo === 'perdido');

  return <Pagina
    titulo="Funil"
    descricao={quadro ? <><span className="num">{inteiro(resumo.abertos)}</span> leads em andamento · <span className="num">{moeda(resumo.valor)}</span> em negociação</> : 'Carregando…'}
    acoes={<>
      <div className="relative w-40 sm:w-60">
        <Search size={14} className="pointer-events-none absolute inset-y-0 left-2.5 my-auto text-apagado" />
        <input className="campo pl-8" placeholder="Buscar nome, número, curso" aria-label="Buscar lead" value={f.busca} onChange={e => setF({ ...f, busca: e.target.value })} />
      </div>
      {podeMover && <button className={`btn-s max-sm:hidden ${selecionando ? 'border-acento/50 text-acento' : ''}`} onClick={() => selecionando ? sairSelecao() : setSelecionando(true)} aria-pressed={selecionando}>
        <CheckSquare size={14} />{selecionando ? 'Sair da seleção' : 'Selecionar'}</button>}
      <div className="relative">
        <button className="btn-icone border border-linha bg-elevado" onClick={() => setMenu(m => !m)} aria-label="Mais opções do funil" aria-expanded={menu}><MoreHorizontal size={16} /></button>
        {menu && <>
          <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
          <div className="absolute top-full right-0 z-40 mt-1.5 w-56 overflow-hidden rounded-lg border border-linha bg-elevado p-1 shadow-flutua" role="menu">
            {[
              { i: ListPlus, n: 'Listas de captação', a: () => setModal({ tipo: 'listas' }) },
              ...(admin ? [{ i: Columns3, n: 'Colunas do funil', a: () => setModal({ tipo: 'colunas' }) }, { i: Upload, n: 'Importar planilha', a: () => setModal({ tipo: 'importar' }) }] : []),
              { i: Download, n: 'Baixar planilha', a: exportar },
              ...(podeMover ? [{ i: CheckSquare, n: selecionando ? 'Sair da seleção' : 'Selecionar vários', a: () => selecionando ? sairSelecao() : setSelecionando(true) }] : []),
            ].map(o => <button key={o.n} role="menuitem" className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-realce" onClick={() => { setMenu(false); o.a(); }}><o.i size={15} className="text-suave" />{o.n}</button>)}
          </div>
        </>}
      </div>
      {podeMover && <button className="btn-p" onClick={() => setModal({ tipo: 'novo' })}><Plus size={15} /><span className="max-sm:hidden">Novo lead</span></button>}
    </>}
    largura="cheia">

    <div className="flex h-full min-h-0 flex-col">
      {/* Filtros e números rápidos */}
      <div className="fino flex shrink-0 items-center gap-2 overflow-x-auto border-b border-linha px-4 py-2 md:px-8">
        <ListFilter size={14} className="shrink-0 text-apagado" />
        <Filtro valor={f.responsavel} mudar={v => setF({ ...f, responsavel: v })} rotulo="Responsável" opcoes={[['', 'Todos os responsáveis'], ['eu', 'Meus leads'], ['sem_dono', 'Sem dono'], ...equipe.filter(m => m.id !== ctx.usuario.id).map(m => [m.id, m.nome] as [string, string])]} />
        <Filtro valor={f.entrada} mudar={v => setF({ ...f, entrada: v })} rotulo="Entrada" opcoes={[['', 'Qualquer entrada'], ['hoje', 'Entraram hoje'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias']]} />
        <button className={`flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${f.tarefas ? 'border-alerta/50 bg-alerta/10 text-alerta' : 'border-linha text-suave hover:border-linha-forte hover:text-tinta'}`}
          onClick={() => setF({ ...f, tarefas: !f.tarefas })} aria-pressed={f.tarefas}>
          <Hourglass size={12} />Tarefas de hoje e atrasadas{!f.tarefas && resumo.tarefas > 0 && <span className={`num rounded px-1 text-[10px] leading-4 ${resumo.atrasadas ? 'bg-perigo text-white' : 'bg-alerta/20 text-alerta'}`}>{resumo.tarefas}</span>}
        </button>
        {f.lista && <span className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-info/40 bg-info/10 pr-1 pl-2.5 text-xs font-medium text-info">
          <ListPlus size={12} />{f.lista.nome}<button className="rounded p-0.5 hover:bg-info/20" onClick={() => setF({ ...f, lista: null })} aria-label="Tirar filtro da lista"><X size={12} /></button></span>}
        {filtrando && <button className="btn-g h-7 shrink-0 px-2 text-xs" onClick={() => setF({ ...FILTROS_PADRAO })}>Limpar filtros</button>}
        <div className="ml-auto flex shrink-0 items-center gap-3 pl-3 text-xs text-apagado">
          {quadro && resumo.semDono > 0 && f.responsavel !== 'sem_dono' && <button className="hover:text-tinta" onClick={() => setF({ ...f, responsavel: 'sem_dono' })}><span className="num font-medium text-alerta">{resumo.semDono}</span> sem dono</button>}
          {quadro?.limite_atingido && <span className="text-alerta">Mostrando os 3.000 mais recentes</span>}
        </div>
      </div>

      {erro && <div className="shrink-0 px-4 pt-4 md:px-8"><Aviso tom="perigo" titulo="Não deu para carregar o funil">{erro}</Aviso></div>}

      <div className="fino flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 py-4 max-md:snap-x max-md:snap-mandatory md:px-8">
        {!quadro && !erro && Array.from({ length: 5 }).map((_, i) => <Esqueleto key={i} className="h-full w-[calc(100vw-56px)] shrink-0 sm:w-[296px]" />)}

        {etapas.map(e => {
          const alvo = sobre === e.id;
          const max = limite[e.id] || POR_COLUNA;
          const visiveis = e.cards.slice(0, max);
          const todosSel = selecionando && visiveis.length > 0 && visiveis.every((c: any) => sel.has(c.id));
          return <section key={e.id} aria-label={`Coluna ${e.nome}`}
            className={`flex w-[calc(100vw-56px)] shrink-0 snap-start flex-col overflow-hidden rounded-xl border transition-colors sm:w-[296px] ${alvo ? 'border-acento/60 bg-acento/5 ring-1 ring-acento/30' : 'border-linha bg-painel/50'}`}
            onDragOver={ev => { ev.preventDefault(); setSobre(e.id); }}
            onDragLeave={ev => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setSobre(null); }}
            onDrop={() => soltar(e.id)}>
            <div className="h-[3px] shrink-0" style={{ background: e.cor }} aria-hidden />
            <header className="group flex h-11 shrink-0 items-center gap-2 border-b border-linha px-3">
              {selecionando && <button className="shrink-0 text-suave hover:text-tinta" aria-label={todosSel ? 'Desmarcar coluna' : 'Selecionar coluna'}
                onClick={() => setSel(s => { const n = new Set(s); visiveis.forEach((c: any) => todosSel ? n.delete(c.id) : n.add(c.id)); return n; })}>
                {todosSel ? <CheckSquare size={15} className="text-acento" /> : <Square size={15} />}</button>}
              <h2 className="min-w-0 truncate text-[13px] font-semibold" title={e.nome}>{e.nome}</h2>
              <span className="num rounded bg-realce px-1.5 text-[11px] leading-[18px] text-suave">{e.cards.length}</span>
              <span className="ml-auto flex shrink-0 items-center gap-1">
                {e.total_valor > 0 && <span className="num text-xs font-medium text-suave" title="Soma dos valores nesta coluna">{moeda(e.total_valor)}</span>}
                {podeMover && e.tipo === 'aberta' && <button className="btn-icone h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 max-md:opacity-100" onClick={() => setModal({ tipo: 'novo', etapaId: e.id })} aria-label={`Novo lead em ${e.nome}`}><Plus size={14} /></button>}
              </span>
            </header>

            <div className="fino min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
              {visiveis.map((c: any) => <Cartao key={c.id} c={c} cadencia={cadencias[e.id]} final={e.tipo !== 'aberta'} podeMover={podeMover} arrastando={arrastando === c.id || (!!arrastando && sel.has(arrastando) && sel.has(c.id))}
                selecionando={selecionando} marcado={sel.has(c.id)} marcar={() => alternar(c.id)}
                iniciar={() => setArrastando(c.id)} terminar={() => { setArrastando(null); setSobre(null); }} abrir={() => selecionando ? alternar(c.id) : setAberto(c.id)} />)}
              {e.cards.length > max && <button className="btn-g h-8 w-full text-xs" onClick={() => setLimite(l => ({ ...l, [e.id]: max + POR_COLUNA }))}>
                Ver mais {Math.min(POR_COLUNA, e.cards.length - max)} <span className="text-apagado">· {inteiro(e.cards.length - max)} restantes</span></button>}
              {e.cards.length === 0 && <div className={`flex h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs transition-colors ${alvo ? 'border-acento/50 text-acento' : 'border-linha-forte text-apagado'}`}>
                {arrastando ? 'Solte aqui' : filtrando ? 'Nenhum lead com estes filtros' : 'Nenhum lead nesta coluna'}
              </div>}
            </div>
          </section>;
        })}
      </div>
    </div>

    {/* Barra de ações em massa */}
    {selecionando && <div className="fixed inset-x-3 bottom-20 z-30 mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-xl border border-linha bg-elevado p-2 pl-4 shadow-flutua md:bottom-5">
      <span className="text-[13px] font-medium"><span className="num">{sel.size}</span> selecionado{sel.size === 1 ? '' : 's'}</span>
      <div className="mx-1 h-5 w-px bg-linha" />
      <AcaoMassa icone={ArrowRightLeft} nome="Mover" desativado={!sel.size} opcoes={etapas.map(e => [e.id, e.nome])} escolher={id => mover([...sel], id)} />
      <AcaoMassa icone={UserCheck} nome="Passar para" desativado={!sel.size} opcoes={[['', 'Sem dono'], ...equipe.map(m => [m.id, m.nome] as [string, string])]} escolher={id => emMassa({ acao: 'atribuir', atribuido_a: id || null }, id ? 'Leads passados' : 'Leads sem dono')} />
      <button className="btn-g h-8 px-2.5 text-xs" disabled={!sel.size} onClick={() => { const t = prompt('Etiqueta para os leads selecionados:'); if (t?.trim()) emMassa({ acao: 'etiqueta', etiqueta: t.trim() }, 'Etiqueta adicionada'); }}><Tag size={13} />Etiqueta</button>
      {podeMover && <button className="btn-g h-8 px-2.5 text-xs" disabled={!sel.size} onClick={enviarCampanha}><Megaphone size={13} />Campanha</button>}
      <button className="btn-g h-8 px-2.5 text-xs" disabled={!sel.size} onClick={() => { if (confirm(`Encerrar ${sel.size} conversa(s)? Elas saem do funil e ficam em "Fechadas" na caixa de entrada.`)) emMassa({ acao: 'encerrar' }, 'Conversas encerradas'); }}><Archive size={13} />Encerrar</button>
      <button className="btn-icone ml-auto" onClick={sairSelecao} aria-label="Sair da seleção"><X size={16} /></button>
    </div>}

    {/* Comemoração ao ganhar */}
    {festa && <Festa lead={festa} fechar={() => setFesta(null)} registrar={() => { abrirVenda(festa); setFesta(null); }} />}

    {aberto && <FichaLead id={aberto} ctx={ctx} etapas={etapas} equipe={equipe} produtos={produtos} fechar={() => setAberto(null)} aoMudar={agendarRecarga}
      registrarVenda={abrirVenda} marcarPerdido={(lead, etapaId) => { const alvo = etapaId || perdidoPadrao?.id; if (alvo) setPerda({ ids: [lead.id], etapaId: alvo, atual: lead.motivo_perda }); }}
      ganhou={(lead, etapa) => setFesta({ ...lead, contato_nome: lead.contato?.nome || lead.contato?.nome_perfil || 'Lead', etapa_nome: etapa.nome })} />}
    {perda && <ModalPerda quantidade={perda.ids.length} atual={perda.atual} fechar={() => setPerda(null)} confirmar={m => { const p = perda; setPerda(null); mover(p.ids, p.etapaId, m); }} />}
    {venda && <ModalVenda ctx={ctx} inicial={venda} fechar={() => setVenda(null)} salvo={() => { setVenda(null); carregar(); }} />}
    {modal?.tipo === 'novo' && <ModalNovoLead ctx={ctx} etapas={etapas} etapaId={modal.etapaId} equipe={equipe} produtos={produtos} canais={canais} fechar={() => setModal(null)} criado={r => { setModal(null); carregar(); setAberto(r.conversa_id); }} />}
    {modal?.tipo === 'colunas' && <ModalColunas fechar={() => setModal(null)} mudou={carregar} />}
    {modal?.tipo === 'listas' && <ModalListas etapas={etapas} equipe={equipe} produtos={produtos} canais={canais} admin={admin} fechar={() => setModal(null)} filtrar={l => { setModal(null); setF({ ...FILTROS_PADRAO, lista: l }); }} />}
    {modal?.tipo === 'importar' && <ModalImportar etapas={etapas} equipe={equipe} canais={canais} fechar={() => setModal(null)} importado={carregar} />}
  </Pagina>;
}

function Filtro({ valor, mudar, rotulo, opcoes }: { valor: string; mudar: (v: string) => void; rotulo: string; opcoes: [string, string][] }) {
  return <label className={`relative flex h-7 shrink-0 items-center rounded-md border text-xs font-medium transition-colors ${valor ? 'border-acento/50 bg-acento/10 text-acento' : 'border-linha text-suave hover:border-linha-forte hover:text-tinta'}`}>
    <select aria-label={rotulo} className="h-full cursor-pointer appearance-none bg-transparent pr-6 pl-2.5 outline-none" value={valor} onChange={e => mudar(e.target.value)}>
      {opcoes.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
    </select>
    <ChevronDown size={12} className="pointer-events-none absolute right-2" />
  </label>;
}

function AcaoMassa({ icone: I, nome, opcoes, escolher, desativado }: { icone: any; nome: string; opcoes: [string, string][]; escolher: (id: string) => void; desativado?: boolean }) {
  return <label className={`relative inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-suave transition-colors hover:bg-realce hover:text-tinta ${desativado ? 'pointer-events-none opacity-45' : 'cursor-pointer'}`}>
    <I size={13} />{nome}<ChevronDown size={11} />
    <select className="absolute inset-0 cursor-pointer opacity-0" value="__" disabled={desativado} aria-label={nome} onChange={e => { if (e.target.value !== '__') escolher(e.target.value); }}>
      <option value="__" disabled>{nome}…</option>
      {opcoes.map(([v, n]) => <option key={v || 'vazio'} value={v}>{n}</option>)}
    </select>
  </label>;
}

function Cartao({ c, cadencia, final, podeMover, arrastando, selecionando, marcado, marcar, iniciar, terminar, abrir }: {
  c: any; cadencia?: any; final: boolean; podeMover: boolean; arrastando: boolean; selecionando: boolean; marcado: boolean; marcar: () => void; iniciar: () => void; terminar: () => void; abrir: () => void;
}) {
  const idade = idadeLead(c.criado_em);
  const parado = final ? 0 : diasParado(c.atualizado_em);
  const sit = situacaoTarefa(c.tarefa_em, c.tarefa_feita);
  const tarefa = sit && sit !== 'feita' ? TAREFA[sit] : null;
  return <article draggable={podeMover} onDragStart={iniciar} onDragEnd={terminar} onClick={abrir}
    role="button" tabIndex={0} onKeyDown={ev => { if (ev.key === 'Enter') abrir(); if (ev.key === ' ' && selecionando) { ev.preventDefault(); marcar(); } }}
    aria-label={`Abrir ficha de ${c.contato_nome}`}
    className={`group relative cursor-pointer rounded-lg border bg-painel p-2.5 transition-all outline-none hover:border-linha-forte hover:bg-elevado focus-visible:ring-2 focus-visible:ring-acento/40 ${podeMover ? 'active:cursor-grabbing' : ''} ${arrastando ? 'opacity-40' : ''} ${marcado ? 'border-acento/60 ring-1 ring-acento/30' : 'border-linha'}`}>
    <div className="flex items-start gap-2">
      {selecionando
        ? <button className="mt-0.5 shrink-0" onClick={ev => { ev.stopPropagation(); marcar(); }} aria-label={marcado ? 'Desmarcar' : 'Marcar'}>{marcado ? <CheckSquare size={16} className="text-acento" /> : <Square size={16} className="text-apagado" />}</button>
        : <Avatar nome={c.contato_nome} tamanho={28} />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-[13px] leading-tight font-semibold">{c.contato_nome}</span>
          {c.etapa_travada && <Lock size={10} className="shrink-0 text-apagado" aria-label="Coluna fixada" />}
          {c.nao_lidas > 0 && <span className="num shrink-0 rounded bg-acento px-1 text-[10px] leading-4 font-semibold text-sobre-acento" title={`${c.nao_lidas} não lidas`}>{c.nao_lidas}</span>}
          <span className="shrink-0" title={c.ia_ativa ? 'A IA está atendendo' : 'Atendimento humano'}>{c.ia_ativa ? <Bot size={12} className="text-acento" /> : <User size={12} className="text-apagado" />}</span>
        </div>
        <div className="num mt-0.5 truncate text-[11px] text-apagado">{formatarTelefone(c.telefone)}</div>
      </div>
    </div>

    {(c.produto_interesse || c.valor) && <div className="mt-2 flex items-center gap-2">
      {c.produto_interesse && <span className="min-w-0 truncate rounded bg-realce px-1.5 text-[11px] leading-5 text-suave" title={c.produto_interesse}>{c.produto_interesse}</span>}
      {c.valor ? <span className="num ml-auto shrink-0 text-xs font-semibold">{moeda(Number(c.valor))}{c.forma_pagamento && <span className="font-normal text-apagado"> · {PAGAMENTO[c.forma_pagamento] || c.forma_pagamento}</span>}</span> : null}
    </div>}

    {tarefa && <div className={`mt-2 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] ${sit === 'atrasada' ? 'bg-perigo/10 text-perigo' : sit === 'hoje' ? 'bg-alerta/10 text-alerta' : 'bg-realce text-suave'}`}>
      <tarefa.icone size={11} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{c.tarefa_texto}</span><span className="num shrink-0 font-medium">{quandoTarefa(c.tarefa_em)}</span>
    </div>}

    {final && c.motivo_perda && <p className="mt-2 truncate text-[11px] text-perigo/90" title={c.motivo_perda}>{c.motivo_perda}</p>}

    {(c.temperatura || c.etiquetas?.length > 0 || c.recorrente || c.optout_em) && <div className="mt-2 flex flex-wrap items-center gap-1">
      <Temperatura t={c.temperatura} nota={c.nota_lead} />
      {c.recorrente && <Selo tom="info" icone={RefreshCw}>Lead atualizado</Selo>}
      {c.optout_em && <Selo tom="alerta" icone={BellOff}>Saiu</Selo>}
      {c.etiquetas?.slice(0, 3).map((t: string) => <span key={t} className="rounded border border-linha bg-realce px-1 text-[10px] leading-4 text-suave">{t}</span>)}
    </div>}

    <div className="mt-2 flex items-center gap-2 border-t border-linha pt-2 text-[11px] text-apagado">
      {idade && <span className={`num ${idade.tom === 'acento' ? 'font-medium text-acento' : idade.tom === 'alerta' ? 'text-alerta' : idade.tom === 'info' ? 'text-info' : ''}`} title={idade.titulo}>{idade.texto}</span>}
      {parado > 0 && <span className="num flex items-center gap-0.5 text-alerta" title="Dias sem nenhuma movimentação"><Hourglass size={10} />parado {parado}d</span>}
      {!final && <SeloFollowup c={c} cadencia={cadencia} />}
      {c.notas > 0 && <span className="num flex items-center gap-0.5" title={`${c.notas} nota(s)`}><StickyNote size={10} />{c.notas}</span>}
      <span className="ml-auto flex min-w-0 items-center gap-1">
        {c.atribuido_nome ? <><Avatar nome={c.atribuido_nome} tamanho={16} /><span className="truncate">{c.atribuido_nome.split(' ')[0]}</span></> : <span className="text-alerta">sem dono</span>}
      </span>
    </div>
  </article>;
}

function Festa({ lead, fechar, registrar }: { lead: any; fechar: () => void; registrar: () => void }) {
  useEffect(() => { const t = setTimeout(fechar, 9000); return () => clearTimeout(t); }, [fechar]);
  const pedacos = useMemo(() => Array.from({ length: 18 }, (_, i) => ({ x: Math.cos((i / 18) * Math.PI * 2) * (70 + (i % 3) * 30), y: Math.sin((i / 18) * Math.PI * 2) * (50 + (i % 4) * 18) - 20, c: ['#3ddc97', '#f5b84b', '#7aa2ff', '#ff6b6b', '#c084fc'][i % 5] })), []);
  return <div className="fixed inset-x-3 bottom-20 z-50 mx-auto max-w-sm md:bottom-6" role="status">
    <div className="festa-entra relative overflow-visible rounded-xl border border-acento/40 bg-elevado p-4 shadow-flutua">
      <div className="pointer-events-none absolute top-6 left-1/2" aria-hidden>{pedacos.map((p, i) => <span key={i} className="festa-p absolute h-1.5 w-1.5 rounded-full" style={{ background: p.c, ['--x' as any]: `${p.x}px`, ['--y' as any]: `${p.y}px`, animationDelay: `${(i % 6) * 25}ms` }} />)}</div>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-acento/15 text-acento"><PartyPopper size={18} /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">{lead.contato_nome.split(' ')[0]} em {lead.etapa_nome}! 🎉</div>
          <div className="mt-0.5 text-xs text-suave">Registre a venda para entrar no faturamento e no desempenho.</div>
          <div className="mt-3 flex gap-2"><button className="btn-p h-7 px-2.5 text-xs" onClick={registrar}><Receipt size={13} />Registrar venda</button><button className="btn-g h-7 px-2.5 text-xs" onClick={fechar}>Agora não</button></div>
        </div>
      </div>
    </div>
  </div>;
}

/** Onde o lead está na cadência de follow-up da coluna: "1/3", "pausado" ou "concluído" */
function SeloFollowup({ c, cadencia }: { c: any; cadencia?: any }) {
  if (!cadencia?.ativo || c.ultima_direcao !== 'saida') return null;
  const total = cadencia.passos?.length || 0;
  if (c.followup_pausado) return <span className="flex items-center gap-0.5 text-apagado" title="Follow-up pausado para este lead"><Repeat size={10} />pausado</span>;
  if (c.followups_enviados >= total) return <span className="flex items-center gap-0.5 text-apagado" title="A cadência de follow-up terminou sem resposta"><Repeat size={10} />concluído</span>;
  return <span className="num flex items-center gap-0.5 font-medium text-acento" title={`Follow-up: ${c.followups_enviados} de ${total} passos feitos. O próximo sai sozinho se o lead não responder.`}><Repeat size={10} />{c.followups_enviados}/{total}</span>;
}
