/* ============================================================
   TELAS DA IA (v3.3) — Métricas da IA (com a análise completa feita
   pela IA) e Cérebro da IA (qual inteligência conversa e qual analisa).
   Arquivo separado: o navegador só baixa quando alguém abre essas telas.
   ============================================================ */
import React, { useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import "./ia-telas.css";

const reais = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const reaisFino = (v) => { v = Number(v) || 0; return v > 0 && v < 1 ? "R$ " + v.toFixed(3).replace(".", ",") : reais(v); };
const num = (v) => (Number(v) || 0).toLocaleString("pt-BR");
const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "—");
const dataBR = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const NIVEL = { barato: "Barato", equilibrado: "Equilibrado", top: "Top", extra: "Acrescentado" };
const PROV_CURTO = { openai: "OpenAI", gemini: "Google", claude: "Anthropic", openrouter: "Outras" };

function Avatar({ nome, foto, size = 26 }) {
  const ini = String(nome || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  return foto
    ? <img src={foto} alt="" className="ia-av" style={{ width: size, height: size }} />
    : <span className="ia-av ia-av-ini" style={{ width: size, height: size, fontSize: size * 0.4 }}>{ini}</span>;
}
const Ico = {
  brilho: (p) => (<svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.4l-1.8-4.9L5 9.7l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>),
  check: (p) => (<svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>),
  alerta: (p) => (<svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>),
  copiar: (p) => (<svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>),
  busca: (p) => (<svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>),
  chave: (p) => (<svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8M17 6l3 3M15 8l2 2"/></svg>),
};

/* ---------------- gráficos leves (sem biblioteca) ---------------- */
function SerieDias({ serie }) {
  const [hover, setHover] = useState(null);
  if (!serie || !serie.length) return <div className="ia-vazio">Sem movimento no período.</div>;
  const max = Math.max(1, ...serie.map((d) => d.responderam || 0));
  const passo = Math.max(1, Math.ceil(serie.length / 8));
  const h = hover != null ? serie[hover] : null;
  return (
    <div className="ia-serie">
      <div className="ia-legenda"><span><i className="cor-a" />Responderam</span><span><i className="cor-b" />Interessados</span></div>
      <div className="ia-serie-area" onMouseLeave={() => setHover(null)}>
        {serie.map((d, i) => (
          <div key={d.dia} className={"ia-serie-col" + (hover === i ? " on" : "")} onMouseEnter={() => setHover(i)}>
            <div className="ia-serie-barra" style={{ height: Math.max(d.responderam ? 3 : 0, (100 * (d.responderam || 0)) / max) + "%" }}>
              <div className="ia-serie-int" style={{ height: d.responderam ? (100 * (d.interessados || 0)) / d.responderam + "%" : 0 }} />
            </div>
          </div>
        ))}
        {h && (
          <div className="ia-tip" style={{ left: `calc(${((hover + 0.5) * 100) / serie.length}% )` }}>
            <b>{h.dia.slice(8, 10)}/{h.dia.slice(5, 7)}</b>
            <span>Responderam <b>{h.responderam}</b></span><span>Interessados <b>{h.interessados}</b></span><span>Passados <b>{h.passados}</b></span><span>Vendas <b>{h.vendas}</b></span>
          </div>
        )}
      </div>
      <div className="ia-serie-eixo">{serie.map((d, i) => <span key={d.dia}>{i % passo === 0 ? d.dia.slice(8, 10) + "/" + d.dia.slice(5, 7) : ""}</span>)}</div>
    </div>
  );
}
function Horas({ porHora }) {
  const [hover, setHover] = useState(null);
  const tot = (porHora || []).reduce((a, b) => a + b, 0);
  if (!tot) return <div className="ia-vazio">Ainda não há respostas suficientes.</div>;
  const max = Math.max(1, ...porHora);
  const top = [...porHora.keys()].sort((a, b) => porHora[b] - porHora[a]).slice(0, 3);
  return (
    <div className="ia-horas">
      <div className="ia-horas-area" onMouseLeave={() => setHover(null)}>
        {porHora.map((n, h) => (
          <div key={h} className={"ia-hora" + (top.includes(h) && n ? " top" : "") + (hover === h ? " on" : "")} onMouseEnter={() => setHover(h)}>
            <i style={{ height: Math.max(n ? 3 : 0, (100 * n) / max) + "%" }} />
          </div>
        ))}
        {hover != null && <div className="ia-tip" style={{ left: `calc(${((hover + 0.5) * 100) / 24}%)` }}><b>{hover}h às {hover + 1}h</b><span><b>{porHora[hover]}</b> respostas ({pct(porHora[hover], tot)})</span></div>}
      </div>
      <div className="ia-horas-eixo"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span></div>
      <div className="ia-nota">Melhores horários: {top.filter((h) => porHora[h]).sort((a, b) => a - b).map((h) => h + "h").join(", ")} — bons momentos pra disparar.</div>
    </div>
  );
}
function BarrasH({ itens, total }) {
  const max = Math.max(1, ...itens.map((x) => x.total || 0));
  return (
    <div className="ia-barrash">
      {itens.map((x) => (
        <div key={x.nome} className="ia-barrah" title={`${x.nome}: ${x.total}`}>
          <span className="lb">{x.nome}</span>
          <div className="trilho"><i className={x.tipo === "ganho" ? "ganho" : x.tipo === "perdido" ? "perdido" : ""} style={{ width: Math.max(x.total ? 2 : 0, (100 * (x.total || 0)) / max) + "%" }} /></div>
          <b>{num(x.total)}</b>
          <em>{total ? pct(x.total, total) : ""}</em>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Métricas da IA ---------------- */
export function MetricasIA({ showToast, onCerebro }) {
  const [d, setD] = useState(null);
  const [dias, setDias] = useState(30);
  const [camp, setCamp] = useState("");
  useEffect(() => { setD(null); api.engMetricas(dias, camp).then(setD).catch(() => setD({ erro: true })); }, [dias, camp]);
  return (
    <div className="ia-tela">
      <div className="ia-topo">
        <div className="eng-filtros" style={{ margin: 0 }}>
          <select className="select" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            {[1, 7, 15, 30, 60, 90].map((x) => <option key={x} value={x}>{x === 1 ? "Hoje" : "Últimos " + x + " dias"}</option>)}
          </select>
          <select className="select" value={camp} onChange={(e) => setCamp(e.target.value)}>
            <option value="">Todos os disparos com IA</option>
            {((d && d.campanhas) || []).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </div>
        {d && !d.erro && <div className="ia-cerebros">Conversa: <b>{d.ia.modelo}</b> · Análises: <b>{d.ia.modeloAnalises}</b> <button type="button" className="ia-link" onClick={onCerebro}>trocar</button></div>}
      </div>
      <AnaliseCompleta dias={dias} camp={camp} showToast={showToast} onCerebro={onCerebro} />
      {!d ? <div className="panel" style={{ padding: 30, textAlign: "center" }}><span className="spin" /></div>
        : d.erro ? <div className="panel" style={{ padding: 24 }}>Não consegui carregar as métricas.</div>
        : <PainelMetricas d={d} />}
    </div>
  );
}

function PainelMetricas({ d }) {
  const f = d.funil;
  const passos = [
    ["Disparados", f.disparados, null],
    ["Entregues", f.entregues, f.disparados],
    ["Responderam", f.responderam, f.entregues || f.disparados],
    ["Interessados", f.interessados, f.responderam],
    ["Passados ao vendedor", f.passados, f.interessados],
    ["Vendedor atendeu", f.atendidos, f.passados],
    ["Venda", f.vendas, f.passados],
  ];
  const max = Math.max(1, ...passos.map((p) => p[1] || 0));
  // maior perda entre dois passos seguidos (o gargalo)
  let gargalo = null;
  for (let i = 2; i < passos.length; i++) { const [lb, n, base] = passos[i]; if (base >= 5) { const perda = 1 - (n || 0) / base; if (!gargalo || perda > gargalo.perda) gargalo = { lb, perda, de: passos[i - 1][0] }; } }
  const t = d.temperatura || {}, tTot = (t.quente || 0) + (t.morno || 0) + (t.frio || 0);
  const etTot = (d.etapas || []).reduce((a, x) => a + x.total, 0);
  const top = (k) => [...d.vendedores].sort((a, b) => (b[k] || 0) - (a[k] || 0))[0];
  const tRec = top("recebidos"), tVen = top("vendas"), tConv = [...d.vendedores].filter((v) => v.recebidos >= 3).sort((a, b) => b.conversao - a.conversao)[0];
  const tRapido = [...d.vendedores].filter((v) => v.tempoMedioMin != null && v.atendidos >= 3).sort((a, b) => a.tempoMedioMin - b.tempoMedioMin)[0];
  const kpis = [
    ["Responderam", num(f.responderam), f.entregues ? pct(f.responderam, f.entregues) + " dos entregues" : ""],
    ["Interessados", num(f.interessados), pct(f.interessados, f.responderam) + " de quem respondeu"],
    ["Passados ao vendedor", num(f.passados), f.atendidos + " atendidos"],
    ["Vendas", num(f.vendas), pct(f.vendas, f.passados) + " dos passados"],
    ["Faturamento", reais(f.faturamento), f.vendas ? "ticket " + reais(f.faturamento / f.vendas) : ""],
    ["Custo da IA", reaisFino(d.ia.custoBRL), d.ia.porVendaBRL ? reaisFino(d.ia.porVendaBRL) + " por venda" : reaisFino(d.ia.porLeadBRL) + " por conversa"],
  ];
  return (
    <>
      <div className="ia-kpis">
        {kpis.map(([lb, v, s]) => <div key={lb} className="ia-kpi"><span>{lb}</span><b>{v}</b><em>{s}</em></div>)}
      </div>
      <div className="eng-grid2">
        <div className="panel">
          <div className="panel-h"><h3>Evolução por dia</h3><span className="panel-sub">passe o mouse nas barras</span></div>
          <div style={{ padding: "8px 18px 16px" }}><SerieDias serie={d.serie} /></div>
        </div>
        <div className="panel eng-funil">
          <div className="panel-h"><h3>Funil</h3>{gargalo && gargalo.perda > 0.3 && <span className="ia-chip-alerta">Maior perda: {gargalo.de} → {gargalo.lb} ({Math.round(gargalo.perda * 100)}%)</span>}</div>
          <div className="eng-funil-linhas">
            {passos.map(([lb, n, base]) => (
              <div key={lb} className={"eng-funil-l" + (gargalo && gargalo.lb === lb && gargalo.perda > 0.3 ? " gargalo" : "")}>
                <span className="lb">{lb}</span>
                <div className="barra"><i style={{ width: Math.max(2, (100 * (n || 0)) / max) + "%" }} /></div>
                <b>{num(n)}</b>
                <em>{base ? pct(n, base) : ""}</em>
              </div>
            ))}
          </div>
          <div className="eng-funil-extra"><span>Sem interesse: <b>{f.semInteresse}</b></span><span>Pediram pra sair: <b>{f.saiu}</b></span><span>Lead respondeu ao vendedor: <b>{f.leadRespondeu}</b></span></div>
        </div>
      </div>
      <div className="ia-grid3">
        <div className="panel">
          <div className="panel-h"><h3>Que horas respondem</h3></div>
          <div style={{ padding: "8px 18px 14px" }}><Horas porHora={d.porHora} /></div>
        </div>
        <div className="panel">
          <div className="panel-h"><h3>Onde estão os leads da IA</h3><span className="panel-sub">{num(etTot)} no funil</span></div>
          <div style={{ padding: "10px 18px 14px" }}>{etTot ? <BarrasH itens={d.etapas} total={etTot} /> : <div className="ia-vazio">Nenhum lead no funil da IA ainda.</div>}</div>
        </div>
        <div className="panel">
          <div className="panel-h"><h3>Temperatura</h3><span className="panel-sub">lida pela IA</span></div>
          <div style={{ padding: "12px 18px 16px" }}>
            {tTot ? (
              <>
                <div className="ia-temp">
                  {["quente", "morno", "frio"].map((k) => t[k] ? <i key={k} className={"t-" + k} style={{ flex: t[k] }} title={`${k}: ${t[k]}`} /> : null)}
                </div>
                <div className="ia-temp-leg">
                  {["quente", "morno", "frio"].map((k) => <span key={k}><i className={"t-" + k} />{k[0].toUpperCase() + k.slice(1)} <b>{t[k] || 0}</b> <em>{pct(t[k] || 0, tTot)}</em></span>)}
                </div>
              </>
            ) : <div className="ia-vazio">A IA ainda não leu nenhuma conversa.</div>}
            {Object.keys(d.motivos || {}).length > 0 && (
              <div className="ia-motivos"><span>Por que não quiseram</span>{Object.entries(d.motivos).sort((a, b) => b[1] - a[1]).map(([k, v]) => <em key={k}>{k.replace(/_/g, " ")} · {v}</em>)}</div>
            )}
          </div>
        </div>
      </div>
      {(d.objecoes || []).length > 0 && (
        <div className="panel">
          <div className="panel-h"><h3>Objeções mais comuns</h3><span className="panel-sub">o que os leads disseram, lido pela IA</span></div>
          <div className="ia-objecoes">
            {d.objecoes.map((o) => (
              <div key={o.categoria} className="ia-objecao">
                <div className="t"><b>{o.categoria}</b><span>{o.total}×</span></div>
                {o.exemplos.map((x, i) => <q key={i}>{x}</q>)}
              </div>
            ))}
          </div>
        </div>
      )}
      {(d.porCampanha || []).length > 0 && (
        <div className="panel">
          <div className="panel-h"><h3>Por disparo</h3><span className="panel-sub">qual disparo trouxe mais resultado</span></div>
          <div className="eng-tabela-wrap">
            <table className="eng-tabela">
              <thead><tr><th>Disparo</th><th>Enviados</th><th>Entregues</th><th>Responderam</th><th>Interessados</th><th>Passados</th><th>Vendas</th></tr></thead>
              <tbody>
                {d.porCampanha.map((c) => (
                  <tr key={c.id}>
                    <td className="nm" style={{ display: "table-cell" }}>{c.nome}<small style={{ display: "block", fontWeight: 400 }}>{c.criadoEm ? new Date(c.criadoEm).toLocaleDateString("pt-BR") : ""}</small></td>
                    <td>{num(c.enviados)}</td><td>{num(c.entregues)}</td>
                    <td>{num(c.responderam)} <small>{pct(c.responderam, c.entregues || c.enviados)}</small></td>
                    <td>{num(c.interessados)} <small>{pct(c.interessados, c.responderam)}</small></td>
                    <td>{num(c.passados)}</td><td><b>{num(c.vendas)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {d.vendedores.length > 0 && (
        <div className="eng-ranking">
          {tRec && <div className="eng-rk"><span>Mais recebeu</span><b>{tRec.nome.split(" ")[0]}</b><em>{tRec.recebidos} leads</em></div>}
          {tVen && tVen.vendas > 0 && <div className="eng-rk ouro"><span>Mais vendeu</span><b>{tVen.nome.split(" ")[0]}</b><em>{tVen.vendas} venda(s) · {reais(tVen.faturamento)}</em></div>}
          {tConv && tConv.conversao > 0 && <div className="eng-rk"><span>Converte melhor</span><b>{tConv.nome.split(" ")[0]}</b><em>{tConv.conversao}% dos leads</em></div>}
          {tRapido && <div className="eng-rk"><span>Responde mais rápido</span><b>{tRapido.nome.split(" ")[0]}</b><em>{tRapido.tempoMedioMin < 1 ? "menos de 1 min" : tRapido.tempoMedioMin + " min"} em média</em></div>}
        </div>
      )}
      <div className="panel">
        <div className="panel-h"><h3>Por vendedor</h3><span className="panel-sub">leads que a IA passou</span></div>
        {d.vendedores.length === 0 ? <div style={{ padding: 20, color: "var(--muted)" }}>Assim que a IA passar os primeiros leads, os números de cada vendedor aparecem aqui.</div> : (
          <div className="eng-tabela-wrap">
            <table className="eng-tabela">
              <thead><tr><th>Vendedor</th><th>Recebeu</th><th>Atendeu</th><th>Não atendeu</th><th>1ª resposta</th><th>Lead respondeu</th><th>Vendas</th><th>Conversão</th><th>Faturamento</th><th>Em aberto</th></tr></thead>
              <tbody>
                {d.vendedores.map((v) => (
                  <tr key={v.id}>
                    <td className="nm"><Avatar nome={v.nome} foto={v.foto} size={26} /> {v.nome}</td>
                    <td>{v.recebidos}</td><td>{v.atendidos}</td><td>{v.naoAtendeu}</td>
                    <td>{v.tempoMedioMin == null ? "—" : v.tempoMedioMin < 1 ? "< 1 min" : v.tempoMedioMin + " min"}</td>
                    <td>{v.leadRespondeu}<small> / {v.leadRespondeu + v.leadNaoRespondeu}</small></td>
                    <td><b>{v.vendas}</b></td><td>{v.conversao}%</td><td>{reais(v.faturamento)}</td><td>{v.abertos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* ---------------- Análise completa feita pela IA ---------------- */
function AnaliseCompleta({ dias, camp, showToast, onCerebro }) {
  const [lista, setLista] = useState(null);
  const [sel, setSel] = useState(null);
  const [gerando, setGerando] = useState(false);
  const [cerebro, setCerebro] = useState(null);
  const [modelo, setModelo] = useState("");
  const [aberta, setAberta] = useState(true);
  useEffect(() => {
    api.engRelatorios().then((l) => { setLista(l || []); if (l && l[0]) setSel(l[0].id); }).catch(() => setLista([]));
    api.engCerebro().then((c) => { setCerebro(c); setModelo(c.analises); }).catch(() => {});
  }, []);
  const rel = (lista || []).find((r) => r.id === sel);
  const info = cerebro && cerebro.modelos.find((m) => m.id === modelo);
  async function gerar() {
    setGerando(true);
    try {
      const r = await api.engRelatorio({ dias, campanhaId: camp, modelo });
      setLista((l) => [r, ...(l || [])].slice(0, 12)); setSel(r.id); setAberta(true);
      showToast("✓ Análise pronta");
    } catch (e) { showToast("✗ " + e.message); }
    finally { setGerando(false); }
  }
  return (
    <section className={"ia-analise" + (rel ? " tem" : "")}>
      <div className="ia-analise-h">
        <div className="ia-analise-tit">
          <span className="ia-analise-ic"><Ico.brilho /></span>
          <div>
            <h3>Análise completa da IA</h3>
            <p>A IA lê os números do comercial, as conversas perdidas, as objeções e as dúvidas sem resposta, e devolve um diagnóstico com plano de ação.</p>
          </div>
        </div>
        <div className="ia-analise-acoes">
          {cerebro && (
            <select className="select" value={modelo} onChange={(e) => setModelo(e.target.value)} title="Cérebro que faz esta análise">
              {cerebro.modelos.filter((m) => m.temChave).map((m) => <option key={m.id} value={m.id}>{m.nome} · ≈ {reaisFino(m.relatorioBRL)}</option>)}
            </select>
          )}
          <button type="button" className="btn btn-primary" disabled={gerando} onClick={gerar}>
            {gerando ? <><span className="spin" /> Analisando…</> : <><Ico.brilho style={{ width: 16, height: 16 }} /> {rel ? "Nova análise" : "Gerar análise"}</>}
          </button>
        </div>
      </div>
      {gerando && <div className="ia-analise-carregando"><span className="spin" /> {info ? info.nome : "A IA"} está lendo {dias === 1 ? "o dia de hoje" : `os últimos ${dias} dias`}. Leva de 20 segundos a 1 minuto.</div>}
      {lista && lista.length > 0 && (
        <div className="ia-analise-hist">
          <select className="select" value={sel || ""} onChange={(e) => setSel(e.target.value)}>
            {lista.map((r) => <option key={r.id} value={r.id}>{dataBR(r.criadoEm)} · {r.dias === 1 ? "hoje" : r.dias + " dias"} · {r.modeloNome}</option>)}
          </select>
          {rel && <button type="button" className="ia-link" onClick={() => setAberta((v) => !v)}>{aberta ? "recolher" : "mostrar"}</button>}
          {rel && <span className="ia-analise-meta">por {rel.por} · custou {reaisFino(rel.custoBRL)}</span>}
        </div>
      )}
      {rel && aberta && <Relatorio r={rel} showToast={showToast} />}
      {lista && lista.length === 0 && !gerando && <div className="ia-analise-vazia">Nenhuma análise ainda. Escolha o período lá em cima e clique em <b>Gerar análise</b>. Quanto mais conversas a IA tiver, melhor fica o diagnóstico. <button type="button" className="ia-link" onClick={onCerebro}>Escolher o cérebro das análises</button></div>}
    </section>
  );
}

function Relatorio({ r, showToast }) {
  const x = r.dados || {};
  const chave = "instructiva_plano_" + r.id;
  const [feitos, setFeitos] = useState(() => { try { return JSON.parse(localStorage.getItem(chave) || "{}"); } catch (_) { return {}; } });
  const marcar = (i) => setFeitos((f) => { const n = { ...f, [i]: !f[i] }; try { localStorage.setItem(chave, JSON.stringify(n)); } catch (_) {} return n; });
  const nota = Math.max(0, Math.min(10, Number(x.nota) || 0));
  const ordem = { alto: 0, medio: 1, baixo: 2 };
  const gargalos = [...(x.gargalos || [])].sort((a, b) => (ordem[a.impacto] ?? 3) - (ordem[b.impacto] ?? 3));
  const copiar = (t) => { try { navigator.clipboard.writeText(t); showToast("✓ Copiado"); } catch (_) {} };
  return (
    <div className="ia-rel">
      <div className="ia-rel-topo">
        <div className="ia-nota-anel" style={{ "--p": nota * 10 }}><b>{nota.toFixed(1).replace(".", ",")}</b><span>de 10</span></div>
        <div>
          <h4>{x.titulo}</h4>
          <p>{x.resumo}</p>
        </div>
      </div>
      <div className="ia-rel-grid2">
        {(x.destaques || []).length > 0 && <div className="ia-rel-bloco bom"><h5>O que está funcionando</h5><ul>{x.destaques.map((t, i) => <li key={i}><Ico.check />{t}</li>)}</ul></div>}
        {(x.alertas || []).length > 0 && <div className="ia-rel-bloco alerta"><h5>Alertas</h5><ul>{x.alertas.map((t, i) => <li key={i}><Ico.alerta />{t}</li>)}</ul></div>}
      </div>
      {gargalos.length > 0 && (
        <div className="ia-rel-sec">
          <h5>Gargalos</h5>
          <div className="ia-garg">
            {gargalos.map((g, i) => (
              <div key={i} className={"ia-garg-card imp-" + g.impacto}>
                <div className="t"><b>{g.titulo}</b><span>impacto {g.impacto === "medio" ? "médio" : g.impacto}</span></div>
                <div className="ev">{g.evidencia}</div>
                <div className="ac"><b>O que fazer:</b> {g.acao}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {(x.plano || []).length > 0 && (
        <div className="ia-rel-sec">
          <h5>Plano de ação <small>marque o que já foi feito</small></h5>
          <div className="ia-plano">
            {x.plano.map((p, i) => (
              <label key={i} className={"ia-plano-l" + (feitos[i] ? " feito" : "")}>
                <input type="checkbox" checked={!!feitos[i]} onChange={() => marcar(i)} />
                <span className="a">{p.acao}</span>
                <span className="q">{p.quem}</span>
                <span className="w">{p.quando}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      {(x.objecoes || []).length > 0 && (
        <div className="ia-rel-sec">
          <h5>Objeções e como responder</h5>
          <div className="ia-obj-resp">
            {x.objecoes.map((o, i) => (
              <div key={i} className="ia-obj-r">
                <div className="o"><b>{o.objecao}</b>{o.frequencia && <span>{o.frequencia}</span>}</div>
                <div className="r"><q>{o.como_responder}</q><button type="button" title="Copiar resposta" onClick={() => copiar(o.como_responder)}><Ico.copiar /></button></div>
              </div>
            ))}
          </div>
        </div>
      )}
      {(x.vendedores || []).length > 0 && (
        <div className="ia-rel-sec">
          <h5>Vendedores</h5>
          <div className="ia-vend-cards">
            {x.vendedores.map((v, i) => (
              <div key={i} className="ia-vend-card">
                <b>{v.nome}</b>
                <div><span className="pos">Destaque</span>{v.destaque}</div>
                <div><span className="neg">Melhorar</span>{v.melhorar}</div>
                {v.acao && <div><span>Ação</span>{v.acao}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="ia-rel-grid2">
        {x.ia && <div className="ia-rel-bloco"><h5>A IA no primeiro contato</h5><p>{x.ia}</p></div>}
        {(x.oportunidades || []).length > 0 && <div className="ia-rel-bloco"><h5>Oportunidades</h5><ul>{x.oportunidades.map((t, i) => <li key={i}><Ico.brilho />{t}</li>)}</ul></div>}
      </div>
      {x.previsao && <div className="ia-rel-prev"><b>Previsão</b> {x.previsao}</div>}
    </div>
  );
}

/* ---------------- Cérebro da IA ---------------- */
export function CerebroIA({ showToast }) {
  const [c, setC] = useState(null);
  const [filtro, setFiltro] = useState("todos");
  const [todos, setTodos] = useState(true);
  const [testes, setTestes] = useState({});
  const [chaves, setChaves] = useState({});
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const carregar = () => api.engCerebro().then(setC).catch((e) => showToast("✗ " + e.message));
  useEffect(() => { carregar(); }, []);
  async function salvar(dados, msg) {
    try { setC(await api.engSalvarCerebro(dados)); if (msg) showToast(msg); }
    catch (e) { showToast("✗ " + e.message); }
  }
  async function testar(m) {
    setTestes((t) => ({ ...t, [m.id]: { carregando: true } }));
    try { const r = await api.engTestarModelo(m.id); setTestes((t) => ({ ...t, [m.id]: r })); }
    catch (e) { setTestes((t) => ({ ...t, [m.id]: { ok: false, erro: e.message } })); }
  }
  async function buscar(e) {
    e && e.preventDefault();
    setBuscando(true);
    try { setAchados(await api.engCatalogo(busca)); } catch (er) { showToast("✗ " + er.message); }
    finally { setBuscando(false); }
  }
  const modelos = useMemo(() => (c ? c.modelos.filter((m) => filtro === "todos" || m.provedor === filtro) : []), [c, filtro]);
  if (!c) return <div className="panel" style={{ padding: 30, textAlign: "center" }}><span className="spin" /></div>;
  const conv = c.modelos.find((m) => m.id === c.conversa) || { nome: c.conversa };
  const anal = c.modelos.find((m) => m.id === c.analises) || { nome: c.analises };
  const provNome = (id) => (c.provedores.find((p) => p.id === id) || {}).nome || id;
  const variosAgentes = c.agentes.length > 1;
  return (
    <div className="ia-tela">
      <div className="ia-slots">
        <div className="ia-slot">
          <span className="ia-slot-eyebrow">Quem conversa com os clientes</span>
          <b>{conv.nome}</b>
          <em>{provNome(conv.provedor)} · ≈ {reais(conv.milConversasBRL)} por mil conversas</em>
          {!conv.temChave && conv.provedor && <span className="ia-falta">Falta a chave — a IA não vai conseguir responder</span>}
          {variosAgentes && <label className="ia-slot-op"><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Trocar em todas as {c.agentes.length} IAs (desmarcado: só a principal)</label>}
        </div>
        <div className="ia-slot">
          <span className="ia-slot-eyebrow">Quem faz as análises</span>
          <b>{anal.nome}</b>
          <em>{provNome(anal.provedor)} · ≈ {reaisFino(anal.relatorioBRL)} por análise completa</em>
          <span className="ia-slot-obs">Lê as conversas e move os cards no funil da IA, faz a Análise IA dos vendedores e a análise completa das métricas.</span>
          {!anal.temChave && anal.provedor && <span className="ia-falta">Falta a chave</span>}
        </div>
        <div className="ia-slot gasto">
          <span className="ia-slot-eyebrow">Gasto com IA neste mês</span>
          <b>{reais(c.gastoMes.reais)}</b>
          <div className="ia-gasto-l">{c.gastoMes.porModelo.slice(0, 4).map((x) => <span key={x.id}>{x.nome} <i>{reais(x.reais)}</i></span>)}{!c.gastoMes.porModelo.length && <span>Nada ainda.</span>}</div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-h">
          <h3>Escolha o cérebro<span className="panel-sub">os preços são estimativas; o gasto de verdade aparece acima</span></h3>
          <div className="eng-abas" style={{ marginLeft: "auto" }}>
            {[["todos", "Todos"], ["openai", "OpenAI"], ["gemini", "Google"], ["claude", "Anthropic"], ["openrouter", "Outras"]].map(([k, lb]) => <button key={k} type="button" className={filtro === k ? "on" : ""} onClick={() => setFiltro(k)}>{lb}</button>)}
          </div>
        </div>
        <div className="ia-modelos">
          {modelos.map((m) => {
            const t = testes[m.id];
            const eConv = c.conversa === m.id, eAnal = c.analises === m.id;
            return (
              <div key={m.id} className={"ia-modelo" + (eConv || eAnal ? " usado" : "") + (m.temChave ? "" : " sem-chave")}>
                <div className="ia-modelo-t">
                  <b>{m.nome}</b>
                  <span className={"ia-nivel n-" + m.nivel}>{NIVEL[m.nivel] || m.nivel}</span>
                </div>
                <div className="ia-modelo-p">{PROV_CURTO[m.provedor]} · {m.resumo}</div>
                <div className="ia-modelo-precos">
                  <span><b>{reais(m.milConversasBRL)}</b> por mil conversas</span>
                  <span><b>{reaisFino(m.relatorioBRL)}</b> por análise</span>
                </div>
                {!m.temChave && <div className="ia-falta">Falta a chave de {provNome(m.provedor)} (veja abaixo)</div>}
                {t && <div className={"ia-teste" + (t.carregando ? "" : t.ok ? " ok" : " erro")}>{t.carregando ? "Testando…" : t.ok ? `✓ Respondeu em ${(t.ms / 1000).toFixed(1).replace(".", ",")} s: “${t.resposta}”` : "✗ " + (t.erro || "não respondeu")}</div>}
                <div className="ia-modelo-acoes">
                  <button type="button" className={"btn btn-sm" + (eConv ? " btn-on" : "")} disabled={!m.temChave || eConv} onClick={() => salvar({ conversa: m.id, aplicarTodos: todos }, "✓ " + m.nome + " agora conversa com os clientes")}>{eConv ? "Conversando" : "Conversar"}</button>
                  <button type="button" className={"btn btn-sm" + (eAnal ? " btn-on" : "")} disabled={!m.temChave || eAnal} onClick={() => salvar({ analises: m.id }, "✓ " + m.nome + " agora faz as análises")}>{eAnal ? "Analisando" : "Analisar"}</button>
                  <button type="button" className="btn btn-sm" disabled={!m.temChave || (t && t.carregando)} onClick={() => testar(m)}>Testar</button>
                  {m.nivel === "extra" && !eConv && !eAnal && <button type="button" className="ia-link" onClick={() => salvar({ removerExtra: m.id }, "Tirado da lista")}>tirar</button>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="eng-grid2">
        <div className="panel">
          <div className="panel-h"><h3>Chaves das IAs<span className="panel-sub">cada empresa cobra direto na sua conta</span></h3></div>
          <div className="ia-chaves">
            {c.provedores.map((p) => (
              <div key={p.id} className="ia-chave">
                <div className="ia-chave-t">
                  <Ico.chave />
                  <div><b>{p.nome}</b><span>{p.servidor ? "Conectada pelo servidor" : p.colada ? "Colada aqui " + p.colada : "Sem chave"} · pegue em {p.site}</span></div>
                  <i className={p.pronta ? "ok" : ""}>{p.pronta ? "pronta" : "falta"}</i>
                </div>
                <div className="ia-chave-f">
                  <input className="input" type="password" autoComplete="off" placeholder={p.servidor ? "Já tem no servidor (pode deixar)" : "Cole a chave aqui"} value={chaves[p.id] || ""} onChange={(e) => setChaves((k) => ({ ...k, [p.id]: e.target.value }))} />
                  <button type="button" className="btn btn-sm" disabled={!(chaves[p.id] || "").trim()} onClick={async () => { await salvar({ chaves: { [p.id]: chaves[p.id] } }, "✓ Chave salva"); setChaves((k) => ({ ...k, [p.id]: "" })); }}>Salvar</button>
                </div>
              </div>
            ))}
          </div>
          <div className="ia-obs">A chave fica guardada só no servidor desta unidade e nunca aparece inteira na tela. Com a chave do OpenRouter você usa DeepSeek, Grok, Qwen, Mistral, Llama e centenas de outras com uma conta só.</div>
        </div>
        <div className="panel">
          <div className="panel-h"><h3>Buscar mais IAs<span className="panel-sub">catálogo ao vivo do OpenRouter</span></h3></div>
          <form className="ia-busca" onSubmit={buscar}>
            <Ico.busca />
            <input className="input" placeholder="Ex.: deepseek, grok, llama, qwen, mistral…" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <button type="submit" className="btn btn-sm" disabled={buscando}>{buscando ? <span className="spin" /> : "Buscar"}</button>
          </form>
          <div className="ia-achados">
            {achados === null ? <div className="ia-vazio">Procure pelo nome. Só aparecem IAs que sabem usar as ferramentas do CRM (passar pro vendedor, mover card…).</div>
              : !achados.length ? <div className="ia-vazio">Nada encontrado.</div>
              : achados.map((a) => {
                const ja = c.modelos.some((m) => m.id === a.id);
                return (
                  <div key={a.id} className="ia-achado">
                    <div><b>{a.nome}</b><span>{a.fornecedor} · US$ {a.entrada} / US$ {a.saida} por milhão de tokens</span></div>
                    <button type="button" className="btn btn-sm" disabled={ja} onClick={() => salvar({ addExtra: a }, "✓ " + a.nome + " entrou na lista")}>{ja ? "Na lista" : "Adicionar"}</button>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
