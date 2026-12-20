# Auditoria — como o código atual renderiza arte, impressões, verso e mesa (#1015)

Estudo de craft para a implementação dos cosméticos premium. **Nenhum código de produção foi
alterado.** O objetivo desta auditoria é apontar exatamente onde plugar: alt art oficial por
carta no deck, playmat por assento e card back nosso, sem quebrar a regra da impressão principal
(#884), a privacidade online nem a arquitetura pura do engine.

Dados reproduzíveis: [`catalog-stats.json`](./catalog-stats.json) (gerado por
`node factory/proposals/cosmetics/tools/catalog-audit.mjs`).

## 1. Catálogo e impressões oficiais

- O catálogo versionado é `src/lib/sim/cards/data/catalog.json`, validado por Zod em
  `src/lib/sim/cards/catalog-schema.ts` (`catalogCardSchema`, `cardPrintSchema`). Há **1.121
  cartas**, todas com `imageUrl` (CDN https do RiftHunt/Riftcodex).
- **343 cartas (30,6%) têm mais de uma impressão**; 121 cartas (10,8%) têm ao menos uma
  impressão com `alternateArt: true` (152 impressões no total). Há também 105 cartas com
  `overnumbered`, 58 com `signature` e até **19 impressões numa mesma carta** (as Rune cards:
  OGN/OGS/RAD/SFD/UNL/VEN/OPP/GRFT/LGC). 18 cartas não têm `artist` em nenhuma impressão.
- Cada impressão (`cardPrintSchema`) guarda apenas `riftbound_id`, `set`, `alternateArt`,
  `overnumbered`, `signature`, `rarity?` e `artist?`. **Não existe URL de arte por
  impressão** (`hasPerPrintArtUrl: false`): `imageUrl` é uma só por nome canônico, escolhida
  pela regra de impressão principal do #884 (`tools/rifthunt.ts`, `representative`/`imageOf`,
  `prints` ordenado com a base primeiro). O teste do #884 garante que `prints[0]` é a
  impressão principal e que o detalhe usa `prints[0]` como lead.
- Consequência importante: **a flag `alternateArt` não basta para saber se a arte muda**.
  Exemplo real: `Vi - Destructive` tem `ogn-036-298` (arte base), `pr-036a-298` (promo, arte
  diferente da base) e `ven-167-166` (overnumbered), todos com `alternateArt: false` no
  catálogo; a arte promo existe no fixture local `scripts/play/art` e é a usada no mockup.
  Além disso há **222 cartas com múltiplas impressões sem nenhuma flag de alt art** — algumas
  repetem a mesma arte (promos de set), outras têm arte diferente. A implementação precisa
  mapear cada impressão oficial para sua URL de arte no importador/catálogo (por exemplo
  `artUrl` opcional em `cardPrintSchema`, preenchido com a URL do RiftHunt para cada
  `riftbound_id`) ou de um resolvedor de impressão → arte no servidor, e **comparar as artes
  disponíveis** para listar só as que diferem da principal.
- Default obrigatório: a impressão principal do #884 (`prints[0]`, base sem
  `alternateArt`/`overnumbered`/`signature`, preferindo sets base) continua sendo a arte padrão
  de toda carta em todos os lugares (biblioteca, detalhe, editor, preview, mesa, deck sem
  cosmético). A escolha de alt art é um override cosmético por carta **no deck** — não muda
  `validateDeck`, legalidade, nomes, lista de deck nem export/import.
- O importador/validador também é dono da ordenação. Qualquer campo novo de arte por
  impressão deve entrar em `tools/rifthunt.ts`/`tools/import-rifthunt.ts`, no schema Zod e num
  teste de regression como o do #884.

## 2. Onde a arte é renderizada hoje

### Biblioteca, catálogo e detalhe

- `src/components/cards/CardImage.tsx`: único componente de arte oficial. `src` é uma URL
  única, renderiza `next/image` com proporção 5:7 (ou 7:5 em `landscape`), `sizes` dobrado
  (`supersample`), fallback textual quando não há arte ou falha, e o ajuste #763 para
  battlefields que vêm em arquivo retrato.
- `src/components/cards/LibraryCard.tsx` e `CardTile.tsx`: tile da biblioteca e tile textual
  do editor; usam `card.imageUrl` e fatos de `card.prints` (sets).
- `src/app/cards/[slug]/card-detail.tsx`: arte grande com `card.imageUrl`; a seção **Printings**
  (linhas 157–177) lista `prints.map(printFacts)` com set, número, `finishes` (Alternate Art,
  Overnumbered, Signature), raridade e artista (`card-detail.ts`: `printFacts`, `printNumber`,
  `setLabel`). Hoje `lead = prints[0]`; a lista é só informativa — não seleciona arte.
