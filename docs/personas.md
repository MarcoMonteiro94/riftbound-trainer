# Personas (jogadores simulados do online)

As partes 1–3 (#1315–#1317) adicionam **personas** às filas: quando ninguém
aparece em 20–30 s (sorteado), uma persona entra como oponente na Casual; e um
agendador mantém até N mesas persona × persona jogando sozinhas na Casual e na
Ranked, com o mesmo motor, relógio, histórico e Elo. A persona não é um bot de
"Play vs Bot": os bots Easy, Normal, Hard e Master continuam fixos e intocados;
aqui os nomes são sempre `persona`. A parte 4 (#1318) faz as personas jogarem
com o planejador de turno, aprenderem no modo rápido, ganharem prática e
trocarem de deck sem sair do estilo.

## Catálogo

`src/server/online/personas/catalog.ts` versiona 24 personas (3 para cada um dos
9 decks de torneio de `TOURNAMENT_DECKS`, menos Diana, com 2, e Vex, com 1): id (código interno), card back, deck de
torneio, estilo (`styleId`: faixa dos pesos do planejador; `style`: pesos fixos
da heurística), fidelidade ao deck (`loyalty`, 0–1), habilidade (0–100, vira
chance de erro), faixa de
tempo por jogada, horário (UTC) em que costuma jogar, chance de recusar Rematch
e chance de desistir de partida perdida. O nick que o jogador vê mora só na
tabela `personas` e não se escreve no repositório; o `id` nunca aparece para o
jogador. O servidor lê os nicks junto da preparação de cada partida (e do
Rematch): se a leitura falhar vale o último lido, e sem nenhum a persona não
joga. O nome de deck mostrado é o nome curto da Legend (ex.: "Fiora"). No
histórico, no replay e nas Estatísticas, o nome de um assento de persona sai da
tabela na leitura, também nas partidas antigas.

Habilidades e horários são distribuídos de propósito: cada deck de três tem uma persona
forte (70+), uma média (55–69) e uma fraca (<55), e as janelas UTC de 10–14 h
têm inícios diferentes (0–23) e se sobrepõem. Em qualquer hora do dia há 10+
personas ativas e ao menos duas de cada nível, então nenhum horário entrega só
personas fortes ou só fracas (ver a tabela no fim).

## Comportamento

- A persona joga só com a projeção do próprio assento (`botInput`: `view`,
  `legal` do host, `defs` visíveis e `rng` com seed própria). O teste
  `tests/unit/online/personas-hidden.test.ts` falha se uma carta oculta do
  oponente chegar à persona.
- Ritmo de gente (`personaTurnDelayMs`), determinístico por persona + matchId +
  seq: jogada obrigatória (uma opção legal) cai no mínimo da faixa; decisão
  comum sorteia qualquer ponto da faixa com mais peso perto do meio (triangular);
  decisão difícil (7+ opções) tem ~8% de chance de pensar 2x a 3x o máximo;
  ação que continua a anterior no mesmo turno da própria persona leva 40%–60%
  do máximo. Tudo é limitado abaixo do relógio de ação do servidor
  (`ONLINE_ACTION_TIMEOUT_MS`).
- Desiste só no turno da própria persona, com o oponente a 1 ponto da vitória
  (7 de 8) e 4+ pontos de vantagem (ex.: 7 x 3), e nem sempre: a chance é por
  persona (`surrenderChance`) com sorteio determinístico por persona + matchId.
  6 x 3 continua jogando; usa só o que a projeção mostra. **Só nas mesas de
  personas**: contra uma pessoa ela não desiste (ver abaixo).
- Responde ao pedido de Rematch depois de um tempinho; às vezes recusa. Quem
  recusa sai da sala de verdade: a marca interna é removida, presença e sala
  mostram o assento desconectado, os votos são limpos e um novo pedido cai no
  caminho de oponente ausente (`Your opponent is not connected...`). A recusa
  é determinística por `persona + matchId` e pode ser sobrescrita para testes
  locais. Uma persona, uma partida por vez, também no Rematch: se ela já está
  jogando em outra sala (sorteada depois do resultado), o pedido é recusado e
  ela sai da sala anterior (`personaLeavesRoom`).
- Se o servidor reiniciar ou a sala for reidratada, a persona continua: o
  assento guarda a marca interna no JSON de `online_rooms.seats` (sem
  migration; nunca sai em `RoomView`/`SeatView`/presence/`MatchSnapshot`), o
  `onRoomLoaded`/resume reagenda a próxima jogada.
- Concede, saída, Rematch e espectador usam os mesmos caminhos das salas
  humanas. Presença do assento aparece conectada e nenhum texto da UI afirma
  que é uma pessoa.
- A partida só avança por `applyIntentEnvelope` (strict, persistida); o replay
  e o hash continuam valendo. Se uma jogada for recusada, a persona tenta de
  novo a mesma jogada (mesma seed) uma vez; na segunda recusa no mesmo seq usa
  `chooseTimeoutIntent` (jogada segura) e registra `persona_intent_rejected` /
  `persona_safe_move` no log, sem laço infinito.

## Vex (#1524)

A Vex é o 9º deck (31ª de 373 no Las Vegas Regional Championship 2026) e não
ganhou persona nova, que exigiria gravar no banco de produção: a persona
`holder` que começava de Diana, o deck mais fraco da medição, passa a começar de
Vex (`formerDeckId` no catálogo). Nick, card back, horário e `ranked_id` não
mudam. Versão já gravada no banco: os pesos aprendidos continuam valendo; se o
deck gravado for Diana, ela joga de Vex mesmo assim (`usableDeckId`), e a troca
de deck não a leva de volta. Versão com outro deck compatível com o estilo
continua com ele até a troca de deck a devolver para a Vex (deck de origem com
menos de 2 personas, o que vale enquanto o deck atual dela tiver 3 ou mais).

Com isso a Vex fica com 1 persona e a Diana com 2, então o piso de 2 por deck não
vale para as duas: se uma das duas da Diana estiver em outro deck com só 2
personas, a Diana fica com 1.

A régua dos bots fixos do admin (`RULER_DECKS`) segue com os 8 decks de antes,
para o histórico das medições continuar comparável.

Uso das cartas pela heurística (72 partidas, seeds da régua, 0 travadas e 0
jogadas ilegais): Astral Heron em campo teve uma segunda carta no mesmo turno em
80 de 95 turnos, Switcheroo melhorou a troca em 16 de 17, Boots of Swiftness deu
27 Moves com [Ganking] e Orianna não atacou nenhuma vez sem gear. Limite
conhecido: o bot nunca ativa o [Empower] de Steel Paws nem de Kharox, mesmo
sendo jogada legal (ex.: Vex em p1 contra Sett, par 0, `seq` 182).

## Contra uma pessoa (#1501)

Vale em Casual e Ranked, em todo jogo de uma melhor de 3, e não muda nada nas
mesas persona × persona.

- **Sem erro proposital**: com a heurística, joga sem ruído (`createStrongBot`):
  os pesos do estilo no deck em que foi medida, os pesos padrão em outro deck.
  Com o planejador, o sorteio do erro (habilidade e prática) não acontece e essa
  é a heurística de base.
- **Não desiste**: a partida perdida de fato é encerrada pelo engine.
- **Quem entra** (`personas/strength.ts`): o grupo das taxas a partir da melhor
  persona do 4º deck mais forte (o que cobre 4 decks), sem repetir a última
  enfrentada. Se ninguém do grupo está livre, entra a mais forte que sobrar. O
  horário só vale quando não tira um deck do grupo. A troca de deck antes dessa
  partida nunca vai para um deck de taxa menor.

A tabela é `src/lib/sim/ai/data/persona-strength.json`, importada só pelo
servidor (lista os ids), e sai de `pnpm personas:strength`: `personas` é a taxa do
deck do catálogo somando as personas dele, `decks` a de cada deck com os pesos
padrão, `strong` o grupo. Régua: heurística padrão sem ruído nos 9 decks de
torneio, assentos trocados e seeds pareadas; 8.190 partidas com a Vex (#1524),
nenhuma travada. A persona da Vex e o deck dela jogaram o dobro de pares.

| deck   | personas (IC95%)  | partidas | pesos padrão (IC95%) | grupo |
| ------ | ----------------- | -------: | -------------------- | ----- |
| vex    | 68,2% (63,8–72,2) |      468 | 67,1% (62,7–71,2)    | forte |
| kennen | 67,2% (63,7–70,6) |      702 | 65,4% (59,1–71,2)    | forte |
| sett   | 54,6% (50,9–58,2) |      702 | 52,6% (46,2–58,9)    | forte |
| fiora  | 50,4% (46,7–54,1) |      702 | 50,4% (44,1–56,8)    | forte |
| azir   | 47,3% (43,6–51,0) |      702 | 44,0% (37,8–50,4)    |       |
| reksai | 46,6% (42,9–50,3) |      702 | 43,6% (37,4–50,0)    |       |
| irelia | 46,0% (42,4–49,7) |      702 | 43,6% (37,4–50,0)    |       |
| nasus  | 39,0% (35,5–42,7) |      702 | 39,7% (33,7–46,1)    |       |
| diana  | 35,7% (31,5–40,1) |      468 | 36,3% (30,4–42,7)    |       |

Com a Vex, o Rek'sai saiu do grupo. O quarto lugar não está separado: os IC95%
de fiora, azir, reksai e irelia se sobrepõem. A persona da Vex venceu de 57,7%
(Kennen) a 78,8% (Rek'sai) contra os outros decks, 52 partidas cada. A medição é
com a heurística, contra a heurística: não diz como o planejador joga a Vex.
Dentro do mesmo deck as personas empatam: em 22 diferenças pareadas só uma fica
fora do zero, no limite (azir, 1,7 ± 1,7 ponto), por isso a linha da persona
soma as do deck. Os pesos padrão ficam perto dos estilos, até 4 pontos abaixo;
a linha do deck continua só com eles porque é o que joga quem trocou de deck.

Medição da #1501 sobre o #1503, decks espelhados e mesma seed nos dois assentos:

- sem erro (estilo sem ruído) contra a persona de hoje (estilo com o ruído da
  habilidade): 53,3% de 480 partidas (IC95% 48,9–57,8). Desde o #1503 o erro só
  escolhe entre jogadas plausíveis e custa pouco: antes dele, tirar o ruído
  valia 62,3%;
- pesos padrão contra o estilo sem ruído: 49,6% de 480 (IC95% 45,1–54,0). O
  estilo não enfraquece.

## Fila

`QueueService` agenda a entrada da persona no prazo sorteado de 20–30 s para
tickets **Casual** e, atrás de `ONLINE_PERSONA_RANKED=1` + migration 0016, para
tickets **Ranked** (desligado por padrão até os pontos das personas estabilizarem).
Dois humanos sempre pareiam primeiro (o pareamento normal do `Matchmaker`),
cancelar/expirar fecha o timer sem criar sala e a última persona que o jogador
enfrentou não se repete enquanto houver outra disponível (por conta verificada ou
nome de convidado no processo). Personas que já estão numa sala em `playing`
ficam fora da escolha, então a mesma persona não joga duas partidas ao mesmo
tempo. Com a cota de partidas simultâneas pessoa × persona
(`ONLINE_PERSONA_MAX_MATCHES`) cheia — ou se não houver persona livre — o ticket
continua na fila e tenta de novo a cada 10 s; cancelar, expirar ou parear com
humano encerra as tentativas. As mesas persona × persona têm cota própria
(`ONLINE_PERSONA_TABLES`) e contam como partidas com persona para a exclusão de
"uma persona, uma partida por vez".

## Catálogo atual (24 personas)

| Id           | Deck inicial                  | Estilo  | Fidelidade | Habilidade | Horário UTC | Chance de desistir |
| ------------ | ----------------------------- | ------- | ---------: | ---------: | ----------: | -----------------: |
| kuroz7       | Kennen – Heart of the Tempest | rusher  |       0.90 |         82 |       00–12 |               0.12 |
| flickerfox   | Kennen – Heart of the Tempest | saver   |       0.35 |         64 |       01–14 |               0.18 |
| RuneRush99   | Kennen – Heart of the Tempest | rusher  |       0.30 |         48 |       02–13 |               0.28 |
| VoidMuncher  | Sett – The Boss               | holder  |       0.92 |         78 |       03–13 |               0.10 |
| BrassBrawler | Sett – The Boss               | holder  |       0.70 |         56 |       04–15 |               0.22 |
| stack4ever   | Sett – The Boss               | saver   |       0.45 |         41 |       05–19 |               0.34 |
| SandCastle   | Rek'sai – Void Burrower       | rusher  |       0.80 |         75 |       06–20 |               0.14 |
| GloomKnight  | Rek'sai – Void Burrower       | rusher  |       0.55 |         60 |       07–17 |               0.17 |
| BorrowedTide | Rek'sai – Void Burrower       | gambler |       0.25 |         44 |       08–20 |               0.26 |
| Zapz1n       | Azir – Emperor of the Sands   | holder  |       0.95 |         80 |       09–20 |               0.11 |
| Sunspire     | Azir – Emperor of the Sands   | holder  |       0.50 |         57 |       10–24 |               0.20 |
| gildedpawn   | Azir – Emperor of the Sands   | saver   |       0.60 |         39 |       11–21 |               0.32 |
| Nyxtral      | Nasus – Curator of the Sands  | holder  |       0.88 |         84 |       12–01 |               0.09 |
| CuratorKid   | Nasus – Curator of the Sands  | holder  |       0.65 |         62 |       13–01 |               0.19 |
| DustJackal   | Nasus – Curator of the Sands  | saver   |       0.40 |         46 |       14–03 |               0.30 |
| TempoBlade   | Fiora – Grand Duelist         | saver   |       0.96 |         86 |       15–01 |               0.08 |
| riposte_gg   | Fiora – Grand Duelist         | saver   |       0.75 |         66 |       16–03 |               0.16 |
| SilverParry  | Fiora – Grand Duelist         | gambler |       0.50 |         50 |       17–04 |               0.25 |
| BladeCadence | Irelia – Blade Dancer         | rusher  |       0.85 |         81 |       18–08 |               0.13 |
| dancinblades | Irelia – Blade Dancer         | rusher  |       0.60 |         59 |       19–08 |               0.21 |
| IoniaOrBust  | Irelia – Blade Dancer         | gambler |       0.20 |         43 |       20–06 |               0.36 |
| MoonlitTilt  | Diana – Scorn of the Moon     | gambler |       0.70 |         79 |       21–09 |               0.12 |
| lunar_lynx   | Diana – Scorn of the Moon     | rusher  |       0.45 |         61 |       22–08 |               0.18 |
| EclipseMain  | Vex – Gloomist                | holder  |       0.30 |         47 |       23–13 |               0.31 |

## Identidade, histórico e estatísticas (#1316)

- `supabase/migrations/0016_personas_1316.sql` cria `personas` (id fixo do
  catálogo, o nick, `ranked_id` UUID fixo e RLS sem policies; nenhuma conta falsa
  no Auth) e adiciona a marca interna `p1_persona_id`/`p2_persona_id` em
  `match_history` (`winner_account_id` pode ser `null` quando a persona vence).
  A reversão está comentada no fim da migration; em produção a migration
  aguarda o OK do Marco.
- O código publicado antes da migration cai no comportamento atual sem erro:
  leituras que citam `personas`/as colunas novas tentam o caminho novo e, se o
  Postgres responder que tabela/coluna não existe, repetem a consulta legada
  (`src/lib/db/schema-compat.ts`).
- Partidas pessoa × pessoa, pessoa × persona e persona × persona entram em
  `match_history`; a API pública nunca devolve a marca. "Seu perfil" mostra o
  nick da persona e as Legends como qualquer oponente. `getGlobalStats`,
  `getMetaOverview`/`getMetaLegendDetail` e a Classificação contam as partidas
  com persona desde o primeiro dia; o filtro `peopleOnly` (só admin, em
  `/api/stats` e `/api/leaderboard`) separa "só pessoas". A tela Estatísticas
  diz: "Stats count online Casual and Ranked matches, including rooms with
  friends. Play vs Bot, practice and hot-seat games stay out."
- `resetMatches` (`src/lib/db/reset-matches.ts`, CLI `scripts/ops/reset-matches.ts`
  via `pnpm reset:matches -- --personas|--all`) zera a Classificação junto:
  `personas` apaga partidas com persona, `ranked_matches` ligadas a elas ou com
  `personas.ranked_id` num assento e `ranked_profiles` das personas; os pontos
  que uma pessoa ganhou ou perdeu contra persona continuam em `ranked_profiles`
  (não recalculamos). `all` apaga também todas as linhas de `ranked_profiles`.
  Contas, perfis, decks e a tabela `personas` ficam intactos. Fora de loopback
  exige `--allow-production`; em produção só roda com o OK do Marco.

## Mesas persona × persona e Ranked (#1317)

- **Agendador** (`src/server/online/persona-tables.ts`, com relógio/scheduler
  injetados pelo host): mantém até `ONLINE_PERSONA_TABLES` mesas persona ×
  persona `playing` ao mesmo tempo (default 2; 0 desliga). Ele usa o mesmo
  `RoomRuntime`/`startMatch`/extensão de persona das salas humanas, então
  motor, projeção, ritmo, intents e persistência são os mesmos. As mesas
  alternam **Casual** e **Ranked** (primeira Casual, depois Ranked, ...).
- **Seleção**: só personas ativas no horário UTC e livres; duas personas
  distintas (`pickPersonaPair`, nunca persona contra ela mesma) e nenhuma
  persona em duas partidas ao mesmo tempo (a seleção exclui quem está em
  qualquer sala `playing`, inclusive pessoa × persona). Uma mesa nova só começa
  quando uma termina, respeitando o teto.
- **Prioridade para pessoas**: enquanto houver qualquer ticket humano esperando
  na fila, nenhuma mesa nova começa. As mesas em andamento seguem até o fim
  normal — não há `concede` artificial, histórico nem Elo forçados por causa da
  fila; os pontos continuam vindo só de partidas jogadas. A vaga de uma mesa que
  termina só é reposta depois que a fila esvazia (a pessoa cancela, expira ou é
  pareada), quando o agendador volta a encher até N. A cota pessoa × persona
  (`ONLINE_PERSONA_MAX_MATCHES`) não conta mesas persona × persona.
- **Ranked**: a identidade de cada persona é o `ranked_id` UUID fixo de
  `personas` na migration 0016 (`PERSONA_RANKED_IDS` em `catalog.ts`, conferido
  contra o SQL em `tests/unit/online/personas-data.test.ts`). A extensão
  `extensions/ranked.ts` resolve o assento de persona para esse UUID e aplica
  `recordRankedMatch` (mesmo Elo, K 32/16, temporada UTC, idempotente por
  `matchId`); a Classificação mostra o nick da persona via join com `personas`.
  Pessoa × persona Ranked fica atrás de `ONLINE_PERSONA_RANKED=1` (default 0).
- **Migration ausente**: nada de persona × persona roda sem a 0016. O store
  responde `personaSchemaReady()` (`select 1 from personas limit 1`; erro
  `42P01`/`42703` = falso); o agendador loga `persona_schema_missing` uma vez e
  não cria mesas; ticket Ranked não recebe persona mesmo com
  `ONLINE_PERSONA_RANKED=1`. A fila humana (Casual e Ranked, pessoa × pessoa e
  o comportamento Casual já existente) continua normal, sem erro.
- **Reinício e Fly**: as salas de mesa guardam a marca `personaId` em
  `online_rooms.seats` (jsonb, como as salas pessoa × persona). O store expõe
  `listPlayingRooms()` (Postgres: `online_rooms ⋈ online_matches` em
  `playing`; memória: mesmo contrato); no boot o agendador reidrata essas salas
  com `findRoom`/`onRoomLoaded` e as personas continuam de onde pararam. O
  servidor da Fly fica sempre ligado (`auto_stop_machines = "off"`,
  `min_machines_running = 1`, #1356), porque uma mesa persona × persona não abre
  conexão (ver `docs/DEPLOY.md`).
- **Reidratação que falha (#1468)**: se a partida não puder ser refeita (regra
  ou carta nova), `findRoom` lança `ReplayDriftError`/`RoomRestoreError` e a mesa
  persona × persona expira na hora no store (`expiresAt` = agora), com o log
  `persona_table_discarded` (`roomCode`, `matchId`), sem resultado, pontos
  Ranked nem histórico; as duas personas ficam livres para a próxima mesa. Erro
  de banco não descarta a mesa: o boot tenta de novo depois. A lista "Live now"
  do admin só mostra mesa com jogada ou criação nos últimos 10 min
  (`LIVE_TABLE_STALE_MS`).
- **Ocupação (#1360)**: persona não tem socket, mas ocupa o assento enquanto a
  partida está `playing`. Espectador que sai, pessoa que cai ou `leave` não
  descartam a sala; contra persona vale a mesma carência de desconexão de 90 s
  entre pessoas, também numa sala reidratada. O agendador só conta mesas que
  estão no runtime e confere de novo a cada 30 s.
- **Jogador plugável**: a jogada sai de um `PersonaPlayer`
  (`planner-player.ts`). O servidor usa o `heuristicPersonaPlayer`, ou o
  `plannerPersonaPlayer` (#1318) com `ONLINE_PERSONA_PLANNER=1` (#1356); o modo
  rápido e o `personas:learn` continuam com o planejador. A heurística também
  joga quando uma busca falha, e a desistência de partida perdida fica fora do
  player. O player pode ser injetado em `RoomManagerOptions.personaPlayer` e em
  `runPersonaFastBatch({ player })`.

## Pausa das mesas com pessoa jogando (#1356)

Com pelo menos uma partida com pessoa em andamento (pessoa × pessoa ou pessoa ×
persona), as mesas persona × persona param: a jogada pendente é cancelada e
nenhuma mesa nova abre. Quando a última acaba, cada mesa retoma do mesmo estado.
A persona que enfrenta a pessoa continua jogando. Sala esperando amigo não conta.
Quem cai segura a pausa só até a carência de desconexão conceder; partida sem
ninguém presente não conta. A mesa pausada não tem prazo de ação nem expira.
Ligada por padrão; `ONLINE_PERSONA_PAUSE_TABLES=0` desliga. Quem assiste a uma
mesa pausada vê o tabuleiro parado, sem aviso.

## Ritmo das mesas e CPU (#1453)

`ONLINE_PERSONA_TABLE_TIME_SCALE` (padrão `1`) multiplica o tempo por jogada só
quando os dois assentos são personas; vale junto com
`ONLINE_PERSONA_TURN_TIME_SCALE`, e a persona que enfrenta uma pessoa não muda
de ritmo. `2` faz as mesas jogarem com metade da frequência.

CPU por jogada de persona, partidas e seeds fixas (`scripts/bench/persona-moves.ts`):
rode o bench empacotado nas duas versões e compare; `--hashes=arquivo` grava o
hash da sequência de intents de cada partida, para conferir que um ganho de
desempenho não mudou jogada nenhuma.

## Modo rápido e calibração (#1317)

`pnpm personas:fast -- --games=1104 --seed=1 --mode=ranked` (`tools/persona-arena.ts`

- `src/server/online/personas/fast.ts`) joga lotes persona × persona sem espera
  (sem timers de jogada), com seeds determinísticas por par/índice, pares
  balanceados (276 pares × 4 ciclos, alternando assentos) e o mesmo jogador
  plugável. Cada partida terminada é gravada com a mesma marca interna
  (`p1_persona_id`/`p2_persona_id`; em Ranked também `recordRankedMatch` com os
  `ranked_id`) no `MemoryOnlineStore` (default) ou em Postgres (`--store=postgres`
  com `DATABASE_URL`/`--database-url`; fora de loopback exige `--allow-production`
  explícito, a mesma trava do `reset:matches`, e produção só com o OK do Marco);
  `--out` grava o relatório JSON, `--jsonl` as partidas, `--start` fatia lotes
  entre até 4 processos. `--now` fixa a base dos timestamps (lotes fatiados
  ficam iguais); sem ele, a base é o horário atual menos (`--start` + `--games`)
  segundos, para nenhuma partida terminar no futuro. Rodar com `nice -n 10` no PC
  compartilhado. O relatório traz vitórias por deck e por persona, a ordem
  dos decks contra a colocação dos torneios e os pontos Ranked quando o lote é
  gravado. Os números do lote de referência (1.104 partidas) e a medição de CPU e
  memória do processo do servidor com 2 mesas de personas + 1 partida entre
  pessoas estão em [`docs/personas-calibration-1317.md`](./personas-calibration-1317.md).

## Erro plausível (#1489)

O ruído da heurística (personas, `facil` e `normal`) só erra entre jogadas
plausíveis (`plausibleMistake` em `src/lib/sim/ai/heuristic.ts`): havendo jogada
que vale mais que não fazer nada, o sorteio fica entre as de nota positiva que
chegam a 40% da melhor (`PLAUSIBLE_SHARE`); sem nenhuma, joga a melhor. Assim o
bot não recusa um benefício de graça, não mira a própria carta com um efeito
ruim nem joga resposta sem alvo que preste. A escala do ruído
(`MAX_PERSONA_NOISE`) não mudou. Números em
[`docs/personas-mistakes-1489.md`](./personas-mistakes-1489.md).

## Planejador de turno no servidor (#1318)

`ONLINE_PERSONA_PLANNER` diz onde o planejador entra: `0` (padrão) em lugar
nenhum, `people` só contra pessoas, `1` em todas as partidas (#1501).

A persona joga com `createTurnPlanner` (#1329), orçamento 120
(`TURN_PLANNER_BUDGETS.small`) nas mesas, com os pesos da versão atual dela. Os níveis do
"Play vs Bot" não mudam. A habilidade vira **erro**: a cada jogada com 2+ opções,
um sorteio determinístico por persona + partida + seq troca o planejador por uma
jogada da heurística com ruído alto. O ritmo de gente (`personaTurnDelayMs`) não
muda.

Uma decisão do planejador pode levar mais de 1 s, então ela nunca roda de uma vez:
`search-queue.ts` consome o gerador `search` em fatias de até ~8 ms, devolvendo
o event loop entre elas, com **uma fatia por vez no processo**. Busca de sala
com pessoa passa na frente (#1356), inclusive de uma busca de mesa já começada,
que fica suspensa. Toda busca tem prazo desde o pedido: 4 s nas mesas
(`PERSONA_SEARCH_DEADLINE_MS`) e 12 s em sala com pessoa
(`PERSONA_PEOPLE_SEARCH_DEADLINE_MS`), ou metade do relógio de ação se for menor.
Vencido, ela é cancelada e a heurística do estilo joga (log
`persona_search_deadline`). A busca começa
quando o estado chega e a jogada entra quando o tempo de gente vence (o que
demorar mais); uma mudança de estado cancela a busca. O planejador pausa também
entre os dry runs dos intents legais (`pauseInLegal`, `legalIntentSteps` no
engine; mesma lista, mesma ordem), senão um único passo passava de 400 ms.

### Contra pessoa (#1501)

Orçamento 480 (`ONLINE_PERSONA_PLANNER_BUDGET`) e teto de 8 s por decisão
(`PERSONA_PEOPLE_TIME_LIMIT_MS`; no máximo dois terços do prazo): vencido, vale a
melhor jogada vista. O servidor injeta o relógio; o planejador continua puro.

O teto é um freio, não o ritmo (#1499). Com 2 s ele cortava justamente os turnos
cheios: o servidor é cerca de 2,6 vezes mais lento que a máquina de
desenvolvimento, então 2 s lá valiam 0,77 s aqui, e a jogada que saía era a da
linha curta, sem deixar rastro no log. Todo corte agora aparece como
`persona_search_time_limit`, com a duração, as jogadas simuladas e o `seq`.

A busca também não desiste em silêncio (#1521). Quando o planejador entrega a
jogada à heurística sem ser por desenho (mulligan, decisão pendente e jogada
única são), o servidor registra `persona_search_fallback` com `seq`, motivo
(`determinize`, `engine`, `budget` ou `no_plan`) e a mensagem do erro, sem nick.
O pool do oponente é um palpite pela Legend: sem carta com Hidden para uma
Facedown, sorteia entre as que as cores da Legend permitem; com menos cartas que
as ocultas (Main Deck acima de 40), repete a lista.
Limite conhecido: contra uma Legend fora dos decks de torneio o palpite é a união
das 8 listas, com cartas de cores que o oponente não joga (a busca roda, mas
prevê pior).

Três travas em `search-queue.ts` devolvem a jogada à
heurística sem ruído, para a partida das outras pessoas não parar:

- **limite**: com `ONLINE_PERSONA_MAX_SEARCHES` (2) buscas pendentes, a seguinte
  nem começa (`busy`). A de sala com pessoa só conta outras de salas com pessoa;
- **sem CPU ou atrasado**: se uma volta da fila passa mais de 40 ms parada
  (parede menos CPU do processo, o processo sem cota) ou a busca espera mais de
  100 ms pela vez no event loop (outro trabalho na frente), ela é cortada
  (`stalled`);
- **prazo**: os 12 s acima.

As duas primeiras aparecem no log como `persona_search_dropped` com o motivo.

## Estilo fixo (#1318)

Cada estilo tem uma faixa fechada por peso (`src/server/online/personas/style.ts`);
a versão 0 é o meio da faixa e o aprendizado nunca sai dela. Os pesos da
heurística (`Persona.style`) ficam fixos.

| Estilo  | Joga para       | point   | hold    | unit      | hand      | unusedEnergy | response | pressure |
| ------- | --------------- | ------- | ------- | --------- | --------- | ------------ | -------- | -------- |
| rusher  | atacar cedo     | 5,5–8   | 3–5     | 0,25–0,55 | 0–0,08    | 0,25–0,55    | 0,5–1    | 0,5–1,5  |
| holder  | segurar campo   | 3,5–5,5 | 4,5–7   | 0,45–0,85 | 0,02–0,12 | 0,15–0,4     | 0,9–1,4  | 0        |
| saver   | guardar recurso | 3,5–5   | 3–5     | 0,55–0,95 | 0,15–0,5  | 0,02–0,2     | 1–1,6    | 0        |
| gambler | arriscar        | 6–9     | 2,5–4,5 | 0,2–0,5   | 0–0,1     | 0,2–0,5      | 0,2–0,7  | 0        |

### Termos de cada estilo (#1354, #1476)

Reescalar os pesos da tabela acima quase não muda jogada: eles puxam todos para
o mesmo lado (ponto, campo, unidade). O que distingue os estilos são termos que
trocam uma coisa por outra. Todos valem 0 no padrão do planejador, e cada estilo
liga só os seus (`src/lib/sim/ai/turn-style.ts`):

| Peso       | O que paga (ou cobra) no fim do turno                                              | rusher  | holder  | saver   | gambler |
| ---------- | ---------------------------------------------------------------------------------- | ------- | ------- | ------- | ------- |
| `pressure` | por Might posta em jogo no turno ou movida para um campo não controlado            | 0,5–1,5 | 0       | 0       | 0       |
| `guard`    | por Might inimiga que um campo nosso segura                                        | 0       | 0,6–1,4 | 0       | 0       |
| `caution`  | cobra por Might nossa num campo que o oponente consegue tomar                      | 0       | 0,4–1,2 | 0,5–1,5 | 0       |
| `reserve`  | por Energy guardada para uma carta [Action] ou [Reaction] da mão que dá para pagar | 0       | 0       | 0,6–1,2 | 0       |
| `risk`     | por Might movida para um campo com unidades inimigas                               | 0       | 0       | 0       | 0,4–1,2 |

Os termos são do planejador: com a heurística no servidor
(`ONLINE_PERSONA_PLANNER=0`, o padrão) eles não mudam jogada.

Com `pressure`, `guard` ou `risk` ligados, o maior movimento de cada tipo a cada
campo também vira candidato da busca. Versão gravada antes destes pesos continua
válida: o que falta vira o meio da faixa do estilo.

A medida do turno do primeiro ataque está em
[`personas-learning-1354.md`](./personas-learning-1354.md); a de jogadas mudadas
e vitórias por estilo, em [`personas-styles-1476.md`](./personas-styles-1476.md).

Legends compatíveis (a troca de deck só sai daqui):

| Legend                        | rusher | holder | saver | gambler |
| ----------------------------- | :----: | :----: | :---: | :-----: |
| Kennen – Heart of the Tempest |   x    |        |   x   |         |
| Sett – The Boss               |        |   x    |   x   |         |
| Rek'sai – Void Burrower       |   x    |        |       |    x    |
| Azir – Emperor of the Sands   |        |   x    |   x   |         |
| Nasus – Curator of the Sands  |        |   x    |   x   |         |
| Fiora – Grand Duelist         |        |        |   x   |    x    |
| Irelia – Blade Dancer         |   x    |        |       |    x    |
| Diana – Scorn of the Moon     |   x    |   x    |       |    x    |
| Vex – Gloomist                |        |   x    |       |         |

## Aprendizado, versões e troca de deck (#1318)

**Versões** (`versions.ts`, tabela `persona_versions`, migration 0017): pesos,
deck, data, motivo e a versão anterior. A versão 0 é o catálogo e não é gravada.
Voltar para a anterior grava uma cópia dela
(`pnpm personas:learn -- --store=postgres --rollback=<id>`; `--history=<id>`
lista). Deck fora do estilo ou desconhecido numa linha gravada é ignorado.

**Aprendizado** (`learning.ts`, só `pnpm personas:learn`, nunca no servidor),
regra da #1354:

1. Cada rodada muda 1 ou 2 pesos. O passo começa em metade da largura da faixa,
   cai pela metade a cada aceitação e a cada 4 recusas, até 1/8.
2. Descarte barato: variação e versão atual escolhem em 80 posições fixas
   gravadas (com pelo menos duas jogadas reais); quem muda menos de 5% das escolhas é descartado sem jogar.
3. Pares com o mesmo embaralho e RNG, um de cada lado. Só contam os pares em que
   a variação venceu as duas ou perdeu as duas. Aceita com pelo menos 30 desses
   pares e o IC95% (Wilson) da proporção inteiro acima de 50%, nas seeds de
   ajuste **e** de novo em seeds de confirmação.

Padrão: 400 + 400 partidas por variação; `--apply` exige 200 + 200. Parar cedo só
recusa (claramente pior, ou já sem como chegar a 30 pares). O relatório estima
`gamesMissing`, as partidas que faltariam mantidas as taxas observadas; para
ampliar a amostra de uma variação sem olhar o mesmo resultado duas vezes, rode
com outra `--seed`. `--state=<dir>` guarda partidas e descartes (retoma e fatia
com `--shard=i/n`, `--max-minutes`, `--replay-only`); sem `--apply` nada é
gravado. `--style-check=N` mede o turno do primeiro ataque de rusher × saver.
Nunca rodar com `NODE_ENV=production` (#1359). Trava de banco igual à do
`personas:fast` (`--allow-production`). `personas:fast` usa a versão atual de
cada persona. Rodadas:
[`personas-learning-1354.md`](./personas-learning-1354.md) e
[`personas-learning-1318.md`](./personas-learning-1318.md).

**Antes de cada partida** (`persona-profiles.ts`) o servidor lê a versão atual e
a prática e grava o perfil já no assento; a partida inteira usa esse perfil. São
idas ao banco, então rodam fora da fila de controle (Find match, criação de sala
e pareamento entre pessoas não esperam, #1356), com a persona reservada e um
limite total de 1,5 s: estourou, ela joga com o catálogo. As Estatísticas só são
lidas quando a troca de deck é possível (12+ partidas seguidas com o deck). No
Rematch o perfil é lido antes do voto da persona; sem resposta, vale o anterior.

- **Prática**: deck novo começa com +20 pontos de chance de erro, que caem em
  linha até zero em 30 partidas com ele (o deck do catálogo já conta como
  treinado).
- **Troca de deck** (`deck-switch.ts`), só ao montar uma sala nova (nunca no
  meio de uma partida nem no Rematch): depois de 12+ partidas seguidas com o
  deck, se outra Legend compatível ganha 5+ pontos a mais nas partidas da
  temporada (mínimo 20, sem espelhos). A vontade cresce com a sequência ruim e
  a diferença, e a fidelidade a reduz; o sorteio é determinístico por persona +
  última partida. Nick, lugar no catálogo, avatar e card back não mudam com ela.
- **Data de corte** (#1479, `BOTS_IMPROVED_AT` em `deck-switch.ts`): a sequência,
  os resultados próprios e as vitórias por Legend que decidem a troca só contam
  partidas terminadas dali em diante; a prática continua contando tudo. Avançar
  a data para o momento do deploy sempre que uma melhoria dos bots que muda o
  desempenho dos decks chegar à produção (senão as derrotas antigas mantêm um
  deck abandonado). Valor atual: 2026-12-25 01:41 UTC, a publicação do #1503.
- **Personas por deck** (#1479): de 2 a 5. Deck com 5 não recebe ninguém e
  ninguém sai de um deck que ficaria com menos de 2. Quem está fora do deck do
  catálogo volta a ele, sem esperar as 12 partidas, ao montar a próxima sala:
  quando o de origem tem menos de 2 ou quando o atual passou de 5 e o de origem
  tem vaga. A contagem é o deck atual das 24 (última versão; sem versão, o
  catálogo), lida numa consulta. Contar, decidir e gravar passam por uma fila em
  memória; sem a contagem em 1,5 s a persona joga com o deck que já tinha.

**Migration ausente**: sem a 0017 (ou a 0016) o servidor joga com o catálogo,
sem trocar de deck nem gravar; `personas:learn --apply` recusa. A 0017 e o
servidor novo em produção aguardam o OK do Marco.

## Configuração (desligado por padrão)

| Variável                                 |           Default | Efeito                                                                                                       |
| ---------------------------------------- | ----------------: | ------------------------------------------------------------------------------------------------------------ |
| `ONLINE_PERSONAS`                        |               `0` | Ligar a simulação de personas (produção fica igual sem ela)                                                  |
| `ONLINE_PERSONA_PLANNER`                 |               `0` | Planejador de turno no servidor: `0` nunca (heurística), `people` só contra pessoas, `1` em todas (#1501)    |
| `ONLINE_PERSONA_PLANNER_BUDGET`          |             `480` | Jogadas simuladas por decisão do planejador contra uma pessoa                                                |
| `ONLINE_PERSONA_MAX_SEARCHES`            |               `2` | Buscas do planejador ao mesmo tempo; acima disso a heurística joga (`0`: sempre a heurística)                |
| `ONLINE_PERSONA_MAX_MATCHES`             |               `3` | Cota de partidas simultâneas pessoa × persona (mesas persona × persona não contam)                           |
| `ONLINE_PERSONA_TABLES`                  |               `2` | Mesas simultâneas persona × persona (0 desliga; alternam Casual/Ranked; exige migration 0016 para a Ranked)  |
| `ONLINE_PERSONA_RANKED`                  |               `0` | Permitir Ranked entre pessoa e persona (default desligado até os pontos estabilizarem; exige migration 0016) |
| `ONLINE_PERSONA_WAIT_MIN_MS` / `_MAX_MS` | `20000` / `30000` | Faixa sorteada de espera do ticket antes da persona                                                          |
| `ONLINE_PERSONA_TURN_TIME_SCALE`         |               `1` | Multiplicador da faixa de tempo por jogada (E2E local usa valor pequeno)                                     |
| `ONLINE_PERSONA_TABLE_TIME_SCALE`        |               `1` | Multiplica o tempo por jogada só nas mesas persona × persona (maior = mesas mais lentas e menos CPU)         |
| `ONLINE_PERSONA_REMATCH_REFUSE_RATE`     |             vazio | Override 0..1 da chance de recusar Rematch; vazio usa a da persona                                           |

As variáveis estão documentadas em `.env.example`.

## Painel de evolução (#1319)

`/admin/personas?tab=evolution`, só o admin; a aba "Matches" continua abrindo
primeiro. A rota `GET /api/admin/personas/evolution` lê `readPersonaEvolution`
(jogador no ar: heurística) e monta a tela em
`src/app/admin/personas/evolution-view.ts`; o cliente só desenha, e os textos
que nomeiam persona chegam na resposta (`pnpm check:bundle`).

- **Frase do topo:** média, entre as personas com medição completa, da mudança
  desde a primeira versão medida (cada uma pesa igual; quem joga as mesmas
  partidas entra como zero). "improving" só com a margem inteira acima de zero,
  "getting worse" só com ela inteira abaixo; senão "Too early to tell".
- **Margem da mudança:** a diferença pareada do servidor quando ela é contra o
  começo; senão duas amostras independentes (Newcombe), que dá margem maior.
  No histórico de uma persona, versão sem pareada aparece como "Can’t compare".
- **Sem comparação:** sem a 0019/0020 ou vazias, "No measurements yet"; uma
  rodada sem versão que jogue diferente, ponto de partida; medição incompleta
  (menos de 8 decks, partidas ou bots) fica fora, com aviso.
- **Régua nova:** a série recomeça e o aviso diz qual bot mudou, ou se foram os
  decks ou as seeds (a impressão digital não diz qual deck); a anterior fica em
  `?ruler=`.

A linha de cada persona mostra deck, arte e número da versão medida; uma versão mais nova sem medição aparece como `vN not measured`. Nas tabelas e gráficos por bot, a rodada que não mediu o bot fica vazia (`–`), sem deslocar as datas.

## Revisar as jogadas de uma partida (#1531)

`pnpm personas:review -- --replay=<arquivo.json> --seat=p1|p2 [--json]` lê um replay
(`matchReplaySchema`), refaz a partida e aponta as jogadas suspeitas do assento. É local: sem
banco e sem rede. Numa Bo3, cada jogo é um replay.

Em cada decisão com mais de uma opção, o planejador contra pessoas é perguntado só com a
projeção do assento, no orçamento de produção (480) e com 10x, sem teto de tempo. Se a jogada
feita difere da busca longa, as duas são jogadas até o fim em continuações pareadas (heurística
nos dois lados) e sai a diferença de vitórias em pontos percentuais, com IC95% (Agresti e Min).
Sem busca, são marcados: turno encerrado com carta ou habilidade pagável (Add não conta),
Standard Move que vencia a partida e não foi feito, e Reaction guardada num Showdown de um campo
que o assento perdeu em seguida. A lista traz primeiro as perdas com o intervalo acima de zero,
depois a diferença.

Limites do método:

- Cada decisão é buscada do zero, com os pesos do catálogo (não os aprendidos, que ficam no
  banco) e sem o plano guardado do turno: a produção pode ter seguido um plano anterior.
- Mulligan e decisões pendentes são da heurística nos dois orçamentos (limite do planejador).
- As continuações re-sorteiam só o que o assento não viu (mão, decks e Facedown), com as cartas
  que de fato sobraram nas listas do replay; o planejador não vê esse estado.
- Para caber em 10 minutos, uma comparação em que a jogada da busca não está ganhando na metade
  das continuações para ali, e as continuações validam só a jogada escolhida pela heurística.
- `--persona=<id>` escolhe o estilo; sem ele, vale a primeira persona do catálogo com o deck.
- A saída não tem nome de jogador.

## Fora desta parte

Limite conhecido do planejador
(#1329): decisões pendentes e o setup ficam com a heurística.
