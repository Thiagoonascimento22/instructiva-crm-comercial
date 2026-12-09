// Ficha do lead (abre ao clicar no cartão do funil): negócio, tarefa, contato, formulário, notas e histórico
import { useCallback, useEffect, useState } from 'react';
import { X, MessageSquare, Receipt, ThumbsDown, Phone, Copy, Tag, RefreshCw, BellOff, ListChecks, Bot, UserRound, Lock, LockOpen, Trash2, Check, StickyNote, ClipboardList } from 'lucide-react';
import { api } from '../api';
import { Avatar, nomeContato, formatarTelefone, tempoRelativo, useToast, moeda, abrirNoCrm } from '../util';
import { Selo, Interruptor, Esqueleto } from '../ui';
import { Secao, Propriedade, SelectInline, EditavelTexto, Temperatura } from './PecasContato';
import { useEvento } from '../tempoReal';
import { PAGAMENTO, lerNumero, paraTexto } from './ModalVenda';
import { situacaoTarefa, TAREFA, rotuloTarefa, atalhosTarefa, paraInputData, idadeLead } from './funil';
import LeituraIA from './LeituraIA';
import FollowupLead from './FollowupLead';
import type { Ctx } from '../App';

type Props = {
  id: string; ctx: Ctx; etapas: any[]; equipe: any[]; produtos: any[];
  fechar: () => void; aoMudar: () => void;
  registrarVenda: (lead: any) => void;
  marcarPerdido: (lead: any, etapaId?: string) => void;
  ganhou?: (lead: any, etapa: any) => void;
};

