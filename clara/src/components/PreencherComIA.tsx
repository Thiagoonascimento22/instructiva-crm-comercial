// "Preencher com IA": cola tudo o que tem sobre a escola e a IA organiza nos campos do treinamento.
// Nada é salvo sozinho: a pessoa marca o que quer aplicar e depois salva o treinamento.
import { useState } from 'react';
import { Wand2, Loader2, ArrowLeft, Check, GraduationCap, HelpCircle, MessagesSquare } from 'lucide-react';
import { api } from '../api';
import { Modal, useToast, moeda } from '../util';

export const CAMPOS_ESCOLA: { k: string; nome: string; ex: string; linhas?: number }[] = [
  { k: 'sobre', nome: 'Quem somos', ex: 'Ex.: Escola de cursos técnicos de eletrônica desde 2012, com mais de 20 mil alunos formados. Sede em Toledo/PR.', linhas: 4 },
  { k: 'diferenciais', nome: 'Diferenciais', ex: 'Ex.: aulas práticas com placas reais, suporte com professor no WhatsApp, acesso vitalício.', linhas: 3 },
  { k: 'unidades', nome: 'Endereço e unidades', ex: 'Ex.: Rua X, 123, Centro, Toledo/PR. Unidade Jesuítas: Av. Y, 456.', linhas: 3 },
  { k: 'horario', nome: 'Horário de atendimento', ex: 'Ex.: segunda a sexta, 8h às 18h; sábado, 8h às 12h.', linhas: 2 },
  { k: 'modalidade', nome: 'Como são as aulas', ex: 'Ex.: online e gravadas, no ritmo do aluno; 120 horas; acesso por 2 anos na plataforma; aulas práticas presenciais opcionais.', linhas: 4 },
  { k: 'certificado', nome: 'Certificado', ex: 'Ex.: certificado de conclusão com carga horária, válido em todo o Brasil, emitido em até 7 dias.', linhas: 2 },
  { k: 'suporte', nome: 'Suporte ao aluno', ex: 'Ex.: tira-dúvidas com professor pelo WhatsApp em dias úteis; grupo de alunos.', linhas: 2 },
  { k: 'pagamento', nome: 'Formas de pagamento', ex: 'Ex.: Pix, cartão em até 12x, boleto à vista. O acesso libera assim que o pagamento é aprovado.', linhas: 3 },
  { k: 'descontos', nome: 'Descontos e negociação', ex: 'Ex.: 10% no Pix à vista. Não dar outro desconto; se pedirem, passar para um consultor.', linhas: 3 },
  { k: 'matricula', nome: 'Como funciona a matrícula', ex: 'Ex.: paga pelo link, recebe o acesso no e-mail em até 10 minutos, começa no mesmo dia.', linhas: 3 },
  { k: 'garantia', nome: 'Garantia, cancelamento e reembolso', ex: 'Ex.: garantia de 7 dias pelo link de compra; depois disso, falar com o financeiro.', linhas: 3 },
  { k: 'links', nome: 'Links oficiais', ex: 'Site: https://...\nInstagram: https://instagram.com/...\nLocalização: https://maps.google.com/...', linhas: 3 },
];

/** Onde cada campo aparece no treinamento (para a revisão) */
const ROTULOS: Record<string, [string, string]> = {
  'config.persona.empresa': ['Empresa', 'Identidade'], 'config.persona.objetivo': ['Objetivo da conversa', 'Identidade'],
  'config.tom': ['Tom de voz', 'Jeito de falar'], 'config.como_escreve': ['Como escreve', 'Jeito de falar'],
  ...Object.fromEntries(CAMPOS_ESCOLA.map(c => [`config.escola.${c.k}`, [c.nome, 'Sobre a escola']])),
  'config.playbook.abertura': ['Abertura', 'Roteiro de vendas'], 'config.playbook.qualificacao': ['Qualificação', 'Roteiro de vendas'],
  'config.playbook.apresentacao': ['Apresentação', 'Roteiro de vendas'], 'config.playbook.preco': ['Preço', 'Roteiro de vendas'],
  'config.playbook.objecoes': ['Objeções', 'Roteiro de vendas'], 'config.playbook.fechamento': ['Fechamento', 'Roteiro de vendas'],
  'config.playbook.recuperacao': ['Recuperação', 'Roteiro de vendas'],
  'config.sempre': ['Sempre', 'Regras e limites'], 'config.nunca': ['Nunca', 'Regras e limites'], 'config.escalacao.quando': ['Quando passar para um humano', 'Regras e limites'],
};

type Sugestao = { campos: { caminho: string; valor: string }[]; faq: { pergunta: string; resposta: string }[]; exemplos: { contato: string; resposta: string }[]; cursos: any[] };
const preenchido = (x: any) => String(x ?? '').trim().length > 0;

