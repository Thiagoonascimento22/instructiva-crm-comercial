import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';

export function tempoRelativo(data?: string | null) {
  if (!data) return '';
  const d = new Date(data), seg = (Date.now() - d.getTime()) / 1000;
  if (seg < 60) return 'agora';
  if (seg < 3600) return `${Math.floor(seg / 60)} min`;
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (seg < 6 * 86400) return d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
export const hora = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const nomeContato = (c: any) => c?.nome || c?.nome_perfil || formatarTelefone(c?.telefone);
export function formatarTelefone(t?: string) {
  if (!t) return '';
  const m = t.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${t}`;
}
export const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Dinheiro: 0 casas em totais, 2 em custos unitários (CPL, CAC). null = sem dados */
export const moeda = (v: number | null | undefined, casas = 0) => v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
export const pct = (v: number | null | undefined, casas = 1) => v == null ? '—' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
export const multiplo = (v: number | null | undefined) => v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'x';
export const inteiro = (v: number | null | undefined) => v == null ? '—' : v.toLocaleString('pt-BR');
/** Variação vs período anterior (fração) — null quando não dá para comparar */
export const variacao = (atual: number | null, anterior: number | null) => atual == null || anterior == null || anterior === 0 ? null : (atual - anterior) / Math.abs(anterior);

// Tons médios que funcionam com texto branco no claro e no escuro
const CORES = ['#4f6bed', '#8b5cf6', '#d9468f', '#d97706', '#0d9488', '#2563eb', '#c2410c', '#059669'];
export function Avatar({ nome, tamanho = 36 }: { nome: string; tamanho?: number }) {
  const ini = (nome || '?').replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '#';
  const cor = CORES[[...(nome || '')].reduce((s, c) => s + c.charCodeAt(0), 0) % CORES.length];
  return <div className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-1 ring-black/5" style={{ width: tamanho, height: tamanho, background: cor, fontSize: Math.max(10, tamanho * 0.36) }}>{ini}</div>;
}

// ── Avisos (toasts) ──
type Toast = { id: number; titulo: string; texto?: string; tipo: 'ok' | 'erro' | 'info' };
const CtxToast = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export function ProvedorToast({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Toast[]>([]);
  const fechar = useCallback((id: number) => setLista(l => l.filter(x => x.id !== id)), []);
  const mostrar = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setLista(l => [...l.slice(-3), { ...t, id }]);
    setTimeout(() => fechar(id), 5000);
  }, [fechar]);
  return <CtxToast.Provider value={mostrar}>{children}
    <div className="pointer-events-none fixed inset-x-3 bottom-20 z-[60] flex flex-col items-end gap-2 md:inset-x-auto md:right-5 md:bottom-5 md:w-96" aria-live="polite">
      {lista.map(t => {
        const Icone = t.tipo === 'erro' ? XCircle : t.tipo === 'ok' ? CheckCircle2 : Info;
        return <div key={t.id} className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-linha bg-elevado p-3 shadow-flutua">
          <Icone size={17} className={`mt-px shrink-0 ${t.tipo === 'erro' ? 'text-perigo' : t.tipo === 'ok' ? 'text-ok' : 'text-info'}`} />
          <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{t.titulo}</div>{t.texto && <div className="mt-0.5 text-xs text-suave">{t.texto}</div>}</div>
          <button className="-m-1 rounded p-1 text-apagado hover:text-tinta" onClick={() => fechar(t.id)} aria-label="Fechar aviso"><X size={14} /></button>
        </div>;
      })}
    </div>
  </CtxToast.Provider>;
}
export const useToast = () => useContext(CtxToast);

/** Tema: segue o do CRM ('instructiva_theme' = 'dark' | 'light'; claro por padrão) e troca ao vivo
 *  quando o CRM manda { tipo: 'tema', tema } por postMessage (ou quando o tema muda em outra aba). */
export function useTema() {
  const temaDoCrm = () => { try { return localStorage.getItem('instructiva_theme') === 'dark'; } catch { return false; } };
  const [escuro, setEscuro] = useState(temaDoCrm);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', escuro);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', escuro ? '#090a14' : '#f5f6fa');
  }, [escuro]);
  useEffect(() => {
    const mensagem = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      if (e.data?.tipo === 'tema' && (e.data.tema === 'dark' || e.data.tema === 'light')) setEscuro(e.data.tema === 'dark');
    };
    const armazenado = (e: StorageEvent) => { if (e.key === 'instructiva_theme') setEscuro(temaDoCrm()); };
    window.addEventListener('message', mensagem);
    window.addEventListener('storage', armazenado);
    return () => { window.removeEventListener('message', mensagem); window.removeEventListener('storage', armazenado); };
  }, []);
  return [escuro, setEscuro] as const;
}

// ── Telas que ficam no CRM (fora da Clara embutida) ──
export type DestinoCrm = 'conversa' | 'campanhas' | 'integracoes' | 'equipe' | 'vendas' | 'inbox' | 'follow-up';
/** Pede ao CRM (janela de fora do iframe) para abrir uma tela dele */
export function abrirNoCrm(destino: DestinoCrm, id?: string) {
  try { window.parent.postMessage({ tipo: 'abrir', destino, ...(id != null ? { id } : {}) }, '*'); } catch { /* */ }
}
/** Mesmo visual de um <Link>, mas abre a tela no CRM */
export function LinkCrm({ destino, id, className, children }: { destino: DestinoCrm; id?: string; className?: string; children: ReactNode }) {
  return <a href="#" className={className} onClick={e => { e.preventDefault(); abrirNoCrm(destino, id); }}>{children}</a>;
}

/** Janela sobreposta: título fixo no topo, fecha com Esc ou clicando fora */
export function Modal({ aberto, fechar, titulo, children, largo }: { aberto: boolean; fechar: () => void; titulo: string; children: ReactNode; largo?: boolean }) {
  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto, fechar]);
  if (!aberto) return null;
  // Vai direto para o <body>: dentro da página, qualquer transformação/animação de um elemento pai
  // prenderia o fundo escuro e cortaria a janela na área da tela
  return createPortal(<div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] md:items-center md:p-6" onMouseDown={fechar}>
    <div role="dialog" aria-modal="true" aria-label={titulo} className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-linha bg-painel text-tinta shadow-flutua md:rounded-xl ${largo ? 'md:max-w-3xl' : 'md:max-w-md'}`} onMouseDown={e => e.stopPropagation()}>
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-linha pr-2 pl-5">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{titulo}</h2>
        <button className="btn-icone" onClick={fechar} aria-label="Fechar"><X size={16} /></button>
      </div>
      <div className="fino min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
    </div>
  </div>, document.body);
}