export default function FichaLead({ id, ctx, etapas, equipe, produtos, fechar, aoMudar, registrarVenda, marcarPerdido, ganhou }: Props) {
  const toast = useToast();
  const [lead, setLead] = useState<any>(null);
  const [atividades, setAtividades] = useState<any[]>([]);
  const [nota, setNota] = useState('');
  const [salvandoNota, setSalvandoNota] = useState(false);
  const [novaEtiqueta, setNovaEtiqueta] = useState('');
  const podeAgir = ctx.empresa.papel !== 'observador';

  const carregar = useCallback(() => Promise.all([
    api(`/api/conversas/${id}`).then(setLead),
    api(`/api/conversas/${id}/atividades`).then(setAtividades),
  ]).catch((e: any) => toast({ titulo: 'Não deu para abrir o lead', texto: e.message, tipo: 'erro' })), [id, toast]);
  useEffect(() => { setLead(null); carregar(); }, [carregar]);
  useEvento('conversa:atualizada', useCallback((e: any) => { if (e.conversaId === id) carregar(); }, [id, carregar]));
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('input,textarea,select')) fechar(); };
    document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc);
  }, [fechar]);

  async function patch(d: any) {
    try { const r = await api(`/api/conversas/${id}`, { metodo: 'PATCH', corpo: d }); setLead((l: any) => ({ ...l, ...r })); aoMudar(); api(`/api/conversas/${id}/atividades`).then(setAtividades); return true; }
    catch (e: any) { toast({ titulo: 'Não deu para salvar', texto: e.message, tipo: 'erro' }); return false; }
  }
  async function salvarContato(d: any) {
    try { const r = await api(`/api/contatos/${lead.contato.id}`, { metodo: 'PATCH', corpo: d }); setLead((l: any) => ({ ...l, contato: { ...l.contato, ...r } })); aoMudar(); return true; }
    catch (e: any) { toast({ titulo: 'Não deu para salvar', texto: e.message, tipo: 'erro' }); return false; }
  }
  async function adicionarNota() {
    if (!nota.trim()) return;
    setSalvandoNota(true);
    try { await api(`/api/contatos/${lead.contato.id}/notas`, { corpo: { texto: nota.trim(), conversa_id: id } }); setNota(''); carregar(); aoMudar(); }
    catch (e: any) { toast({ titulo: 'Não deu para salvar a nota', texto: e.message, tipo: 'erro' }); }
    setSalvandoNota(false);
  }
  function mudarEtapa(etapaId: string) {
    const e = etapas.find(x => x.id === etapaId);
    if (e?.tipo === 'perdido') return marcarPerdido(lead, etapaId);
    patch({ etapa_id: etapaId }).then(ok => { if (ok && e?.tipo === 'ganho') ganhou?.(lead, e); });
  }
  function adicionarEtiqueta() {
    const t = novaEtiqueta.trim(); if (!t) return;
    salvarContato({ etiquetas: [...new Set([...(lead.contato.etiquetas || []), t])] }); setNovaEtiqueta('');
  }

  const etapa = lead && etapas.find(e => e.id === lead.etapa_id);
  const notas = atividades.filter(a => a.tipo === 'nota');
  const historico = atividades.filter(a => a.tipo !== 'nota');
  const formularios = atividades.filter(a => a.tipo === 'captacao' && (a.dados?.respostas && Object.keys(a.dados.respostas).length || a.dados?.utms && Object.keys(a.dados.utms).length));
  const idade = lead && idadeLead(lead.criado_em);

  return <>
    <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] md:bg-black/25" onMouseDown={fechar} aria-hidden />
    <aside role="dialog" aria-modal="true" aria-label="Ficha do lead"
      className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-linha bg-painel shadow-flutua md:w-[440px]">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-linha pr-2 pl-4">
        <ClipboardList size={15} className="text-apagado" />
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold">Ficha do lead</h2>
        {lead && <button className="btn-g h-8 px-2 text-xs" onClick={() => abrirNoCrm('conversa', id)}><MessageSquare size={14} />Conversa</button>}
        <button className="btn-icone" onClick={fechar} aria-label="Fechar ficha"><X size={16} /></button>
      </div>

      {!lead ? <div className="space-y-4 p-4"><div className="flex items-center gap-3"><div className="h-11 w-11 animate-pulse rounded-full bg-realce" /><div className="flex-1 space-y-2"><Esqueleto className="h-3 w-2/3" /><Esqueleto className="h-2.5 w-1/3" /></div></div><Esqueleto className="h-28" /><Esqueleto className="h-40" /></div> :
      <div className="fino min-h-0 flex-1 overflow-y-auto">
        {/* Quem é */}
        <div className="px-4 pt-4 pb-3">
          <div className="flex items-start gap-3">
            <Avatar nome={nomeContato(lead.contato)} tamanho={44} />
            <div className="min-w-0 flex-1">
              <EditavelTexto rotulo="Nome do lead" valor={lead.contato.nome || ''} placeholder={lead.contato.nome_perfil || 'Sem nome'} salvar={v => salvarContato({ nome: v || null })} desativado={!podeAgir} />
              <div className="mt-0.5 flex items-center gap-1 px-2">
                <span className="num truncate text-xs text-suave">{formatarTelefone(lead.contato.telefone)}</span>
                <button className="rounded p-1 text-apagado hover:bg-realce hover:text-tinta" title="Copiar telefone" aria-label="Copiar telefone"
                  onClick={() => { navigator.clipboard?.writeText(lead.contato.telefone); toast({ titulo: 'Telefone copiado', tipo: 'info' }); }}><Copy size={12} /></button>
                <a className="rounded p-1 text-apagado hover:bg-realce hover:text-tinta" href={`https://wa.me/${lead.contato.telefone}`} target="_blank" rel="noreferrer" title="Abrir no WhatsApp do celular" aria-label="Abrir no WhatsApp"><Phone size={12} /></a>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {etapa && <span className="inline-flex h-5 items-center gap-1.5 rounded border border-linha bg-realce px-1.5 text-[11px] font-medium text-tinta"><span className="h-2 w-2 rounded-full" style={{ background: etapa.cor }} />{etapa.nome}</span>}
            <Temperatura t={lead.temperatura} nota={lead.nota_lead} />
            {lead.recorrente && <Selo tom="info" icone={RefreshCw}>Lead atualizado</Selo>}
            {lead.contato.optout_em && <Selo tom="alerta" icone={BellOff}>Não recebe campanhas</Selo>}
            {idade && <Selo tom={idade.tom}>Entrou há {idade.texto}</Selo>}
            {lead.ia_ativa ? <Selo tom="acento" icone={Bot}>IA atendendo</Selo> : <Selo icone={UserRound}>Humano</Selo>}
          </div>
        </div>

        {podeAgir && <div className="grid grid-cols-2 gap-2 px-4 pb-4">
          <button className="btn-p" onClick={() => registrarVenda(lead)}><Receipt size={14} />Registrar venda</button>
          <button className="btn-s" onClick={() => marcarPerdido(lead)} disabled={etapa?.tipo === 'perdido'}><ThumbsDown size={14} />{etapa?.tipo === 'perdido' ? 'Perdido' : 'Marcar perdido'}</button>
        </div>}

        <Secao titulo="Negócio">
          <div className="space-y-1">
            <Propriedade rotulo="Coluna">
              <div className="flex items-center gap-1">
                <SelectInline aria-label="Coluna do funil" value={lead.etapa_id || ''} disabled={!podeAgir} onChange={e => mudarEtapa(e.target.value)}>
                  {!lead.etapa_id && <option value="">Sem coluna</option>}
                  {etapas.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </SelectInline>
                <button className="btn-icone" disabled={!podeAgir} aria-pressed={!!lead.etapa_travada} onClick={() => patch({ etapa_travada: !lead.etapa_travada })}
                  title={lead.etapa_travada ? 'Coluna fixada: a IA não move. Clique para liberar.' : 'Fixar coluna (a IA não move)'} aria-label={lead.etapa_travada ? 'Liberar coluna' : 'Fixar coluna'}>
                  {lead.etapa_travada ? <Lock size={14} className="text-acento" /> : <LockOpen size={14} />}</button>
              </div>
            </Propriedade>
            {etapa?.tipo === 'perdido' && <Propriedade rotulo="Motivo">
              <button className="flex h-8 w-full items-center rounded-md px-2 text-left text-[13px] hover:bg-realce disabled:hover:bg-transparent" disabled={!podeAgir} onClick={() => marcarPerdido(lead, lead.etapa_id)}>
                {lead.motivo_perda || <span className="text-apagado">Informar motivo…</span>}</button>
            </Propriedade>}
            <Propriedade rotulo="Responsável">
              <SelectInline aria-label="Responsável" disabled={!podeAgir} value={lead.atribuido_a || ''} onChange={e => patch({ atribuido_a: e.target.value || null })}>
                <option value="">Sem dono</option>
                {lead.atribuido_a && !equipe.some(m => m.id === lead.atribuido_a) && <option value={lead.atribuido_a}>{lead.atribuido_nome || '…'}</option>}
                {equipe.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
              </SelectInline>
            </Propriedade>
            <Propriedade rotulo="Curso">
              <CursoInline valor={lead.produto_interesse || ''} produtos={produtos} desativado={!podeAgir} salvar={v => patch({ produto_interesse: v || null })} />
            </Propriedade>
            <Propriedade rotulo="Valor">
              <EditavelTexto rotulo="Valor do negócio" valor={lead.valor != null ? paraTexto(Number(lead.valor)) : ''} placeholder="R$ 0,00" desativado={!podeAgir}
                salvar={v => { const n = v ? lerNumero(v) : null; if (v && n == null) { toast({ titulo: 'Valor inválido', texto: 'Use o formato 1.997,00', tipo: 'erro' }); return false as any; } return patch({ valor: n }); }} />
            </Propriedade>
            <Propriedade rotulo="Pagamento">
              <SelectInline aria-label="Forma de pagamento" disabled={!podeAgir} value={lead.forma_pagamento || ''} onChange={e => patch({ forma_pagamento: e.target.value || null })}>
                <option value="">Não definido</option>
                {Object.entries(PAGAMENTO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </SelectInline>
            </Propriedade>
          </div>
        </Secao>

        <Secao titulo="Leitura da IA">
          <LeituraIA conversaId={lead.id} analise={lead.analise} analisadaEm={lead.analisada_em} podeAgir={podeAgir} atualizado={() => { carregar(); aoMudar(); }} />
        </Secao>

        <Secao titulo="Follow-up"><FollowupLead conversaId={lead.id} podeAgir={podeAgir} /></Secao>

        <Secao titulo="Tarefa"><EditorTarefa lead={lead} podeAgir={podeAgir} salvar={tarefa => patch({ tarefa })} /></Secao>

        <Secao titulo="Contato">
          <div className="space-y-1">
            <Propriedade rotulo="E-mail"><EditavelTexto rotulo="E-mail" valor={lead.contato.email || ''} placeholder="Não informado" salvar={v => salvarContato({ email: v || null })} desativado={!podeAgir} /></Propriedade>
            <Propriedade rotulo="Etiquetas" topo>
              <div className="flex min-h-8 flex-wrap items-center gap-1 px-1 py-1">
                {(lead.contato.etiquetas || []).map((t: string) => <span key={t} className="inline-flex h-6 items-center gap-1 rounded-md border border-linha bg-realce pr-0.5 pl-1.5 text-xs text-suave">
                  <Tag size={10} className="text-apagado" />{t}
                  {podeAgir ? <button type="button" onClick={() => salvarContato({ etiquetas: lead.contato.etiquetas.filter((x: string) => x !== t) })} aria-label={`Remover etiqueta ${t}`} className="flex h-5 w-5 items-center justify-center rounded text-apagado hover:bg-elevado hover:text-tinta"><X size={11} /></button> : <span className="w-1" />}
                </span>)}
                {podeAgir && <input value={novaEtiqueta} onChange={e => setNovaEtiqueta(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); adicionarEtiqueta(); } }} onBlur={adicionarEtiqueta}
                  placeholder="Adicionar…" aria-label="Nova etiqueta" className="h-6 min-w-20 flex-1 rounded px-1 text-xs text-tinta outline-none placeholder:text-apagado focus:bg-fundo" />}
              </div>
            </Propriedade>
            <div className="pt-2 pl-[92px]">
              <Interruptor ligado={!lead.contato.optout_em} desabilitado={!podeAgir} mudar={v => salvarContato({ optout: !v })}
                rotulo="Recebe campanhas" descricao={lead.contato.optout_em ? `Pediu para sair ${tempoRelativo(lead.contato.optout_em)}` : 'Desligue se a pessoa pediu para não receber.'} />
            </div>
          </div>
        </Secao>

        {formularios.length > 0 && <Secao titulo="Respostas do formulário">
          <div className="space-y-3">{formularios.map(a => <div key={a.id} className="rounded-lg border border-linha bg-elevado/60 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs text-apagado"><ListChecks size={12} />{a.dados.lista || 'Formulário'} · {tempoRelativo(a.criado_em)}</div>
            <dl className="space-y-1.5">
              {Object.entries(a.dados.respostas || {}).map(([p, r]) => <div key={p}><dt className="text-[11px] text-apagado">{p}</dt><dd className="text-[13px]">{String(r)}</dd></div>)}
              {a.dados.utms && Object.keys(a.dados.utms).length > 0 && <div className="flex flex-wrap gap-1 pt-1">{Object.entries(a.dados.utms).map(([k, v]) => <span key={k} className="rounded border border-linha bg-realce px-1.5 text-[10px] leading-5 text-suave">{k.replace('utm_', '')}: {String(v)}</span>)}</div>}
            </dl>
          </div>)}</div>
        </Secao>}

        <Secao titulo={`Notas${notas.length ? ` · ${notas.length}` : ''}`}>
          {podeAgir && <div className="mb-3">
            <textarea className="campo fino resize-y" rows={2} placeholder="Escreva uma nota sobre o lead…" value={nota} onChange={e => setNota(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) adicionarNota(); }} />
            <div className="mt-1.5 flex items-center justify-between"><span className="text-[11px] text-apagado"><span className="kbd">⌘</span> <span className="kbd">Enter</span> salva</span>
              <button className="btn-s h-7 px-2.5 text-xs" disabled={!nota.trim() || salvandoNota} onClick={adicionarNota}><StickyNote size={13} />{salvandoNota ? 'Salvando…' : 'Adicionar nota'}</button></div>
          </div>}
          {notas.length === 0 ? <p className="text-[13px] text-apagado">Nenhuma nota ainda.</p>
            : <ul className="space-y-2">{notas.map(n => <li key={n.id} className="rounded-lg border border-linha bg-elevado/50 px-3 py-2">
                <p className="text-[13px] leading-relaxed whitespace-pre-wrap">{n.descricao}</p>
                <div className="mt-1 text-[11px] text-apagado">{n.usuario_nome || 'Equipe'} · {tempoRelativo(n.criado_em)}</div>
              </li>)}</ul>}
        </Secao>

        <Secao titulo="Histórico">
          {historico.length === 0 ? <p className="text-[13px] text-apagado">Nada registrado ainda.</p>
            : <ol className="relative space-y-3 before:absolute before:top-1.5 before:bottom-1.5 before:left-[3px] before:w-px before:bg-linha">
                {historico.map(a => <li key={a.id} className="relative pl-4">
                  <span aria-hidden className={`absolute top-[5px] left-0 h-[7px] w-[7px] rounded-full ring-2 ring-painel ${a.autor === 'ia' ? 'bg-acento' : a.autor === 'humano' ? 'bg-alerta' : 'bg-apagado'}`} />
                  <div className="text-[13px] leading-snug text-suave">{a.descricao}</div>
                  <div className="mt-0.5 text-[11px] text-apagado">{a.autor === 'ia' ? 'Clara · IA' : a.usuario_nome || 'Sistema'} · {tempoRelativo(a.criado_em)}</div>
                </li>)}
              </ol>}
        </Secao>
        {lead.valor ? <div className="px-4 pb-6 text-[11px] text-apagado">Valor no funil: <span className="num text-suave">{moeda(Number(lead.valor), 2)}</span></div> : <div className="pb-6" />}
      </div>}
    </aside>
  </>;
}

