# Plano de som e cues — #983 (online, 2 humanos)

Este documento é o plano técnico/UX compartilhado pelas três opções. Ele **não** foi implementado
em produção neste PR; os mockups já implementam uma versão de demonstração (síntese WebAudio,
toggle/volume/haptics persistidos e “Last cue”) para revisão.

## 1. Objetivo

Dar sinais distintos e discretos quando o foco/ação muda para o jogador ou para o oponente, sem
transformar a partida em slot-machine e sem depender de a pessoa estar olhando para um canto da
tela:

- **seu turno começou** (`your-turn`)
- **você tem Priority** (`your-priority`)
- **você tem Focus no Showdown** (`your-focus`)
- **você tem uma decisão para responder** (`your-decision`)
- **o oponente passou** (`opponent-pass`)
- **o oponente jogou / agiu** (`opponent-play`)
- **a chain resolveu** (`chain-resolve`)
- **um Showdown abriu** (`showdown-open`)
- **resultado** (`result-win` / `result-loss`)
- **rematch** (`rematch`)

Nada de som contínuo, música nova ou fala; cada cue é curto (≤ 0,6 s), com ataque rápido e cauda
curta. O volume default é baixo (0,4) e o jogador controla tudo.

## 2. Tabela de cues e gatilhos

Derivação **pura** (sem React/DOM/relógio): `deriveFocusCues(prev, next, ctx)` em
`src/lib/sim/client/online/focus-cues.ts` (ou extensão de `priority-state.ts`), recebendo snapshots
projetados do próprio assento (`prev`/`next`), `legalIntents` do assento, o log projetado
(`LogEntry[]`) e o contexto de rematch. Nada é lido da view do oponente nem do servidor.

| Cue id          | Quando dispara                                                                                 | Fonte/condição                                                                                                                                                                                                                                        | Default | Descrição curta                                                                                                | Haptics (opt-in)   |
| --------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------- | ------------------ |
| `your-turn`     | O turno passa para o assento da tela (fase de jogo: awaken/beginning/channel/draw/main/ending) | `next.turn.turnPlayer === seat && prev.turn.turnPlayer !== seat && next.status.kind === "playing"`; não dispara em setup                                                                                                                              | ligado  | Duas notas subindo (bell)                                                                                      | `[24,70,24]`       |
| `your-priority` | Você recebe Priority na Chain                                                                  | `next.chain.items.length > 0 && next.chain.priority === seat` e `prev.chain.priority !== seat` (transição do holder). Mudança de topo com a prioridade ainda sua é `opponent-play`, não outro `your-priority`. Precedência cede para `your-decision`. | ligado  | Um sino claro (D5 + parcial A5)                                                                                | `[18,60,18]`       |
| `your-focus`    | Você recebe Focus num Showdown sem chain                                                       | `next.showdown !== null && next.chain.items.length === 0 && next.showdown.focus === seat && prev.showdown?.focus !== seat`                                                                                                                            | ligado  | Nota de vidro média (E5 + brilho)                                                                              | `[22,70,22]`       |
| `your-decision` | Há uma decisão pendente **sua**                                                                | `next.pendingDecision?.seat === seat && next.pendingDecision.id !== prev.pendingDecision?.id` (uma vez por `decision.id`)                                                                                                                             | ligado  | Pulso duplo (mais urgente, não alarme)                                                                         | `[30,60,30,60,30]` |
| `opponent-pass` | O oponente passa Priority/Focus e isso não vira um cue pessoal seu                             | Transição de passe do oponente derivada de `prev/next` (ex.: `prev.chain.priority === other                                                                                                                                                           |         | prev.showdown?.focus === other`e o log/estado mostra passe) sem`your-*` de maior precedência no mesmo snapshot | ligado             | Tick grave curto | `[12]` |
| `opponent-play` | O oponente joga uma carta, esconde, ativa habilidade ou move                                   | Entradas novas do log projetado do oponente (`cardPlayed`/hide/ability/move) entre snapshots; agrupar eventos do mesmo snapshot num único tick                                                                                                        | ligado  | Papel/tick muito curto                                                                                         | `[10]`             |
| `chain-resolve` | O topo da chain resolve / a chain encolhe / um Showdown fecha                                  | `next.chain.items.length < prev.chain.items.length` ou `prev.showdown !== null && next.showdown === null`, sem cue pessoal de maior precedência                                                                                                       | ligado  | Nota curta descendo                                                                                            | `[16,50,16]`       |
| `showdown-open` | Um Showdown abre e não é imediatamente o seu Focus (senão `your-focus` cobre)                  | `prev.showdown === null && next.showdown !== null` e `next.showdown.focus !== seat`                                                                                                                                                                   | ligado  | Thrum grave curto                                                                                              | `[40]`             |
| `result-win`    | A partida termina com vitória sua                                                              | `prev.status.kind !== "finished" && next.status.kind === "finished" && next.status.winner === seat`                                                                                                                                                   | ligado  | Arpejo curto resolvido (maior)                                                                                 | `[30,60,30,60,60]` |
| `result-loss`   | A partida termina com derrota sua                                                              | idem, `winner !== seat`                                                                                                                                                                                                                               | ligado  | Duas notas graves descendo                                                                                     | `[60]`             |
| `rematch`       | O oponente vota rematch / a sala fica pronta para revanche                                     | Transição em `rematch.votes`/`RoomView` enquanto você ainda não votou; uma vez por voto/estado                                                                                                                                                        | ligado  | Duas notas suaves                                                                                              | `[20,60,20]`       |

