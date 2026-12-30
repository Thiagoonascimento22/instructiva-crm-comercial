# Instructiva CRM — Comercial

CRM de vendas da Escola Instructiva: caixa de entrada do WhatsApp oficial (Meta),
disparo em massa, vários Pipelines, vendas, desempenho, agenda, painel da TV e a
**Clara dentro do CRM** (a IA qualifica quem responde aos disparos e passa pro vendedor),
com o **Cérebro da IA** (escolha de GPT, Gemini, Claude ou outras pelo OpenRouter) e a
análise completa do comercial feita pela IA.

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
| IA que atende (Clara) | Inteligência › Treinar a IA › Avançado › IA ativa | desligada |
| Pipeline rápido (só baixa o que mudou) | variável `CRM_INCREMENTAL` (`1` liga, `0` desliga) | sem a variável: ligado só em Toledo |
| Senhas embaralhadas no banco | variável `SENHAS_EMBARALHADAS=1` | desligado: grava como antes (o login aceita as duas formas) |
| Conferir a assinatura da Meta no webhook | variável `META_APP_SECRET` (só confere e anota) + `META_ASSINATURA_OBRIGATORIA=1` (passa a recusar) | sem as variáveis: não confere |
| Gerente da unidade sem IA vê e treina a IA da outra | variável `PONTE_IA_GERENTES=1` nas **duas** unidades (com a ponte ligada) + o dono marca o gerente | desligado: nada muda |
| Lista negra (quem xingou não recebe mais disparo) | variável `LISTA_NEGRA=1` em cada unidade (com a ponte ligada, a lista vale pras duas) | desligado: ninguém entra e ninguém é pulado |

- **Postgres** (`server/armazem.js`): conversas, leads e índices gravados linha a linha, só o que mudou.
  A marca `/data/ARMAZENAMENTO.json` diz quem é a fonte. Para voltar aos arquivos, tire a variável
  `ARMAZENAMENTO`: o boot exporta o Postgres de volta pros arquivos. Os backups de 10 em 10 min
  (`/data/crm.backup.*.json`) e o diário (`/data/backups/`) continuam nos dois modos.
- **IA (Clara)** (`server/engenharia.js`, `server/clara/*`, `server/ia/provedores.js`): treinamento,
  base de conhecimento e funil da Clara; prazo de resposta, redistribuição, fila fora do horário, SAIR,
  nota fixada na conversa, aviso no CRM e no WhatsApp pessoal (template de utilidade).
- **IA só de qualificação** (Treinar a IA › SDR e vendedores): com "Só qualifica, não vende" a IA faz as perguntas
  de qualificação uma por vez, não fala de preço e passa o lead; com "Passar sem avisar o cliente" nada é enviado
  na passagem (o vendedor continua a conversa pelo mesmo número). Os dois vêm ligados; fora do horário ou sem
  vendedor livre, ela manda só um "anotei, já continuamos" sem apresentar ninguém.
- **Uma IA por curso** (v3.4.1): cada IA tem o próprio treinamento e materiais; no disparo "com a IA" o gerente escolhe qual
  IA atende (só aparecem as ligadas). A unidade fica "ligada" se alguma IA estiver ativa; cada conversa segue a IA dela.
  No modo "só qualifica", o papel de qualificação vale mais que roteiros de venda do treinamento.
- **Telas da IA mais claras** (v3.4.2): no topo do Treinar a IA ficam os cartões de todas as IAs (qual está sendo treinada,
  qual é a principal, ligada/desligada com interruptor que vale na hora). No disparo, a escolha da IA aparece sempre, com
  as desligadas marcadas, e o botão só libera com uma IA ligada escolhida.
- **Disparo com a IA sempre começa conversa nova** (v3.4.4): não pula quem já está com vendedor; reabre a conversa
  encerrada e, na passagem, devolve o lead pro vendedor que já atendia a pessoa (se estiver no rodízio e com espaço).
