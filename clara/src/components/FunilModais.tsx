// Janelas do funil: novo lead, motivo de perda, colunas, listas de captação e importação
import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown, Sparkles, Copy, ExternalLink, Link2, Upload, FileSpreadsheet, CircleCheck, TriangleAlert, Pencil, ListPlus, Users } from 'lucide-react';
import { api } from '../api';
import { Modal, useToast, inteiro, tempoRelativo, formatarTelefone } from '../util';
import { Campo, Interruptor, Segmentos, Selo, Aviso, Vazio } from '../ui';
import { Dinheiro, lerNumero } from './ModalVenda';
import { MOTIVOS_PERDA, lerCsv } from './funil';
import type { Ctx } from '../App';

const CORES = ['#8b5cf6', '#64748b', '#3b82f6', '#0891b2', '#059669', '#65a30d', '#d97706', '#ea580c', '#ef4444', '#db2777'];

function Rodape({ children, info }: { children: React.ReactNode; info?: React.ReactNode }) {
  return <div className="sticky -bottom-5 -mx-5 -mb-5 mt-5 flex items-center gap-2 border-t border-linha bg-painel px-5 py-3">
    <span className="mr-auto text-xs text-apagado">{info}</span>{children}
  </div>;
}

// ── Novo lead ────────────────────────────────────────────
export function ModalNovoLead({ ctx, etapas, etapaId, equipe, produtos, canais, fechar, criado }: {
  ctx: Ctx; etapas: any[]; etapaId?: string; equipe: any[]; produtos: any[]; canais: any[]; fechar: () => void; criado: (r: any) => void;
}) {
  const toast = useToast();
  const entrada = etapas.find(e => e.id === etapaId) || etapas.find(e => e.inicial) || etapas.find(e => e.tipo === 'aberta');
  const [f, setF] = useState({ nome: '', telefone: '', email: '', produto: '', valor: '', etapa_id: entrada?.id || '', dono: ctx.usuario.id, canal_id: canais[0]?.id || '', etiquetas: '', nota: '' });
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    try {
      const r = await api('/api/pipeline/leads', { corpo: {
        nome: f.nome, telefone: f.telefone, email: f.email || undefined, produto: f.produto || undefined, valor: f.valor ? lerNumero(f.valor) : null,
        etapa_id: f.etapa_id || null, canal_id: f.canal_id || null, etiquetas: f.etiquetas.split(',').map(s => s.trim()).filter(Boolean), nota: f.nota || undefined,
        ...(f.dono === 'rodizio' ? { distribuicao: 'rodizio' } : f.dono === '' ? { distribuicao: 'manual' } : { atribuido_a: f.dono }),
      } });
      toast({ titulo: r.recorrente ? 'Lead atualizado' : 'Lead criado', texto: r.recorrente ? 'Este número já estava no funil: juntamos os dados no mesmo cartão.' : r.vendedor ? `Com ${r.vendedor}` : 'Sem dono, na coluna escolhida.', tipo: 'ok' });
      criado(r);
    } catch (x: any) { toast({ titulo: 'Não deu para criar o lead', texto: x.message, tipo: 'erro' }); }
    setSalvando(false);
  }

  return <Modal aberto fechar={fechar} titulo="Novo lead" largo>
    <form onSubmit={salvar}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Nome *"><input className="campo" required autoFocus value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} placeholder="Maria Silva" /></Campo>
        <Campo rotulo="WhatsApp *" ajuda="Com DDD. Se o número já estiver no funil, o cartão é atualizado."><input className="campo num" required inputMode="tel" value={f.telefone} onChange={e => setF({ ...f, telefone: e.target.value })} placeholder="(45) 99999-0000" /></Campo>
        <Campo rotulo="E-mail"><input className="campo" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="maria@email.com" /></Campo>
        <Campo rotulo="Curso de interesse"><input className="campo" list="cursos-novo-lead" value={f.produto} onChange={e => setF({ ...f, produto: e.target.value })} placeholder="Ex.: Inversores Solares" />
          <datalist id="cursos-novo-lead">{produtos.map(p => <option key={p.id} value={p.nome} />)}</datalist></Campo>
        <Campo rotulo="Valor do negócio"><Dinheiro value={f.valor} onChange={e => setF({ ...f, valor: e.target.value })} placeholder="0,00" /></Campo>
        <Campo rotulo="Coluna"><select className="campo" value={f.etapa_id} onChange={e => setF({ ...f, etapa_id: e.target.value })}>{etapas.filter(e => e.tipo === 'aberta').map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}</select></Campo>
        <Campo rotulo="Quem atende"><select className="campo" value={f.dono} onChange={e => setF({ ...f, dono: e.target.value })}>
          <option value={ctx.usuario.id}>Eu ({ctx.usuario.nome.split(' ')[0]})</option>
          <option value="rodizio">Rodízio entre os vendedores</option>
          <option value="">Sem dono</option>
          {equipe.filter(m => m.id !== ctx.usuario.id).map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select></Campo>
        {canais.length > 1 ? <Campo rotulo="Número da conversa"><select className="campo" value={f.canal_id} onChange={e => setF({ ...f, canal_id: e.target.value })}>{canais.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
          : <Campo rotulo="Etiquetas" ajuda="Separe por vírgula."><input className="campo" value={f.etiquetas} onChange={e => setF({ ...f, etiquetas: e.target.value })} placeholder="live, indicação" /></Campo>}
        {canais.length > 1 && <Campo rotulo="Etiquetas" ajuda="Separe por vírgula."><input className="campo" value={f.etiquetas} onChange={e => setF({ ...f, etiquetas: e.target.value })} placeholder="live, indicação" /></Campo>}
        <Campo rotulo="Observação" className="sm:col-span-2"><textarea className="campo" rows={2} value={f.nota} onChange={e => setF({ ...f, nota: e.target.value })} placeholder="Ex.: veio pela indicação do aluno João" /></Campo>
      </div>
      {!canais.length && <div className="mt-4"><Aviso tom="alerta" titulo="Nenhum número conectado">Conecte um número no menu WhatsApp para criar leads.</Aviso></div>}
      <Rodape info="* obrigatório"><button type="button" className="btn-s" onClick={fechar}>Cancelar</button><button className="btn-p" disabled={salvando || !canais.length}>{salvando ? 'Salvando…' : 'Criar lead'}</button></Rodape>
    </form>
  </Modal>;
}

// ── Motivo da perda ──────────────────────────────────────
export function ModalPerda({ quantidade, atual, fechar, confirmar }: { quantidade: number; atual?: string | null; fechar: () => void; confirmar: (motivo: string) => void }) {
  const padrao = atual && !MOTIVOS_PERDA.includes(atual as any) ? 'outro' : atual || '';
  const [motivo, setMotivo] = useState<string>(padrao);
  const [outro, setOutro] = useState(padrao === 'outro' ? atual || '' : '');
  const final = motivo === 'outro' ? outro.trim() : motivo;
  return <Modal aberto fechar={fechar} titulo={quantidade > 1 ? `Marcar ${quantidade} leads como perdidos` : 'Por que o lead foi perdido?'}>
    <form onSubmit={e => { e.preventDefault(); if (final) confirmar(final); }}>
      <p className="mb-3 text-[13px] text-suave">O motivo ajuda a entender onde o funil está vazando.</p>
      <div className="space-y-1.5" role="radiogroup">
        {[...MOTIVOS_PERDA, 'outro'].map(m => <label key={m} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] transition-colors ${motivo === m ? 'border-acento/50 bg-acento/5' : 'border-linha hover:border-linha-forte'}`}>
          <input type="radio" name="motivo" checked={motivo === m} onChange={() => setMotivo(m)} />{m === 'outro' ? 'Outro motivo' : m}
        </label>)}
        {motivo === 'outro' && <input className="campo" autoFocus placeholder="Qual?" value={outro} onChange={e => setOutro(e.target.value)} maxLength={200} />}
      </div>
      <Rodape><button type="button" className="btn-s" onClick={fechar}>Cancelar</button><button className="btn-p" disabled={!final}>Marcar como perdido</button></Rodape>
    </form>
  </Modal>;
}

// ── Colunas ──────────────────────────────────────────────
export function ModalColunas({ fechar, mudou }: { fechar: () => void; mudou: () => void }) {
  const toast = useToast();
  const [etapas, setEtapas] = useState<any[] | null>(null);
  const [plano, setPlano] = useState<any>(null);
  const [editando, setEditando] = useState<any>(null);
  const [aplicando, setAplicando] = useState(false);
  const carregar = () => { api('/api/pipeline/etapas').then(setEtapas); api('/api/pipeline/padrao-comercial').then(setPlano).catch(() => setPlano(null)); };
  useEffect(carregar, []);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      const corpo = { nome: editando.nome, cor: editando.cor, tipo: editando.tipo, criterio_ia: editando.criterio_ia, inicial: editando.inicial, ia_move: editando.ia_move };
      if (editando.id) await api(`/api/pipeline/etapas/${editando.id}`, { metodo: 'PATCH', corpo });
      else await api('/api/pipeline/etapas', { corpo });
      setEditando(null); carregar(); mudou();
    } catch (x: any) { toast({ titulo: 'Não deu para salvar a coluna', texto: x.message, tipo: 'erro' }); }
  }
  async function excluir(e: any) {
    if (!confirm(`Excluir a coluna "${e.nome}"?`)) return;
    try { await api(`/api/pipeline/etapas/${e.id}`, { metodo: 'DELETE' }); carregar(); mudou(); }
    catch (x: any) { toast({ titulo: 'Não deu para excluir', texto: x.message, tipo: 'erro' }); }
  }
  async function mover(i: number, d: -1 | 1) {
    const l = [...etapas!]; const j = i + d; if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]]; setEtapas(l);
    try { await api('/api/pipeline/etapas/ordem', { metodo: 'PUT', corpo: { ids: l.map(x => x.id) } }); mudou(); }
    catch (x: any) { toast({ titulo: 'Não deu para reordenar', texto: x.message, tipo: 'erro' }); carregar(); }
  }
  async function aplicarPadrao() {
    const juntar = plano.mudancas.filter((m: any) => m.acao === 'juntar');
    const texto = ['Aplicar as colunas do CRM comercial?', '',
      ...plano.mudancas.filter((m: any) => m.acao !== 'manter').map((m: any) => `• ${m.de} → ${m.para}${m.acao === 'juntar' ? ` (junta ${m.contatos} contato(s))` : ''}`),
      ...plano.novas.map((n: string) => `• Nova coluna: ${n}`),
      ...(juntar.length ? ['', 'Colunas juntadas somem; os contatos vão para a coluna nova.'] : [])].join('\n');
    if (!confirm(texto)) return;
    setAplicando(true);
    try { await api('/api/pipeline/padrao-comercial', { metodo: 'POST' }); toast({ titulo: 'Funil no padrão do comercial', texto: 'Lista de reserva, Novo lead, Em conversa, Em negociação, Agendado, Aguardando pagamento, Matriculado e Perdido.', tipo: 'ok' }); carregar(); mudou(); }
    catch (x: any) { toast({ titulo: 'Não deu para aplicar', texto: x.message, tipo: 'erro' }); }
    setAplicando(false);
  }

  if (editando) return <Modal aberto fechar={() => setEditando(null)} titulo={editando.id ? `Coluna “${editando.nome}”` : 'Nova coluna'}>
    <form onSubmit={salvar} className="space-y-4">
      <Campo rotulo="Nome"><input className="campo" required autoFocus maxLength={60} value={editando.nome} onChange={e => setEditando({ ...editando, nome: e.target.value })} /></Campo>
      <div><span className="rotulo">Cor</span><div className="flex flex-wrap gap-1.5">{CORES.map(c => <button type="button" key={c} onClick={() => setEditando({ ...editando, cor: c })} aria-label={`Cor ${c}`}
        className={`h-7 w-7 rounded-full ring-offset-2 ring-offset-painel transition ${editando.cor === c ? 'ring-2 ring-tinta' : 'hover:scale-110'}`} style={{ background: c }} />)}</div></div>
      <div><span className="rotulo">Tipo</span><Segmentos opcoes={[{ id: 'aberta', nome: 'Em andamento' }, { id: 'ganho', nome: 'Ganho' }, { id: 'perdido', nome: 'Perdido' }]} valor={editando.tipo} mudar={tipo => setEditando({ ...editando, tipo })} />
        <p className="mt-1 text-xs text-apagado">Ganho e Perdido contam nas métricas e pedem o motivo da perda.</p></div>
      <Campo rotulo="Quando a IA deve mover o lead para cá" ajuda="Escreva o critério como explicaria para um vendedor novo.">
        <textarea className="campo" rows={3} value={editando.criterio_ia} onChange={e => setEditando({ ...editando, criterio_ia: e.target.value })} /></Campo>
      <Interruptor ligado={editando.ia_move} mudar={v => setEditando({ ...editando, ia_move: v })} rotulo="A IA pode mover leads para esta coluna" descricao="Desligue em colunas só da equipe, como a Lista de reserva." />
      <Interruptor ligado={editando.inicial} mudar={v => setEditando({ ...editando, inicial: v })} rotulo="Coluna de entrada" descricao="Quem manda a primeira mensagem no WhatsApp cai aqui." />
      <Rodape><button type="button" className="btn-s" onClick={() => setEditando(null)}>Voltar</button><button className="btn-p">Salvar coluna</button></Rodape>
    </form>
  </Modal>;

  return <Modal aberto fechar={fechar} titulo="Colunas do funil" largo>
    {plano && !plano.ja_no_padrao && <div className="mb-5 rounded-xl border border-acento/30 bg-acento/5 p-4">
      <div className="flex items-start gap-3">
        <Sparkles size={18} className="mt-0.5 shrink-0 text-acento" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">Usar as colunas do CRM comercial</div>
          <p className="mt-0.5 text-xs text-suave">Lista de reserva → Novo lead → Em conversa → Em negociação → Agendado → Aguardando pagamento → Matriculado → Perdido, com os critérios da IA já escritos.</p>
          <div className="mt-2 flex flex-wrap gap-1">{plano.mudancas.filter((m: any) => m.acao !== 'manter').map((m: any) => <span key={m.etapa_id} className="rounded border border-linha bg-painel px-1.5 text-[11px] leading-5 text-suave">{m.de} → {m.para}{m.acao === 'juntar' && m.contatos ? ` (+${m.contatos})` : ''}</span>)}
            {plano.novas.map((n: string) => <span key={n} className="rounded border border-acento/30 bg-painel px-1.5 text-[11px] leading-5 text-acento">+ {n}</span>)}</div>
        </div>
        <button className="btn-p shrink-0" onClick={aplicarPadrao} disabled={aplicando}>{aplicando ? 'Aplicando…' : 'Aplicar'}</button>
      </div>
    </div>}
    <ol className="space-y-1.5">
      {(etapas || []).map((e, i) => <li key={e.id} className="flex items-center gap-3 rounded-lg border border-linha bg-elevado/50 px-3 py-2.5">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: e.cor }} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium">{e.nome}
            {e.tipo !== 'aberta' && <Selo tom={e.tipo === 'ganho' ? 'ok' : 'perigo'}>{e.tipo === 'ganho' ? 'Ganho' : 'Perdido'}</Selo>}
            {e.inicial && <Selo tom="acento">Entrada</Selo>}
            {!e.ia_move && <Selo>Só equipe</Selo>}
          </div>
          <div className="mt-0.5 truncate text-xs text-apagado">{inteiro(e.contatos)} contato(s){e.criterio_ia ? ` · ${e.criterio_ia}` : ''}</div>
        </div>
        <button className="btn-icone h-7 w-7" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir"><ArrowUp size={14} /></button>
        <button className="btn-icone h-7 w-7" onClick={() => mover(i, 1)} disabled={i === etapas!.length - 1} aria-label="Descer"><ArrowDown size={14} /></button>
        <button className="btn-icone h-7 w-7" onClick={() => setEditando({ ...e })} aria-label={`Editar ${e.nome}`}><Pencil size={14} /></button>
        <button className="btn-icone h-7 w-7 hover:text-perigo" onClick={() => excluir(e)} aria-label={`Excluir ${e.nome}`}><Trash2 size={14} /></button>
      </li>)}
    </ol>
    <Rodape info="A ordem aqui é a ordem das colunas no quadro.">
      <button className="btn-s" onClick={() => setEditando({ nome: '', cor: CORES[2], tipo: 'aberta', criterio_ia: '', inicial: false, ia_move: true })}><Plus size={14} />Nova coluna</button>
      <button className="btn-p" onClick={fechar}>Pronto</button>
    </Rodape>
  </Modal>;
}

// ── Listas de captação ───────────────────────────────────
const urlLista = (slug: string) => `${location.origin}/r/${slug}`;
const DIST: Record<string, string> = { rodizio: 'Rodízio entre os vendedores', fixo: 'Sempre a mesma pessoa', manual: 'Sem dono (a equipe pega)' };

export function ModalListas({ etapas, equipe, produtos, canais, admin, fechar, filtrar }: {
  etapas: any[]; equipe: any[]; produtos: any[]; canais: any[]; admin: boolean; fechar: () => void; filtrar: (lista: { id: string; nome: string }) => void;
}) {
  const toast = useToast();
  const [listas, setListas] = useState<any[] | null>(null);
  const [form, setForm] = useState<any>(null);
  const carregar = () => api('/api/listas').then(setListas).catch(() => setListas([]));
  useEffect(() => { carregar(); }, []);
  const reserva = etapas.find(e => /reserva/i.test(e.nome)) || etapas.find(e => e.inicial) || etapas[0];

  function nova() {
    setForm({ nome: '', titulo: '', descricao: '', produto: '', etiqueta: '', etapa_id: reserva?.id || '', canal_id: canais[0]?.id || '', distribuicao: 'rodizio', vendedor_id: '', pedir_email: true, perguntas: [], mensagem_final: 'Pronto! Sua vaga está reservada. Em breve um consultor vai te chamar no WhatsApp. 💚', ativo: true });
  }
  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const corpo = { ...form, etiqueta: form.etiqueta || null, etapa_id: form.etapa_id || null, canal_id: form.canal_id || null, vendedor_id: form.vendedor_id || null,
      perguntas: form.perguntas.filter((p: any) => p.rotulo.trim()), slug: form.slug || undefined };
    delete corpo.id; delete corpo.inscricoes; delete corpo.inscricoes_7d; delete corpo.ultima_inscricao_em; delete corpo.etapa_nome; delete corpo.etapa_cor; delete corpo.vendedor_nome;
    delete corpo.empresa_id; delete corpo.criado_em; delete corpo.atualizado_em; delete corpo.criado_por;
    try {
      const r = form.id ? await api(`/api/listas/${form.id}`, { metodo: 'PATCH', corpo }) : await api('/api/listas', { corpo });
      toast({ titulo: form.id ? 'Lista salva' : 'Lista criada', texto: urlLista(r.slug), tipo: 'ok' });
      setForm(null); carregar();
    } catch (x: any) { toast({ titulo: 'Não deu para salvar a lista', texto: x.message, tipo: 'erro' }); }
  }
  async function excluir(l: any) {
    if (!confirm(`Excluir a lista "${l.nome}"? O link para de funcionar. Os leads que já entraram continuam no funil.`)) return;
    try { await api(`/api/listas/${l.id}`, { metodo: 'DELETE' }); setForm(null); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para excluir', texto: x.message, tipo: 'erro' }); }
  }
  const copiar = (slug: string) => { navigator.clipboard?.writeText(urlLista(slug)); toast({ titulo: 'Link copiado', texto: urlLista(slug), tipo: 'info' }); };

  if (form) return <Modal aberto fechar={() => setForm(null)} titulo={form.id ? `Lista “${form.nome}”` : 'Nova lista de captação'} largo>
    <form onSubmit={salvar} className="space-y-5">
      <section className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Nome da lista *" ajuda="Para a equipe. Ex.: Reserva Black Friday — Inversores"><input className="campo" required autoFocus maxLength={120} value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} /></Campo>
        <Campo rotulo="Curso" ajuda="Vai para o cartão do lead."><input className="campo" list="cursos-lista" value={form.produto} onChange={e => setForm({ ...form, produto: e.target.value })} />
          <datalist id="cursos-lista">{produtos.map(p => <option key={p.id} value={p.nome} />)}</datalist></Campo>
        <Campo rotulo="Título do formulário" className="sm:col-span-2"><input className="campo" maxLength={160} placeholder={form.nome || 'Reserve sua vaga'} value={form.titulo} onChange={e => setForm({ ...form, titulo: e.target.value })} /></Campo>
        <Campo rotulo="Texto do formulário" className="sm:col-span-2"><textarea className="campo" rows={2} placeholder="Garanta sua vaga com a condição especial de lançamento." value={form.descricao} onChange={e => setForm({ ...form, descricao: e.target.value })} /></Campo>
      </section>
      <section className="grid gap-4 border-t border-linha pt-5 sm:grid-cols-2">
        <Campo rotulo="Coluna de destino" ajuda="Quem já está no funil é movido para cá (menos quem já comprou)."><select className="campo" value={form.etapa_id} onChange={e => setForm({ ...form, etapa_id: e.target.value })}>{etapas.filter(e => e.tipo !== 'ganho').map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}</select></Campo>
        <Campo rotulo="Etiqueta"><input className="campo" maxLength={60} placeholder="black-friday" value={form.etiqueta || ''} onChange={e => setForm({ ...form, etiqueta: e.target.value })} /></Campo>
        <Campo rotulo="Quem recebe os leads"><select className="campo" value={form.distribuicao} onChange={e => setForm({ ...form, distribuicao: e.target.value })}>{Object.entries(DIST).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
        {form.distribuicao === 'fixo' ? <Campo rotulo="Pessoa"><select className="campo" required value={form.vendedor_id || ''} onChange={e => setForm({ ...form, vendedor_id: e.target.value })}><option value="">Escolha…</option>{equipe.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></Campo>
          : canais.length > 1 ? <Campo rotulo="Número que vai falar com o lead"><select className="campo" value={form.canal_id || ''} onChange={e => setForm({ ...form, canal_id: e.target.value })}>{canais.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo> : <div />}
      </section>
      <section className="space-y-3 border-t border-linha pt-5">
        <Interruptor ligado={form.pedir_email} mudar={v => setForm({ ...form, pedir_email: v })} rotulo="Pedir e-mail" descricao="Nome e WhatsApp são sempre pedidos." />
        <div>
          <span className="rotulo">Perguntas extras</span>
          <div className="space-y-1.5">{form.perguntas.map((p: any, i: number) => <div key={i} className="flex gap-1.5">
            <input className="campo" maxLength={200} placeholder="Ex.: Qual sua cidade?" value={p.rotulo} onChange={e => { const l = [...form.perguntas]; l[i] = { rotulo: e.target.value }; setForm({ ...form, perguntas: l }); }} />
            <button type="button" className="btn-icone shrink-0" onClick={() => setForm({ ...form, perguntas: form.perguntas.filter((_: any, j: number) => j !== i) })} aria-label="Remover pergunta"><Trash2 size={14} /></button>
          </div>)}</div>
          {form.perguntas.length < 10 && <button type="button" className="btn-g mt-1.5 h-7 px-2 text-xs" onClick={() => setForm({ ...form, perguntas: [...form.perguntas, { rotulo: '' }] })}><Plus size={13} />Adicionar pergunta</button>}
        </div>
        <Campo rotulo="Mensagem depois de enviar"><textarea className="campo" rows={2} value={form.mensagem_final} onChange={e => setForm({ ...form, mensagem_final: e.target.value })} /></Campo>
        <Interruptor ligado={form.ativo} mudar={v => setForm({ ...form, ativo: v })} rotulo="Recebendo inscrições" descricao="Desligada, o link mostra que as inscrições estão encerradas." />
      </section>
      <Rodape info={form.slug ? <span className="num">{urlLista(form.slug)}</span> : 'O link é criado ao salvar.'}>
        {form.id && <button type="button" className="btn-perigo" onClick={() => excluir(form)}>Excluir</button>}
        <button type="button" className="btn-s" onClick={() => setForm(null)}>Voltar</button>
        <button className="btn-p">Salvar lista</button>
      </Rodape>
    </form>
  </Modal>;

  return <Modal aberto fechar={fechar} titulo="Listas de captação" largo>
    <p className="mb-4 text-[13px] text-suave">Cada lista tem um formulário com link próprio (lista de reserva, lançamento, evento). Quem se inscreve vira lead no funil, já distribuído. O mesmo número nunca vira dois leads.</p>
    {listas && !listas.length && <Vazio icone={ListPlus} titulo="Nenhuma lista ainda" texto="Crie a primeira e cole o link na bio, na página de vendas ou no anúncio."
      acao={admin && <button className="btn-p" onClick={nova}><Plus size={14} />Nova lista</button>} />}
    <ul className="space-y-2">{(listas || []).map(l => <li key={l.id} className="rounded-xl border border-linha bg-elevado/50 p-3.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">{l.nome}{!l.ativo && <Selo>Encerrada</Selo>}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-apagado">
            {l.produto && <span>{l.produto}</span>}
            {l.etapa_nome && <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: l.etapa_cor }} />{l.etapa_nome}</span>}
            <span className="flex items-center gap-1"><Users size={11} />{l.distribuicao === 'fixo' ? l.vendedor_nome : DIST[l.distribuicao]}</span>
          </div>
          <button className="num mt-1.5 flex max-w-full items-center gap-1 truncate text-xs text-info hover:underline" onClick={() => copiar(l.slug)} title="Copiar link"><Link2 size={11} className="shrink-0" />{urlLista(l.slug)}</button>
        </div>
        <div className="shrink-0 text-right">
          <div className="num text-lg font-semibold">{inteiro(l.inscricoes)}</div>
          <div className="text-[11px] text-apagado">inscrições{l.inscricoes_7d ? ` · ${l.inscricoes_7d} em 7d` : ''}</div>
          {l.ultima_inscricao_em && <div className="text-[11px] text-apagado">última {tempoRelativo(l.ultima_inscricao_em)}</div>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-linha pt-3">
        <button className="btn-s h-7 px-2.5 text-xs" onClick={() => copiar(l.slug)}><Copy size={12} />Copiar link</button>
        <a className="btn-s h-7 px-2.5 text-xs" href={`/r/${l.slug}`} target="_blank" rel="noreferrer"><ExternalLink size={12} />Abrir formulário</a>
        <button className="btn-s h-7 px-2.5 text-xs" onClick={() => filtrar({ id: l.id, nome: l.nome })}>Ver leads no funil</button>
        {admin && <button className="btn-g ml-auto h-7 px-2.5 text-xs" onClick={() => setForm({ ...l, etiqueta: l.etiqueta || '', vendedor_id: l.vendedor_id || '', canal_id: l.canal_id || '', etapa_id: l.etapa_id || '' })}><Pencil size={12} />Editar</button>}
      </div>
    </li>)}</ul>
    <Rodape>{admin && listas && listas.length > 0 && <button className="btn-s" onClick={nova}><Plus size={14} />Nova lista</button>}<button className="btn-p" onClick={fechar}>Fechar</button></Rodape>
  </Modal>;
}

// ── Importar planilha ────────────────────────────────────
const CAMPOS: { id: string; nome: string; nomes: RegExp }[] = [
  { id: 'nome', nome: 'Nome', nomes: /^(nome|name|cliente|aluno|lead)/i },
  { id: 'telefone', nome: 'WhatsApp', nomes: /(whats|telefone|celular|fone|phone|numero|número)/i },
  { id: 'email', nome: 'E-mail', nomes: /(e-?mail)/i },
  { id: 'produto', nome: 'Curso', nomes: /(curso|produto|interesse)/i },
  { id: 'valor', nome: 'Valor', nomes: /(valor|preco|preço)/i },
  { id: 'etiquetas', nome: 'Etiquetas', nomes: /(etiqueta|tag)/i },
];

export function ModalImportar({ etapas, equipe, canais, fechar, importado }: { etapas: any[]; equipe: any[]; canais: any[]; fechar: () => void; importado: () => void }) {
  const toast = useToast();
  const arquivo = useRef<HTMLInputElement>(null);
  const [linhas, setLinhas] = useState<string[][] | null>(null);
  const [nomeArq, setNomeArq] = useState('');
  const [mapa, setMapa] = useState<Record<string, number>>({});
  const entrada = etapas.find(e => e.inicial) || etapas[0];
  const [op, setOp] = useState({ etapa_id: entrada?.id || '', distribuicao: 'manual', vendedor_id: '', etiqueta: '', canal_id: canais[0]?.id || '' });
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<any>(null);

  async function ler(f: File) {
    const texto = await f.text();
    const l = lerCsv(texto);
    if (l.length < 2) return toast({ titulo: 'Planilha vazia', texto: 'Salve como CSV com uma linha de cabeçalho.', tipo: 'erro' });
    const cab = l[0];
    const m: Record<string, number> = {};
    for (const c of CAMPOS) { const i = cab.findIndex(h => c.nomes.test(h)); if (i >= 0 && !Object.values(m).includes(i)) m[c.id] = i; }
    setMapa(m); setLinhas(l); setNomeArq(f.name); setResultado(null);
  }
  const dados = useMemo(() => !linhas ? [] : linhas.slice(1).map(l => {
    const v = (k: string) => mapa[k] != null ? (l[mapa[k]] || '').trim() : '';
    return { nome: v('nome') || undefined, telefone: v('telefone'), email: v('email') || undefined, produto: v('produto') || undefined,
             valor: v('valor') ? lerNumero(v('valor')) : null, etiquetas: v('etiquetas') ? v('etiquetas').split(/[,|]/).map(s => s.trim()).filter(Boolean) : undefined };
  }).filter(d => d.telefone.replace(/\D/g, '').length >= 8), [linhas, mapa]);

  async function importar() {
    if (!dados.length) return;
    if (!confirm(`Importar ${inteiro(dados.length)} leads para o funil?`)) return;
    setEnviando(true);
    try {
      const r = await api('/api/pipeline/importar', { corpo: { linhas: dados.slice(0, 5000), etapa_id: op.etapa_id || null, distribuicao: op.distribuicao, vendedor_id: op.vendedor_id || null, etiqueta: op.etiqueta || undefined, canal_id: op.canal_id || null } });
      setResultado(r); importado();
    } catch (x: any) { toast({ titulo: 'Não deu para importar', texto: x.message, tipo: 'erro' }); }
    setEnviando(false);
  }

  return <Modal aberto fechar={fechar} titulo="Importar planilha" largo>
    {resultado ? <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-ok/30 bg-ok/5 p-4"><CircleCheck size={18} className="mt-0.5 text-ok" />
        <div className="text-[13px]"><div className="font-semibold">Importação concluída</div>
          <div className="mt-0.5 text-suave"><span className="num">{inteiro(resultado.criados)}</span> novos · <span className="num">{inteiro(resultado.atualizados)}</span> já estavam no funil e foram atualizados{resultado.com_erro ? <> · <span className="num text-perigo">{inteiro(resultado.com_erro)}</span> com erro</> : null}</div></div></div>
      {resultado.erros?.length > 0 && <div className="max-h-48 overflow-y-auto rounded-lg border border-linha">
        <table className="w-full text-xs"><tbody>{resultado.erros.map((e: any, i: number) => <tr key={i} className="border-b border-linha last:border-0"><td className="num px-3 py-1.5 text-apagado">linha {e.linha}</td><td className="num px-3 py-1.5">{e.telefone}</td><td className="px-3 py-1.5 text-perigo">{e.erro}</td></tr>)}</tbody></table></div>}
      <Rodape><button className="btn-p" onClick={fechar}>Fechar</button></Rodape>
    </div> : <>
      <input ref={arquivo} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) ler(f); e.target.value = ''; }} />
      {!linhas ? <button className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-linha-forte px-6 py-10 text-center transition-colors hover:border-acento/50 hover:bg-acento/5" onClick={() => arquivo.current?.click()}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) ler(f); }}>
        <FileSpreadsheet size={22} className="text-acento" />
        <span className="text-sm font-medium">Escolha ou arraste a planilha (CSV)</span>
        <span className="max-w-sm text-xs text-apagado">No Excel ou Google Planilhas: Arquivo → Baixar → CSV. Colunas reconhecidas: nome, WhatsApp/telefone, e-mail, curso, valor e etiquetas.</span>
      </button> : <div className="space-y-5">
        <div className="flex items-center gap-2 text-[13px]"><FileSpreadsheet size={15} className="text-acento" /><span className="font-medium">{nomeArq}</span><span className="text-apagado">· {inteiro(linhas.length - 1)} linhas</span>
          <button className="btn-g ml-auto h-7 px-2 text-xs" onClick={() => arquivo.current?.click()}><Upload size={12} />Trocar</button></div>
        <div className="grid gap-3 sm:grid-cols-3">{CAMPOS.map(c => <Campo key={c.id} rotulo={c.nome + (c.id === 'telefone' ? ' *' : '')}>
          <select className="campo" value={mapa[c.id] ?? ''} onChange={e => setMapa(m => { const n = { ...m }; if (e.target.value === '') delete n[c.id]; else n[c.id] = Number(e.target.value); return n; })}>
            <option value="">—</option>{linhas[0].map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}</select></Campo>)}</div>
        {mapa.telefone == null ? <Aviso tom="alerta" icone={TriangleAlert} titulo="Escolha a coluna do WhatsApp">Sem telefone não dá para criar o lead.</Aviso>
          : <div className="overflow-hidden rounded-lg border border-linha"><table className="w-full text-xs">
            <thead className="bg-elevado text-left text-apagado"><tr><th className="px-3 py-2 font-medium">Nome</th><th className="px-3 py-2 font-medium">WhatsApp</th><th className="px-3 py-2 font-medium max-sm:hidden">Curso</th></tr></thead>
            <tbody>{dados.slice(0, 5).map((d, i) => <tr key={i} className="border-t border-linha"><td className="px-3 py-1.5">{d.nome || '—'}</td><td className="num px-3 py-1.5">{formatarTelefone(d.telefone.replace(/\D/g, '').replace(/^(\d{10,11})$/, '55$1'))}</td><td className="px-3 py-1.5 max-sm:hidden">{d.produto || '—'}</td></tr>)}</tbody>
          </table><div className="border-t border-linha bg-elevado px-3 py-1.5 text-[11px] text-apagado"><span className="num">{inteiro(dados.length)}</span> com telefone{dados.length > 5000 ? ' · só os 5.000 primeiros entram' : ''}</div></div>}
        <div className="grid gap-4 border-t border-linha pt-5 sm:grid-cols-2">
          <Campo rotulo="Coluna"><select className="campo" value={op.etapa_id} onChange={e => setOp({ ...op, etapa_id: e.target.value })}>{etapas.filter(e => e.tipo === 'aberta').map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}</select></Campo>
          <Campo rotulo="Etiqueta para todos"><input className="campo" placeholder="importado-nov" value={op.etiqueta} onChange={e => setOp({ ...op, etiqueta: e.target.value })} /></Campo>
          <Campo rotulo="Quem recebe"><select className="campo" value={op.distribuicao} onChange={e => setOp({ ...op, distribuicao: e.target.value })}>{Object.entries(DIST).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
          {op.distribuicao === 'fixo' && <Campo rotulo="Pessoa"><select className="campo" value={op.vendedor_id} onChange={e => setOp({ ...op, vendedor_id: e.target.value })}><option value="">Escolha…</option>{equipe.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></Campo>}
        </div>
      </div>}
      <Rodape info="Números que já estão no funil são atualizados, sem duplicar.">
        <button className="btn-s" onClick={fechar}>Cancelar</button>
        <button className="btn-p" disabled={!dados.length || mapa.telefone == null || enviando || (op.distribuicao === 'fixo' && !op.vendedor_id)} onClick={importar}>{enviando ? 'Importando…' : `Importar ${dados.length ? inteiro(Math.min(dados.length, 5000)) : ''} leads`}</button>
      </Rodape>
    </>}
  </Modal>;
}
