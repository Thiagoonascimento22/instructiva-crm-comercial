import { Fragment, useCallback, useEffect, useRef, useState, type DragEvent as EventoArrastar, type FormEvent, type ReactNode } from 'react';
import { BookOpen, Upload, Globe, PenLine, Package, HelpCircle, Search, FileText, FileType2, Link2, Trash2, RefreshCw, Plus, Check, X, Pencil, Loader2, ListChecks, Sparkles, ChevronDown, ExternalLink } from 'lucide-react';
import { api } from '../api';
import { Modal, moeda, inteiro, tempoRelativo, useToast } from '../util';
import { Pagina, Abas, Segmentos, Painel, Vazio, Selo, Interruptor, Campo, Esqueleto, Aviso } from '../ui';
import type { Ctx } from '../App';

const ABAS = [
  { id: 'conteudo', nome: 'Conteúdo', icone: BookOpen },
  { id: 'produtos', nome: 'Produtos e ofertas', icone: Package },
  { id: 'lacunas', nome: 'Perguntas sem resposta', icone: HelpCircle },
  { id: 'testar', nome: 'Testar', icone: Search },
] as const;
type IdAba = typeof ABAS[number]['id'];

const ICONE_TIPO: Record<string, any> = { pdf: FileType2, docx: FileText, url: Link2, faq: ListChecks, catalogo: Package, texto: PenLine };
const NOME_TIPO: Record<string, string> = { pdf: 'PDF', docx: 'Word', url: 'Site', faq: 'Perguntas e respostas', catalogo: 'Catálogo', texto: 'Texto' };

/** O que dá para adicionar pelo botão do topo */
export const OPCOES = [
  { id: 'arquivo', nome: 'Enviar arquivos', texto: 'PDF, Word, TXT, MD ou CSV, até 10 de uma vez', icone: Upload },
  { id: 'site', nome: 'Importar site', texto: 'Lê a página e, se quiser, as ligadas a ela', icone: Globe },
  { id: 'faq', nome: 'Perguntas e respostas', texto: 'Dúvidas comuns com a resposta certa', icone: ListChecks },
  { id: 'texto', nome: 'Escrever texto', texto: 'Explique com suas palavras', icone: PenLine },
  { id: 'produto', nome: 'Produto ou oferta', texto: 'Preço, parcelamento e link de pagamento', icone: Package },
] as const;
export type Opcao = typeof OPCOES[number]['id'];

/** "há 5 min", "hoje às 14:20", "na segunda", "em 12/10" */
function quando(iso?: string | null) {
  if (!iso) return '';
  const t = tempoRelativo(iso);
  if (t === 'agora') return 'há instantes';
  if (t.endsWith(' min')) return `há ${t}`;
  if (/^\d{2}:\d{2}$/.test(t)) return `hoje às ${t}`;
  if (/^\d{2}\/\d{2}$/.test(t)) return `em ${t}`;
  const dia = new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long' }).split('-')[0];
  return `${/^(sábado|domingo)/.test(dia) ? 'no' : 'na'} ${dia}`;
}
const semProtocolo = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
const comProtocolo = (u: string) => /^https?:\/\//i.test(u) ? u : `https://${u}`;
const Girando = ({ size, className = '' }: { size?: number; className?: string }) => <Loader2 size={size} className={`animate-spin ${className}`} />;

export default function Conhecimento({ ctx }: { ctx: Ctx }) {
  const toast = useToast();
  const [aba, setAba] = useState<IdAba>('conteudo');
  const [resumo, setResumo] = useState<any>(null);
  const admin = ctx.empresa.papel === 'admin';
  const carregarResumo = useCallback(() => api('/api/conhecimento/resumo/geral').then(setResumo), []);
  useEffect(() => { carregarResumo(); }, [carregarResumo, aba]);

  // Conteúdo fica aqui para o botão "Adicionar" funcionar de qualquer aba
  const [docs, setDocs] = useState<any[] | null>(null);
  const [categoria, setCategoria] = useState('Todas');
  const [enviando, setEnviando] = useState(false);
  const [modal, setModal] = useState<null | 'site' | 'texto' | 'faq'>(null);
  const [novoProduto, setNovoProduto] = useState(false);
  const arq = useRef<HTMLInputElement>(null);

  const carregar = useCallback(() => api('/api/conhecimento').then(d => { setDocs(d); carregarResumo(); }), [carregarResumo]);
  useEffect(() => { if (aba === 'conteudo') carregar(); }, [aba, carregar]);
  useEffect(() => {
    if (aba !== 'conteudo' || !docs?.some(d => d.status === 'processando')) return;
    const t = setInterval(carregar, 2500);
    return () => clearInterval(t);
  }, [aba, docs, carregar]);

  /** Recarrega a lista; se estiver em outra aba, leva para Conteúdo (que recarrega ao abrir) */
  function verConteudo() { if (aba === 'conteudo') carregar(); else setAba('conteudo'); }

  async function subir(arquivos: FileList | File[]) {
    const lista = [...arquivos].slice(0, 10);
    if (!lista.length) return;
    const form = new FormData(); lista.forEach(f => form.append('arquivo', f));
    if (categoria !== 'Todas') form.append('categoria', categoria);
    setEnviando(true);
    try {
      const r = await api('/api/conhecimento/arquivo', { form });
      toast({ titulo: `${r.criados.length} ${r.criados.length === 1 ? 'arquivo recebido' : 'arquivos recebidos'}`, texto: r.erros.length ? r.erros.join(' · ') : 'Preparando para a busca da IA…', tipo: r.erros.length ? 'info' : 'ok' });
      verConteudo();
    } catch (e: any) { toast({ titulo: 'Arquivo não aceito', texto: e.message, tipo: 'erro' }); }
    finally { setEnviando(false); }
  }

  function adicionar(o: Opcao) {
    if (o === 'arquivo') arq.current?.click();
    else if (o === 'produto') { setAba('produtos'); setNovoProduto(true); }
    else setModal(o);
  }

  const contagens: Record<IdAba, number | null> = { conteudo: resumo?.documentos ?? null, produtos: resumo?.produtos ?? null, lacunas: resumo?.lacunas ?? null, testar: null };

  return <Pagina
    titulo="Base de conhecimento"
    descricao="O que a IA consulta para responder"
    acoes={admin ? <MenuAdicionar escolher={adicionar} enviando={enviando} /> : undefined}
    abas={<Abas abas={ABAS.map(a => ({ ...a, contagem: contagens[a.id] }))} valor={aba} mudar={setAba} />}>

    <input ref={arq} type="file" multiple accept=".pdf,.docx,.txt,.md,.csv" className="hidden" onChange={e => { if (e.target.files) subir(e.target.files); e.target.value = ''; }} />

    {aba === 'conteudo' && <AbaConteudo docs={docs} admin={admin} resumo={resumo} carregar={carregar} categoria={categoria} setCategoria={setCategoria}
      enviando={enviando} escolherArquivos={() => arq.current?.click()} subir={subir} adicionar={adicionar} irParaLacunas={() => setAba('lacunas')} />}
    {aba === 'produtos' && <Produtos admin={admin} aoMudar={carregarResumo} pedirNovo={novoProduto} consumirPedido={() => setNovoProduto(false)} />}
    {aba === 'lacunas' && <Lacunas admin={admin} aoMudar={carregarResumo} />}
    {aba === 'testar' && <Testar />}

    <ModalSite aberto={modal === 'site'} fechar={() => setModal(null)} pronto={() => { setModal(null); if (aba !== 'conteudo') setAba('conteudo'); setTimeout(carregar, 1500); }} />
    <ModalTexto tipo={modal === 'faq' ? 'faq' : 'texto'} aberto={modal === 'texto' || modal === 'faq'} fechar={() => setModal(null)} pronto={() => { setModal(null); verConteudo(); }} />
  </Pagina>;
}

