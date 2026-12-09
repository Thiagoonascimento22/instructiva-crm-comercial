// Peças do painel do contato, iguais às da caixa de entrada da Clara (pages/CaixaEntrada.tsx).
// Só o que o funil e a ficha do lead usam; a caixa de entrada fica no CRM.
import { useEffect, useState, type ChangeEvent, type ComponentType, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Check, ChevronDown, Flame, LoaderCircle, Snowflake, Thermometer } from 'lucide-react';
import { Selo, type Tom } from '../ui';

type Icone = ComponentType<{ size?: number; className?: string }>;

const TEMPERATURAS: Record<string, { icone: Icone; nome: string; tom: Tom; barra: string }> = {
  quente: { icone: Flame, nome: 'Quente', tom: 'perigo', barra: 'bg-perigo' },
  morno: { icone: Thermometer, nome: 'Morno', tom: 'alerta', barra: 'bg-alerta' },
  frio: { icone: Snowflake, nome: 'Frio', tom: 'info', barra: 'bg-info' },
};

// ── Painel do contato ──

/** Estilo de campo "inline": parece texto até passar o mouse ou focar */
const INLINE = 'block h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] text-tinta transition-colors outline-none placeholder:text-apagado hover:border-linha focus:border-acento/70 focus:bg-fundo focus:ring-2 focus:ring-acento/20 disabled:cursor-default disabled:hover:border-transparent';

export function Secao({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return <section className="border-t border-linha px-4 py-4">
    <div className="mb-2.5 flex min-h-5 items-center justify-between gap-2"><h3 className="sobretitulo">{titulo}</h3>{acao}</div>
    {children}
  </section>;
}

/** Linha de propriedade: rótulo à esquerda, valor editável à direita */
export function Propriedade({ rotulo, topo, children }: { rotulo: string; topo?: boolean; children: ReactNode }) {
  return <div className={`flex gap-2 ${topo ? 'items-start' : 'items-center'}`}>
    <span className={`w-[84px] shrink-0 text-xs text-apagado ${topo ? 'pt-2' : ''}`}>{rotulo}</span>
    <div className="min-w-0 flex-1">{children}</div>
  </div>;
}

export function SelectInline({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <div className="relative min-w-0 flex-1">
    <select {...props} className={`${INLINE} cursor-pointer appearance-none truncate pr-7`}>{children}</select>
    <ChevronDown size={13} className="pointer-events-none absolute inset-y-0 right-2 my-auto text-apagado" />
  </div>;
}

/** Campo editável no lugar: salva ao sair do campo (ou Enter); Esc desfaz */
export function EditavelTexto({ rotulo, valor, placeholder, salvar, multilinha, desativado }: { rotulo: string; valor: string; placeholder?: string; salvar: (v: string) => Promise<boolean> | void; multilinha?: boolean; desativado?: boolean }) {
  const [v, setV] = useState(valor);
  const [estado, setEstado] = useState<'' | 'salvando' | 'salvo'>('');
  useEffect(() => setV(valor), [valor]);
  useEffect(() => { if (estado !== 'salvo') return; const t = setTimeout(() => setEstado(''), 1600); return () => clearTimeout(t); }, [estado]);
  async function confirmar() {
    if (v === valor) return;
    setEstado('salvando');
    const ok = await salvar(v.trim());
    setEstado(ok === false ? '' : 'salvo');
  }
  const comum = {
    value: v, placeholder, disabled: desativado, 'aria-label': rotulo,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV(e.target.value),
    onBlur: confirmar,
  };
  const indicador = estado && <span className={`pointer-events-none absolute right-2 flex h-3 items-center ${multilinha ? 'bottom-2' : 'inset-y-0 my-auto'}`} aria-live="polite">
    {estado === 'salvando' ? <LoaderCircle size={12} className="animate-spin text-apagado" aria-label="Salvando" /> : <Check size={12} className="text-acento" aria-label="Salvo" />}
  </span>;
  if (multilinha) return <div className="relative">
    <textarea rows={4} className="campo fino resize-y" {...comum}
      onKeyDown={e => { if (e.key === 'Escape') setV(valor); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur(); }} />
    {indicador}
  </div>;
  return <div className="relative">
    <input className={`${INLINE} pr-6`} {...comum}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setV(valor); }} />
    {indicador}
  </div>;
}

/** Temperatura do lead dada pela IA (SDR). Também usada no funil. `grande` é mantido por compatibilidade. */
export function Temperatura({ t, nota }: { t?: string | null; nota?: number | null; grande?: boolean }) {
  const c = t ? TEMPERATURAS[t] : null;
  if (!c) return null;
  return <Selo tom={c.tom} icone={c.icone}>{c.nome}{nota != null && <span className="num opacity-75">{nota}</span>}</Selo>;
}