### Precedência, dedupe e baseline

1. **Baseline silenciosa**: o primeiro snapshot após montar a tela, reconectar ou voltar ao foco
   não toca cue nenhum (evita tocar “Your Priority” atrasado ao recarregar). O estado visual
   inicial aparece normalmente; só transições posteriores geram som.
2. **Um cue por snapshot**: se vários eventos coincidem (ex.: decisão + mudança de prioridade),
   toca só o de maior precedência:
   `your-decision` > `result-win`/`result-loss` > `your-turn` > `your-priority` > `your-focus` >
   `showdown-open` > `chain-resolve` > `opponent-pass` > `opponent-play` > `rematch`.
   Exceção consciente: `your-decision` pode ser seguido mais tarde de `your-turn` quando a
   decisão é respondida e o turno continua, porque são snapshots diferentes.
3. **Dedupe por chave**: `decision.id` dispara uma vez; `your-turn` uma vez por troca de
   turnPlayer; `your-priority`/`your-focus` uma vez por transição de holder; `result` uma vez por
   partida; `rematch` uma vez por voto. Janela mínima de coalescência de 120 ms para rajadas de
   snapshots (reconexão/eco).
4. **Opponent plays**: entradas do log do mesmo snapshot são fundidas num único `opponent-play`;
   não dispara para eventos do próprio assento (esses já têm o som da sua ação/jogada, ou não
   precisam de cue).
5. **Espectador**: sem `seat` com controles/`legalIntents`, nunca toca cues. Prática/bot pode
   usar o mesmo derivador com o assento do humano (bot é `other`), se e quando o Marco quiser.

## 3. Síntese WebAudio vs assets

**Recomendação: síntese WebAudio**, sem assets novos no primeiro corte.

- **Por quê**: zero requisição/rede, zero licença (a música atual está desligada pela #848 e há
  só `public/audio/theme.ogg`), latência baixa, volume/controle por cue, fácil de ajustar em
  timbre/duração e de testar por descrição/envelope. Cabe em qualquer deploy local e não pesa no
  bundle além de poucos KB de JS.
- **Como**: um `CuePlayer`/hook cria um `AudioContext` no primeiro gesto e toca receitas curtas de
  osciladores + ganho (envelope attack/decay) e, para ticks, ruído filtrado (buffer curto
  gerado localmente). O master é `prefs.volume * 0.55` (cada receita usa picos ~0.1–0.24), o que
  deixa o default 0.4 confortável em fones/notebook. Sem reverb/delay/panning para não mascarar
  fala (estão no Discord) nem causar fadiga.
