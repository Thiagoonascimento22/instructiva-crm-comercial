// Clara embutida no CRM comercial: roda dentro de um <iframe> em /ia/, sem login, menu ou troca de empresa
// (o CRM já tem os dele). Só o "Treinar a IA" (/) e o funil (/funil).
import { Component, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { api, sessao, SESSAO_EXPIRADA, type Empresa, type Usuario } from './api';
import { useTema } from './util';
import Pipeline from './pages/Pipeline';
import Treinamento from './pages/Treinamento';

export type Ctx = { usuario: Usuario; empresa: Empresa };

export default function App() {
  return <BrowserRouter basename="/ia"><Painel /></BrowserRouter>;
}

function Painel() {
  const [dados, setDados] = useState<{ usuario: Usuario; empresas: Empresa[] } | null>(null);
  const [carregando, setCarregando] = useState(!!sessao.token);
  const [semSessao, setSemSessao] = useState(!sessao.token);
  useTema();

  useEffect(() => {
    if (!sessao.token) return;
    let tentativa: ReturnType<typeof setTimeout>;
    // Sessão do CRM expirada (401): pede para entrar de novo. Servidor reiniciando ou sem internet: tenta de novo.
    const abrir = () => api('/api/auth/me').then(d => {
      sessao.trocarEmpresa(d.empresas?.[0]?.id);
      setDados(d); setCarregando(false);
    }).catch((e: any) => { if (e?.status === 401) { setSemSessao(true); setCarregando(false); } else tentativa = setTimeout(abrir, 2500); });
    abrir();
    return () => clearTimeout(tentativa);
  }, []);

  // Qualquer 401 no meio do uso: a sessão do CRM acabou
  useEffect(() => {
    const expirou = () => setSemSessao(true);
    window.addEventListener(SESSAO_EXPIRADA, expirou);
    return () => window.removeEventListener(SESSAO_EXPIRADA, expirou);
  }, []);

  if (semSessao) return <div className="flex h-full items-center justify-center p-10 text-center text-sm text-suave">Entre no CRM de novo para abrir esta tela.</div>;
  if (carregando || !dados) return <div className="flex h-full items-center justify-center"><div className="h-5 w-5 animate-spin rounded-full border-2 border-linha-forte border-t-acento" aria-label="Carregando" /></div>;
  const empresa = dados.empresas?.[0];
  if (!empresa) return <div className="flex h-full items-center justify-center p-10 text-center text-sm text-suave">Seu usuário ainda não foi adicionado a nenhuma empresa. Peça a um administrador para incluir você na equipe.</div>;
  return <Layout ctx={{ usuario: dados.usuario, empresa }} />;
}

function Layout({ ctx }: { ctx: Ctx }) {
  return <div className="flex h-full">
    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {ctx.empresa.visitante && <div className="shrink-0 border-b border-linha bg-painel px-4 py-2 text-[12.5px] text-suave">
        Esta é a IA da <b className="font-semibold text-tinta">{ctx.empresa.nome}</b>, que fica no outro CRM. Daqui você lê as conversas e muda o treino. Ligar ou desligar a IA, o cérebro e o funil ficam com quem está lá.
      </div>}
      <div className="relative min-h-0 flex-1">
        <ProtecaoTela>
        <Routes>
          <Route path="/" element={<Treinamento ctx={ctx} />} />
          <Route path="/funil" element={<Pipeline ctx={ctx} />} />
          <Route path="/conhecimento" element={<Navigate to="/?etapa=materiais" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ProtecaoTela>
      </div>
    </main>
  </div>;
}

/** Se uma tela quebrar, mostra um aviso no lugar dela. Volta ao normal ao trocar de tela. */
function ProtecaoTela({ children }: { children: ReactNode }) {
  const secao = useLocation().pathname.split('/')[1] || 'inicio';
  return <Barreira key={secao}>{children}</Barreira>;
}
class Barreira extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null };
  static getDerivedStateFromError(erro: Error) { return { erro }; }
  componentDidCatch(erro: Error) { console.error('Erro na tela:', erro); }
  render() {
    if (!this.state.erro) return this.props.children;
    return <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-linha bg-elevado text-alerta"><TriangleAlert size={18} /></div>
        <div className="text-sm font-medium">Esta tela teve um problema</div>
        <p className="mt-1 text-[13px] text-apagado">Tente abrir de novo. Se continuar, avise o suporte com o que você estava fazendo.</p>
        <p className="mt-3 truncate font-mono text-[11px] text-apagado" title={this.state.erro.message}>{this.state.erro.message}</p>
        <button className="btn-s mt-4" onClick={() => this.setState({ erro: null })}>Tentar de novo</button>
      </div>
    </div>;
  }
}