- **Prazo do vendedor e horário com almoço** (v3.4.5, Engenharia de Vendas › Regras): o vendedor tem 10 min pra responder,
  contando só dentro do horário (padrão: seg a sex, 08:00–12:00 e 13:30–18:00); se não responder, vai pro próximo da vez.
  Lead que chega fora do horário, ou prazo que bate no almoço/fim do dia, fica com o vendedor que recebeu. A IA agora
  também fala com quem já é aluno (só fica de fora quem pediu pra sair). Os valores antigos ficam em `backupRegrasV345`.
- **Disparo não trava** (v3.4.6): se o servidor reiniciar no meio, a campanha continua sozinha de onde parou (antes
  ficava "rodando" pra sempre). Disparos parados há mais de 6 h ficam "Pausada" (não manda mensagem velha). Erro de
  pagamento/conta da Meta tenta de novo 4x (1 min) e depois pausa SEM tirar ninguém da fila; falta de rede e "vá mais
  devagar" (130429) tentam o mesmo contato de novo. Tempo máximo de espera da Meta: 45 s.
- **Ponte entre as unidades** (v3.5, `server/ponte.js`): a IA (Toledo) distribui um por um entre os ligados de Toledo
  E de Jesuítas. Quem é de Jesuítas recebe a conversa no CRM de Jesuítas (caixa, aviso e card no Pipeline) e responde
  de lá pelo mesmo número da IA; Toledo cuida do prazo (estourou → próximo, de qualquer unidade, e sai da caixa de quem
  perdeu). Em Jesuítas o número da IA vira "número da ponte": só processa conversa que a IA passou pra lá. Se a outra
  unidade não responder, o lead fica com alguém daqui. Variáveis nas DUAS unidades: `PONTE_ATIVA=1` (interruptor),
  `PONTE_CHAVE` (segredo igual nas duas) e `PONTE_URL` (endereço da outra; Toledo é o `…-66e3.up.railway.app`).
- **Painel de distribuição ao vivo** (v3.5, Métricas da IA e "Quem recebe os leads da IA"): quem recebe (liga/desliga
  e leads por rodada, das duas unidades, valendo na hora), quem é a vez, quem está esperando resposta com o tempo que
  falta, atendidos, perdidos no prazo, em aberto, e o que acabou de acontecer. As regras salvam sozinhas.
- **Transferir entre cidades** (v3.5.1): no botão Transferir da conversa, o gerente vê os vendedores de Toledo e de
  Jesuítas. Pra alguém da outra cidade, a conversa vai pro CRM de lá (pela ponte) e a pessoa responde pelo MESMO número;
  dá pra devolver depois. Funciona nos dois sentidos (número de Toledo ou de Jesuítas).
- **Follow-up automático** (v3.6, Métricas da IA › Regras da passagem, vem DESLIGADO): quem parou de responder no meio
  da conversa com a IA ganha uma retomada depois de X horas (padrão 3) e uma última perto de fechar as 24h; só no horário
  do time; se a conversa já tinha terminado a IA não manda nada. **Sugestão da 1ª mensagem**: quando a IA passa o lead, o
  vendedor vê uma mensagem pronta (com o nome dele) em cima da caixa de escrever e só clica em Usar.
- **Segurança** (v3.7): com `SENHAS_EMBARALHADAS=1` as senhas ficam embaralhadas no banco (scrypt); na subida as antigas
  são convertidas e todo mundo continua entrando com a MESMA senha. O login aceita as duas formas, então desligar o
  interruptor não tranca ninguém (mas voltar pra v3.6 depois de embaralhar exige devolver as senhas do backup). O webhook confere a assinatura da Meta (`x-hub-signature-256`) quando
  existe `META_APP_SECRET` (Meta › app › Configurações › Básico › Chave secreta do app): primeiro só confere e anota
  (`GET /api/oficial/webhook-assinatura`), sem barrar nada; com `META_ASSINATURA_OBRIGATORIA=1` passa a recusar o que não
  bate. O repasse de Jesuítas pra Toledo leva a mensagem original e a assinatura junto, então confere nas duas.