/** Botão do topo com as formas de alimentar a base */
export function MenuAdicionar({ escolher, enviando }: { escolher: (o: Opcao) => void; enviando: boolean }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);
  return <div ref={ref} className="relative">
    <button className="btn-p" onClick={() => setAberto(!aberto)} disabled={enviando} aria-haspopup="menu" aria-expanded={aberto}>
      {enviando ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
      <span className="hidden sm:inline">{enviando ? 'Enviando arquivos…' : 'Adicionar conteúdo'}</span>
      <span className="sm:hidden">{enviando ? 'Enviando…' : 'Adicionar'}</span>
      <ChevronDown size={14} className="-mr-1 opacity-70" />
    </button>
    {aberto && <div role="menu" className="absolute top-full right-0 z-30 mt-1.5 w-72 rounded-lg border border-linha bg-elevado p-1 shadow-flutua">
      {OPCOES.map(o => <Fragment key={o.id}>
        {o.id === 'produto' && <div className="mx-1 my-1 h-px bg-linha" />}
        <button role="menuitem" type="button" onClick={() => { setAberto(false); escolher(o.id); }}
          className="flex w-full items-start gap-3 rounded-md px-2.5 py-2 text-left outline-none hover:bg-realce focus-visible:bg-realce">
          <span className="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-linha bg-painel text-suave"><o.icone size={14} /></span>
          <span className="min-w-0"><span className="block text-[13px] font-medium">{o.nome}</span><span className="block text-xs text-apagado">{o.texto}</span></span>
        </button>
      </Fragment>)}
    </div>}
  </div>;
}

/** Rodapé de formulário dentro do Modal (encosta nas bordas) */
function Rodape({ children }: { children: ReactNode }) {
  return <div className="-mx-5 mt-5 -mb-5 flex flex-wrap items-center justify-end gap-2 border-t border-linha bg-elevado/60 px-5 py-3">{children}</div>;
}

function ListaCarregando({ linhas = 4 }: { linhas?: number }) {
  return <div className="cartao divide-y divide-linha overflow-hidden">
    {Array.from({ length: linhas }).map((_, i) => <div key={i} className="flex items-center gap-3 px-4 py-3">
      <Esqueleto className="h-8 w-8 shrink-0" />
      <div className="flex-1 space-y-2"><Esqueleto className="h-3 w-1/3" /><Esqueleto className="h-2.5 w-1/2" /></div>
    </div>)}
  </div>;
}

