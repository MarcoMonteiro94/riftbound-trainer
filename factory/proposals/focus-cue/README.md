# #983 — Focus cues: som e visualização de foco/turno/prioridade/decisão (online)

Proposta de craft (exploração de design). **Nenhuma mudança de produção foi feita neste PR**:
só documentos, mockups HTML estáticos e screenshots de revisão em `factory/proposals/focus-cue/`.

- Mockup navegável (galeria): [`mockups/index.html`](./mockups/index.html)
- Opção A — Focus Rail: [`mockups/option-a.html`](./mockups/option-a.html)
- Opção B — Spotlight: [`mockups/option-b.html`](./mockups/option-b.html)
- Opção C — Quiet Ledger: [`mockups/option-c.html`](./mockups/option-c.html)
- Plano de som/cues: [`sound-plan.md`](./sound-plan.md)
- Evidências em texto (audit + aria snapshots): [`evidence.md`](./evidence.md)
- Screenshots (24 PNGs): [`screenshots/`](./screenshots/)

Dentro de um mockup, o botão **“Proposal demo”** troca estado (turn / priority / focus / decision
/ waiting / opponent passes / result), opção e tema claro/escuro. O botão de alto-falante no
header abre o desenho proposto de **Sound cues** (toggle, volume, haptics, testar cada cue e
“Last cue” para testar sem ouvir). Use `?capture=1` para esconder os controles de revisão.

## Recomendação curta

**Opção A — Focus Rail**, com dois complementos conservadores da Opção C:

1. o alerta persistente de decisão (`role="alert"`) no host de decisão, para não depender de
   som nem de mudança de foco visual; e
2. o toggle de **Haptics** (opt-in, desligado por padrão, só onde `navigator.vibrate` existir)
   como reforço no celular.

A Opção A é a que melhor resolve o pedido sem roubar protagonismo da mesa: uma faixa de foco
persistente, fina, logo abaixo do header, que existe em todas as larguras (inclusive no celular e
no paisagem, onde o `PriorityNotice` atual some). Ela é uma linha de layout, não um overlay:
nunca cobre cartas/controles, não cria scroll, não tranca estado em animação e mantém o texto
sempre legível com ícone + rótulo + chip. O som entra como o canal principal de atenção
(“table bell” curto e discreto) e o visual confirma de onde veio o som.

## O problema hoje (código atual)

- No online 2 humanos, o único sinal de foco/prio/decisão é o `PriorityNotice`
  (`src/app/online/slots/priority-notice.tsx`) e o texto pequeno do header/placa/chain.
- **No celular e no paisagem o `PriorityNotice` nem aparece**: o CSS
  `src/app/practice/match-table.module.css:568` esconde
  `.panel > .panelSection:not(.sheet)` abaixo de 900px. A pessoa só vê o status curto do header
  (`Turn 3 · Your turn · Main phase`), a placa ativa, o cartão compacto da chain e o botão
  primário — fácil de perder, exatamente como descrito na issue.
- Não há nenhuma infraestrutura de cues. Existe só a música de fundo
  (`src/components/audio/`, `public/audio/theme.ogg`), temporariamente desligada pela #848
  (`MUSIC_ENABLED = false` em `src/components/audio/music-store.ts:5`). Um sistema de cues precisa
  ser separado da música (chaves e volume próprios) e respeitar autoplay.
- A lógica de foco já é pura e testável em
  `src/lib/sim/client/online/priority-state.ts` (`derivePriorityState`, `deriveLifecycleWaiting`,
  `deriveLifecycleResult`) e a mesa já tem bons encaixes: `PlayerPlate` ativo, `ChainPanel`,
  `DecisionHost`, `MatchHeader`, `toasts` e `slotContext` centralizado em
  `src/app/online/slots/online-room-slots.tsx`.

## Design brief (do `DESIGN.md`)

- **Público**: jogadores de Riftbound, de aprendendo a competitivo; notebook e celular com o
  mesmo peso; partida online com 2 humanos (o caso desta issue).
- **Voz**: UI em inglês, vocabulário oficial do jogo (Turn, Main phase, Priority, Focus, Chain,
  Showdown, Decision, Might, etc.); textos curtos e diretos.
- **Mood**: ferramenta limpa e focada, em que as cartas são a estrela; toques temáticos só nos
  momentos fortes. Nunca SaaS genérico, slot-machine, neon gamer, nem marca da Riot.
