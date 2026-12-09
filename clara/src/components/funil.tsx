// Regras visuais do funil herdadas do CRM comercial: idade do lead, "parado há", tarefas e motivos de perda
import { AlarmClock, CalendarCheck2, CalendarClock, CheckCircle2 } from 'lucide-react';
import type { Tom } from '../ui';

export const MOTIVOS_PERDA = [
  'Achou caro / sem dinheiro agora',
  'Sem tempo agora',
  'Escolheu outro curso ou escola',
  'Parou de responder',
  'Sem interesse no curso',
  'Já fez o curso',
] as const;

const H = 3600_000;

/** Há quanto tempo o lead entrou: novo (< 1h), recente, morno (24–72h), frio (> 72h) */
export function idadeLead(criadoEm?: string | null): { texto: string; tom: Tom; titulo: string } | null {
  if (!criadoEm) return null;
  const ms = Date.now() - new Date(criadoEm).getTime();
  const texto = ms < H ? `${Math.max(1, Math.floor(ms / 60000))} min` : ms < 24 * H ? `${Math.floor(ms / H)}h` : `${Math.floor(ms / (24 * H))}d`;
  const titulo = `Entrou em ${new Date(criadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
  if (ms < H) return { texto, tom: 'acento', titulo: `${titulo} · lead novo` };
  if (ms < 24 * H) return { texto, tom: 'neutro', titulo };
  if (ms < 72 * H) return { texto, tom: 'alerta', titulo: `${titulo} · esfriando` };
  return { texto, tom: 'info', titulo: `${titulo} · lead frio` };
}

/** Dias sem nenhuma mudança (mensagem, edição ou troca de coluna). Só conta a partir de 3 dias */
export function diasParado(atualizadoEm?: string | null) {
  if (!atualizadoEm) return 0;
  const d = Math.floor((Date.now() - new Date(atualizadoEm).getTime()) / (24 * H));
  return d >= 3 ? d : 0;
}

const diaLocal = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export type SituacaoTarefa = 'atrasada' | 'hoje' | 'futura' | 'feita';
export function situacaoTarefa(em?: string | null, feita?: boolean): SituacaoTarefa | null {
  if (!em) return null;
  if (feita) return 'feita';
  const d = new Date(em), agora = new Date();
  if (d.getTime() < agora.getTime() && diaLocal(d) < diaLocal(agora)) return 'atrasada';
  if (diaLocal(d) === diaLocal(agora)) return d.getTime() < agora.getTime() ? 'atrasada' : 'hoje';
  return 'futura';
}

export const TAREFA: Record<SituacaoTarefa, { nome: string; tom: Tom; cor: string; icone: typeof AlarmClock }> = {
  atrasada: { nome: 'Atrasada', tom: 'perigo', cor: 'text-perigo', icone: AlarmClock },
  hoje: { nome: 'Hoje', tom: 'alerta', cor: 'text-alerta', icone: CalendarClock },
  futura: { nome: 'Agendada', tom: 'neutro', cor: 'text-suave', icone: CalendarClock },
  feita: { nome: 'Feita', tom: 'ok', cor: 'text-ok', icone: CheckCircle2 },
};

/** "Atrasada · 22/11 07:57", "Hoje 23:30", "Agendada · amanhã 09:00" */
export function rotuloTarefa(sit: SituacaoTarefa, em: string) {
  const q = quandoTarefa(em);
  return sit === 'hoje' ? q.charAt(0).toUpperCase() + q.slice(1) : `${TAREFA[sit].nome} · ${q}`;
}

export function quandoTarefa(em: string) {
  const d = new Date(em), hoje = new Date();
  const amanha = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (diaLocal(d) === diaLocal(hoje)) return `hoje ${hora}`;
  if (diaLocal(d) === diaLocal(amanha)) return `amanhã ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hora}`;
}

/** Atalhos de agendamento: hoje 18h, amanhã 9h, em 2 dias, próxima segunda */
export function atalhosTarefa(): { nome: string; quando: Date }[] {
  const n = new Date();
  const em = (dias: number, h: number) => new Date(n.getFullYear(), n.getMonth(), n.getDate() + dias, h, 0, 0);
  const segunda = (8 - n.getDay()) % 7 || 7;
  const lista = [
    { nome: 'Em 1 hora', quando: new Date(Math.ceil((n.getTime() + H) / (15 * 60000)) * 15 * 60000) },
    { nome: 'Amanhã 9h', quando: em(1, 9) },
    { nome: 'Em 2 dias', quando: em(2, 9) },
    { nome: 'Segunda 9h', quando: em(segunda, 9) },
  ];
  if (n.getHours() < 17) lista.splice(1, 0, { nome: 'Hoje 18h', quando: em(0, 18) });
  return lista;
}

/** Valor para <input type="datetime-local"> no horário do navegador */
export const paraInputData = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export const IconeAgenda = CalendarCheck2;

/** Planilha (CSV com ;) no padrão brasileiro, aberta direto no Excel */
export function baixarCsv(nome: string, cabecalho: string[], linhas: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '﻿' + [cabecalho, ...linhas].map(l => l.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Lê CSV (vírgula, ponto e vírgula ou tab) com aspas */
export function lerCsv(texto: string): string[][] {
  const primeira = texto.split(/\r?\n/)[0] || '';
  const sep = [';', '\t', ','].sort((a, b) => primeira.split(b).length - primeira.split(a).length)[0];
  const linhas: string[][] = [];
  let campo = '', linha: string[] = [], aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some(x => x.trim())) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some(x => x.trim())) linhas.push(linha);
  return linhas.map(l => l.map(x => x.replace(/^﻿/, '').trim()));
}