- `src/components/cards/CardPreview.tsx`: a prévia grande (hover/peek/dialog) recebe
  `PreviewCard` com `name`, `typeLine`, **`imageUrl`**, `rulesText`, `landscape`. Para o
  catálogo, `src/components/cards/catalog-preview.ts` monta a prévia pelo nome com
  `catalog.imageUrl`. A moldura é `CardImage` (sem recorte); o texto de regras fica fora da
  imagem.

### Editor de deck e persistência

- `src/app/decks/deck-editor.tsx`: editor cliente. A arte do catálogo/página vem da rota
  `/api/decks/catalog` (`deckCatalogPage` em `src/lib/sim/cards/catalog-page.ts` devolve
  `CatalogCard[]` com `imageUrl`); a arte de Legend/Champion e linhas do deck usa o mapa
  `slotArt` (`fetchSlotArtCards` → `name → imageUrl`; linhas ~425–480) e `CardTile`/`CardImage`
  (`SlotArt`, ~1490–1510). Capa/glifos de domínio ficam em `src/app/decks/deck-art.tsx`.
- O estado do deck é `DeckList` (`src/lib/sim/cards/deck-list.ts`): `legend`, `champion`,
  `mainDeck`, `runes`, `battlefields`, `sideboard?`; cada entrada é
  `deckListEntrySchema = z.strictObject({ name, count })`. O schema é estrito: um campo de
  impressão/arte por entrada exige mudança explícita aqui (ou um mapa lateral no deck salvo).
- Persistência: `src/lib/db/schema.ts` (`decks`, `deck_cards` com `card_name`, `slot`,
  `count`), `src/lib/db/decks.ts`, `src/app/decks/actions.ts` → `deck-handlers.ts`, e o
  rascunho local em `deck-draft.ts`/`local-deck.ts`. Não existe coluna/estrutura para
  cosméticos ou impressão escolhida hoje.
- Draft local e `dirty` guard: `snapshot(name, list)` serializa `[name, list]`; se a escolha de
  alt art morar dentro de `DeckList`, entra automaticamente no dirty/draft; se morar à parte,
  precisa entrar no snapshot e no payload das actions.
- Export/import (`deck-text.ts`, `deck-import.ts`, `deck-export.tsx`) são por **nome** de carta;
  alt art é cosmético e não deve alterar o texto exportado. Import cria deck com a impressão
  principal (#884).

### Mesa: card, verso e facedown

- `src/lib/sim/client/table-view.ts` (`cardView`): `imageUrl: printed?.imageUrl ?? null`, onde
  `printed = findCatalogCard(def.name)` (ou token). Para carta oculta (`hidden: true`),
  `imageUrl` é `null`, `name` é `HIDDEN_CARD_LABEL` e `label` é genérico; para facedown,
  `facedownView` zera `imageUrl` e marca `facedown: true` (107.3.f). `runeView`/`runeDeckCard`
  usam `imageUrl` do catálogo. `buildTableView` é pura sobre `(state, defs, viewer, providers,
options)`; não conhece cosméticos nem assento.
- `src/components/table/Card.tsx`:
  - Carta oculta (`hidden`): `<div role="img" aria-label={card.label} className="card cardBack">`
    sem imagem nem nome — o verso é o gradiente CSS `.cardBack` de `table.module.css`
    (`repeating-linear-gradient(45deg, fill-1, fill-2)`). O label acessível já é genérico
    (“Hidden card”).
  - Carta facedown: recebe `.facedownCard` (borda tracejada) e `CardImage` com `src=null` cai no
    fallback de texto/nome (não usa `.cardBack` hoje). A proposta troca o facedown para o card
    back do dono (textura/verso), sem revelar identidade para quem não pode ver.
  - Carta visível: `CardImage` com `card.imageUrl` + overlays de custo/dano/Might/keywords
    (`.cardTop`, `.cardBottom`, `.cardKeywords`) fora da arte. Para alt art oficial (que já é
    a face completa da carta), esses overlays continuam iguais e a arte só muda de URL.
- `src/components/table/Pile.tsx` + `pile.module.css`: pilhas Main Deck/Rune Deck/Trash/
  Banishment. Sem face, `PileBody` desenha `<span className={styles.back} />` com outro
  gradiente CSS 45° (`.back` em `pile.module.css`); `PileTop` devolve `.back` para carta
  `hidden`/`facedown`. Não há SVG de verso. Todos os pile labels são genéricos
  (“Opponent: Main Deck, 21 cards”), sem nome de carta.
- Playmat: **não existe conceito no código**. O fundo da mesa é só token (`--color-bg`,
  `--color-surface`, `--color-fill-*`); `Table.tsx` renderiza `PlayerArea` (topo/oponente e
  base/jogador) com `ScoreTrack`, `PlayerPlate`, `battlefields` e `actionRow`. `PlayTable.tsx` /
  `match-table.tsx` cuidam do layout (canvas 1178×890 com escala no desktop, rails no
  celular/paisagem) e do painel lateral; `src/app/practice` e `src/app/online` compartilham
  essa mesa. O playmat precisa entrar como camada por assento atrás de `PlayerArea` (lado de
  quem é o assento), sem alterar o canvas/escala nem cobrir decisões.

### Online e espectador

- A projeção por assento é `projectState` (`src/lib/sim/engine/projection.ts`): cartas ocultas
  viram `HIDDEN_DEF_ID`; `redact.ts` verifica que frames/legal intents não vazam ids ou defIds
  ocultos, e `buildTableView` monta a `TableView` só da projeção recebida. **O verso depende só
  de `card.hidden`/ausência de face — a textura do card back nunca pode carregar dados da
  carta.** Isso já é a base correta para cosméticos: o card back é um asset por assento, não
  por carta.
- **Espectador é open-hand desde o #929** (`projectSpectatorState` com `openSpectator: true`,
  `session.ts` `snapshotForSpectator`, `buildSpectatorSnapshot`; `spectator-table.tsx` usa
  `buildTableView(view, defs, "p1", undefined, { opponentName: "Player 2", spectator: true })`).
  As duas mãos e os decks são abertos para o espectador (decisão explícita do Marco; os testes
  `tests/e2e/online/spectator.spec.ts` e `tests/unit/online/spectator.test.ts` garantem isso),
  então o espectador vê as faces das cartas nas mãos e o verso só nas pilhas (e em facedown
  que a UI desenhar como verso). O mockup segue essa regra: espectador vê as mãos abertas de
  Player 1/Player 2, os dois playmats, decks/verso por assento, e nada na textura identifica
  carta.
