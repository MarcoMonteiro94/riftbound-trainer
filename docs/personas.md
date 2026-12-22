# Personas (jogadores simulados do online)

A parte 1/5 (#1315) adiciona **personas** à fila Casual: quando ninguém aparece
em 20–30 s (sorteado), uma persona entra como oponente no servidor online. A
persona não é um bot de "Play vs Bot": os bots Easy, Normal, Hard e Master
continuam fixos e intocados; aqui os nomes são sempre `persona`.

## Catálogo

`src/server/online/personas/catalog.ts` versiona 24 personas (3 para cada um dos
8 decks de torneio de `TOURNAMENT_DECKS`): nick inventado, card back, deck de
torneio, estilo (pesos da heurística), habilidade (0–100, vira ruído), faixa de
tempo por jogada, horário (UTC) em que costuma jogar e chance de recusar
Rematch. Os nicks foram conferidos contra os nomes publicados dos eventos das
fontes em `docs/tournament-decks.md` (lista no teste
`tests/unit/online/personas-data.test.ts`). O nome de deck mostrado é o nick da
persona, nunca o nome do deck de torneio.

## Comportamento

- A persona joga só com a projeção do próprio assento (`botInput`: `view`,
  `legal` do host, `defs` visíveis e `rng` com seed própria). O teste
  `tests/unit/online/personas-hidden.test.ts` falha se uma carta oculta do
  oponente chegar à persona.
- Ritmo de gente (`personaTurnDelayMs`): jogada obrigatória (uma opção legal)
  cai no mínimo da faixa; decisão com mais opções escala até o máximo; o valor
  é limitado pelo relógio de ação do servidor (`ONLINE_ACTION_TIMEOUT_MS`).
- Desiste de partida perdida (oponente a até 2 pontos da vitória e vantagem de
  pelo menos 3), apenas pelo que a própria projeção mostra.
- Responde ao pedido de Rematch depois de um tempinho; às vezes recusa
  (zera os votos, a partida continua encerrada). A recusa é determinística por
  `persona + matchId` e pode ser sobrescrita para testes locais.
- Se o servidor reiniciar ou a sala for reidratada, a persona continua: o
  assento guarda a marca interna no JSON de `online_rooms.seats` (sem
  migration; nunca sai em `RoomView`/`SeatView`/presence/`MatchSnapshot`), o
  `onRoomLoaded`/resume reagenda a próxima jogada.
- Concede, saída, Rematch e espectador usam os mesmos caminhos das salas
  humanas. Presença do assento aparece conectada e nenhum texto da UI afirma
  que é uma pessoa.
- A partida só avança por `applyIntentEnvelope` (strict, persistida); o replay
  e o hash continuam valendo.

## Fila

`QueueService` agenda a entrada da persona no prazo sorteado de 20–30 s para
tickets **Casual** (Ranked não recebe persona nesta parte). Dois humanos sempre
pareiam primeiro (o pareamento normal do `Matchmaker`), cancelar/expirar fecha o
timer sem criar sala e a cota de partidas simultâneas com persona
(`ONLINE_PERSONA_MAX_MATCHES`) cheia deixa o ticket esperando como hoje. A
última persona que o jogador enfrentou não se repete (por conta verificada ou
nome de convidado no processo).

## Configuração (desligado por padrão)

| Variável                                 |           Default | Efeito                                                                   |
| ---------------------------------------- | ----------------: | ------------------------------------------------------------------------ |
| `ONLINE_PERSONAS`                        |               `0` | Ligar a simulação de personas (produção fica igual sem ela)              |
| `ONLINE_PERSONA_MAX_MATCHES`             |               `3` | Cota de partidas simultâneas com persona                                 |
| `ONLINE_PERSONA_WAIT_MIN_MS` / `_MAX_MS` | `20000` / `30000` | Faixa sorteada de espera do ticket Casual antes da persona               |
| `ONLINE_PERSONA_TURN_TIME_SCALE`         |               `1` | Multiplicador da faixa de tempo por jogada (E2E local usa valor pequeno) |
| `ONLINE_PERSONA_REMATCH_REFUSE_RATE`     |             vazio | Override 0..1 da chance de recusar Rematch; vazio usa a da persona       |

As variáveis estão documentadas em `.env.example`.

## Fora desta parte

Identidade/histórico/estatísticas no banco (#1316), persona × persona na
Casual/Ranked (#1317), aprendizado/troca de deck (#1318) e painel de evolução
(#1319).