- **Marca/tokens**: “Rune gold” (gold `--color-primary` #d6a446 dark) sobre petróleo escuro
  (`--color-bg` #0f171c); dark é o padrão e light existe e deve funcionar; Archivo/Barlow/JetBrains
  Mono; domínios do jogo são tokens semânticos.
- **Restrições**: 44px de toque; AA; motion curto, pulável e nunca bloqueia a jogada;
  `prefers-reduced-motion`; a página nunca rola (mesa 100dvh); foco nunca coberto por cartas/
  controles; o gold continua reservado para ação primária/contested/momentos fortes.

## As três opções

|                      | **A · Focus Rail** (recomendada)                                                                                                      | **B · Spotlight**                                                                                                                                             | **C · Quiet Ledger**                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Visual novo          | Faixa persistente abaixo do header, em todas as larguras; ícone + título + detalhe + chip; anel curto na ação primária e placa ativa. | Sem faixa nova: chip com estado no header, bloco “Focus” maior no painel desktop, placa com halo, faixa de luz no seu lado da mesa, beacon no botão primário. | Sem glow/animação: header vira ledger curto, placas com rótulo de tarefa, painel “Focus ledger” com linhas You/Bia, alerta persistente de decisão, borda 2px na ação primária. |
| Onde vive no celular | Rail de 46px abaixo do header (sempre visível).                                                                                       | Chip de estado no header + rótulo na placa + beacon na ação; decisão no sheet já existente.                                                                   | Header curto + tarefa na placa + alerta no sheet; ledger completo só no desktop.                                                                                               |
| Som                  | Table Bell: notas senoidais/triângulo curtas, D pentatônico.                                                                          | Rift Motif: frases de 2–3 notas em glass/pluck, assinatura mais “musical”.                                                                                    | Wood & Glass: ticks de madeira + pings muito suaves; haptics como canal extra no celular.                                                                                      |
| Haptics              | Não (fica no complemento recomendado vindo da C).                                                                                     | Opt-in.                                                                                                                                                       | Opt-in e em destaque (haptics-first no mobile, com som de fallback).                                                                                                           |
| Prós                 | Previsível, sempre visível, não é overlay, uma decisão de layout só; muito fácil de testar/E2E; não briga com a arte da mesa.         | Mais expressivo, chama o olhar; mantém a altura toda do campo; bom para quem quer “sentir” o momento.                                                         | Mais acessível e calmo; texto primeiro, sem animação; excelente com leitor de tela e vibração.                                                                                 |
| Contras / riscos     | Usa ~36–55px de altura (mas devolve o `PriorityNotice` do painel, sem perda no desktop).                                              | Mais superfícies e animações para manter; pode competir com Showdown/Contested; no mobile o detalhe fica mais resumido.                                       | Mais discreto se a pessoa não estiver olhando; `navigator.vibrate` não existe em iOS Safari, então som continua necessário.                                                    |
| Esforço              | Baixo–médio.                                                                                                                          | Médio.                                                                                                                                                        | Médio (dois stores/toggles e testes de fallback).                                                                                                                              |

### Opção A — Focus Rail (recomendada)

Screenshots: [`option-a/desktop-1440-priority.png`](./screenshots/option-a/desktop-1440-priority.png),
[`mobile-390-priority.png`](./screenshots/option-a/mobile-390-priority.png),
[`landscape-844-priority.png`](./screenshots/option-a/landscape-844-priority.png),
[`desktop-1440-decision.png`](./screenshots/option-a/desktop-1440-decision.png),
[`desktop-1440-waiting.png`](./screenshots/option-a/desktop-1440-waiting.png).

Uma faixa de layout (não overlay) logo abaixo do header: ícone, título em display, uma linha de
detalhe/ação e um chip à direita (`Main phase`, `Chain 1`, `Showdown`, `Decision`, `Waiting`).
Estados `you` usam `--color-primary-soft` + `--color-primary-line` + ícone/título em gold; `waiting`
usa superfície neutra + ícone de ampulheta; o texto e o ícone carregam o significado (não depende só
de cor). No desktop o `PriorityNotice` do painel é substituído pelo rail (o painel ganha espaço e
não duplica informação); no celular/paisagem o rail é o primeiro elemento depois do header e
resolve o buraco atual. A ação primária (`End Turn`/`Resolve`/`Pass Focus`/`Confirm`) recebe um
anel curto na troca; a placa ativa continua com o realce existente.

Mais detalhes, medidas e aceite: [`options/option-a.md`](./options/option-a.md).

### Opção B — Spotlight

Screenshots: [`option-b/desktop-1440-priority.png`](./screenshots/option-b/desktop-1440-priority.png),
[`mobile-390-priority.png`](./screenshots/option-b/mobile-390-priority.png),
[`landscape-844-priority.png`](./screenshots/option-b/landscape-844-priority.png).

Reaproveita o cromo existente como “palco”: o status do header vira um chip com ícone + título +
sub (Turn 3 · Chain 1), a placa ativa ganha halo e pulso curto, o lado ativo da mesa recebe uma
luz baixa, o botão primário ganha um beacon, e no painel desktop um bloco “Focus” maior mostra
título/detalhe/dica. Nada de banner flutuante: tudo vive no fluxo, então continua sem cobrir carta
ou controle. É a opção mais expressiva e a que mais depende de animação/contraste para ser notada.

Mais detalhes: [`options/option-b.md`](./options/option-b.md).

### Opção C — Quiet Ledger

Screenshots: [`option-c/desktop-1440-priority.png`](./screenshots/option-c/desktop-1440-priority.png),
[`mobile-390-priority.png`](./screenshots/option-c/mobile-390-priority.png),
[`landscape-844-priority.png`](./screenshots/option-c/landscape-844-priority.png).

Nada de pulso/glow: o header mostra um ledger curto com ícone + estado, cada placa diz sua tarefa
(`Your Priority`, `Taking the turn`), o painel desktop troca o antigo bloco de prioridade por duas
linhas `You`/`Bia` com estado e detalhe, e a decisão ganha um alerta persistente (`role="alert"`)
no cartão/sheet. O botão primário tem borda 2px e nenhum movimento. O som é o mais suave
(madeira + vidro) e, no celular, haptics opt-in entram como canal principal.

Mais detalhes: [`options/option-c.md`](./options/option-c.md).

## Plano de som e cues (resumo)

O plano completo está em [`sound-plan.md`](./sound-plan.md). Em resumo:

- **Síntese WebAudio** (sem assets novos, sem rede, sem licença): 11 cues curtas e distintas
  (turn, priority, focus, decision, opponent-pass, opponent-play, chain-resolve, showdown-open,
  victory, defeat, rematch). Nada de slot-machine: notas curtas, graves/médias, volume master
  baixo (default 0.4).
- **Tabela de gatilhos** derivada só da view projetada + intents legais + log projetado, com
  precedência e dedupe (`decision` > `priority` > `focus` > `turn` > …); primeiro snapshot após
  mount/reconnect é silencioso (não toca cues antigos); um cue por snapshot relevante.
- **Autoplay**: `AudioContext` criado/retomado no primeiro gesto (`pointerdown`/`keydown`/
  `touchstart` em capture), igual ao `MusicProvider`; se um cue acontecer antes do unlock, ele não
  é enfileirado (não toca atrasado). Se o som estiver mutado, não cria contexto.
- **Controles e persistência**: chaves separadas das da música —
  `riftbound.cues.enabled` (default `true`), `riftbound.cues.volume` (default `0.4`, clamp 0–1),
  `riftbound.cues.haptics` (default `false`); cada uma com store/subscribe próprio, fallback
  silencioso quando storage falha. O botão de som no header abre um diálogo com switch 44px,
  slider com label/output, toggles de haptics (B/C), status “Audio locked/ready”, “Last cue: …” e
  um botão `Test` por cue.
- **Testar sem ouvir**: a derivação de cues é pura (teste unitário), o player é injetável, cada
  cue dispara um `CustomEvent("riftbound:cue")` e atualiza `data-last-cue` na mesa, e o diálogo
  mostra “Last cue”. Há também a lista de descrições (nome + envelope + gatilho) em
  `sound-plan.md`. Os mockups já implementam esse preview de verdade (WebAudio + último cue).
- **Reduced motion**: só afeta o visual (animações/transições desligadas; estados estáticos
  continuam); som e haptics não mudam.
- **Espectador e prática**: espectador não recebe cue nenhum (não há assento com controles);
  prática/bot pode reutilizar o mesmo motor derivando do assento do jogador (a mesma função pura),
  mas o escopo inicial de produção é online 2 humanos.

## Evidência e revisão de craft (texto, sem abrir imagens)

O script [`tools/capture.mjs`](./tools/capture.mjs) gera os 24 screenshots e audita 21 páginas
(3 opções × 7 combinações viewport/estado: desktop 1440×900 em priority/decision/waiting, mobile
390×844 em priority/decision, paisagem 844×390 em priority/decision; os 3 sound-settings entram
nos screenshots). O resultado gravado em [`evidence/audit.json`](./evidence/audit.json) e
[`evidence/summary.json`](./evidence/summary.json):

- **0 problemas**: sem scroll de página (`scrollWidth/Height == innerViewport` em todas as
  páginas), 0 alvos interativos <44px (todos os botões, switch, range e links visíveis medidos),
  0 texto cortado/fora do limite nas superfícies de cue, 0 sobreposição entre superfícies novas e
  cartas/controles (a única exceção é o sheet modal de decisão existente, que cobre cartas do
  campo no paisagem; controles do header/rail ficam livres e no retrato o campo é reservado acima
  do sheet), 0 erros de página.
- **Contraste AA**: mínimo 5.71:1 no dark (C; A 5.82, B 5.82) e 4.57:1 no light (B/C; A 4.79)
  para os textos das superfícies de foco/header/placas/ação; falhas = 0.
- **Interações**: em A, B e C o diálogo de som abre, toggle grava `false`/`true` em
  `riftbound.cues.enabled`, volume 70 grava `0.7` e renderiza `70%`, status vira “Audio ready”
  após gesto, `Test` atualiza “Last cue”/`data-last-cue`, fecha no Close, e reload preserva
  `aria-checked` e volume `70`.
- **`prefers-reduced-motion`**: em A, B e C `animationName`/`animationDuration`/`transitionDuration`
  ficam `none`/`0s` para rail, ação, placa e confirm.
- **Acessibilidade**: snapshots ARIA em [`evidence/aria/`](./evidence/aria/) para cada screenshot;
  A usa `role="status" aria-live="polite"` no próprio rail; B/C usam uma região `status`
  sr-only com a frase completa (`aria-atomic="true"`) e a C adiciona `role="alert"` no alerta de
  decisão persistente. Os textos visíveis têm ícone + rótulo + chip, sem depender só de cor.

A revisão de craft foi feita por métricas/computed/bbox e snapshots de acessibilidade (sem abrir
PNG, conforme a restrição do ambiente). A garantia final de comportamento visual é a revisão
humana dos PNGs + o CI/E2E da implementação futura. Detalhes em [`evidence.md`](./evidence.md).

## Aceite e testes (compartilhados; específicos por opção em `options/option-*.md`)

### Unit (Vitest)

- `deriveFocusCues(prev, next, context)` puro: tabela de transições para os 11 cues; primeiro
  snapshot silencioso; precedência/dedupe; cada `decision.id` só dispara uma vez; `chain` que
  resolve não dispara `your-priority` atrasado; turno do oponente não dispara `your-turn`;
  `result` só uma vez; espectador nunca recebe cue.
- Store: defaults, clamp/arredondamento de volume, persistência, storage indisponível não lança,
  chaves independentes de `riftbound.music.*`, notificação via subscribe.
- Player/hook: cria `AudioContext` só no primeiro gesto; não toca antes do unlock; mute não cria
  contexto; volume multiplica o master; `Test` reproduz o cue escolhido sem alterar estado do
  jogo.
- Componentes (jsdom): rail/ledger/spotlight renderizam título/detalhe/ícone/chip por estado;
  `aria-live` correto; `prefers-reduced-motion` desliga animação; diálogo abre/fecha com
  Escape/foco devolvido; 44px via classes/tokens.

### E2E (Playwright, `tests/e2e/online/`)

- Estender o fluxo real de `priority-chain-showdown.spec.ts` (2 contextos, decks/seed fixos, sem
  estado injetado) para verificar em 1440×900 e 390×844: `focus-rail`/`spotlight-chip`/
  `ledger-status` visível e com texto correto em `Your Turn`, `Your Priority`, `Your decision`,
  `Waiting for Bia`, `Your Focus`; no celular o indicador novo não é escondido como o
  `PriorityNotice` antigo; nenhum scroll (`scrollWidth == innerWidth`, `scrollHeight == innerHeight`)
  em priority/decision/waiting/focus; caixa do rail/ledger não intersecta cartas, mão, botão
  primário nem header; clique em decisão mostra sheet com alerta (C) sem cobrir o rail.
- Cue: ouvir `riftbound:cue`/`data-last-cue` ao passar Priority, ao receber decisão, ao resolver
  chain; assertar no “Last cue” do diálogo; testar toggle + volume + reload (persistência);
  testar que o cue de decisão dispara uma vez por `decision.id`.
- `prefers-reduced-motion: reduce`: estados visíveis e animações desligadas; sem regressão de
  foco/teclado.
- Teclado: `sound` no menu alcançável, diálogo com foco preso/ Escape, retorno de foco ao botão.

## Plano de implementação (fora deste PR; só depois da escolha do Marco)

1. **Puro**: novo `src/lib/sim/client/online/focus-cues.ts` (ou extensão de `priority-state.ts`)
   com `deriveFocusCues`/`cueKey`; testes unitários cobrindo a tabela. Nada de React/DOM/clock no
   engine; a camada `client/online` continua pura.
2. **Store/player**: `src/components/audio/cue-store.ts` (chaves e normalização iguais ao
   `music-store.ts`, mas independentes), `CueProvider`/hook com unlock no primeiro gesto e
   síntese WebAudio (um mapa de receitas por cue), diálogo `CueSettings` (switch/volume/haptics/
   Test/Last cue). Sem assets novos no primeiro corte; se depois optarmos por assets CC0, manter
   o manifesto e o player injetável.
3. **Visual**: componente `FocusCue` (A: `FocusRail`, B: `Spotlight`, C: `Ledger`+alert) alimentado
   pelo mesmo estado puro; encaixe via slots existentes (`online-room-slots.tsx` /
   `MatchTable` `panel`/`banners`/`lifecycle` ou um slot novo para o rail); header/placa/ação
   recebem `data-*` e classes. Preservar o `PriorityNotice` como fallback/consulta se necessário
   ou removê-lo do painel desktop quando o rail assumir (A).
4. **Cues e acessibilidade**: ligar `deriveFocusCues` ao `CueProvider` via `useEffect` sobre
   `view`/`legalIntents`/`log` com baseline silenciosa; adicionar `data-last-cue`/evento para
   testes; garantir um só live region por tela.
5. **Docs/CODEMAP**: atualizar `docs/CODEMAP.md` ao criar os módulos; registrar a decisão do
   Marco aqui/`DESIGN.md` (mood, som, movimento).

## Perguntas para o Marco

1. **Opção**: A (Focus Rail) com os complementos da C, B ou C pura? A recomendação é A + alerta
   persistente de decisão + haptics opt-in.
2. **Cues default**: todos os 11 ou um conjunto mais enxuto (por exemplo, ligar por padrão
   seu turno/Priority/decision + opponent-pass/resolve/result, deixando opponent-play/showdown-open
   como opção)? A recomendação é começar com os 11 em volume baixo e medir incômodo em partidas
   reais; se ficar demais, desligar opponent-play/showdown-open por padrão.
3. **Haptics**: opt-in (recomendado) ou ligado por padrão em telas de toque? Opt-in evita
   vibração surpresa e funciona onde `navigator.vibrate` não existe.
4. **Prática/bot**: aplicar o mesmo rail/som na prática contra bot já na primeira entrega ou só
   no online e habilitar depois? A arquitetura pura já permite os dois; o conservador é online
   primeiro.

## Fora de escopo / o que ficou de fora

- Nenhum arquivo de produção foi alterado; música (#848) continua desligada; nenhum asset de
  áudio foi adicionado; o PR só contém docs/mockups/screenshots/ferramenta de captura.
- Não implementei vibração nativa nem “som de fundo” novo.
- Não mexi em espectador (a proposta só define: sem cues e sem controles; se quiser, o visual de
  “Focus: Player” pode ser neutro no futuro).
- Setup (battlefield/turn order/mulligan) fica visual-only nesta proposta; o overlay de lifecycle
  já é modal e não ganha cue por padrão.

## Arquivos

```
factory/proposals/focus-cue/
├── README.md
├── sound-plan.md
├── evidence.md
├── options/
│   ├── option-a.md
│   ├── option-b.md
│   └── option-c.md
├── mockups/
│   ├── index.html, option-a.html, option-b.html, option-c.html
│   ├── mockup.css
│   └── board.js
├── screenshots/
│   ├── option-a/  (8 PNGs: desktop priority/decision/waiting/settings, mobile priority/decision, landscape priority/decision)
│   ├── option-b/  (8 PNGs)
│   └── option-c/  (8 PNGs)
├── evidence/
│   ├── audit.json, summary.json
│   └── aria/ (21 snapshots de acessibilidade)
└── tools/
    └── capture.mjs (gera screenshots + audit; rodar: node factory/proposals/focus-cue/tools/capture.mjs)
```