// ── Conteúdo ───────────────────────────────────────────
export function AbaConteudo({ docs, admin, resumo, carregar, categoria, setCategoria, enviando, escolherArquivos, subir, adicionar, irParaLacunas }: {
  docs: any[] | null; admin: boolean; resumo: any; carregar: () => Promise<void>; categoria: string; setCategoria: (c: string) => void;
  enviando: boolean; escolherArquivos: () => void; subir: (a: FileList) => void; adicionar: (o: Opcao) => void; irParaLacunas: () => void;
}) {
  const toast = useToast();
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('todos');
  const [aberto, setAberto] = useState<any>(null);

  async function alternar(d: any) {
    try { await api(`/api/conhecimento/${d.id}`, { metodo: 'PATCH', corpo: { ativo: !d.ativo } }); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para mudar', texto: x.message, tipo: 'erro' }); }
  }
  async function reprocessar(d: any) {
    try { await api(`/api/conhecimento/${d.id}/reprocessar`, { metodo: 'POST' }); toast({ titulo: d.url_origem ? 'Lendo a página de novo' : 'Reprocessando', tipo: 'info' }); carregar(); return true; }
    catch (x: any) { toast({ titulo: 'Não deu para reprocessar', texto: x.message, tipo: 'erro' }); return false; }
  }
  async function excluir(d: any) {
    if (!confirm(`Excluir "${d.titulo}" da base?`)) return false;
    try { await api(`/api/conhecimento/${d.id}`, { metodo: 'DELETE' }); carregar(); return true; }
    catch (x: any) { toast({ titulo: 'Não deu para excluir', texto: x.message, tipo: 'erro' }); return false; }
  }

  const lista = docs || [];
  const categorias = ['Todas', ...new Set(lista.map(d => d.categoria))];
  if (categoria !== 'Todas' && !categorias.includes(categoria)) categorias.push(categoria);
  const tipos = [...new Set(lista.map(d => d.tipo))];
  const termo = busca.trim().toLowerCase();
  const visiveis = lista.filter(d => (categoria === 'Todas' || d.categoria === categoria) && (tipo === 'todos' || d.tipo === tipo)
    && (!termo || d.titulo.toLowerCase().includes(termo) || (d.url_origem || '').toLowerCase().includes(termo)));
  const limpar = () => { setBusca(''); setTipo('todos'); setCategoria('Todas'); };

  return <div className="space-y-4">
    {resumo?.lacunas > 0 && <Aviso tom="alerta" icone={HelpCircle} titulo={`${inteiro(resumo.lacunas)} ${resumo.lacunas === 1 ? 'pergunta' : 'perguntas'} sem resposta`}
      acao={<button className="btn-s" onClick={irParaLacunas}>{admin ? 'Responder' : 'Ver perguntas'}</button>}>
      Clientes perguntaram e a IA não achou aqui. Responda uma vez e ela aprende.
    </Aviso>}

    {docs === null && <ListaCarregando />}

    {docs && docs.length === 0 && (admin
      ? <ZonaSoltar grande enviando={enviando} categoria={categoria} escolher={escolherArquivos} subir={subir} adicionar={adicionar} />
      : <Vazio icone={BookOpen} titulo="A base está vazia" texto="Peça a um administrador para enviar a apostila do curso, a tabela de preços e as dúvidas mais comuns." />)}

    {docs && docs.length > 0 && <>
      {admin && <ZonaSoltar enviando={enviando} categoria={categoria} escolher={escolherArquivos} subir={subir} adicionar={adicionar} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search size={14} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-apagado" />
          <input className="campo pl-8" type="search" placeholder="Buscar pelo título ou endereço" value={busca} onChange={e => setBusca(e.target.value)} />
        </div>
        <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
          <select className="campo" value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Filtrar por tipo">
            <option value="todos">Todos os tipos</option>
            {tipos.map(t => <option key={t} value={t}>{NOME_TIPO[t] || t}</option>)}
          </select>
        </div>
        <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
          <select className="campo" value={categoria} onChange={e => setCategoria(e.target.value)} aria-label="Filtrar por categoria">
            {categorias.map(c => <option key={c} value={c}>{c === 'Todas' ? 'Todas as categorias' : c}</option>)}
          </select>
        </div>
        <span className="num ml-auto hidden text-xs text-apagado md:block">{visiveis.length === lista.length ? `${inteiro(lista.length)} ${lista.length === 1 ? 'conteúdo' : 'conteúdos'}` : `${inteiro(visiveis.length)} de ${inteiro(lista.length)}`}</span>
      </div>

      <div className="cartao overflow-hidden">
        <div className="hidden items-center gap-3 border-b border-linha px-4 py-2 @2xl:flex">
          <span className="sobretitulo flex-1 pl-11">Conteúdo</span>
          <span className="sobretitulo w-16 text-right">Trechos</span>
          <span className="sobretitulo w-24">Situação</span>
          {admin && <><span className="sobretitulo w-12">Ativo</span><span className="w-[100px]" /></>}
        </div>

        {visiveis.length === 0
          ? <div className="p-4"><Vazio icone={Search} titulo="Nada com esses filtros" texto="Mude a busca, o tipo ou a categoria para ver outros conteúdos." acao={<button className="btn-s" onClick={limpar}>Limpar filtros</button>} /></div>
          : <ul className="divide-y divide-linha">{visiveis.map(d => {
            const Icone = ICONE_TIPO[d.tipo] || FileText;
            const nomeTipo = NOME_TIPO[d.tipo] || d.tipo;
            const meta = [nomeTipo, d.categoria !== nomeTipo ? d.categoria : null, d.url_origem ? semProtocolo(d.url_origem) : null, `atualizado ${quando(d.atualizado_em)}`].filter(Boolean).join(' · ');
            return <li key={d.id} className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-realce/50">
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setAberto(d)}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-linha bg-elevado text-suave"><Icone size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={`truncate text-[13px] font-medium ${d.ativo ? '' : 'text-suave'}`}>{d.titulo}</span>
                    {!d.ativo && <Selo>Pausado</Selo>}
                  </span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                    {d.status !== 'pronto' && <span className="@2xl:hidden"><Status d={d} /></span>}
                    <span className="truncate text-xs text-apagado">{meta}</span>
                  </span>
                  {d.status === 'erro' && d.erro && <span className="mt-0.5 block truncate text-xs text-perigo" title={d.erro}>{d.erro}</span>}
                </span>
              </button>
              <span className="num hidden w-16 shrink-0 text-right text-[13px] text-suave @2xl:block">{d.status === 'pronto' ? inteiro(d.total_trechos) : '—'}</span>
              <span className="hidden w-24 shrink-0 @2xl:block"><Status d={d} /></span>
              {admin && <>
                <label className="flex w-12 shrink-0 cursor-pointer items-center" title={d.ativo ? 'A IA usa este conteúdo. Clique para pausar.' : 'Pausado: a IA não usa. Clique para ativar.'}>
                  <span className="sr-only">{d.ativo ? 'Pausar' : 'Ativar'} {d.titulo}</span>
                  <Interruptor ligado={!!d.ativo} mudar={() => alternar(d)} />
                </label>
                <div className="hidden w-[100px] shrink-0 justify-end gap-0.5 transition-opacity @2xl:flex @2xl:opacity-0 @2xl:group-focus-within:opacity-100 @2xl:group-hover:opacity-100">
                  <button className="btn-icone" title="Ver e editar" aria-label={`Ver e editar ${d.titulo}`} onClick={() => setAberto(d)}><Pencil size={14} /></button>
                  <button className="btn-icone" title={d.url_origem ? 'Ler a página de novo' : 'Reprocessar'} aria-label={d.url_origem ? 'Ler a página de novo' : 'Reprocessar'} onClick={() => reprocessar(d)}><RefreshCw size={14} /></button>
                  <button className="btn-icone hover:text-perigo" title="Excluir" aria-label={`Excluir ${d.titulo}`} onClick={() => excluir(d)}><Trash2 size={14} /></button>
                </div>
              </>}
            </li>;
          })}</ul>}

        {resumo && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-linha px-4 py-2.5 text-xs text-apagado">
          <span className="num">{inteiro(resumo.trechos)} trechos pesquisáveis</span>
          <span className="num">{(Number(resumo.caracteres) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil caracteres</span>
          <span className="md:ml-auto">A IA só afirma o que está aqui.</span>
        </div>}
      </div>
    </>}

    <ModalDocumento doc={aberto} admin={admin} fechar={() => setAberto(null)} salvo={() => { setAberto(null); carregar(); }}
      reprocessar={async () => { if (await reprocessar(aberto)) setAberto(null); }}
      excluir={async () => { if (await excluir(aberto)) setAberto(null); }} />
  </div>;
}

/** Área de soltar arquivos (tracejada). `grande` quando a base está vazia */
function ZonaSoltar({ grande, enviando, categoria, escolher, subir, adicionar }: {
  grande?: boolean; enviando: boolean; categoria: string; escolher: () => void; subir: (a: FileList) => void; adicionar: (o: Opcao) => void;
}) {
  const [arrastando, setArrastando] = useState(false);
  const eventos = {
    onDragOver: (e: EventoArrastar<HTMLDivElement>) => { e.preventDefault(); setArrastando(true); },
    onDragLeave: (e: EventoArrastar<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false); },
    onDrop: (e: EventoArrastar<HTMLDivElement>) => { e.preventDefault(); setArrastando(false); subir(e.dataTransfer.files); },
  };
  const borda = arrastando ? 'border-acento bg-acento/5' : 'border-linha-forte';
  const icone = <span className={`flex shrink-0 items-center justify-center rounded-md border border-linha bg-elevado ${arrastando ? 'text-acento' : 'text-suave'} ${grande ? 'h-10 w-10' : 'h-8 w-8'}`}>
    {enviando ? <Loader2 size={grande ? 18 : 15} className="animate-spin" /> : <Upload size={grande ? 18 : 15} />}
  </span>;
  const destino = categoria !== 'Todas' ? ` · entram em “${categoria}”` : '';

  if (grande) return <div {...eventos} className={`flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors ${borda}`}>
    {icone}
    <div className="mt-3 text-sm font-medium">{enviando ? 'Enviando arquivos…' : arrastando ? 'Solte para enviar' : 'A base está vazia'}</div>
    <div className="mt-1 max-w-md text-[13px] text-apagado">Arraste PDFs, Word ou textos para cá, até 10 de uma vez. Comece pela apostila do curso, a tabela de preços e as dúvidas mais comuns.</div>
    <div className="mt-5 flex flex-wrap justify-center gap-2">
      <button className="btn-s" onClick={escolher} disabled={enviando}><Upload size={14} /> Escolher arquivos</button>
      <button className="btn-s" onClick={() => adicionar('site')}><Globe size={14} /> Importar site</button>
      <button className="btn-s" onClick={() => adicionar('faq')}><ListChecks size={14} /> Perguntas e respostas</button>
      <button className="btn-g" onClick={() => adicionar('texto')}><PenLine size={14} /> Escrever texto</button>
    </div>
  </div>;

  return <div {...eventos} className={`flex items-center gap-3 rounded-lg border border-dashed px-3 py-2.5 transition-colors ${borda}`}>
    {icone}
    <div className="min-w-0 flex-1">
      <div className="text-[13px] font-medium">{enviando ? 'Enviando arquivos…' : arrastando ? 'Solte para enviar' : <><span className="hidden md:inline">Arraste arquivos para cá</span><span className="md:hidden">Envie arquivos</span></>}</div>
      <div className="truncate text-xs text-apagado">PDF, Word, TXT, MD ou CSV · até 10 de uma vez{destino}</div>
    </div>
    <button className="btn-s" onClick={escolher} disabled={enviando}>Escolher arquivos</button>
  </div>;
}

function Status({ d }: { d: any }) {
  if (d.status === 'processando') return <Selo tom="info" icone={Girando}>Indexando</Selo>;
  if (d.status === 'erro') return <span title={d.erro || undefined}><Selo tom="perigo" ponto>Erro</Selo></span>;
  return <Selo tom="ok" ponto>Pronto</Selo>;
}

export function ModalSite({ aberto, fechar, pronto }: { aberto: boolean; fechar: () => void; pronto: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ url: '', seguir_links: true, categoria: 'Site' });
  const [importando, setImportando] = useState(false);
  async function importar(e: FormEvent) {
    e.preventDefault();
    setImportando(true);
    try { await api('/api/conhecimento/url', { corpo: { ...f, url: /^https?:\/\//.test(f.url) ? f.url : `https://${f.url}` } }); toast({ titulo: 'Lendo o site', texto: 'As páginas aparecem na lista em alguns segundos.', tipo: 'ok' }); setF({ url: '', seguir_links: true, categoria: 'Site' }); pronto(); }
    catch (x: any) { toast({ titulo: 'Não deu para importar', texto: x.message, tipo: 'erro' }); }
    finally { setImportando(false); }
  }
  return <Modal aberto={aberto} fechar={fechar} titulo="Importar site ou página">
    <form onSubmit={importar} className="space-y-4">
      <Campo rotulo="Endereço" ajuda="Pode colar com ou sem https://">
        <div className="relative">
          <Globe size={14} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-apagado" />
          <input className="campo pl-8" required autoFocus inputMode="url" placeholder="escolainstructiva.com.br/curso" value={f.url} onChange={e => setF({ ...f, url: e.target.value })} />
        </div>
      </Campo>
      <Campo rotulo="Categoria"><input className="campo" value={f.categoria} onChange={e => setF({ ...f, categoria: e.target.value })} /></Campo>
      <div className="rounded-lg border border-linha bg-elevado px-4 py-3">
        <Interruptor ligado={f.seguir_links} mudar={v => setF({ ...f, seguir_links: v })} rotulo="Ler também as páginas ligadas"
          descricao="Do mesmo site, até 15 páginas. Bom para página de vendas com links de garantia, FAQ e módulos." />
      </div>
      <Rodape>
        <button type="button" className="btn-s" onClick={fechar}>Cancelar</button>
        <button className="btn-p" disabled={importando}>{importando ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />} Importar site</button>
      </Rodape>
    </form>
  </Modal>;
}

export function ModalTexto({ tipo, aberto, fechar, pronto }: { tipo: 'texto' | 'faq'; aberto: boolean; fechar: () => void; pronto: () => void }) {
  const toast = useToast();
  const [titulo, setTitulo] = useState('');
  const [categoria, setCategoria] = useState('Geral');
  const [texto, setTexto] = useState('');
  const [faq, setFaq] = useState([{ pergunta: '', resposta: '' }]);
  useEffect(() => { if (aberto) { setTitulo(tipo === 'faq' ? 'Dúvidas frequentes' : ''); setCategoria(tipo === 'faq' ? 'Dúvidas frequentes' : 'Geral'); setTexto(''); setFaq([{ pergunta: '', resposta: '' }]); } }, [aberto, tipo]);
  async function salvar(e: FormEvent) {
    e.preventDefault();
    const itens = faq.filter(f => f.pergunta.trim() && f.resposta.trim());
    if (tipo === 'faq' && !itens.length) return toast({ titulo: 'Preencha pelo menos uma pergunta e a resposta', tipo: 'erro' });
    try { await api('/api/conhecimento', { corpo: tipo === 'faq' ? { titulo, categoria, tipo: 'faq', faq: itens } : { titulo, categoria, conteudo: texto } }); toast({ titulo: 'Adicionado à base', tipo: 'ok' }); pronto(); }
    catch (x: any) { toast({ titulo: 'Não deu para adicionar', texto: x.message, tipo: 'erro' }); }
  }
  const completas = faq.filter(f => f.pergunta.trim() && f.resposta.trim()).length;
  return <Modal aberto={aberto} fechar={fechar} titulo={tipo === 'faq' ? 'Perguntas e respostas' : 'Escrever conteúdo'} largo>
    <form onSubmit={salvar} className="space-y-4">
      <p className="text-[13px] text-suave">{tipo === 'faq' ? 'Escreva a dúvida como o cliente pergunta e a resposta que a IA deve dar.' : 'Escreva como explicaria para um vendedor novo. Use títulos e parágrafos curtos.'}</p>
      <div className="grid gap-4 md:grid-cols-[1fr_220px]">
        <Campo rotulo="Título"><input className="campo" required value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ex.: Políticas de pagamento" /></Campo>
        <Campo rotulo="Categoria"><input className="campo" value={categoria} onChange={e => setCategoria(e.target.value)} /></Campo>
      </div>
      {tipo === 'texto'
        ? <Campo rotulo="Conteúdo"><textarea className="campo leading-relaxed" rows={14} required value={texto} onChange={e => setTexto(e.target.value)} placeholder="Ex.: O pagamento pode ser no cartão em até 12x, no Pix ou no boleto à vista…" /></Campo>
        : <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-suave">Perguntas</span>
            <span className="num text-xs text-apagado">{completas} de {faq.length} completas</span>
          </div>
          {faq.map((f, i) => <div key={i} className="rounded-lg border border-linha bg-elevado p-3">
            <div className="mb-2 flex h-6 items-center justify-between">
              <span className="sobretitulo num">Pergunta {i + 1}</span>
              {faq.length > 1 && <button type="button" className="btn-icone -mr-1.5 h-7 w-7" aria-label={`Remover pergunta ${i + 1}`} onClick={() => setFaq(faq.filter((_, j) => j !== i))}><X size={14} /></button>}
            </div>
            <div className="grid gap-2">
              <input className="campo" placeholder="Como o cliente pergunta" value={f.pergunta} onChange={e => setFaq(faq.map((x, j) => j === i ? { ...x, pergunta: e.target.value } : x))} />
              <textarea className="campo" rows={2} placeholder="A resposta certa" value={f.resposta} onChange={e => setFaq(faq.map((x, j) => j === i ? { ...x, resposta: e.target.value } : x))} />
            </div>
          </div>)}
          <button type="button" className="btn-g" onClick={() => setFaq([...faq, { pergunta: '', resposta: '' }])}><Plus size={14} /> Outra pergunta</button>
        </div>}
      <Rodape>
        <button type="button" className="btn-s" onClick={fechar}>Cancelar</button>
        <button className="btn-p">Adicionar à base</button>
      </Rodape>
    </form>
  </Modal>;
}

function ModalDocumento({ doc, admin, fechar, salvo, reprocessar, excluir }: { doc: any; admin: boolean; fechar: () => void; salvo: () => void; reprocessar: () => void; excluir: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [trechos, setTrechos] = useState<any[] | null>(null);
  const [verTrechos, setVerTrechos] = useState(false);
  useEffect(() => { setD(null); setTrechos(null); setVerTrechos(false); if (doc) api(`/api/conhecimento/${doc.id}`).then(setD); }, [doc]);
  async function salvar() {
    try { await api(`/api/conhecimento/${doc.id}`, { metodo: 'PATCH', corpo: { titulo: d.titulo, conteudo: d.conteudo, categoria: d.categoria } }); toast({ titulo: 'Alterações salvas', texto: 'A IA já usa a versão nova em instantes.', tipo: 'ok' }); salvo(); }
    catch (x: any) { toast({ titulo: 'Não deu para salvar', texto: x.message, tipo: 'erro' }); }
  }
  function mudarVista(v: 'texto' | 'trechos') {
    setVerTrechos(v === 'trechos');
    if (v === 'trechos' && !trechos) api(`/api/conhecimento/${doc.id}/trechos`).then(setTrechos);
  }
  const catalogo = d?.tipo === 'catalogo';
  return <Modal aberto={!!doc} fechar={fechar} titulo={doc?.titulo || ''} largo>
    {!d ? <div className="space-y-4"><Esqueleto className="h-10" /><Esqueleto className="h-72" /></div> : <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-apagado">
        <Status d={d} />
        <span>{NOME_TIPO[d.tipo] || d.tipo}</span><span>·</span>
        <span className="num">{inteiro(d.total_trechos)} {d.total_trechos === 1 ? 'trecho' : 'trechos'}</span><span>·</span>
        <span>atualizado {quando(d.atualizado_em)}</span>
        {!d.ativo && <Selo>Pausado</Selo>}
        {d.url_origem && <a href={comProtocolo(d.url_origem)} target="_blank" rel="noreferrer" className="inline-flex min-w-0 max-w-full items-center gap-1 text-suave hover:text-tinta">
          <ExternalLink size={12} className="shrink-0" /><span className="truncate">{semProtocolo(d.url_origem)}</span>
        </a>}
      </div>
      {d.status === 'erro' && d.erro && <Aviso tom="perigo" titulo="Não deu para preparar este conteúdo">{d.erro}</Aviso>}

      <div className="grid gap-4 md:grid-cols-[1fr_220px]">
        <Campo rotulo="Título"><input className="campo" disabled={!admin || catalogo} value={d.titulo} onChange={e => setD({ ...d, titulo: e.target.value })} /></Campo>
        <Campo rotulo="Categoria"><input className="campo" disabled={!admin} value={d.categoria} onChange={e => setD({ ...d, categoria: e.target.value })} /></Campo>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmentos opcoes={[{ id: 'texto', nome: 'Texto' }, { id: 'trechos', nome: `Como a IA lê · ${d.total_trechos} ${d.total_trechos === 1 ? 'trecho' : 'trechos'}` }]} valor={verTrechos ? 'trechos' : 'texto'} mudar={mudarVista} />
        {!verTrechos && <span className="num text-xs text-apagado">{inteiro((d.conteudo || '').length)} caracteres</span>}
      </div>

      {!verTrechos
        ? <textarea className="campo font-mono text-xs leading-relaxed" rows={18} disabled={!admin || catalogo} value={d.conteudo} onChange={e => setD({ ...d, conteudo: e.target.value })} aria-label="Texto do conteúdo" />
        : trechos === null ? <Esqueleto className="h-72" />
          : trechos.length === 0 ? <div className="rounded-lg border border-dashed border-linha-forte px-4 py-8 text-center text-[13px] text-apagado">Ainda não há trechos. Eles aparecem quando o conteúdo termina de ser preparado.</div>
            : <div className="fino max-h-[26rem] space-y-2 overflow-y-auto pr-1">{trechos.map(t => <div key={t.ordem} className="rounded-lg border border-linha bg-elevado p-3">
              <div className="sobretitulo num mb-1.5">Trecho {t.ordem + 1}</div>
              <div className="text-xs leading-relaxed whitespace-pre-wrap text-suave">{t.conteudo}</div>
            </div>)}</div>}

      {catalogo && <Aviso tom="info" icone={Package}>Este conteúdo é gerado a partir de “Produtos e ofertas”. Edite por lá.</Aviso>}

      {admin && <Rodape>
        <button className="btn-g" onClick={reprocessar}><RefreshCw size={14} /> {doc.url_origem ? 'Ler a página de novo' : 'Reprocessar'}</button>
        <button className="btn-g mr-auto hover:text-perigo" onClick={excluir}><Trash2 size={14} /> Excluir</button>
        {!catalogo && <>
          <button className="btn-s" onClick={fechar}>Fechar</button>
          <button className="btn-p" onClick={salvar}>Salvar alterações</button>
        </>}
      </Rodape>}
    </div>}
  </Modal>;
}

// ── Produtos e ofertas ─────────────────────────────────
const VAZIO = { nome: '', descricao: '', publico: '', beneficios: '', preco: '', preco_promocional: '', parcelamento: '', link_checkout: '', garantia: '', observacoes: '', ativo: true };
const lerValor = (s: any) => { const t = String(s ?? '').replace(/[^\d,.]/g, ''); if (!t) return null; const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t); return Number.isFinite(n) ? n : null; };

export function Produtos({ admin, aoMudar, pedirNovo, consumirPedido }: { admin: boolean; aoMudar: () => void; pedirNovo: boolean; consumirPedido: () => void }) {
  const toast = useToast();
  const [lista, setLista] = useState<any[] | null>(null);
  const [form, setForm] = useState<any>(null);
  const carregar = () => api('/api/produtos').then(l => { setLista(l); aoMudar(); });
  useEffect(() => { carregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Pedido vindo do botão "Adicionar" do topo
  useEffect(() => { if (pedirNovo) { setForm({ ...VAZIO }); consumirPedido(); } }, [pedirNovo]); // eslint-disable-line react-hooks/exhaustive-deps

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const corpo = { ...form, preco: lerValor(form.preco), preco_promocional: lerValor(form.preco_promocional) };
    delete corpo.id; delete corpo.empresa_id; delete corpo.criado_em; delete corpo.atualizado_em; delete corpo.ordem;
    try { await api(form.id ? `/api/produtos/${form.id}` : '/api/produtos', { metodo: form.id ? 'PATCH' : 'POST', corpo }); toast({ titulo: 'Produto salvo', texto: 'A IA já usa os dados novos.', tipo: 'ok' }); setForm(null); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para salvar o produto', texto: x.message, tipo: 'erro' }); }
  }
  async function excluir() {
    if (!confirm('Excluir este produto?')) return;
    try { await api(`/api/produtos/${form.id}`, { metodo: 'DELETE' }); setForm(null); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para excluir', texto: x.message, tipo: 'erro' }); }
  }
  const abrir = (p: any) => setForm({ ...p, preco: p.preco ?? '', preco_promocional: p.preco_promocional ?? '' });

  const C = (k: string, rotulo: string, ph = '', opcoes: { area?: boolean; largo?: boolean; valor?: boolean } = {}) =>
    <Campo rotulo={rotulo} className={opcoes.largo ? 'md:col-span-2' : ''}>
      {opcoes.area ? <textarea className="campo" rows={3} placeholder={ph} value={form[k] ?? ''} onChange={e => setForm({ ...form, [k]: e.target.value })} />
        : <input className={`campo ${opcoes.valor ? 'num' : ''}`} inputMode={opcoes.valor ? 'decimal' : undefined} placeholder={ph} value={form[k] ?? ''} onChange={e => setForm({ ...form, [k]: e.target.value })} />}
    </Campo>;

  return <>
    <Painel titulo="Catálogo" descricao="Fonte oficial de preço, condição e link de pagamento. Se outro material disser diferente, a IA segue o catálogo."
      acoes={admin && lista && lista.length > 0 ? <button className="btn-s" onClick={() => setForm({ ...VAZIO })}><Plus size={14} /> Novo produto</button> : undefined} corpo="">
      {lista === null ? <div className="space-y-2 p-5"><Esqueleto className="h-10" /><Esqueleto className="h-10" /><Esqueleto className="h-10" /></div>
        : lista.length === 0 ? <div className="p-5"><Vazio icone={Package} titulo="Nenhum produto cadastrado" texto="Cadastre os cursos e ofertas com preço e link de pagamento. A IA usa estes dados como fonte oficial."
          acao={admin ? <button className="btn-s" onClick={() => setForm({ ...VAZIO })}><Plus size={14} /> Novo produto</button> : undefined} /></div>
          : <div className="fino overflow-x-auto"><table className="w-full min-w-[520px] text-[13px]">
            <thead><tr className="text-left">
              <th className="sobretitulo py-2.5 pl-5">Produto</th>
              <th className="sobretitulo px-3 py-2.5 text-right">Preço cheio</th>
              <th className="sobretitulo px-3 py-2.5 text-right">Com desconto</th>
              <th className="sobretitulo px-3 py-2.5 @max-2xl:hidden">Parcelamento</th>
              <th className="sobretitulo px-3 py-2.5">Situação</th>
              <th className="py-2.5 pr-5"><span className="sr-only">Ações</span></th>
            </tr></thead>
            <tbody>{lista.map(p => {
              const promo = p.preco_promocional != null;
              return <tr key={p.id} onClick={admin ? () => abrir(p) : undefined} className={`group border-t border-linha transition-colors hover:bg-realce/50 ${admin ? 'cursor-pointer' : ''}`}>
                <td className="max-w-96 py-3 pl-5">
                  <div className={`line-clamp-2 font-medium ${p.ativo ? '' : 'text-suave'}`} title={p.nome}>{p.nome}</div>
                  {p.descricao && <div className="mt-0.5 truncate text-xs text-apagado" title={p.descricao}>{p.descricao}</div>}
                </td>
                <td className="num px-3 py-3 text-right whitespace-nowrap">{p.preco != null ? <span className={promo ? 'text-apagado line-through' : 'font-medium'}>{moeda(Number(p.preco), 2)}</span> : <span className="text-apagado">—</span>}</td>
                <td className="num px-3 py-3 text-right whitespace-nowrap">{promo ? <span className="font-medium">{moeda(Number(p.preco_promocional), 2)}</span> : <span className="text-apagado">—</span>}</td>
                <td className="px-3 py-3 text-suave @max-2xl:hidden">{p.parcelamento || <span className="text-apagado">—</span>}</td>
                <td className="px-3 py-3"><Selo tom={p.ativo ? 'ok' : 'neutro'} ponto>{p.ativo ? 'Ativo' : 'Pausado'}</Selo></td>
                <td className="py-3 pr-5"><div className="flex items-center justify-end gap-0.5">
                  {p.link_checkout ? <a className="btn-icone" href={comProtocolo(p.link_checkout)} target="_blank" rel="noreferrer" title={`Abrir link de pagamento: ${p.link_checkout}`} aria-label="Abrir link de pagamento" onClick={e => e.stopPropagation()}><ExternalLink size={14} /></a>
                    : <span className="w-8 text-center text-xs text-apagado" title="Sem link de pagamento">—</span>}
                  {admin && <button className="btn-icone transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100" title="Editar produto" aria-label={`Editar ${p.nome}`} onClick={e => { e.stopPropagation(); abrir(p); }}><Pencil size={14} /></button>}
                </div></td>
              </tr>;
            })}</tbody>
          </table></div>}
    </Painel>

    <Modal aberto={!!form} fechar={() => setForm(null)} titulo={form?.id ? 'Editar produto' : 'Novo produto'} largo>
      {form && <form onSubmit={salvar}>
        <div className="grid gap-4 md:grid-cols-2">
          <Campo rotulo="Nome" className="md:col-span-2"><input className="campo" required autoFocus value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} placeholder="Curso Completo de Eletrônica" /></Campo>
          {C('descricao', 'Descrição', 'O que é e o que a pessoa aprende', { area: true, largo: true })}
          {C('publico', 'Para quem é', 'Iniciantes, técnicos que querem se especializar')}
          {C('garantia', 'Garantia', '7 dias incondicional')}
          {C('beneficios', 'Benefícios e diferenciais', 'Certificado, suporte, acesso vitalício…', { area: true, largo: true })}
          <div className="sobretitulo border-t border-linha pt-4 md:col-span-2">Preço e pagamento</div>
          {C('preco', 'Preço cheio (R$)', '1.697,00', { valor: true })}
          {C('preco_promocional', 'Preço atual com desconto (R$)', '1.297,00', { valor: true })}
          {C('parcelamento', 'Parcelamento', '12x de R$ 129,70')}
          {C('link_checkout', 'Link de pagamento', 'https://pay.hotmart.com/…')}
          {C('observacoes', 'Regras da oferta e quando usar', 'Ex.: oferecer o desconto só se o lead reclamar do preço; boleto só à vista', { area: true, largo: true })}
          <div className="rounded-lg border border-linha bg-elevado px-4 py-3 md:col-span-2">
            <Interruptor ligado={!!form.ativo} mudar={v => setForm({ ...form, ativo: v })} rotulo="Ativo" descricao="A IA pode oferecer este produto nas conversas." />
          </div>
        </div>
        <Rodape>
          {form.id && <button type="button" className="btn-perigo mr-auto" onClick={excluir}><Trash2 size={14} /> Excluir</button>}
          <button type="button" className="btn-s" onClick={() => setForm(null)}>Cancelar</button>
          <button className="btn-p">Salvar produto</button>
        </Rodape>
      </form>}
    </Modal>
  </>;
}

// ── Perguntas sem resposta ─────────────────────────────
export function Lacunas({ admin, aoMudar }: { admin: boolean; aoMudar: () => void }) {
  const toast = useToast();
  const [lista, setLista] = useState<any[] | null>(null);
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const carregar = () => api('/api/conhecimento/lacunas/lista').then(l => { setLista(l); aoMudar(); });
  useEffect(() => { carregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function responder(l: any) {
    if (!respostas[l.id]?.trim() || salvando) return;
    setSalvando(true);
    try { await api(`/api/conhecimento/lacunas/${l.id}/responder`, { corpo: { resposta: respostas[l.id] } }); toast({ titulo: 'A IA aprendeu', texto: 'A resposta entrou na base e já vale para todas as conversas.', tipo: 'ok' }); setEditando(null); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para salvar a resposta', texto: x.message, tipo: 'erro' }); }
    finally { setSalvando(false); }
  }
  async function ignorar(l: any) {
    try { await api(`/api/conhecimento/lacunas/${l.id}`, { metodo: 'PATCH', corpo: { status: 'ignorada' } }); if (editando === l.id) setEditando(null); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para ignorar', texto: x.message, tipo: 'erro' }); }
  }

  if (lista === null) return <ListaCarregando linhas={3} />;
  if (!lista.length) return <Vazio icone={Sparkles} titulo="Nenhuma pergunta pendente" texto="Quando um cliente perguntar algo que não está na base, a pergunta aparece aqui para você responder." />;

  return <div className="space-y-4">
    <Aviso tom="acento" icone={Sparkles} titulo="Responda uma vez e vale para todas as conversas">
      São perguntas reais de clientes que a IA não encontrou na base. Sua resposta entra em “Respostas da equipe” e a IA passa a usá-la com todo mundo.
    </Aviso>

    <div className="cartao overflow-hidden">
      <div className="flex items-center gap-3 border-b border-linha px-4 py-2">
        <span className="sobretitulo w-9 text-center">Vezes</span>
        <span className="sobretitulo flex-1">Pergunta do cliente</span>
        <span className="num text-xs text-apagado">{inteiro(lista.length)} {lista.length === 1 ? 'pendente' : 'pendentes'}</span>
      </div>
      <ul className="divide-y divide-linha">{lista.map(l => {
        const aberta = admin && editando === l.id;
        return <li key={l.id} className={`px-4 py-3 transition-colors ${aberta ? 'bg-realce/40' : 'hover:bg-realce/50'}`}>
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <span className="num mt-0.5 flex h-7 min-w-9 shrink-0 items-center justify-center rounded-md border border-linha bg-elevado px-1.5 text-xs font-medium text-suave" title={l.ocorrencias === 1 ? 'Apareceu 1 vez' : `Apareceu ${l.ocorrencias} vezes`}>{l.ocorrencias}×</span>
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-[13px] font-medium">{l.pergunta}</div>
              <div className="mt-0.5 text-xs text-apagado">{l.ocorrencias === 1 ? 'Apareceu 1 vez' : `Apareceu ${inteiro(l.ocorrencias)} vezes`} · última vez {quando(l.atualizado_em)}</div>
            </div>
            {admin && !aberta && <div className="flex shrink-0 gap-1 max-sm:w-full max-sm:pl-12">
              <button className="btn-s" onClick={() => setEditando(l.id)}><PenLine size={14} /> Responder</button>
              <button className="btn-g" onClick={() => ignorar(l)}>Ignorar</button>
            </div>}
          </div>
          {aberta && <div className="mt-3 space-y-2 sm:pl-12">
            <textarea className="campo leading-relaxed" rows={3} autoFocus placeholder="Escreva a resposta certa, como diria ao cliente" value={respostas[l.id] || ''}
              onChange={e => setRespostas({ ...respostas, [l.id]: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); responder(l); } }} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 basis-56 text-xs text-apagado">Vale para todas as conversas a partir de agora. <span className="max-md:hidden"><span className="kbd">Ctrl</span> + <span className="kbd">Enter</span> salva.</span></span>
              <button className="btn-g" onClick={() => setEditando(null)}>Cancelar</button>
              <button className="btn-s" onClick={() => ignorar(l)}>Ignorar</button>
              <button className="btn-p" disabled={!respostas[l.id]?.trim() || salvando} onClick={() => responder(l)}>{salvando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Ensinar a IA</button>
            </div>
          </div>}
        </li>;
      })}</ul>
    </div>
  </div>;
}

// ── Testar ─────────────────────────────────────────────
const EXEMPLOS = ['Quanto custa?', 'Tem certificado?', 'Posso parcelar?', 'Qual a garantia?'];

export function Testar() {
  const toast = useToast();
  const [consulta, setConsulta] = useState('');
  const [res, setRes] = useState<any[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [feita, setFeita] = useState('');
  async function buscar(q: string) {
    if (!q.trim()) return;
    setBuscando(true);
    try { setRes(await api('/api/conhecimento/testar-busca', { corpo: { consulta: q } })); setFeita(q.trim()); }
    catch (x: any) { toast({ titulo: 'Não deu para buscar', texto: x.message, tipo: 'erro' }); }
    finally { setBuscando(false); }
  }
  const maior = Math.max(...(res || []).map(t => Number(t.score) || 0), 0.000001);
  const pontos = (v: number) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

  return <div className="space-y-5">
    <form onSubmit={e => { e.preventDefault(); buscar(consulta); }} className="space-y-3">
      <p className="text-[13px] text-suave">Escreva uma pergunta como um cliente faria e veja os trechos que a IA leria antes de responder.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3.5 my-auto text-apagado" />
          <input className="campo h-11 pl-10 text-sm" autoFocus type="search" aria-label="Pergunta para testar"
            placeholder="Ex.: quanto custa? tem certificado? posso parcelar?" value={consulta} onChange={e => setConsulta(e.target.value)} />
        </div>
        <button className="btn-p h-11 px-4" disabled={buscando || !consulta.trim()}>{buscando ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Ver o que a IA encontra</button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-apagado">
        <span className="mr-0.5">Experimente:</span>
        {EXEMPLOS.map(x => <button key={x} type="button" disabled={buscando} onClick={() => { setConsulta(x); buscar(x); }}
          className="h-7 rounded-md border border-linha bg-elevado px-2.5 text-suave transition-colors hover:border-linha-forte hover:text-tinta disabled:opacity-50">{x}</button>)}
      </div>
    </form>

    {res && (res.length === 0
      ? <Vazio icone={Search} titulo="Nada encontrado na base" texto="Nesse caso a IA diz ao cliente que vai confirmar a informação, e a pergunta entra em “Perguntas sem resposta”." />
      : <Painel titulo={`${res.length} ${res.length === 1 ? 'trecho encontrado' : 'trechos encontrados'} para “${feita}”`}
        descricao="Na ordem em que a IA lê. A pontuação junta a busca por sentido e por palavras: quanto maior, mais relevante." corpo="">
        <ol className="divide-y divide-linha">{res.map((t, i) => <li key={i} className="flex gap-3 px-5 py-4">
          <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-linha bg-elevado text-xs font-medium text-suave">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <FileText size={13} className="shrink-0 text-apagado" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={t.titulo}>{t.titulo}</span>
              <span className="flex shrink-0 items-center gap-2" title="Pontuação na busca">
                <span className="hidden h-1 w-14 overflow-hidden rounded-full bg-realce sm:block"><span className="block h-1 rounded-full bg-acento" style={{ width: `${Math.max(4, (Number(t.score) / maior) * 100)}%` }} /></span>
                <span className="num text-xs text-suave">{pontos(t.score)}</span>
              </span>
            </div>
            <p className="mt-1.5 line-clamp-5 text-[13px] leading-relaxed whitespace-pre-wrap text-suave">{t.conteudo}</p>
          </div>
        </li>)}</ol>
      </Painel>)}
  </div>;
}