- **Timbres por opção** (o mesmo mapa de 11 cues, receitas diferentes):
  - A **Table Bell**: seno/triângulo, notas D maior pentatônico, cauda 0.2–0.5 s.
  - B **Rift Motif**: triângulo/vidro + pluck de ruído, frases de 2–3 notas curtas.
  - C **Wood & Glass**: tick de madeira (band-pass 420–2600 Hz) + ping senoidal curto.
- **Assets opcionais futuros**: se em teste real os timbres não agradarem, dá para trocar as
  receitas por OGG/WAV CC0 em `public/audio/cues/` mantendo o mesmo `CuePlayer` interface e o
  mesmo manifesto de cues (`CUE_META`), com `docs/audio-credits.md` atualizado. O player deve
  continuar injetável para testes (sem `AudioContext` real em unit).
- **Silêncio/limites**: nada de loop; se `document.hidden` ou sem gesto de unlock, não toca nem
  enfileira; em `prefers-reduced-motion` o som continua (é preferência de movimento, não de
  áudio). Autoplay é sempre respeitado.

## 4. Autoplay / unlock

Igual ao padrão do `MusicProvider` (`src/components/audio/MusicProvider.tsx`), mas por cue:

1. Antes do primeiro gesto, `audioContext` não é criado (ou fica suspenso); os controles mostram
   “Audio locked — tap or press any key to unlock cues.”.
2. No primeiro `pointerdown`, `mousedown`, `touchstart` ou `keydown` (listener em `capture`,
   `passive`), cria/retoma o `AudioContext`. Em seguida o status vira “Audio ready.”.
3. Se um cue de estado acontecer antes do unlock, ele **não** é tocado depois (não enfileirar
   sons antigos); a transição visual continua normal. Em uma partida real o primeiro gesto
   acontece no setup/lobby, muito antes do primeiro turno.
4. Mute (`enabled=false`) não cria `AudioContext` e não toca; ao religar, o próximo cue já toca
   (novo gesto naturalmente ocorre no próprio clique do switch).
5. Fechar/recarregar a página não vaza áudio: sem loops, sem osciladores pendentes; opcionalmente
   fechar o contexto no unmount.

## 5. Controles, persistência e independência da música

