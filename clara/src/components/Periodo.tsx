// Seletor de período: atalhos + calendário de dois meses para escolher qualquer intervalo
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

export type Periodo = { inicio: string; fim: string; atalho?: string | null };
export type Intervalo = Periodo;

const FUSO = 'America/Sao_Paulo';
export const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
const somar = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const primeiroDoMes = (d: string) => d.slice(0, 8) + '01';
const ultimoDoMes = (d: string) => { const x = new Date(primeiroDoMes(d) + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10); };
const mesAnterior = (d: string) => somar(primeiroDoMes(d), -1);

export const ATALHOS: { id: string; nome: string; calc: () => [string, string] }[] = [
  { id: 'hoje', nome: 'Hoje', calc: () => [hojeBR(), hojeBR()] },
  { id: 'ontem', nome: 'Ontem', calc: () => [somar(hojeBR(), -1), somar(hojeBR(), -1)] },
  { id: '7', nome: 'Últimos 7 dias', calc: () => [somar(hojeBR(), -6), hojeBR()] },
  { id: '14', nome: 'Últimos 14 dias', calc: () => [somar(hojeBR(), -13), hojeBR()] },
  { id: '30', nome: 'Últimos 30 dias', calc: () => [somar(hojeBR(), -29), hojeBR()] },
  { id: '90', nome: 'Últimos 90 dias', calc: () => [somar(hojeBR(), -89), hojeBR()] },
  { id: 'mes', nome: 'Este mês', calc: () => [primeiroDoMes(hojeBR()), hojeBR()] },
  { id: 'mes-passado', nome: 'Mês passado', calc: () => { const f = mesAnterior(hojeBR()); return [primeiroDoMes(f), f]; } },
  { id: 'ano', nome: 'Este ano', calc: () => [hojeBR().slice(0, 4) + '-01-01', hojeBR()] },
];

export const intervaloDoAtalho = (id: string) => periodoDoAtalho(id);
export function periodoDoAtalho(id: string): Periodo {
  const a = ATALHOS.find(x => x.id === id) || ATALHOS[4];
  const [inicio, fim] = a.calc();
  return { inicio, fim, atalho: a.id };
}

/** Período salvo no navegador (atalhos são recalculados para "hoje" a cada visita) */
export function usePeriodoSalvo(chave: string, padrao = '30') {
  const [p, setP] = useState<Periodo>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(chave) || 'null');
      if (s?.atalho) return periodoDoAtalho(s.atalho);
      if (s?.inicio && s?.fim) return s;
    } catch { /* sem storage */ }
    return periodoDoAtalho(padrao);
  });
  useEffect(() => { try { localStorage.setItem(chave, JSON.stringify(p)); } catch { /* */ } }, [chave, p]);
  return [p, setP] as const;
}

const fmtCurto = (d: string, ano = false) => new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', ...(ano ? { year: 'numeric' } : {}), timeZone: 'UTC' }).replace(/\./g, '').replace(' de ', ' ');
export function rotuloPeriodo(p: Periodo) {
  if (p.atalho) { const a = ATALHOS.find(x => x.id === p.atalho); if (a) return a.nome; }
  return p.inicio === p.fim ? fmtCurto(p.inicio, true) : `${fmtCurto(p.inicio)} – ${fmtCurto(p.fim, true)}`;
}
export function datasPeriodo(p: Periodo) {
  return p.inicio === p.fim ? fmtCurto(p.inicio, true) : `${fmtCurto(p.inicio, p.inicio.slice(0, 4) !== p.fim.slice(0, 4))} a ${fmtCurto(p.fim, true)}`;
}

const SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export default function SeletorPeriodo({ valor, onChange, mudar }: { valor: Periodo; onChange?: (p: Periodo) => void; mudar?: (p: Periodo) => void }) {
  const aoMudar = onChange || mudar || (() => {});
  const [aberto, setAberto] = useState(false);
  const [rascunho, setRascunho] = useState<{ inicio: string | null; fim: string | null; atalho?: string | null }>(valor);
  const [hover, setHover] = useState<string | null>(null);
  const [mesBase, setMesBase] = useState(() => primeiroDoMes(mesAnterior(valor.fim)));
  const ref = useRef<HTMLDivElement>(null);
  const hoje = hojeBR();

  useEffect(() => {
    if (!aberto) return;
    setRascunho(valor); setMesBase(primeiroDoMes(mesAnterior(valor.fim)));
    const fora = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps

  function clicarDia(d: string) {
    if (!rascunho.inicio || rascunho.fim) setRascunho({ inicio: d, fim: null, atalho: null });
    else if (d < rascunho.inicio) setRascunho({ inicio: d, fim: rascunho.inicio, atalho: null });
    else setRascunho({ inicio: rascunho.inicio, fim: d, atalho: null });
  }
  function aplicar(p?: Periodo) {
    const final = p || (rascunho.inicio ? { inicio: rascunho.inicio, fim: rascunho.fim || rascunho.inicio, atalho: rascunho.atalho } : null);
    if (!final) return;
    aoMudar(final); setAberto(false);
  }

  const fimVisivel = rascunho.fim || (rascunho.inicio && hover && hover > rascunho.inicio ? hover : null);
  const meses = [mesBase, somar(ultimoDoMes(mesBase), 1)];

  return <div ref={ref} className="relative">
    <button type="button" onClick={() => setAberto(!aberto)} aria-haspopup="dialog" aria-expanded={aberto}
      className="btn-s h-8 gap-2 pr-2 pl-2.5 text-left">
      <CalendarDays size={14} className="text-acento" />
      <span className="flex min-w-0 items-baseline gap-2 leading-none">
        <span className="font-medium">{rotuloPeriodo(valor)}</span>
        <span className="text-xs text-apagado max-sm:hidden">{valor.atalho ? datasPeriodo(valor) : (() => { const n = Math.round((new Date(valor.fim).getTime() - new Date(valor.inicio).getTime()) / 86400000) + 1; return n === 1 ? '1 dia' : `${n} dias`; })()}</span>
      </span>
      <ChevronDown size={14} className={`text-apagado transition ${aberto ? 'rotate-180' : ''}`} />
    </button>

    {aberto && <div role="dialog" aria-label="Escolher período"
      className="absolute right-0 z-40 mt-2 flex overflow-hidden rounded-xl border border-linha bg-elevado shadow-flutua max-md:fixed max-md:inset-x-3 max-md:top-16 max-md:flex-col">
      <div className="fino flex shrink-0 gap-0.5 border-linha p-2 max-md:overflow-x-auto max-md:border-b md:w-44 md:flex-col md:border-r">
        {ATALHOS.map(a => <button key={a.id} type="button" onClick={() => aplicar(periodoDoAtalho(a.id))}
          className={`shrink-0 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors ${valor.atalho === a.id ? 'bg-acento/10 font-medium text-acento' : 'text-suave hover:bg-realce hover:text-tinta'}`}>{a.nome}</button>)}
      </div>
      <div className="p-4 md:p-5">
        <div className="flex gap-8">
          {meses.map((m, i) => <Mes key={m} mes={m} hoje={hoje} inicio={rascunho.inicio} fim={fimVisivel} onDia={clicarDia} onHover={setHover}
            anterior={i === 0 ? () => setMesBase(primeiroDoMes(somar(mesBase, -1))) : undefined}
            proximo={i === meses.length - 1 && meses[1] < primeiroDoMes(hoje) ? () => setMesBase(somar(ultimoDoMes(mesBase), 1)) : undefined}
            esconderNoCelular={i === 0} />)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-linha pt-4">
          <div className="flex-1 text-[13px]">
            {rascunho.inicio
              ? <span className="font-medium">{fmtCurto(rascunho.inicio, true)}{rascunho.fim && rascunho.fim !== rascunho.inicio ? ` até ${fmtCurto(rascunho.fim, true)}` : ''}</span>
              : <span className="text-apagado">Clique no primeiro dia</span>}
            {rascunho.inicio && !rascunho.fim && <span className="ml-2 text-apagado">agora clique no último dia</span>}
          </div>
          <button type="button" className="btn-g" onClick={() => setAberto(false)}>Cancelar</button>
          <button type="button" className="btn-p" disabled={!rascunho.inicio} onClick={() => aplicar()}>Aplicar período</button>
        </div>
      </div>
    </div>}
  </div>;
}

function Mes({ mes, hoje, inicio, fim, onDia, onHover, anterior, proximo, esconderNoCelular }: {
  mes: string; hoje: string; inicio: string | null; fim: string | null; onDia: (d: string) => void; onHover: (d: string | null) => void;
  anterior?: () => void; proximo?: () => void; esconderNoCelular?: boolean;
}) {
  const dias = useMemo(() => {
    const primeiro = new Date(mes + 'T12:00:00Z');
    const vazio = primeiro.getUTCDay();
    const total = Number(ultimoDoMes(mes).slice(8, 10));
    return [...Array(vazio).fill(null), ...Array.from({ length: total }, (_, i) => somar(mes, i))];
  }, [mes]);
  const t = new Date(mes + 'T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const titulo = t.charAt(0).toUpperCase() + t.slice(1);
  return <div className={`w-[17.5rem] ${esconderNoCelular ? 'max-md:hidden' : ''}`} onMouseLeave={() => onHover(null)}>
    <div className="mb-3 flex h-8 items-center">
      {anterior ? <button type="button" className="btn-icone" onClick={anterior} aria-label="Mês anterior"><ChevronLeft size={16} /></button> : <span className="w-8 max-md:hidden" />}
      <div className="flex-1 text-center text-[13px] font-semibold">{titulo}</div>
      {proximo ? <button type="button" className="btn-icone" onClick={proximo} aria-label="Próximo mês"><ChevronRight size={16} /></button> : <span className="w-8" />}
    </div>
    <div className="grid grid-cols-7 text-center text-[11px] font-medium text-apagado">{SEMANA.map((s, i) => <div key={i} className="pb-1.5">{s}</div>)}</div>
    <div className="grid grid-cols-7 gap-y-1">
      {dias.map((d, i) => {
        if (!d) return <div key={i} />;
        const futuro = d > hoje;
        const ponta = d === inicio || d === fim;
        const dentro = inicio && fim && d > inicio && d < fim;
        const faixaIni = inicio && fim && d === inicio && fim !== inicio;
        const faixaFim = inicio && fim && d === fim && fim !== inicio;
        return <div key={d} className={`relative h-9 ${dentro ? 'bg-acento/10' : ''} ${faixaIni ? 'bg-gradient-to-r from-transparent from-50% to-acento/10 to-50%' : ''} ${faixaFim ? 'bg-gradient-to-r from-acento/10 from-50% to-transparent to-50%' : ''}`}>
          <button type="button" disabled={futuro} onClick={() => onDia(d)} onMouseEnter={() => onHover(d)}
            className={`num relative mx-auto flex h-9 w-9 items-center justify-center rounded-md text-[13px] transition-colors
              ${ponta ? 'bg-acento font-semibold text-sobre-acento' : futuro ? 'cursor-not-allowed text-apagado/50' : 'hover:bg-realce'}
              ${d === hoje && !ponta ? 'font-semibold text-acento' : ''}`}>
            {Number(d.slice(8, 10))}
          </button>
        </div>;
      })}
    </div>
  </div>;
}
