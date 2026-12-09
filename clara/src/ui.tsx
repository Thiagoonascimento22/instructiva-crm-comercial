// Peças visuais compartilhadas por todas as telas. Reutilize antes de criar outra.
import type { ComponentType, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';
import { pct } from './util';

type Icone = ComponentType<{ size?: number; className?: string }>;

/** Grupo do menu de cada tela (aparece acima do título, como no CRM comercial).
 *  Embutida no CRM (base /ia): "/" é o Treinar a IA e "/funil" é o funil. */
const GRUPO_DA_TELA: [RegExp, string][] = [
  [/^\/$/, 'Inteligência'], [/^\/funil/, 'Comercial'],
];

/**
 * Estrutura de toda tela: cabeçalho (grupo do menu, título, descrição e ações), abas opcionais
 * logo abaixo e conteúdo com rolagem própria. `largura="cheia"` tira o espaçamento
 * (para telas divididas, como a caixa de entrada e o funil).
 */
export function Pagina({ titulo, descricao, acoes, abas, children, largura = 'normal' }: {
  titulo: ReactNode; descricao?: ReactNode; acoes?: ReactNode; abas?: ReactNode; children: ReactNode;
  largura?: 'estreita' | 'normal' | 'larga' | 'cheia';
}) {
  const max = { estreita: 'max-w-3xl', normal: 'max-w-6xl', larga: 'max-w-[1400px]', cheia: '' }[largura];
  const caminho = useLocation().pathname;
  const grupo = GRUPO_DA_TELA.find(([r]) => r.test(caminho))?.[1];
  const cheia = largura === 'cheia';
  return <div className={`flex h-full min-h-0 flex-col ${cheia ? '' : 'fundo-marca'}`}>
    <header className={`z-20 shrink-0 ${cheia || abas ? 'border-b border-linha bg-fundo/80 py-3 backdrop-blur md:py-3.5' : 'pt-4 pb-1 md:pt-7'}`}>
      {/* Mesmo alinhamento do conteúdo: o título fica em cima da primeira coluna, mesmo em tela larga */}
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 md:px-8 ${cheia ? '' : `mx-auto w-full ${max}`}`}>
        <div className="min-w-0 flex-1">
          {grupo && <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium text-apagado max-md:hidden"><span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--grad-marca)' }} />{grupo}</div>}
          <h1 className="truncate text-[17px] leading-tight font-bold tracking-[-0.035em] md:text-[23px]">{titulo}</h1>
          {descricao && <p className="mt-1 truncate text-[12.5px] text-apagado md:text-[13px]">{descricao}</p>}
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
    </header>
    {abas && <div className="shrink-0 border-b border-linha bg-fundo/80"><div className={`px-4 md:px-8 ${cheia ? '' : `mx-auto ${max}`}`}>{abas}</div></div>}
    {cheia
      ? <div className="relative min-h-0 flex-1">{children}</div>
      : <div className="fino relative min-h-0 flex-1 overflow-y-auto"><div className={`tela-entra mx-auto ${max} space-y-6 px-4 py-5 md:px-8 md:py-6`}>{children}</div></div>}
  </div>;
}

/** Abas sublinhadas (ficam logo abaixo do título da página) */
export function Abas<T extends string>({ abas, valor, mudar }: {
  abas: readonly { id: T; nome: string; icone?: Icone; contagem?: number | null }[]; valor: T; mudar: (id: T) => void;
}) {
  return <nav className="fino -mb-px flex gap-5 overflow-x-auto" role="tablist">
    {abas.map(a => {
      const ativa = a.id === valor;
      return <button key={a.id} role="tab" aria-selected={ativa} onClick={() => mudar(a.id)}
        className={`relative flex h-10 shrink-0 items-center gap-1.5 border-b-2 text-[13px] font-medium transition-colors ${ativa ? 'border-acento text-tinta' : 'border-transparent text-apagado hover:text-tinta'}`}>
        {a.icone && <a.icone size={14} />}{a.nome}
        {a.contagem != null && a.contagem > 0 && <span className={`num rounded px-1.5 text-[11px] leading-[18px] ${ativa ? 'bg-acento/15 text-acento' : 'bg-realce text-suave'}`}>{a.contagem}</span>}
      </button>;
    })}
  </nav>;
}

/** Botões de escolha lado a lado (filtros curtos, 2 a 5 opções) */
export function Segmentos<T extends string>({ opcoes, valor, mudar }: { opcoes: readonly { id: T; nome: string }[]; valor: T; mudar: (id: T) => void }) {
  return <div className="inline-flex rounded-md border border-linha bg-elevado p-0.5">
    {opcoes.map(o => <button key={o.id} type="button" onClick={() => mudar(o.id)}
      className={`h-7 rounded-[5px] px-2.5 text-xs font-medium transition-colors ${o.id === valor ? 'bg-realce text-tinta shadow-sm' : 'text-apagado hover:text-tinta'}`}>{o.nome}</button>)}
  </div>;
}

/** Cartão com cabeçalho opcional separado por uma linha fina */
export function Painel({ titulo, descricao, acoes, children, className = '', corpo = 'p-5' }: {
  titulo?: ReactNode; descricao?: ReactNode; acoes?: ReactNode; children?: ReactNode; className?: string; corpo?: string;
}) {
  return <section className={`cartao overflow-hidden ${className}`}>
    {(titulo || acoes) && <div className="flex min-h-[52px] items-center gap-3 border-b border-linha px-5 py-3">
      <div className="min-w-0 flex-1">
        {titulo && <h2 className="truncate text-[14px] font-semibold tracking-[-0.01em]">{titulo}</h2>}
        {descricao && <p className="mt-0.5 text-xs text-apagado">{descricao}</p>}
      </div>
      {acoes}
    </div>}
    {children != null && <div className={corpo}>{children}</div>}
  </section>;
}

/** Tela ou lista vazia: diz o que fazer em seguida */
export function Vazio({ icone: I, titulo, texto, acao, className = '' }: { icone?: Icone; titulo: string; texto?: ReactNode; acao?: ReactNode; className?: string }) {
  return <div className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-linha-forte bg-painel/40 px-6 py-12 text-center ${className}`}>
    {I && <div className="relative mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-acento/15 bg-acento/[0.08] text-acento">
      <span aria-hidden className="absolute inset-0 rounded-2xl bg-[radial-gradient(circle_at_30%_20%,rgb(var(--m-rgb)/0.18),transparent_70%)]" /><I size={20} className="relative" /></div>}
    <div className="text-[14px] font-semibold tracking-[-0.01em]">{titulo}</div>
    {texto && <div className="mt-1 max-w-sm text-[13px] text-apagado">{texto}</div>}
    {acao && <div className="mt-4">{acao}</div>}
  </div>;
}

