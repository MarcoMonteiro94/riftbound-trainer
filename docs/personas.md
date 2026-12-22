# Personas (jogadores simulados do online)

As partes 1–3 (#1315–#1317) adicionam **personas** às filas: quando ninguém
aparece em 20–30 s (sorteado), uma persona entra como oponente na Casual; e um
agendador mantém até N mesas persona × persona jogando sozinhas na Casual e na
Ranked, com o mesmo motor, relógio, histórico e Elo. A persona não é um bot de
"Play vs Bot": os bots Easy, Normal, Hard e Master continuam fixos e intocados;
aqui os nomes são sempre `persona`.

## Catálogo

`src/server/online/personas/catalog.ts` versiona 24 personas (3 para cada um dos
8 decks de torneio de `TOURNAMENT_DECKS`): nick inventado, card back, deck de
torneio, estilo (pesos da heurística), habilidade (0–100, vira ruído), faixa de
tempo por jogada, horário (UTC) em que costuma jogar, chance de recusar Rematch
e chance de desistir de partida perdida. Os nicks foram conferidos contra os
nomes publicados dos eventos das fontes em `docs/tournament-decks.md` (lista no
teste `tests/unit/online/personas-data.test.ts`). O nome de deck mostrado é o
nick da persona, nunca o nome do deck de torneio.

Habilidades e horários são distribuídos de propósito: cada deck tem uma persona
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
  6 x 3 continua jogando; usa só o que a projeção mostra.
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

| Nick         | Deck                          | Habilidade | Horário UTC | Chance de desistir |
| ------------ | ----------------------------- | ---------: | ----------: | -----------------: |
| kuroz7       | Kennen – Heart of the Tempest |         82 |       00–12 |               0.12 |
| flickerfox   | Kennen – Heart of the Tempest |         64 |       01–14 |               0.18 |
| RuneRush99   | Kennen – Heart of the Tempest |         48 |       02–13 |               0.28 |
| VoidMuncher  | Sett – The Boss               |         78 |       03–13 |               0.10 |
| BrassBrawler | Sett – The Boss               |         56 |       04–15 |               0.22 |
| stack4ever   | Sett – The Boss               |         41 |       05–19 |               0.34 |
| SandCastle   | Rek'sai – Void Burrower       |         75 |       06–20 |               0.14 |
| GloomKnight  | Rek'sai – Void Burrower       |         60 |       07–17 |               0.17 |
| BorrowedTide | Rek'sai – Void Burrower       |         44 |       08–20 |               0.26 |
| Zapz1n       | Azir – Emperor of the Sands   |         80 |       09–20 |               0.11 |
| Sunspire     | Azir – Emperor of the Sands   |         57 |       10–24 |               0.20 |
| gildedpawn   | Azir – Emperor of the Sands   |         39 |       11–21 |               0.32 |
| Nyxtral      | Nasus – Curator of the Sands  |         84 |       12–01 |               0.09 |
| CuratorKid   | Nasus – Curator of the Sands  |         62 |       13–01 |               0.19 |
| DustJackal   | Nasus – Curator of the Sands  |         46 |       14–03 |               0.30 |
| TempoBlade   | Fiora – Grand Duelist         |         86 |       15–01 |               0.08 |
| riposte_gg   | Fiora – Grand Duelist         |         66 |       16–03 |               0.16 |
| SilverParry  | Fiora – Grand Duelist         |         50 |       17–04 |               0.25 |
| BladeCadence | Irelia – Blade Dancer         |         81 |       18–08 |               0.13 |
| dancinblades | Irelia – Blade Dancer         |         59 |       19–08 |               0.21 |
| IoniaOrBust  | Irelia – Blade Dancer         |         43 |       20–06 |               0.36 |
| MoonlitTilt  | Diana – Scorn of the Moon     |         79 |       21–09 |               0.12 |
| lunar_lynx   | Diana – Scorn of the Moon     |         61 |       22–08 |               0.18 |
| EclipseMain  | Diana – Scorn of the Moon     |         47 |       23–13 |               0.31 |

## Identidade, histórico e estatísticas (#1316)

- `supabase/migrations/0016_personas_1316.sql` cria `personas` (id fixo do
  catálogo, nick, `ranked_id` UUID fixo e RLS sem policies; nenhuma conta falsa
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
  com `findRoom`/`onRoomLoaded` e as personas continuam de onde pararam. Hoje o
  servidor da Fly para quando não há conexões (`auto_stop_machines = "stop"`,
  `min_machines_running = 0`): uma mesa persona × persona não abre conexão, então
  a máquina pode parar com ela em andamento — a sala fica no Postgres e retoma
  no próximo wake/restart. Para as mesas rodarem sem interrupção é preciso
  `auto_stop_machines = "off"` (ou `min_machines_running = 1`), o que custa uma
  máquina `shared-cpu-1x` 512 MB sempre ligada (ver `docs/DEPLOY.md`).
- **Jogador plugável**: `choosePersonaIntent` delega o movimento a um
  `PersonaPlayer` (`behavior.ts`; default `heuristicPersonaPlayer`, com os pesos
  e ruído da persona; desistência de partida perdida fica fora dele). O player
  pode ser injetado em `RoomManagerOptions.personaPlayer` e em
  `runPersonaFastBatch({ player })`; trocar a heurística pelo planejador de
  turno (#1329) não exige mexer nas salas nem nos bots fixos.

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

## Configuração (desligado por padrão)

| Variável                                 |           Default | Efeito                                                                                                       |
| ---------------------------------------- | ----------------: | ------------------------------------------------------------------------------------------------------------ |
| `ONLINE_PERSONAS`                        |               `0` | Ligar a simulação de personas (produção fica igual sem ela)                                                  |
| `ONLINE_PERSONA_MAX_MATCHES`             |               `3` | Cota de partidas simultâneas pessoa × persona (mesas persona × persona não contam)                           |
| `ONLINE_PERSONA_TABLES`                  |               `2` | Mesas simultâneas persona × persona (0 desliga; alternam Casual/Ranked; exige migration 0016 para a Ranked)  |
| `ONLINE_PERSONA_RANKED`                  |               `0` | Permitir Ranked entre pessoa e persona (default desligado até os pontos estabilizarem; exige migration 0016) |
| `ONLINE_PERSONA_WAIT_MIN_MS` / `_MAX_MS` | `20000` / `30000` | Faixa sorteada de espera do ticket antes da persona                                                          |
| `ONLINE_PERSONA_TURN_TIME_SCALE`         |               `1` | Multiplicador da faixa de tempo por jogada (E2E local usa valor pequeno)                                     |
| `ONLINE_PERSONA_REMATCH_REFUSE_RATE`     |             vazio | Override 0..1 da chance de recusar Rematch; vazio usa a da persona                                           |

As variáveis estão documentadas em `.env.example`.

## Fora desta parte

Aprendizado/troca de deck e a prática com o deck (#1318), o jogador planejador
de turno (#1329) e o painel de evolução (#1319).