/** Curso com sugestões do catálogo: salva ao sair do campo */
function CursoInline({ valor, produtos, salvar, desativado }: { valor: string; produtos: any[]; salvar: (v: string) => void; desativado?: boolean }) {
  const [v, setV] = useState(valor);
  useEffect(() => setV(valor), [valor]);
  return <>
    <input list="cursos-ficha" value={v} disabled={desativado} placeholder="Não informado" aria-label="Curso de interesse" onChange={e => setV(e.target.value)}
      onBlur={() => { if (v.trim() !== valor) salvar(v.trim()); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setV(valor); }}
      className="block h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] text-tinta transition-colors outline-none placeholder:text-apagado hover:border-linha focus:border-acento/70 focus:bg-fundo focus:ring-2 focus:ring-acento/20" />
    <datalist id="cursos-ficha">{produtos.map(p => <option key={p.id} value={p.nome} />)}</datalist>
  </>;
}

/** Tarefa do lead (uma por vez, como no CRM comercial): o que fazer e quando */
function EditorTarefa({ lead, podeAgir, salvar }: { lead: any; podeAgir: boolean; salvar: (t: any) => Promise<boolean> }) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [quando, setQuando] = useState('');
  const sit = situacaoTarefa(lead.tarefa_em, lead.tarefa_feita);
  function abrir() { setTexto(lead.tarefa_feita ? '' : lead.tarefa_texto || ''); setQuando(lead.tarefa_em && !lead.tarefa_feita ? paraInputData(new Date(lead.tarefa_em)) : ''); setEditando(true); }
  async function gravar(e: React.FormEvent) {
    e.preventDefault();
    if (!texto.trim() || !quando) return;
    if (await salvar({ texto: texto.trim(), em: new Date(quando).toISOString(), feita: false })) setEditando(false);
  }

  if (editando) return <form onSubmit={gravar} className="space-y-2">
    <input className="campo" autoFocus placeholder="O que fazer? Ex.: Ligar para fechar a matrícula" value={texto} onChange={e => setTexto(e.target.value)} maxLength={500} required />
    <input type="datetime-local" className="campo num" value={quando} onChange={e => setQuando(e.target.value)} required />
    <div className="flex flex-wrap gap-1.5">{atalhosTarefa().map(a => <button type="button" key={a.nome} onClick={() => setQuando(paraInputData(a.quando))}
      className={`h-7 rounded-md border px-2 text-xs transition-colors ${quando === paraInputData(a.quando) ? 'border-acento/60 bg-acento/10 text-acento' : 'border-linha text-suave hover:border-linha-forte hover:text-tinta'}`}>{a.nome}</button>)}</div>
    <div className="flex justify-end gap-2 pt-1"><button type="button" className="btn-g h-7 px-2.5 text-xs" onClick={() => setEditando(false)}>Cancelar</button><button className="btn-p h-7 px-2.5 text-xs">Salvar tarefa</button></div>
  </form>;

  if (!lead.tarefa_texto || !sit) return <div className="flex items-center justify-between gap-3">
    <p className="text-[13px] text-apagado">Nenhuma tarefa agendada.</p>
    {podeAgir && <button className="btn-s h-7 px-2.5 text-xs" onClick={abrir}>Agendar</button>}
  </div>;

  const t = TAREFA[sit];
  return <div className={`rounded-lg border p-3 ${sit === 'atrasada' ? 'border-perigo/30 bg-perigo/5' : sit === 'hoje' ? 'border-alerta/30 bg-alerta/5' : 'border-linha bg-elevado/60'}`}>
    <div className="flex items-start gap-2.5">
      <t.icone size={15} className={`mt-0.5 shrink-0 ${t.cor}`} />
      <div className="min-w-0 flex-1">
        <div className={`text-[13px] font-medium ${lead.tarefa_feita ? 'text-apagado line-through' : ''}`}>{lead.tarefa_texto}</div>
        <div className={`num mt-0.5 text-xs ${t.cor}`}>{rotuloTarefa(sit, lead.tarefa_em)}</div>
      </div>
    </div>
    {podeAgir && <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
      <button className="btn-g h-7 px-2 text-xs text-apagado" onClick={() => salvar(null)} aria-label="Remover tarefa"><Trash2 size={12} /></button>
      <button className="btn-s h-7 px-2.5 text-xs" onClick={abrir}>{lead.tarefa_feita ? 'Nova tarefa' : 'Reagendar'}</button>
      {!lead.tarefa_feita && <button className="btn-p h-7 px-2.5 text-xs" onClick={() => salvar({ texto: lead.tarefa_texto, em: lead.tarefa_em, feita: true })}><Check size={13} />Concluir</button>}
    </div>}
  </div>;
}

