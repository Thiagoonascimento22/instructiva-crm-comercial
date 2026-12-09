// Leitura da conversa pela IA: etapa que a conversa indica, interesse, objeções, resumo e próximo passo
import { useState } from 'react';
import { Sparkles, RefreshCw, Flame, Snowflake, ThermometerSun, ArrowRight, MessageSquareWarning } from 'lucide-react';
import { api } from '../api';
import { useToast, tempoRelativo } from '../util';

export const INTERESSE: Record<string, { nome: string; cor: string; icone: any }> = {
  quente: { nome: 'Quente', cor: 'text-[#e11d48] bg-[#e11d48]/10', icone: Flame },
  morno: { nome: 'Morno', cor: 'text-[#d97706] bg-[#d97706]/10', icone: ThermometerSun },
  frio: { nome: 'Frio', cor: 'text-[#2563eb] bg-[#2563eb]/10', icone: Snowflake },
};

export function ChipInteresse({ interesse, pequeno }: { interesse?: string | null; pequeno?: boolean }) {
  const i = interesse ? INTERESSE[interesse] : null;
  if (!i) return null;
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium ${pequeno ? 'h-[18px] px-1.5 text-[10.5px]' : 'h-6 px-2 text-xs'} ${i.cor}`} title={`Interesse ${i.nome.toLowerCase()} (leitura da IA)`}>
    <i.icone size={pequeno ? 10 : 12} />{i.nome}</span>;
}

export default function LeituraIA({ conversaId, analise, analisadaEm, podeAgir, atualizado }: {
  conversaId: string; analise: any; analisadaEm: string | null; podeAgir: boolean; atualizado: () => void;
}) {
  const toast = useToast();
  const [lendo, setLendo] = useState(false);
  async function ler() {
    setLendo(true);
    try {
      const r = await api(`/api/conversas/${conversaId}/analisar`, { corpo: {} });
      toast({ titulo: r.movido ? `Movido para “${r.movido}”` : 'Leitura atualizada', texto: r.analise?.motivo, tipo: 'ok' });
      atualizado();
    } catch (e: any) { toast({ titulo: 'Não deu para ler a conversa', texto: e.message, tipo: 'erro' }); }
    finally { setLendo(false); }
  }
  const botao = podeAgir && <button className="btn-g h-7 shrink-0 px-2 text-xs" onClick={ler} disabled={lendo}>
    <RefreshCw size={12} className={lendo ? 'animate-spin' : ''} />{lendo ? 'Lendo…' : analise ? 'Ler de novo' : 'Ler agora'}</button>;

  if (!analise) return <div className="flex items-center gap-3 rounded-lg border border-dashed border-linha-forte px-3 py-3 text-[13px] text-apagado">
    <Sparkles size={15} className="shrink-0 text-acento" /><span className="min-w-0 flex-1">A IA lê a conversa alguns minutos depois das mensagens e atualiza a coluna sozinha.</span>{botao}
  </div>;

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-1.5">
      <ChipInteresse interesse={analise.interesse} />
      {analise.sentimento === 'negativo' && <span className="inline-flex h-6 items-center rounded-full bg-perigo/10 px-2 text-xs font-medium text-perigo">Insatisfeito</span>}
      {analise.sentimento === 'positivo' && <span className="inline-flex h-6 items-center rounded-full bg-ok/10 px-2 text-xs font-medium text-ok">Receptivo</span>}
      <span className="flex-1" />{botao}
    </div>
    {analise.resumo && <p className="text-[13px] leading-relaxed text-tinta">{analise.resumo}</p>}
    <div className="rounded-lg border border-linha bg-elevado/60 px-3 py-2 text-[12.5px] leading-relaxed">
      <span className="text-apagado">Etapa pela conversa: </span><span className="font-medium">{analise.etapa}</span>
      {analise.motivo && <span className="text-suave"> · {analise.motivo}</span>}
    </div>
    {analise.objecoes?.length > 0 && <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-apagado uppercase"><MessageSquareWarning size={12} />Objeções</div>
      <ul className="space-y-1">{analise.objecoes.map((o: any, i: number) => <li key={i} className="text-[12.5px] leading-snug"><span className="font-medium">{o.categoria}</span><span className="text-suave"> · {o.texto}</span></li>)}</ul>
    </div>}
    {analise.proximo_passo && <div className="flex items-start gap-2 rounded-lg bg-acento/[0.07] px-3 py-2 text-[12.5px] leading-relaxed">
      <ArrowRight size={13} className="mt-0.5 shrink-0 text-acento" /><span><span className="font-medium">Próximo passo: </span>{analise.proximo_passo}</span>
    </div>}
    {analisadaEm && <div className="text-[11px] text-apagado">Lido pela IA {tempoRelativo(analisadaEm)}</div>}
  </div>;
}
