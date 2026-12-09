# Instructiva CRM — Comercial

CRM de vendas da Escola Instructiva: caixa de entrada do WhatsApp oficial (Meta),
disparo em massa, Pipeline, vendas, desempenho, agenda, painel da TV e a
**Engenharia de Vendas** (a IA qualifica quem responde aos disparos e passa pro vendedor).

Um código só, dois serviços no Railway:

| Unidade | Empresa | Domínio | Projeto Railway |
|---|---|---|---|
| Toledo (`UNIDADE=toledo`) | Instructiva Cursos | toledo.escolainstructiva.com.br | acceptable-tenderness |
| Jesuítas (`UNIDADE=jesuitas`) | Instructiva Academy | instructiva-crm-comercial-production.up.railway.app | dynamic-healing |

Jesuítas recebe o webhook da Meta e repassa pro Toledo (Números › Integrações › reenvio).

## Como publicar

`git push` no `main` → o Railway publica nos dois serviços (~2 min).
O front é servido do `dist/` que está no repositório: depois de mexer em `src/`,
rode `npm run build` e suba o `dist/` junto. Confira o que está no ar em `/api/versao`
(`versao` = servidor, `pacote` = front, `saude.armazenamento.modo` = arquivo ou postgres).

## Interruptores por unidade

| O quê | Onde | Padrão |
|---|---|---|
| Banco em Postgres | variável `ARMAZENAMENTO=postgres` + `DATABASE_URL=${{Postgres.DATABASE_URL}}` | arquivos (`/data/crm.json`, `/data/waChats.json`) |
| Engenharia de Vendas | tela Engenharia de Vendas › Ligada | desligada |

- **Postgres** (`server/armazem.js`): conversas, leads e índices gravados linha a linha, só o que mudou.
  A marca `/data/ARMAZENAMENTO.json` diz quem é a fonte. Para voltar aos arquivos, tire a variável
  `ARMAZENAMENTO`: o boot exporta o Postgres de volta pros arquivos. Os backups de 10 em 10 min
  (`/data/crm.backup.*.json`) e o diário (`/data/backups/`) continuam nos dois modos.
- **Engenharia de Vendas** (`server/engenharia.js` + `server/ia/provedores.js`): IA escolhida na tela
  (GPT-6 Luna, Gemini ou Claude), prazo de resposta, redistribuição, fila fora do horário, SAIR,
  nota fixada na conversa, aviso no CRM e no WhatsApp pessoal (template de utilidade), métricas.

As vendas ficam sempre em `/data/vendas.json` (arquivo próprio).

## Estrutura

```
server/index.js        servidor, login, banco, backups, rotas gerais
server/armazem.js      banco em Postgres (liga por variável)
server/oficial.js      WhatsApp oficial: números, webhook, caixa, disparo, Pipeline, desempenho
server/engenharia.js   Engenharia de Vendas (IA qualifica e passa pro vendedor)
server/ia/provedores.js Claude / GPT / Gemini numa porta só
server/vendas.js       vendas, metas, painel da TV (/api/vendas/tv)
server/agenda.js       agenda + Google Agenda
server/atendimento.js  análise de atendimento por IA (dono)
server/static/painel-geral.html  painel da TV (/painel-geral, /tv-academy, /tv-todas)
src/                   front (React + Vite)
public/                arquivos estáticos (tv.html, privacidade, ícones)
```

## Teste local (sem tocar na produção)

Os testes usam uma cópia **desarmada** dos dados (sem token da Meta, sem reenvio, sem disparo
pendente) e uma "Meta de mentira" que só guarda o que seria enviado. Nada sai do computador.
Os scripts ficam fora do repositório, em `~/.instructiva-dados/teste/`.
