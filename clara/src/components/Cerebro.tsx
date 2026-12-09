// Cérebro da IA (v3.3.1): dentro do treinamento. Escolhe qual inteligência ESTA IA usa pra conversar
// (salva junto com o treinamento), qual faz as análises (vale pra todas), as chaves e o gasto do mês.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Brain, KeyRound, Search, Loader2, Check, Sparkles, Plus, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../util';
import { Esqueleto, Aviso } from '../ui';
import { Grupo } from '../pages/Agentes';

const reais = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const reaisFino = (v: number) => { v = Number(v) || 0; return v > 0 && v < 1 ? 'R$ ' + v.toFixed(3).replace('.', ',') : reais(v); };
const NIVEL: Record<string, string> = { barato: 'Barato', equilibrado: 'Equilibrado', top: 'Top', extra: 'Acrescentado' };
const FILTROS = [['todos', 'Todos'], ['openai', 'OpenAI'], ['gemini', 'Google'], ['claude', 'Anthropic'], ['openrouter', 'Outras']] as const;

export default function Cerebro({ modelo, mudarModelo, admin, nomeIa, totalIAs }: { modelo: string; mudarModelo: (id: string) => void; admin: boolean; nomeIa: string; totalIAs: number }) {
  const toast = useToast();
  const [c, setC] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState<string>('todos');
  const [testes, setTestes] = useState<Record<string, any>>({});
  const [chaves, setChaves] = useState<Record<string, string>>({});
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<any[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  useEffect(() => { api('/api/cerebro').then(setC).catch(e => setErro(e.message)); }, []);

  async function salvar(corpo: any, msg?: string) {
    try { setC(await api('/api/cerebro', { metodo: 'PUT', corpo })); if (msg) toast({ titulo: msg, tipo: 'ok' }); }
    catch (e: any) { toast({ titulo: 'Não deu para salvar', texto: e.message, tipo: 'erro' }); }
  }
  async function testar(id: string) {
    setTestes(t => ({ ...t, [id]: { carregando: true } }));
    try { const r = await api('/api/cerebro/testar', { corpo: { modelo: id } }); setTestes(t => ({ ...t, [id]: r })); }
    catch (e: any) { setTestes(t => ({ ...t, [id]: { ok: false, erro: e.message } })); }
  }
  async function buscar(e: FormEvent) {
    e.preventDefault(); setBuscando(true);
    try { setAchados(await api('/api/cerebro/catalogo?q=' + encodeURIComponent(busca))); }
    catch (er: any) { toast({ titulo: 'Não deu para buscar', texto: er.message, tipo: 'erro' }); }
    finally { setBuscando(false); }
  }
  const lista = useMemo(() => (c ? c.modelos.filter((m: any) => filtro === 'todos' || m.provedor === filtro) : []), [c, filtro]);

  if (erro) return <Aviso tom="perigo" titulo="Não deu para carregar o cérebro">{erro}</Aviso>;
  if (!c) return <div className="space-y-3"><Esqueleto className="h-24" /><Esqueleto className="h-64" /></div>;
  const provNome = (id: string) => (c.provedores.find((p: any) => p.id === id) || {}).nome || id;
  const atual = c.modelos.find((m: any) => m.id === modelo);
  const anal = c.modelos.find((m: any) => m.id === c.analises);

  return <>
    {/* Resumo: quem conversa (esta IA), quem analisa (todas) e o gasto */}
    <div className="mb-8 grid gap-3 @lg:grid-cols-3">
      <div className="relative overflow-hidden rounded-xl border border-acento/40 bg-acento/[0.05] px-4 py-3.5">
        <div className="text-[10.5px] font-semibold tracking-[0.08em] text-acento uppercase">{nomeIa} conversa com</div>
        <div className="mt-1 text-[17px] font-bold tracking-[-0.02em]">{atual ? atual.nome : modelo}</div>
        <div className="text-xs text-apagado">{atual ? `${provNome(atual.provedor)} · ≈ ${reais(atual.milConversasBRL)} por mil conversas` : 'Escolha um cérebro abaixo'}</div>
        {atual && !atual.temChave && <div className="mt-1 text-xs font-medium text-alerta">Falta a chave: ela não vai conseguir responder</div>}
      </div>
      <div className="rounded-xl border border-linha bg-painel px-4 py-3.5">
        <div className="text-[10.5px] font-semibold tracking-[0.08em] text-apagado uppercase">Análises (todas as IAs)</div>
        <select className="campo mt-1.5 h-9 py-0" disabled={!admin} value={c.analises} onChange={e => salvar({ analises: e.target.value }, 'Cérebro das análises trocado')}>
          {c.modelos.filter((m: any) => m.temChave || m.id === c.analises).map((m: any) => <option key={m.id} value={m.id}>{m.nome} · ≈ {reaisFino(m.relatorioBRL)} por análise</option>)}
        </select>
        <div className="mt-1.5 text-[11.5px] leading-snug text-apagado">Lê as conversas e move os cards do funil, faz a Análise IA dos vendedores e a análise completa das métricas.{anal && !anal.temChave ? ' Falta a chave deste.' : ''}</div>
      </div>
      <div className="rounded-xl border border-linha bg-painel px-4 py-3.5">
        <div className="text-[10.5px] font-semibold tracking-[0.08em] text-apagado uppercase">Gasto com IA neste mês</div>
        <div className="mt-1 text-[17px] font-bold tracking-[-0.02em]">{reais(c.gastoMes.reais)}</div>
        <div className="mt-1 space-y-0.5 text-xs text-apagado">
          {c.gastoMes.porModelo.slice(0, 3).map((x: any) => <div key={x.id} className="flex justify-between gap-2"><span className="truncate">{x.nome}</span><span className="num font-medium text-tinta">{reais(x.reais)}</span></div>)}
          {!c.gastoMes.porModelo.length && <div>Nada ainda.</div>}
        </div>
      </div>
    </div>

    <Grupo titulo="Cérebro desta IA" icone={Brain} texto={<>Qual inteligência {nomeIa} usa para conversar com os clientes. Vale depois de salvar o treinamento.{totalIAs > 1 ? ' Cada IA pode ter o seu.' : ''} O simulador ao lado já testa com o escolhido.</>}>
      <div className="flex flex-wrap gap-1 rounded-lg border border-linha bg-elevado p-1">
        {FILTROS.map(([k, nome]) => <button key={k} type="button" onClick={() => setFiltro(k)}
          className={`h-7 rounded-md px-3 text-xs font-medium ${filtro === k ? 'bg-painel text-tinta shadow-sm' : 'text-suave hover:text-tinta'}`}>{nome}</button>)}
      </div>
      <div role="radiogroup" aria-label="Cérebro desta IA" className="grid gap-2.5 @xl:grid-cols-2">
        {lista.map((m: any) => {
          const escolhido = modelo === m.id, t = testes[m.id];
          return <div key={m.id} className={`flex flex-col gap-1.5 rounded-xl border px-3.5 py-3 transition-colors ${escolhido ? 'border-acento bg-acento/[0.05] ring-2 ring-acento/15' : 'border-linha bg-painel hover:border-acento/40'} ${m.temChave ? '' : 'opacity-75'}`}>
            <label className={`flex items-start gap-2.5 ${admin && m.temChave ? 'cursor-pointer' : ''}`}>
              <input type="radio" name="cerebro-ia" className="mt-0.5 h-4 w-4 shrink-0" disabled={!admin || !m.temChave} checked={escolhido} onChange={() => mudarModelo(m.id)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2"><span className="text-[13.5px] font-semibold">{m.nome}</span>
                  <span className={`shrink-0 rounded-full px-2 py-px text-[10.5px] font-semibold ${m.nivel === 'top' ? 'text-white' : m.nivel === 'barato' ? 'bg-acento/10 text-acento' : 'border border-linha text-apagado'}`} style={m.nivel === 'top' ? { background: 'var(--grad-marca)' } : undefined}>{NIVEL[m.nivel] || m.nivel}</span></span>
                <span className="block text-xs leading-snug text-apagado">{provNome(m.provedor)} · {m.resumo}</span>
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-6 text-xs text-apagado">
              <span><b className="num font-semibold text-tinta">{reais(m.milConversasBRL)}</b> / mil conversas</span>
              <span><b className="num font-semibold text-tinta">{reaisFino(m.relatorioBRL)}</b> / análise</span>
            </div>
            {!m.temChave && <div className="pl-6 text-xs font-medium text-alerta">Falta a chave de {provNome(m.provedor)} (abaixo)</div>}
            {t && <div className={`ml-6 rounded-md px-2 py-1 text-xs leading-snug ${t.carregando ? 'bg-elevado text-apagado' : t.ok ? 'bg-acento/10 text-acento' : 'bg-perigo/10 text-perigo'}`}>
              {t.carregando ? 'Testando…' : t.ok ? `Respondeu em ${(t.ms / 1000).toFixed(1).replace('.', ',')} s: “${t.resposta}”` : t.erro || 'Não respondeu'}</div>}
            <div className="flex items-center gap-2 pl-6">
              {admin && m.temChave && <button type="button" className="btn-g h-7 px-2.5 text-xs" disabled={t?.carregando} onClick={() => testar(m.id)}>{t?.carregando ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}Testar</button>}
              {admin && m.nivel === 'extra' && !escolhido && <button type="button" className="btn-g h-7 px-2.5 text-xs" onClick={() => salvar({ removerExtra: m.id }, 'Tirado da lista')}><X size={12} />Tirar</button>}
              {escolhido && <span className="flex items-center gap-1 text-xs font-medium text-acento"><Check size={13} />Escolhido</span>}
            </div>
          </div>;
        })}
      </div>
      {!lista.some((m: any) => m.id === modelo) && filtro === 'todos' && modelo && <p className="text-xs text-alerta">O cérebro atual ({modelo}) saiu da lista. Escolha um acima e salve.</p>}
    </Grupo>

    <Grupo titulo="Chaves das IAs" icone={KeyRound} texto="Cada empresa cobra direto na sua conta. A chave fica só no servidor desta unidade e nunca aparece inteira.">
      <div className="space-y-2.5">
        {c.provedores.map((p: any) => <div key={p.id} className="rounded-xl border border-linha bg-painel px-3.5 py-3">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{p.nome}</span>
              <span className="block text-xs text-apagado">{p.servidor ? 'Conectada pelo servidor' : p.colada ? 'Colada aqui ' + p.colada : 'Sem chave'} · pegue em {p.site}</span></span>
            <span className={`shrink-0 rounded-full px-2 py-px text-[10.5px] font-semibold ${p.pronta ? 'bg-acento/10 text-acento' : 'bg-alerta/10 text-alerta'}`}>{p.pronta ? 'pronta' : 'falta'}</span>
          </div>
          {admin && <div className="mt-2 flex gap-2">
            <input className="campo h-9" type="password" autoComplete="off" placeholder={p.servidor ? 'Já tem no servidor (pode deixar)' : 'Cole a chave aqui'} value={chaves[p.id] || ''} onChange={e => setChaves(k => ({ ...k, [p.id]: e.target.value }))} />
            <button type="button" className="btn-s h-9 shrink-0" disabled={!(chaves[p.id] || '').trim()} onClick={async () => { await salvar({ chaves: { [p.id]: chaves[p.id] } }, 'Chave salva'); setChaves(k => ({ ...k, [p.id]: '' })); }}>Salvar</button>
          </div>}
        </div>)}
      </div>
      <p className="text-xs leading-relaxed text-apagado">Com a chave do OpenRouter você usa DeepSeek, Grok, Qwen, Mistral, Llama e centenas de outras com uma conta só.</p>
    </Grupo>

    {admin && <Grupo titulo="Buscar mais IAs" icone={Search} texto="Catálogo ao vivo do OpenRouter. Só aparecem IAs que sabem usar as ferramentas do CRM (passar pro vendedor, mover card…).">
      <form className="flex gap-2" onSubmit={buscar}>
        <input className="campo h-9" placeholder="Ex.: deepseek, grok, llama, qwen, mistral…" value={busca} onChange={e => setBusca(e.target.value)} />
        <button type="submit" className="btn-s h-9 shrink-0" disabled={buscando}>{buscando ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}Buscar</button>
      </form>
      {achados && <div className="fino max-h-80 space-y-1.5 overflow-y-auto">
        {!achados.length ? <p className="text-xs text-apagado">Nada encontrado.</p> : achados.map((a: any) => {
          const ja = c.modelos.some((m: any) => m.id === a.id);
          return <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg border border-linha bg-painel px-3 py-2">
            <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{a.nome}</span><span className="block text-xs text-apagado">{a.fornecedor} · US$ {a.entrada} / US$ {a.saida} por milhão de tokens</span></span>
            <button type="button" className="btn-s h-8 shrink-0 px-2.5 text-xs" disabled={ja} onClick={() => salvar({ addExtra: a }, a.nome + ' entrou na lista')}>{ja ? 'Na lista' : <><Plus size={12} />Adicionar</>}</button>
          </div>;
        })}
      </div>}
    </Grupo>}
  </>;
}
