// Cliente da API + sessão. Embutida no CRM: usa o login do CRM (token em 'instructiva_crm_token')
// e fala com o servidor do CRM em /api/ia/... (todo caminho /api/... vira /api/ia/...).
export type Empresa = { id: string; nome: string; papel: 'admin' | 'operador' | 'observador'; nome_ia?: string | null; visitante?: boolean };
export type Usuario = { id: string; nome: string; email: string; is_super_admin?: boolean };

const CHAVE_TOKEN = 'instructiva_crm_token';
/** Evento disparado em qualquer resposta 401 (o App troca a tela pelo aviso de entrar de novo) */
export const SESSAO_EXPIRADA = 'clara:sessao-expirada';
let empresaAtual: string | null = null;

export const sessao = {
  get token() { try { return localStorage.getItem(CHAVE_TOKEN) || null; } catch { return null; } },
  get empresaId() { return empresaAtual; },
  /** A empresa vem de /api/ia/auth/me (a primeira da lista); o login é do CRM */
  trocarEmpresa(id: string | null | undefined) { empresaAtual = id ?? null; },
};

/** /api/pipeline/quadro → /api/ia/pipeline/quadro (o que já começa com /api/ia/ fica igual) */
export const caminhoApi = (caminho: string) => caminho.startsWith('/api/') && !caminho.startsWith('/api/ia/') ? '/api/ia/' + caminho.slice(5) : caminho;

export class ErroApi extends Error { constructor(msg: string, public status: number) { super(msg); } }

export async function api<T = any>(caminho: string, opcoes: { metodo?: string; corpo?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (sessao.token) headers.Authorization = `Bearer ${sessao.token}`;
  if (opcoes.corpo !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(caminhoApi(caminho), { method: opcoes.metodo || (opcoes.corpo || opcoes.form ? 'POST' : 'GET'), headers, body: opcoes.form ?? (opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined) });
  const j = await r.json().catch(() => null);
  // Sessão do CRM expirou: avisa a tela (no lugar de sair da conta, como a Clara fazia)
  if (r.status === 401) window.dispatchEvent(new Event(SESSAO_EXPIRADA));
  if (!r.ok) throw new ErroApi(j?.detalhes?.join('; ') || j?.erro || `Erro ${r.status}`, r.status);
  return j as T;
}
