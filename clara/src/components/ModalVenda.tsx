// Registrar venda: usado na tela de Vendas e direto do funil (lead → Matriculado)
import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { api } from '../api';
import { Modal, moeda, useToast } from '../util';
import { Campo } from '../ui';
import { hojeBR } from './Periodo';
import type { Ctx } from '../App';

export const PAGAMENTO: Record<string, string> = { pix: 'Pix', cartao: 'Cartão', boleto: 'Boleto', dinheiro: 'Dinheiro', transferencia: 'Transferência', outro: 'Outro' };

/** Lê "1.297,00", "1297.5" ou "R$ 1297" */
export function lerNumero(s: string): number | null {
  const t = String(s ?? '').replace(/[^\d,.-]/g, '');
  if (!t) return null;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : null;
}
export const paraTexto = (v: number | null | undefined) => v == null ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

export type InicialVenda = { cliente_nome?: string; cliente_tel?: string; cliente_email?: string; produto?: string; valor?: number | null; forma_pagamento?: string | null; vendedor_id?: string | null; conversa_id?: string };

export default function ModalVenda({ ctx, fechar, salvo, inicial }: { ctx: Ctx; fechar: () => void; salvo: (v: any) => void; inicial?: InicialVenda }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({
    cliente_nome: inicial?.cliente_nome || '', cliente_tel: inicial?.cliente_tel || '', cliente_email: inicial?.cliente_email || '', produto: inicial?.produto || '',
    valor: paraTexto(inicial?.valor), valor_recebido: '', valor_entrada: '', forma_pagamento: inicial?.forma_pagamento && PAGAMENTO[inicial.forma_pagamento] ? inicial.forma_pagamento : 'pix',
    parcelas: '1', vendedor_id: inicial?.vendedor_id || ctx.usuario.id, data: hojeBR(), observacao: '',
  }));
  const [produtos, setProdutos] = useState<any[]>([]);
  const [equipe, setEquipe] = useState<any[]>([]);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { api('/api/produtos').then(setProdutos).catch(() => {}); api('/api/equipe').then(setEquipe).catch(() => {}); }, []);

  const escolherProduto = (nome: string) => {
    const p = produtos.find(x => x.nome === nome);
    setF(x => ({ ...x, produto: nome, valor: x.valor || (p?.preco ? paraTexto(Number(p.preco)) : '') }));
  };
  const boleto = f.forma_pagamento === 'boleto';

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    const valor = lerNumero(f.valor);
    if (!valor || valor <= 0) return toast({ titulo: 'Valor inválido', texto: 'Digite o valor da venda, ex.: 1.297,00', tipo: 'erro' });
    setSalvando(true);
    try {
      const recebido = f.valor_recebido.trim() ? lerNumero(f.valor_recebido) : null;
      const v = await api('/api/resultados/vendas', { corpo: {
        valor, produto: f.produto, cliente_nome: f.cliente_nome, cliente_tel: f.cliente_tel || undefined, cliente_email: f.cliente_email || undefined,
        forma_pagamento: f.forma_pagamento, parcelas: boleto ? Number(f.parcelas) || 1 : undefined,
        valor_entrada: boleto && f.valor_entrada.trim() ? lerNumero(f.valor_entrada) : null, valor_recebido: recebido, vendedor_id: f.vendedor_id || null,
        data: f.data, observacao: f.observacao || undefined, conversa_id: inicial?.conversa_id,
      } });
      toast({ titulo: 'Venda registrada', texto: `${f.cliente_nome.split(' ')[0]} · ${moeda(valor, 2)}${inicial?.conversa_id ? ' · lead movido para ganho' : ''}`, tipo: 'ok' });
      salvo(v);
    } catch (x: any) { toast({ titulo: 'Não deu para registrar a venda', texto: x.message, tipo: 'erro' }); }
    setSalvando(false);
  }

  return <Modal aberto fechar={fechar} titulo="Registrar venda" largo>
    <form onSubmit={registrar} className="space-y-5">
      <Secao titulo="Aluno">
        <Campo rotulo="Nome do aluno *" className="sm:col-span-2"><input className="campo" required value={f.cliente_nome} onChange={e => setF({ ...f, cliente_nome: e.target.value })} autoFocus={!f.cliente_nome} /></Campo>
        <Campo rotulo="WhatsApp" ajuda="Liga a venda à conversa do aluno."><input className="campo num" inputMode="tel" placeholder="(45) 99999-0000" value={f.cliente_tel} onChange={e => setF({ ...f, cliente_tel: e.target.value })} /></Campo>
        <Campo rotulo="E-mail"><input className="campo" type="email" placeholder="aluno@email.com" value={f.cliente_email} onChange={e => setF({ ...f, cliente_email: e.target.value })} /></Campo>
      </Secao>

      <Secao titulo="Venda">
        <Campo rotulo="Curso *"><input className="campo" required list="lista-cursos-venda" placeholder="Ex.: Inversores Solares" value={f.produto} onChange={e => escolherProduto(e.target.value)} autoFocus={!!f.cliente_nome && !f.produto} />
          <datalist id="lista-cursos-venda">{produtos.map(p => <option key={p.id} value={p.nome} />)}</datalist></Campo>
        <Campo rotulo="Valor da venda *" ajuda="Receita bruta: o total que o aluno vai pagar."><Dinheiro placeholder="1.297,00" required value={f.valor} onChange={e => setF({ ...f, valor: e.target.value })} /></Campo>
        <Campo rotulo="Vendedor"><select className="campo" value={f.vendedor_id} onChange={e => setF({ ...f, vendedor_id: e.target.value })}>
          {equipe.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></Campo>
        <Campo rotulo="Data da venda"><input type="date" className="campo num" value={f.data} max={hojeBR()} onChange={e => setF({ ...f, data: e.target.value })} /></Campo>
      </Secao>

      <Secao titulo="Pagamento">
        <div className="sm:col-span-2">
          <span className="rotulo" id="rotulo-forma-pagamento">Forma de pagamento</span>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="group" aria-labelledby="rotulo-forma-pagamento">
            {Object.entries(PAGAMENTO).map(([k, n]) => <button type="button" key={k} aria-pressed={f.forma_pagamento === k} onClick={() => setF({ ...f, forma_pagamento: k })}
              className={`h-8 rounded-md border text-xs font-medium transition-colors max-md:h-9 ${f.forma_pagamento === k ? 'border-acento/60 bg-acento/10 text-acento' : 'border-linha bg-fundo text-suave hover:border-linha-forte hover:text-tinta'}`}>{n}</button>)}
          </div>
        </div>
        {boleto && <>
          <Campo rotulo="Valor da entrada"><Dinheiro placeholder="300,00" value={f.valor_entrada} onChange={e => setF({ ...f, valor_entrada: e.target.value })} /></Campo>
          <Campo rotulo="Boletos"><select className="campo num" value={f.parcelas} onChange={e => setF({ ...f, parcelas: e.target.value })}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map(n => { const resto = (lerNumero(f.valor) || 0) - (lerNumero(f.valor_entrada) || 0); return <option key={n} value={n}>{n}x{resto > 0 ? ` de ${moeda(resto / n, 2)}` : ''}</option>; })}</select></Campo>
        </>}
        <Campo rotulo="Valor recebido" className="sm:col-span-2" ajuda="Receita líquida: quanto entrou de fato no caixa, já sem taxas. Dá para informar depois, na lista.">
          <Dinheiro placeholder="0,00" value={f.valor_recebido} onChange={e => setF({ ...f, valor_recebido: e.target.value })} /></Campo>
        <Campo rotulo="Observação" className="sm:col-span-2"><textarea className="campo" rows={2} placeholder="Ex.: pagou entrada de R$ 300, resto no boleto" value={f.observacao} onChange={e => setF({ ...f, observacao: e.target.value })} /></Campo>
      </Secao>

      <div className="sticky -bottom-5 -mx-5 -mb-5 flex items-center gap-2 border-t border-linha bg-painel px-5 py-3">
        <span className="mr-auto text-xs text-apagado">* obrigatório</span>
        <button type="button" className="btn-s" onClick={fechar}>Cancelar</button>
        <button type="submit" className="btn-p" disabled={salvando}>{salvando ? 'Salvando…' : 'Registrar venda'}</button>
      </div>
    </form>
  </Modal>;
}

/** Bloco do formulário com rótulo de seção e grade de 2 colunas */
function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <section className="border-t border-linha pt-5 first:border-t-0 first:pt-0">
    <h3 className="sobretitulo mb-3">{titulo}</h3>
    <div className="grid gap-4 sm:grid-cols-2">{children}</div>
  </section>;
}

/** Campo de dinheiro com "R$" na frente (aceita 1.297,00 ou 1297.5) */
export function Dinheiro(props: InputHTMLAttributes<HTMLInputElement>) {
  return <div className="relative">
    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] text-apagado">R$</span>
    <input {...props} inputMode="decimal" className="campo num pl-9" />
  </div>;
}