- **TV: venda por dia das duas empresas** (v3.7.1, pedido do Celso): no fim da volta do painel da TV (`/painel-geral`,
  `/tv-academy` e `/tv-todas`), depois de "As duas empresas juntas", entra a tela "Venda por dia das duas empresas":
  uma barra por dia do mês com Cursos + Academy somadas, o valor em cima de cada barra (k = mil reais), hoje em
  destaque, a linha da média por dia (dias fechados) e os cartões Vendido no mês / Média por dia / Melhor dia / Hoje.
  Pra deixar a TV parada nela: `?tela=juntasdia&fixa=1`.
- **Zerar um número sem perder nada** (v3.7.2, manutenção): `POST /api/manutencao/arquivar-numero` tira do CRM as
  conversas de um número (as da IA e da ponte ficam) e guarda uma cópia em `/data/arquivo-conversas-<final>-<data>.json`;
  pode deixar o número sem dono (`semDono`) e trocar o nome (`apelido`). Sem `confirmar` só mostra o que faria; com
  disparo rodando ou agendado no número, recusa. `POST /api/manutencao/restaurar-numero {arquivo, devolverNumero}`
  traz tudo de volta. As duas rotas só respondem com a chave da ponte (`x-ponte-chave`); sem chamar, nada muda.
- **Nome igual em todo lugar** (v3.7.3): mudar o nome de alguém em Configurações › Equipe & Acessos (ou o próprio nome)
  muda junto no painel, na TV e nas vendas, inclusive nas antigas. O nome antigo vira apelido: venda que chegar de fora
  com ele cai na mesma pessoa. Pra mostrar um nome diferente só no painel: Vendas › Gerenciar › Equipe & metas.
- **IA vista das duas unidades** (v3.8, `server/ponte.js`): na unidade sem a IA (Jesuítas), o dono marca em
  Configurações › Equipe & Acessos › Editar o gerente: "Vê e treina a IA de Toledo". Esse gerente passa a ter, no próprio
  CRM, Treinar a IA, o Pipeline IA e a conversa inteira de cada lead da IA (com fotos e áudios), tudo buscado na hora em
  Toledo pela ponte, sem login lá. Ele muda o treino (o que a IA sabe e fala, materiais, cursos, dúvidas), mas não liga ou
  desliga IA, não cria nem apaga IA, não mexe no cérebro, não move lead nem responde cliente: Toledo só aceita dele uma
  lista fechada de ações (o resto volta "só dá pra fazer no CRM de Toledo"). Abrir a conversa não marca como lida.
  Na Caixa de entrada › aba IA (v3.8.1) ele vê a lista das conversas da IA de Toledo, ao vivo e só leitura:
  "Com a IA", "Passados" (a IA já passou pro vendedor) e "Todos" (rota `GET /api/ia/caixa`, só gerente).
  Em Toledo os gerentes continuam vendo tudo como antes.
- **Lista negra** (v3.9, `server/listanegra.js`): cliente que xinga ou ofende no WhatsApp entra sozinho e nunca mais
  recebe disparo (campanha, disparo com IA, retomar, redisparar; o modelo avulso pra um lead é recusado). Entra por
  palavrão/xingamento na mensagem (texto ou áudio transcrito, na hora), pela leitura da IA (campo `ofendeu`, mesmo sem
  palavrão) ou à mão pelo gerente. A conversa aberta segue normal. Tela: Disparo › Lista negra (só gerente): ver,
  buscar, tirar quem entrou por engano, pôr número na mão e procurar xingamento nas conversas antigas (mostra antes
  de pôr). As duas unidades trocam a lista pela ponte (na hora e a cada minuto; vale a mudança mais nova de cada
  número). Quem um gerente tirou só volta se xingar de novo depois disso. Fica em `db.listaNegra`.