export type Tom = 'neutro' | 'acento' | 'ok' | 'alerta' | 'perigo' | 'info';
const TONS: Record<Tom, string> = {
  neutro: 'border-linha bg-realce text-suave',
  acento: 'border-acento/25 bg-acento/10 text-acento',
  ok: 'border-ok/25 bg-ok/10 text-ok',
  alerta: 'border-alerta/25 bg-alerta/10 text-alerta',
  perigo: 'border-perigo/25 bg-perigo/10 text-perigo',
  info: 'border-info/25 bg-info/10 text-info',
};
/** Etiqueta curta de estado. Cor nunca sozinha: sempre com texto (e ponto ou ícone) */
export function Selo({ tom = 'neutro', ponto, icone: I, children, className = '' }: { tom?: Tom; ponto?: boolean; icone?: Icone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] font-medium whitespace-nowrap ${TONS[tom]} ${className}`}>
    {ponto && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{I && <I size={11} />}{children}
  </span>;
}

/** Interruptor liga/desliga */
export function Interruptor({ ligado, mudar, rotulo, descricao, desabilitado }: { ligado: boolean; mudar: (v: boolean) => void; rotulo?: ReactNode; descricao?: ReactNode; desabilitado?: boolean }) {
  const chave = <button type="button" role="switch" aria-checked={ligado} disabled={desabilitado} onClick={() => mudar(!ligado)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${ligado ? 'border-acento bg-acento' : 'border-linha-forte bg-realce'}`}>
    <span className={`h-3.5 w-3.5 rounded-full shadow-sm transition-transform ${ligado ? 'translate-x-[18px] bg-sobre-acento' : 'translate-x-[2px] bg-apagado'}`} />
  </button>;
  if (!rotulo) return chave;
  return <label className="flex cursor-pointer items-start justify-between gap-4">
    <span className="min-w-0"><span className="block text-[13px] font-medium">{rotulo}</span>{descricao && <span className="mt-0.5 block text-xs text-apagado">{descricao}</span>}</span>
    {chave}
  </label>;
}