Chaves propostas (mesmo estilo simples do `music-store.ts`, mas **separadas** de
`riftbound.music.*`; a música segue desligada pela #848 e sem relação):

| Chave localStorage       | Default          | Normalização                                                             |
| ------------------------ | ---------------- | ------------------------------------------------------------------------ |
| `riftbound.cues.enabled` | `true`           | `"false"`/`"off"`/`"0"` = false; qualquer outro/ausente = true           |
| `riftbound.cues.volume`  | `0.4`            | número finito clamp 0–1, arredondado a 2 casas; vazio/inválido = default |
| `riftbound.cues.haptics` | `false` (opt-in) | somente `"true"` liga; ausente = false                                   |

- Store puro com `read*`/`write*`/`subscribe` (evento próprio + `storage`), tolerante a
  `localStorage` indisponível (modo privado): a escolha vale na página, sem lançar.
- UI proposta (desenhada nos mockups): botão 44×44 de alto-falante no header com `aria-label`
  “Sound cues on/muted” e `aria-haspopup="dialog"`; diálogo com:
  - switch `role="switch"` “Sound cues” (44px);
  - `<input type="range">` com label, `<output>` em `%` (44px de altura, accented com
    `--color-primary`);
  - switch “Haptics” em B/C (quando habilitado/implementado; mostrar “Not available on this
    device” se `navigator.vibrate` não existir, em vez de fingir que funciona);
  - status “Audio locked/ready” e “Last cue: …” (para testes sem ouvir);
  - lista de cues com nome, descrição do envelope e botão `Test` 44×44;
  - Close 44×44, Escape fecha, foco preso no diálogo (nativo `<dialog>` ou focus trap) e devolvido
    ao botão que abriu; `aria-expanded` reflete o estado.
- A música (quando voltar um dia) não divide o switch/volume: os dois stores são independentes.

## 6. Testar sem ouvir (e no CI)

- **Unit puro**: `deriveFocusCues` testado como tabela de transições (ver §2), incluindo baseline
  silenciosa, precedência, dedupe, espectador e “opponent-play” agrupado. Store testado com
  localStorage mockado/falho.
- **Player injetável**: o hook/componente recebe um `sink` (`{ play(cue, recipe) }`); nos testes
  unitários o sink grava chamadas sem instanciar `AudioContext`. No browser real, o sink padrão
  cria/retoma o contexto e agenda osciladores; há também um `CustomEvent("riftbound:cue",
{ detail: { cue } })` na `window` e `data-last-cue` no `[data-testid="match-table"]` para
  E2E/observabilidade (os mockups já disparam isso).
- **Diálogo/ajustes**: “Last cue” mostra nome + hora do último cue; `Test` por cue permite conferir
  cada som manualmente no navegador (no mockup já funciona, com volume e mute reais; quem não quer
  ouvir usa o “Last cue”/descrição).
- **E2E**: asserta `data-last-cue`/evento após as transições reais do fixture online
  (`priority-chain-showdown.spec.ts`: turn → decision → priority → resolve → focus → pass focus),
  mais toggle/volume/haptics e reload. O E2E não depende de dispositivo de áudio.
- **Descrição/envelope**: a tabela §2 + receitas em `sound-plan.md` funcionam como “amostra
  escrita”; se um dia entrarem assets, um teste de existência de arquivo + manifesto cobre, e
  `docs/audio-credits.md` registra a licença.

## 7. Haptics (opcional; alternativa sem som no mobile)

- `navigator.vibrate(padrões)` só quando `riftbound.cues.haptics === "true"` e o método existe.
  Feature detection em runtime; em iOS Safari/desktop o switch pode ficar oculto ou desabilitado
  com nota, e o som continua sendo o principal.
- Padrões curtos e distintos (ms): turn `[24,70,24]`, priority `[18,60,18]`,
  focus `[22,70,22]`, decision `[30,60,30,60,30]`, opponent-pass `[12]`, opponent-play `[10]`,
  chain-resolve `[16,50,16]`, showdown-open `[40]`, result-win
  `[30,60,30,60,60]`, result-loss `[60]`, rematch `[20,60,20]`. Não vibrar em espera nem em
  `opponent-play` se o usuário achar incômodo? (manter os mesmos ids por consistência; o teste
  real decide).
- Haptics é **reforço**, não substitui o visual; no desktop o toggle não aparece.

## 8. Acessibilidade, movimento e desempenho

- Um único live region por tela: em A o próprio rail é `role="status" aria-live="polite"` com o
  título/detalhe; em B/C uma região sr-only `role="status" aria-live="polite" aria-atomic="true"`
  anuncia a frase completa. Em C o alerta persistente de decisão é `role="alert"`.
- Nunca depender só de cor/movimento: os três têm ícone + palavra + chip/linha; o contraste dos
  tokens foi medido (≥ 5,71 dark / ≥ 4,57 light nos mockups, falhas 0).
- `prefers-reduced-motion: reduce` remove transform/opacity/box-shadow animados e transições de
  foco, mantendo o estado final estático e legível; o som não é desligado por isso.
- Alvos ≥44×44 em todos os controles (botão de som, switch, range, Test, Close, ação, opções de
  decisão, rail nav); diálogos com foco gerenciado e Escape.
- Performance: sem assets/áudio de rede; síntese sob demanda; nenhum re-render extra no engine;
  animações só em `transform/opacity/box-shadow` (nada de layout) e sem loop; cue idealmente
  calculado em `useMemo`/`useEffect` sobre a view projetada.

## 9. Resumo de perguntas em aberto

- Conjunto default dos 11 cues ou subconjunto (ver README, pergunta 2).
- Haptics opt-in (recomendado) vs ligado por padrão em mobile; mostrar/ocultar quando não
  suportado.
- Aplicar em prática/bot além do online já na primeira entrega.
- Opção visual: A (+ complementos da C), B ou C — decisão do Marco antes de qualquer PR de
  produção.
