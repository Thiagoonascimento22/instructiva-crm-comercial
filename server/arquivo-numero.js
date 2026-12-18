// v3.7.2: "zerar" um número oficial sem perder nada.
// Tira do CRM as conversas de um número (guardando uma cópia num arquivo ao lado do banco) e sabe trazer de volta.
// É manutenção: só responde com a chave da ponte (x-ponte-chave). Enquanto ninguém chamar, nada muda.
//  - sem "confirmar": só mostra o que faria (simulação)
//  - conversas da IA e da ponte nunca saem; com disparo rodando/agendado nesse número, recusa
import fs from "fs";
import path from "path";

export function instalarArquivoNumero({ app, db, salvar, dataDir, chaveOk }) {
  const guarda = (req, res, next) => (chaveOk(req) ? next() : res.status(403).json({ error: "chave errada" }));
  const final4 = (s) => String(s || "").replace(/\D/g, "").slice(-4) || "x";
  const numeroPorPid = (pid) => (db.oficial.numeros || []).find((n) => n.phoneNumberId === String(pid || "") && !n.ponte) || null;
  const conversasDo = (n) => Object.values(db.waChats || {}).filter((ch) => ch && ch.canal === "oficial" && ch.numeroOficialId === n.id && !ch.eng && !ch.ponte);
  const disparosVivos = (n) => (db.oficial.campanhas || []).filter((c) => c && c.numeroId === n.id && !["concluida", "parada", "erro"].includes(c.status) && (c.status === "agendada" || (c.pendentes || []).length > 0));

  app.post("/api/manutencao/arquivar-numero", guarda, (req, res) => {
    try {
      const b = req.body || {};
      const n = numeroPorPid(b.phoneNumberId);
      if (!n) return res.status(404).json({ error: "número não encontrado nesta unidade" });
      const lista = conversasDo(n);
      const porDono = {};
      for (const ch of lista) { const k = ch.vendedorNome || (ch.vendedorId ? "(sem nome)" : "sem dono"); porDono[k] = (porDono[k] || 0) + 1; }
      const vivos = disparosVivos(n);
      const resumo = { numero: n.apelido, conversas: lista.length, abertas: lista.filter((c) => !c.encerrado).length, porDono, disparosRodando: vivos.length };
      if (!b.confirmar) return res.json({ ok: true, simulacao: true, ...resumo });
      if (vivos.length) return res.status(409).json({ error: "tem disparo rodando ou agendado nesse número", ...resumo });

      const ids = new Set(lista.map((c) => c.id));
      const wamid = {};
      for (const [w, cid] of Object.entries(db.oficial.wamidChat || {})) if (ids.has(cid)) wamid[w] = cid;
      const antes = { apelido: n.apelido || "", vendedorId: n.vendedorId || null };
      const nome = `arquivo-conversas-${final4(n.numero)}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      const arq = path.join(dataDir, nome);
      fs.writeFileSync(arq + ".tmp", JSON.stringify({ versao: 1, em: Date.now(), numeroId: n.id, phoneNumberId: n.phoneNumberId, antes, conversas: lista, wamidChat: wamid }));
      fs.renameSync(arq + ".tmp", arq);
      // confere a cópia ANTES de tirar qualquer coisa
      const lido = JSON.parse(fs.readFileSync(arq, "utf8"));
      if (!Array.isArray(lido.conversas) || lido.conversas.length !== lista.length) return res.status(500).json({ error: "a cópia não conferiu; nada foi tirado" });

      for (const id of ids) delete db.waChats[id];
      for (const w of Object.keys(wamid)) delete db.oficial.wamidChat[w];
      if (b.semDono) n.vendedorId = null;
      if (b.apelido) n.apelido = String(b.apelido).trim().slice(0, 60) || n.apelido;
      if (!Array.isArray(db.oficial.arquivosNumero)) db.oficial.arquivosNumero = [];
      db.oficial.arquivosNumero.push({ arquivo: nome, numeroId: n.id, conversas: lista.length, em: Date.now(), antes });
      salvar();
      console.log(`[arquivo] ${lista.length} conversas do número ${antes.apelido} guardadas em ${nome} e tiradas do CRM`);
      res.json({ ok: true, arquivadas: lista.length, arquivo: nome, numero: { apelido: n.apelido, semDono: !n.vendedorId } });
    } catch (e) {
      res.status(500).json({ error: String(e.message || e) });
    }
  });

  // traz de volta o que foi guardado (não sobrescreve conversa que já exista com o mesmo id)
  app.post("/api/manutencao/restaurar-numero", guarda, (req, res) => {
    try {
      const b = req.body || {};
      const nome = path.basename(String(b.arquivo || ""));
      if (!/^arquivo-conversas-[\w.-]+\.json$/.test(nome)) return res.status(400).json({ error: "arquivo inválido" });
      const dados = JSON.parse(fs.readFileSync(path.join(dataDir, nome), "utf8"));
      let voltaram = 0, jaExistiam = 0;
      for (const ch of dados.conversas || []) {
        if (!ch || !ch.id) continue;
        if (db.waChats[ch.id]) { jaExistiam++; continue; }
        db.waChats[ch.id] = ch; voltaram++;
      }
      if (!db.oficial.wamidChat) db.oficial.wamidChat = {};
      for (const [w, cid] of Object.entries(dados.wamidChat || {})) if (!db.oficial.wamidChat[w]) db.oficial.wamidChat[w] = cid;
      if (b.devolverNumero && dados.antes) {
        const n = (db.oficial.numeros || []).find((x) => x.id === dados.numeroId);
        if (n) { n.apelido = dados.antes.apelido || n.apelido; n.vendedorId = dados.antes.vendedorId || null; }
      }
      salvar();
      console.log(`[arquivo] restaurado ${nome}: ${voltaram} voltaram, ${jaExistiam} já existiam`);
      res.json({ ok: true, voltaram, jaExistiam });
    } catch (e) {
      res.status(500).json({ error: String(e.message || e) });
    }
  });
}
