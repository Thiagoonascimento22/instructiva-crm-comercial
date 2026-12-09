// Ficha do lead: em que passo da cadência de follow-up ele está, quando sai o próximo e pausar só para ele
import { useCallback, useEffect, useState } from 'react';
import { Repeat, Pause, Play, Bot, FileText, PhoneCall } from 'lucide-react';
import { api } from '../api';
import { useToast, LinkCrm } from '../util';
import { useEvento } from '../tempoReal';

const TIPO: Record<string, { nome: string; icone: any }> = { ia: { nome: 'mensagem da IA', icone: Bot }, template: { nome: 'template', icone: FileText }, tarefa: { nome: 'tarefa de ligar', icone: PhoneCall } };

function quando(iso: string) {
  const d = new Date(iso), hoje = new Date();
  const amanha = new Date(hoje); amanha.setDate(hoje.getDate() + 1);
  const h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d <= hoje) return 'em instantes';
  if (d.toDateString() === hoje.toDateString()) return `hoje às ${h}`;
  if (d.toDateString() === amanha.toDateString()) return `amanhã às ${h}`;
  return `${d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })} às ${h}`;
}

export default function FollowupLead({ conversaId, podeAgir }: { conversaId: string; podeAgir: boolean }) {
  const toast = useToast();
  const [e, setE] = useState<any>(null);
  const carregar = useCallback(() => api(`/api/cadencias/conversa/${conversaId}`).then(setE).catch(() => setE(null)), [conversaId]);
  useEffect(() => { carregar(); }, [carregar]);
  useEvento('conversa:atualizada', useCallback((d: any) => { if (!d?.conversaId || d.conversaId === conversaId) carregar(); }, [conversaId, carregar]));
  if (!e) return null;

  async function pausar(pausado: boolean) {
    try { await api(`/api/cadencias/conversa/${conversaId}/pausar`, { corpo: { pausado } }); toast({ titulo: pausado ? 'Follow-up pausado para este lead' : 'Follow-up retomado', tipo: 'ok' }); carregar(); }
    catch (x: any) { toast({ titulo: 'Não deu para alterar', texto: x.message, tipo: 'erro' }); }
  }
  const texto: Record<string, React.ReactNode> = {
    sem_cadencia: <>A coluna “{e.etapa}” não tem cadência de follow-up. <LinkCrm destino="follow-up" className="text-acento hover:underline">Criar</LinkCrm></>,
    desligada: <>A cadência da coluna “{e.etapa}” está desligada. <LinkCrm destino="follow-up" className="text-acento hover:underline">Ligar</LinkCrm></>,
    fechado: 'Lead fechado: sem follow-up.',
    pausado: 'Follow-up pausado só para este lead.',
    lead_respondeu: 'O lead foi o último a falar: o follow-up começa se ele parar de responder.',
    concluida: e.perder_em ? `A cadência terminou sem resposta. Vai para Perdido ${quando(e.perder_em)}.` : 'A cadência terminou sem resposta.',
    aguardando: null,
  };
  const P = e.proximo ? TIPO[e.proximo.tipo] : null;
  return <div className="space-y-3">
    {e.total > 0 && <div className="flex items-center gap-1.5" aria-label={`${e.passo} de ${e.total} passos feitos`}>
      {Array.from({ length: e.total }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < e.passo ? 'bg-acento' : 'bg-realce'}`} />)}
      <span className="num ml-1 text-[11px] text-apagado">{e.passo}/{e.total}</span>
    </div>}
    {e.situacao === 'aguardando' && e.proximo && P
      ? <div className="flex items-start gap-2.5 rounded-lg border border-acento/20 bg-acento/[0.06] px-3 py-2.5 text-[12.5px] leading-relaxed">
          <P.icone size={14} className="mt-0.5 shrink-0 text-acento" />
          <span>Passo {e.proximo.numero}: <b className="font-medium">{P.nome}</b> {quando(e.proximo.em)}, se o lead não responder antes.</span>
        </div>
      : <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-suave"><Repeat size={13} className="mt-0.5 shrink-0 text-apagado" /><span>{texto[e.situacao]}</span></p>}
    {podeAgir && e.total > 0 && ['aguardando', 'pausado', 'lead_respondeu'].includes(e.situacao) && <button className="btn-g h-7 px-2 text-xs" onClick={() => pausar(e.situacao !== 'pausado')}>
      {e.situacao === 'pausado' ? <><Play size={12} />Retomar follow-up</> : <><Pause size={12} />Pausar para este lead</>}</button>}
  </div>;
}
