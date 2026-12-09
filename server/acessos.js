/* ============================================================
   ACESSOS · telas de cada vendedor (v3.3)
   ------------------------------------------------------------
   O gerente escolhe, vendedor por vendedor, quais telas ele vê.
   Sem escolha feita, vale o padrão de antes (o "Acesso dos vendedores"
   do dono em Configurações › Sistema). Gerente vê tudo sempre.
   Guardado em db.oficial.telasVend = { [userId]: { tela: true|false } }
   (só as telas que o gerente mexeu; o resto segue o padrão).
   ============================================================ */

export const TELAS_VEND = [
  { k: "caixa", nome: "Caixa de entrada", desc: "As conversas do WhatsApp (só as dele)" },
  { k: "crm", nome: "Pipeline", desc: "Funil de leads (só os leads dele)" },
  { k: "funilIA", nome: "Pipeline da IA", desc: "Leads que a IA passou pra ele" },
  { k: "agenda", nome: "Agenda", desc: "Compromissos e Google Agenda" },
  { k: "vendas", nome: "Vendas", desc: "Lança as próprias vendas e vê o ranking" },
  { k: "desempenho", nome: "Desempenho", desc: "Métricas e comissão" },
  { k: "disparo", nome: "Disparo", desc: "Disparo em massa pelo número oficial" },
  { k: "analiseia", nome: "Análise IA", desc: "Autoavaliação do atendimento pela IA" },
];
const CHAVES = new Set(TELAS_VEND.map((t) => t.k));

// o padrão de antes, pra ninguém perder (nem ganhar) tela sem o gerente mexer
export function telasPadrao(db) {
  const a = (db.oficial && db.oficial.acessoVend) || {};
  return {
    caixa: true,
    crm: a.crm === true,
    funilIA: a.crm === true,
    agenda: true,
    vendas: a.vendas === true,
    desempenho: a.desempenhoOculto !== true,
    disparo: true,
    analiseia: true,
  };
}

export function telasDoVendedor(db, user) {
  const base = telasPadrao(db);
  if (!user) return base;
  const esc = ((db.oficial && db.oficial.telasVend) || {})[user.id] || {};
  const out = {};
  for (const t of TELAS_VEND) out[t.k] = typeof esc[t.k] === "boolean" ? esc[t.k] : base[t.k];
  return out;
}

export function podeTela(db, user, tela) {
  if (!user) return false;
  if (user.role === "gerente") return true;
  if (user.role !== "vendedor") return false;
  return !!telasDoVendedor(db, user)[tela];
}

export function salvarTelas(db, userId, mudancas) {
  if (!db.oficial) db.oficial = {};
  if (!db.oficial.telasVend || typeof db.oficial.telasVend !== "object") db.oficial.telasVend = {};
  const atual = db.oficial.telasVend[userId] || {};
  for (const [k, v] of Object.entries(mudancas || {})) if (CHAVES.has(k) && typeof v === "boolean") atual[k] = v;
  db.oficial.telasVend[userId] = atual;
  return atual;
}

export function personalizado(db, userId) {
  const esc = ((db.oficial && db.oficial.telasVend) || {})[userId];
  return !!(esc && Object.keys(esc).length);
}