export default function PreencherComIA({ aberto, fechar, agenteId, valor, mudar, aoCriarCursos }: {
  aberto: boolean; fechar: () => void; agenteId: string;
  valor: (caminho: string) => any; mudar: (caminho: string, v: any) => void; aoCriarCursos: () => void;
}) {
  const toast = useToast();
  const [texto, setTexto] = useState('');
  const [lendo, setLendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [erro, setErro] = useState('');
  const [sug, setSug] = useState<Sugestao | null>(null);
  const [cursosExistentes, setCursosExistentes] = useState<string[]>([]);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  function sair() { if (!lendo && !aplicando) { setSug(null); setErro(''); fechar(); } }

  async function organizar() {
    setLendo(true); setErro('');
    try {
      const [s, produtos] = await Promise.all([api(`/api/agentes/${agenteId}/preencher`, { corpo: { texto } }), api('/api/produtos').catch(() => [])]);
      const nomes = (produtos as any[]).map(p => String(p.nome).trim().toLowerCase());
      setCursosExistentes(nomes);
      const m = new Set<string>();
      s.campos.forEach((c: any) => { if (!preenchido(valor(c.caminho))) m.add(c.caminho); });
      if (s.faq.length) m.add('faq');
      if (s.exemplos.length) m.add('exemplos');
      s.cursos.forEach((c: any, i: number) => { if (!nomes.includes(String(c.nome).trim().toLowerCase())) m.add(`curso:${i}`); });
      setSug(s); setMarcados(m);
    } catch (e: any) { setErro(e.message); }
    finally { setLendo(false); }
  }

  const alternar = (k: string) => setMarcados(m => { const n = new Set(m); n.has(k) ? n.delete(k) : n.add(k); return n; });

  async function aplicar() {
    if (!sug) return;
    setAplicando(true);
    let n = 0;
    sug.campos.forEach(c => { if (marcados.has(c.caminho)) { mudar(c.caminho, c.valor); n++; } });
    if (marcados.has('faq')) {
      const atuais: any[] = valor('config.faq') || [];
      const ja = new Set(atuais.map(f => String(f.pergunta).trim().toLowerCase()));
      mudar('config.faq', [...atuais, ...sug.faq.filter(f => !ja.has(f.pergunta.trim().toLowerCase()))]); n++;
    }
    if (marcados.has('exemplos')) { mudar('config.exemplos', [...(valor('config.exemplos') || []), ...sug.exemplos]); n++; }
    let criados = 0; const falhas: string[] = [];
    for (const [i, c] of sug.cursos.entries()) {
      if (!marcados.has(`curso:${i}`)) continue;
      try { await api('/api/produtos', { corpo: c }); criados++; } catch (e: any) { falhas.push(`${c.nome}: ${e.message}`); }
    }
    if (criados) aoCriarCursos();
    setAplicando(false);
    toast({ titulo: `${n} ${n === 1 ? 'parte preenchida' : 'partes preenchidas'}${criados ? ` e ${criados} ${criados === 1 ? 'curso criado' : 'cursos criados'}` : ''}`,
      texto: falhas.length ? `Não criei: ${falhas.join(' · ')}` : n ? 'Revise e clique em Salvar treinamento.' : undefined, tipo: falhas.length ? 'info' : 'ok' });
    setSug(null); setTexto(''); fechar();
  }

  const grupos = sug ? Object.entries(sug.campos.reduce((g: Record<string, typeof sug.campos>, c) => { const et = ROTULOS[c.caminho]?.[1] || 'Outros'; (g[et] ||= []).push(c); return g; }, {})) : [];
  const total = marcados.size;

  return <Modal aberto={aberto} fechar={sair} titulo="Preencher o treinamento com IA" largo>
    {!sug ? <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-acento/25 bg-acento/[0.06] px-4 py-3 text-[13px] leading-relaxed text-suave">
        <Wand2 size={16} className="mt-0.5 shrink-0 text-acento" />
        <div>Cole aqui <span className="font-medium text-tinta">tudo o que você tem</span>: texto do site, script de vendas, tabela de preços, respostas que o time manda no WhatsApp, regras. A IA organiza em cada parte do treinamento. Você revisa antes de aplicar e nada é salvo sozinho.</div>
      </div>
      <label className="block"><span className="rotulo">Material da escola</span>
        <textarea className="campo fino resize-y font-[inherit] leading-relaxed" rows={14} value={texto} onChange={e => setTexto(e.target.value)} disabled={lendo}
          placeholder={'Ex.:\nA Escola Instructiva ensina eletrônica desde 2012…\nCurso de Inversores Solares: R$ 1.997 ou 12x de R$ 197. Link: https://…\nAulas gravadas, acesso por 2 anos, certificado de 120h.\nPagamento: Pix, cartão até 12x…\nTem certificado? Sim, válido em todo o Brasil.'} /></label>
      <div className="flex items-center justify-between text-xs text-apagado"><span className="num">{texto.length.toLocaleString('pt-BR')} / 60.000 caracteres</span></div>
      {erro && <div role="alert" className="rounded-lg border border-perigo/25 bg-perigo/[0.07] px-4 py-3 text-[13px]"><div className="font-semibold text-perigo">A IA não conseguiu organizar</div><div className="text-suave">{erro}</div></div>}
      <div className="flex justify-end gap-2 border-t border-linha pt-4">
        <button className="btn-g" onClick={sair} disabled={lendo}>Cancelar</button>
        <button className="btn-p" onClick={organizar} disabled={lendo || texto.trim().length < 40}>
          {lendo ? <><Loader2 size={14} className="animate-spin" />Lendo e organizando…</> : <><Wand2 size={14} />Organizar com IA</>}</button>
      </div>
    </div>
    : <div className="space-y-5">
      {grupos.length + sug.faq.length + sug.exemplos.length + sug.cursos.length === 0
        ? <div className="rounded-lg border border-dashed border-linha-forte px-4 py-8 text-center text-[13px] text-apagado">A IA não achou nada para preencher nesse texto. Volte e cole um material com mais informação.</div>
        : <p className="text-[13px] text-suave">Marque o que quer usar. O que já está preenchido vem desmarcado para não apagar o que você escreveu.</p>}
      {grupos.map(([etapa, campos]) => <section key={etapa}>
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-apagado uppercase">{etapa}</h3>
        <div className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">
          {campos.map(c => <Item key={c.caminho} marcado={marcados.has(c.caminho)} alternar={() => alternar(c.caminho)}
            titulo={ROTULOS[c.caminho]?.[0] || c.caminho} aviso={preenchido(valor(c.caminho)) ? 'substitui o que está lá' : undefined} texto={c.valor} />)}
        </div>
      </section>)}
      {(sug.faq.length > 0 || sug.exemplos.length > 0) && <section>
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-apagado uppercase">Listas</h3>
        <div className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">
          {sug.faq.length > 0 && <Item marcado={marcados.has('faq')} alternar={() => alternar('faq')} icone={<HelpCircle size={13} />}
            titulo={`${sug.faq.length} ${sug.faq.length === 1 ? 'pergunta frequente' : 'perguntas frequentes'}`} aviso="soma às que já existem"
            texto={sug.faq.slice(0, 4).map(f => `• ${f.pergunta}`).join('\n') + (sug.faq.length > 4 ? `\n… e mais ${sug.faq.length - 4}` : '')} />}
          {sug.exemplos.length > 0 && <Item marcado={marcados.has('exemplos')} alternar={() => alternar('exemplos')} icone={<MessagesSquare size={13} />}
            titulo={`${sug.exemplos.length} ${sug.exemplos.length === 1 ? 'exemplo de conversa' : 'exemplos de conversa'}`} aviso="soma aos que já existem"
            texto={sug.exemplos.slice(0, 3).map(f => `• ${f.contato}`).join('\n')} />}
        </div>
      </section>}
      {sug.cursos.length > 0 && <section>
        <h3 className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-apagado uppercase">Cursos e preços</h3>
        <div className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">
          {sug.cursos.map((c, i) => { const existe = cursosExistentes.includes(String(c.nome).trim().toLowerCase());
            return <Item key={i} marcado={marcados.has(`curso:${i}`)} alternar={() => alternar(`curso:${i}`)} icone={<GraduationCap size={13} />}
              titulo={c.nome} aviso={existe ? 'já existe um curso com esse nome' : 'cria o curso'}
              texto={[c.preco != null && `Preço: ${moeda(c.preco)}`, c.preco_promocional != null && `Condição: ${moeda(c.preco_promocional)}`, c.parcelamento, c.link_checkout].filter(Boolean).join(' · ') || c.descricao} />; })}
        </div>
      </section>}
      <div className="sticky -bottom-5 -mx-5 flex items-center gap-2 border-t border-linha bg-painel px-5 py-4">
        <button className="btn-g" onClick={() => setSug(null)} disabled={aplicando}><ArrowLeft size={14} />Voltar ao texto</button>
        <span className="flex-1" />
        <button className="btn-p" onClick={aplicar} disabled={aplicando || total === 0}>
          {aplicando ? <><Loader2 size={14} className="animate-spin" />Aplicando…</> : <><Check size={14} />Aplicar {total} {total === 1 ? 'item' : 'itens'}</>}</button>
      </div>
    </div>}
  </Modal>;
}

function Item({ marcado, alternar, titulo, texto, aviso, icone }: { marcado: boolean; alternar: () => void; titulo: string; texto: string; aviso?: string; icone?: React.ReactNode }) {
  return <label className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors hover:bg-realce/50 ${marcado ? 'bg-acento/[0.04]' : ''}`}>
    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={marcado} onChange={alternar} />
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] font-medium">{icone && <span className="text-apagado">{icone}</span>}{titulo}
        {aviso && <span className={`text-[11px] font-normal ${aviso.startsWith('substitui') || aviso.startsWith('já existe') ? 'text-alerta' : 'text-apagado'}`}>· {aviso}</span>}</span>
      <span className="mt-1 line-clamp-4 block text-xs leading-relaxed whitespace-pre-wrap text-suave">{texto}</span>
    </span>
  </label>;
}
