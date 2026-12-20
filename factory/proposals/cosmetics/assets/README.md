# Pack de assets — playmats e card backs (#1015)

Arte geométrica original (“nossa”), sem direitos de terceiros, para a proposta de cosméticos
premium. **Não é código de produção** e não é importada pelo app; a implementação copia os SVGs
escolhidos para os assets do projeto quando o desenho for aprovado.

- Manifesto (fonte de verdade): [`manifest.json`](./manifest.json) — `version: 1`, `issue: 1015`,
  `sizes` (playmat 1178×890, cardback 500×700), `rights`, listas `playmats` e `cardbacks` com
  `id` estável, `name`, `shortName`, `description`, `domain` (ou `null` no neutro), `default`,
  `themes` e caminhos relativos a esta pasta `assets/`.
- Gerador reproduzível: [`../tools/build-assets.mjs`](../tools/build-assets.mjs) (escreve SVGs
  formatados por Prettier + `manifest.json`). `node factory/proposals/cosmetics/tools/build-assets.mjs`.
- Playmats: 7 ids (`playmat-archive-gold`, `playmat-fury`, `playmat-calm`, `playmat-mind`,
  `playmat-body`, `playmat-chaos`, `playmat-order`), cada um com **variante dark**
  (`playmats/playmat-<id>.svg`) e **light** (`playmats/playmat-<id>-light.svg`, campo
  `files.light`). `archive-gold` é o default.
- Card backs: 7 ids (`cardback-archive-gold`, `cardback-fury`, `cardback-calm`,
  `cardback-mind`, `cardback-body`, `cardback-chaos`, `cardback-order`) em
  `cardbacks/cardback-<id>.svg`, um arquivo por id (funciona em dark e light; tema do verso é
  sempre o campo petrol/escuro próprio). `archive-gold` é o default.

## Direção visual (Archive Workspace)

- Base em petróleo (`#0f171c`/`#0b1216`) ou papel quente (`#f5f1e8`/`#ece6d8` no light) com
  linhas finas de grade/arquivo e um acento por domínio usando os tokens semânticos do jogo:
  Fury `#e05a41` (dark) / `#a83826` (light), Calm `#45bfae` / `#1f7f72`, Mind `#58a6e0` /
  `#2c6d9e`, Body `#72b25c` / `#3f7530`, Chaos `#a970d8` / `#6c3f96`, Order `#e3c25a` /
  `#8a6a12`, neutro Archive Gold `#d6a446` / `#875a13`.
- **Playmats** (1178×890): borda dupla arredondada com cantos de arquivo, grade pontilhada
  discreta, glow radial suave do acento, moldura central de baixa opacidade e um motivo
  geométrico por domínio (Archive: diamantes concêntricos; Fury: chevrons horizontais; Calm:
  anéis/arcos tracejados e ondas; Mind: malha hexagonal com nós; Body: veios ramificados e
  folha geométrica; Chaos: triângulos/facetas rotacionados; Order: réguas concêntricas, marcas
  de ledger e rosa dos ventos). Opacidades baixas (0,16–0,62 dark; 0,2–0,72 light) para as cartas
  e chips continuarem legíveis por cima. No mockup, o playmat fica atrás do lado do assento
  (`.side .mat`, `background-size: cover`) com um véu do tema (`color-mix` de `--color-bg`) para
  leitura.
- **Card backs** (500×700): campo escuro com gradiente do domínio, trama diagonal fina, moldura
  dupla, motivo geométrico do domínio e um medalhão central (diamante Archive nas versões
  Archive/Fury/Chaos, arcos no Calm, malha no Mind, folha no Body, octógono no Order). Sem
  texto/nome de carta, sem número, sem personagem e sem logo — é **só textura/verso**: não
  identifica carta, mão ou ordem do deck. Proporção 5:7; aplicar em `.pile-back`, `.hand-back`
  (ocultas), facedown e `.cardBack` via `background-size: cover; background-position: center`.
- Nomes/descrições no manifesto são os textos que aparecem no picker (inglês, vocabulário do
  jogo: Playmat, Card back, Archive Gold, Fury Ember, …), com `archive-gold` marcado
  `default: true`.

## Direitos e origem

Todos os SVGs são gerados por fórmulas geométricas em `tools/build-assets.mjs`: nenhum bitmap,
fonte, logo, símbolo ou arte de terceiros (nem da Riot). As artes oficiais de carta usadas nos
mockups vêm do fixture local `scripts/play/art/` e servem só para demonstrar alt art/preview; não
fazem parte deste pack.

## Uso nos mockups

`mockups/cosmetics.js` espelha o manifesto (ids/arquivos/nomes/descrições) e aplica os SVGs com
`background-image: url('../assets/...')`. Playmat escolhe `files.dark`/`files.light` conforme
`data-theme`; card back usa o mesmo arquivo nos dois temas. Para trocar um asset, edite
`tools/build-assets.mjs`, rode o gerador, rode `tools/capture.mjs` e atualize o `manifest.json`
se ids/nomes mudarem (eles são contrato estável para o protocolo/servidor e para o perfil).