/** Ícone de ajuda com explicação ao passar o mouse */
export function Dica({ texto }: { texto: string }) {
  return <span className="group relative inline-flex cursor-help text-apagado" tabIndex={0} aria-label={texto}><Info size={12} />
    <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 w-60 -translate-x-1/2 rounded-md border border-linha bg-elevado px-2.5 py-2 text-xs leading-snug font-normal text-tinta normal-case opacity-0 shadow-flutua transition-opacity group-hover:opacity-100 group-focus:opacity-100">{texto}</span>
  </span>;
}

/** Variação vs. período anterior. `bom` diz para que lado é melhor (custos: 'desce') */
export function Delta({ v, bom = 'sobe' }: { v: number | null; bom?: 'sobe' | 'desce' | 'neutro' }) {
  if (v == null) return <span className="text-xs text-apagado">sem comparação</span>;
  const sobe = v >= 0;
  const tom = bom === 'neutro' || Math.abs(v) < 0.005 ? 'text-suave' : (sobe === (bom === 'sobe')) ? 'text-ok' : 'text-perigo';
  return <span className={`num inline-flex items-center gap-0.5 text-xs font-medium ${tom}`}>
    {sobe ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{pct(Math.abs(v), 0)}
  </span>;
}

/** Indicador compacto: rótulo, número e variação */
export function Metrica({ rotulo, valor, delta, bom, dica, extra }: { rotulo: string; valor: ReactNode; delta?: number | null; bom?: 'sobe' | 'desce' | 'neutro'; dica?: string; extra?: ReactNode }) {
  return <div className="min-w-0">
    <div className="flex items-center gap-1.5 text-xs text-suave">{rotulo}{dica && <Dica texto={dica} />}</div>
    <div className="num mt-1.5 truncate text-xl font-semibold tracking-tight">{valor}</div>
    {(delta !== undefined || extra) && <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">{delta !== undefined && <Delta v={delta} bom={bom} />}{extra && <span className="text-xs text-apagado">{extra}</span>}</div>}
  </div>;
}

/** Rótulo + campo, com texto de ajuda opcional */
export function Campo({ rotulo, ajuda, children, className = '' }: { rotulo: ReactNode; ajuda?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="rotulo">{rotulo}</span>{children}{ajuda && <span className="mt-1 block text-xs text-apagado">{ajuda}</span>}</label>;
}

/** Bloco cinza pulsando enquanto carrega */
export function Esqueleto({ className = '' }: { className?: string }) {
  return <div className={`esqueleto rounded-xl ${className}`} />;
}

/** Faixa de aviso dentro da página */
export function Aviso({ tom = 'info', icone: I = Info, titulo, children, acao }: { tom?: Exclude<Tom, 'neutro'>; icone?: Icone; titulo?: ReactNode; children?: ReactNode; acao?: ReactNode }) {
  const cor = { acento: 'text-acento', ok: 'text-ok', alerta: 'text-alerta', perigo: 'text-perigo', info: 'text-info' }[tom];
  return <div className="flex items-start gap-3 rounded-lg border border-linha bg-elevado px-4 py-3">
    <I size={16} className={`mt-0.5 shrink-0 ${cor}`} />
    <div className="min-w-0 flex-1 text-[13px]">{titulo && <div className="font-medium">{titulo}</div>}{children && <div className={titulo ? 'mt-0.5 text-suave' : 'text-suave'}>{children}</div>}</div>
    {acao}
  </div>;
}