- **Re-disparo separado** (v3.9.1): "Re-disparar pra quem não respondeu" cria um disparo NOVO na lista
  ("<nome> · redisparo dd/mm", com barra, números e custo próprios; `redisparoDe` aponta pro original e o original
  guarda `redisparos`). Não deixa criar outro enquanto um re-disparo da mesma campanha ainda tem fila. No boot, um
  re-disparo do jeito antigo que estava indo (fila de volta dentro do original já concluído) é separado antes do
  retomar automático, levando junto quem já tinha recebido de novo (números, custo e o vínculo das mensagens).
- **Desligar da empresa** (v3.9.2): Configurações › Equipe › Editar › "Saiu da empresa?". Mostra o que está com a
  pessoa e passa tudo de uma vez pra um vendedor ativo: conversas (abertas e encerradas, com nota), cards do funil
  que não viraram matrícula/ganho, números de WhatsApp em que ela era a dona, listas de entrada, pool do CRM,
  Instagram e disparos com fila. Tira do rodízio, de líder de equipe e desativa o acesso (`desligadoEm`,
  `desligadoPara`). Vendas, pontos e histórico ficam no nome dela. Registro em `db.oficial.desligamentos` (ids de
  tudo que mudou, últimos 20). Rede de segurança: conversa de quem foi desligado que ainda estiver no nome dele vai
  pro herdeiro assim que o cliente escreve.
- **Gerente dono de número** (v3.9.3): cliente novo num número com dono vai direto pro dono também quando o dono é
  gerente que está recebendo leads (no rodízio), ex.: vendedor promovido que continua vendendo. Gerente fora do
  rodízio segue como antes (o número cai no rodízio). Editar o número com um gerente de dono não dá mais
  "Vendedor inválido", e a tela de Números mostra o dono atual mesmo sendo gerente.
- **Cérebro da IA** (Treinar a IA › Cérebro da IA): o cérebro de cada IA (salvo com o treinamento) e o das análises.
  Chaves: `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY` (variável ou
  colada na tela). O OpenRouter dá acesso a DeepSeek, Grok, Qwen, Mistral, Llama etc. com uma chave só.
- **Telas de cada vendedor** (Configurações › Equipe & Acessos, `server/acessos.js`): sem escolha,
  vale o padrão antigo (Configurações › Sistema › Acesso dos vendedores). O servidor também barra.

As vendas ficam sempre em `/data/vendas.json` (arquivo próprio).

## Estrutura

```
server/index.js        servidor, login, banco, backups, rotas gerais
server/armazem.js      banco em Postgres (liga por variável)
server/oficial.js      WhatsApp oficial: números, webhook, caixa, disparo, Pipeline, desempenho
server/engenharia.js   motor da IA: qualifica, passa pro vendedor, métricas, análise completa, cérebro
server/clara/          telas da Clara no CRM: prompt, base de conhecimento, rotas /api/ia/*
server/ia/provedores.js Claude / GPT / Gemini / OpenRouter numa porta só
server/acessos.js      telas de cada vendedor
server/vendas.js       vendas, metas, painel da TV (/api/vendas/tv)
server/agenda.js       agenda + Google Agenda
server/atendimento.js  análise de atendimento por IA (dono)
server/static/painel-geral.html  painel da TV (/painel-geral, /tv-academy, /tv-todas)
src/                   front (React + Vite); src/ia-telas.jsx = Métricas e Cérebro da IA (carrega à parte)
clara/                 mini-app da Clara (build vai pra public/ia → /ia)
public/                arquivos estáticos (tv.html, privacidade, ícones)
```

## Teste local (sem tocar na produção)

Os testes usam uma cópia **desarmada** dos dados (sem token da Meta, sem reenvio, sem disparo
pendente) e uma "Meta de mentira" que só guarda o que seria enviado. Nada sai do computador.
Os scripts ficam fora do repositório, em `~/.instructiva-dados/teste/`.