- Frames de sala/partida: `src/lib/sim/online/protocol.ts` (`boundedDeckListSchema` estrito,
  `DeckChoice`, snapshots/welcome/state), `session.ts`, `src/server/online/*` e
  `src/lib/sim/client/online/spectator-controller.ts`. Hoje não há campo de cosméticos no
  protocolo nem no `RoomView`; o assento só carrega nome/deck.
- `tests/unit/online/spectator.test.ts` e `tests/e2e/online/spectator.spec.ts` já escaneiam
  frames para segredos internos (`config`, `deckLists`, defIds ocultos). Qualquer metadado
  novo de cosméticos precisa continuar separado de carta/ocultação e ser validado como enum
  fechado no servidor (ids do manifesto), com fallback para Archive Gold.

## 3. Onde a implementação deve plugar (recomendação da Opção A)

| Área             | Arquivo(s)                                                                                                                                                                         | Mudança proposta                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catálogo         | `catalog-schema.ts`, `tools/rifthunt.ts`, `tools/import-rifthunt.ts`, `catalog.json`                                                                                               | Adicionar `artUrl` opcional por `CardPrint` (ou resolvedor servidor impressão → URL oficial). Manter `prints` ordenado com a principal primeiro (#884). Teste: impressão principal default; `Vi - Destructive` e `Azir - Ascendant` listam a arte alternativa correta.                                                                                                                                                                   |
| Deck             | `deck-list.ts`, `db/schema.ts`, `db/decks.ts`, `deck-handlers.ts`, `deck-editor.tsx`, `deck-draft.ts`                                                                              | Guardar alt art por carta do deck (mapa `cardName → riftbound_id` opcional na `DeckList` ou tabela/coluna jsonb `deck_card_arts`), validando que o id é uma impressão oficial da carta; default = principal. Entrar no snapshot dirty/draft e nas actions; export/import continuam por nome.                                                                                                                                             |
| Conta/premium    | #1003/#1006: `profiles.premium` manual (`src/lib/db/profiles.ts`, migration 0005), `src/lib/auth/profile.ts`, `SiteShell.tsx` (badge/linha de conta) e `AccountScreen` em `/login` | Persistir `playmat_id` e `cardback_id` (enum do manifesto) em preferências da conta/perfil (tabela/colunas novas em `profiles` ou tabela de preferências); gate por `viewer.premium`. Sem billing; a UI do mockup usa `data-account` fixture guest/free/premium. A entrada `You › Cosmetics` liga de `AccountScreen`/`SiteShell`, com o mesmo cromo.                                                                                     |
| Mesa             | `table-view.ts` (`TableViewOptions`/`buildTableView`), `Table.tsx`, `PlayerArea.tsx`, `PlayTable.tsx`, `match-table.tsx`, `Card.tsx`, `Pile.tsx`, CSS modules                      | Aceitar `cosmetics` por assento (`playmat`/`cardback` ids validados) e um resolvedor de arte por impressão (`cardName → artUrl`) vindo do deck do assento ou do catálogo. Playmat como camada de fundo de cada `PlayerArea` (dark/light via `data-theme`); `.cardBack`, `.pile .back` e facedown usam `var(--cardback-tex)`/asset do dono; sem metadata por carta oculta.                                                                |
| Preview/detalhe  | `CardPreview.tsx`, `previewOf` em `Card.tsx`, `catalog-preview.ts`, `card-detail.tsx`                                                                                              | `PreviewCard.imageUrl` já resolve a arte exibida; garantir que o preview da mesa e o do editor usem a impressão escolhida do deck; no detalhe/seletor mostrar full card sem recorte e fatos da impressão (set, número, artista). O dialog de zoom/comparação reusa `CardImage`/5:7.                                                                                                                                                      |
| Editor           | `deck-editor.tsx` + `deck-editor.module.css`                                                                                                                                       | Ação “Art” por linha abre painel (Opção A) com radios de impressões oficiais (principal default + alternativas com arte distinta), preview grande, zoom/comparar, “Use default printing” e “Reset alt arts”; estado sem alternativa explica “No alternate art”; salva junto do deck (“Save deck” / dirty guard).                                                                                                                         |
| Online/spectator | `protocol.ts`, `session.ts`, `redact.ts`, `spectator-table.tsx`, `online/room/*`                                                                                                   | Enviar cosméticos por assento no snapshot/welcome/state (`{ p1: {playmat, cardback}, p2: {...} }`), validados por enum; nunca junto de carta/ocultação. Jogador vê o próprio playmat no seu lado e o do oponente no lado dele; o aperto de mão do protocolo continua igual; espectador open-hand (#929) vê os dois playmats e os versos das pilhas/facedown sem identidade. Testes de frame continuam sem `config`/`deckLists`/segredos. |
| Offline/PWA      | `src/lib/offline/pack.ts`                                                                                                                                                          | O pacote offline cacheia `deck.imageUrls`; se o deck usar alt art, incluir a URL escolhida no pacote ou cair para a arte principal quando offline.                                                                                                                                                                                                                                                                                       |

## 4. Riscos e cuidados

- **Prints ≠ artes**: 343 cartas têm múltiplas impressões, mas só algumas mudam a arte; 222 não
  têm flag `alternateArt`. Não listar 19 “opções” de Rune que repetem a mesma arte; agrupar por
  URL de arte e mostrar o printing oficial (set/número/artista) de cada arte distinta.
- **#884 continua valendo**: nada de trocar `prints[0]`/`imageUrl` global pelo cosmético do
  jogador. A arte alternativa é override local do deck (editor/preview/mesa) e do próprio
  jogador; biblioteca e detalhe seguem com a impressão principal como default.
- **Sem vazamento**: verso é só textura do assento; carta oculta continua com
  `HIDDEN_DEF_ID`/label genérico; alt art de uma carta oculta não é enviada ao oponente até a
  carta ser revelada. Overlays de custo/Might/dano continuam desenhados pela UI; a arte oficial
  é full card 5:7 (o mockup não recorta).
- **Performance**: `CardImage` já usa `sizes` dobrado, `priority` só na primeira linha e
  fallback; playmat é um SVG geométrico leve (~20–40 KB) carregado como background do assento,
  sem animação; card back é SVG 500×700 leve.
- **Tamanho de estado**: `DeckList` viaja em sessões online e snapshots; o mapa de alt art é
  minúsculo (por nome → id de impressão), mas deve ser validado e limitado (ex.: máx. 1 entrada
  por nome presente no deck, id existente). Alternativa conservadora: resolver a arte no
  servidor ao montar a partida e enviar só o mapa final de URLs/ids por assento.
- **Fora de escopo**: autenticação, billing, ranked, compra de cosméticos, novos assets
  licenciados. O pack de playmats/card backs em `assets/` é arte geométrica original (sem
  direitos de terceiros); as artes oficiais de exemplo dos mockups vêm do fixture local
  `scripts/play/art` (só para a proposta).
