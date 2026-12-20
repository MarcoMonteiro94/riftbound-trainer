# Evidências de craft — #1015 (cosméticos premium)

Tudo nesta pasta foi gerado por [`../tools/capture.mjs`](../tools/capture.mjs) (108 páginas) e
[`../tools/catalog-audit.mjs`](../tools/catalog-audit.mjs) (auditoria de dados). **Nenhum PNG foi
aberto/lido durante a revisão** (o modelo não aceita imagens): a avaliação usou `ariaSnapshot`,
`getComputedStyle`, `getBoundingClientRect`, cálculo de contraste WCAG e cliques/teclado reais no
Chromium headless. Os screenshots de [`../screenshots/`](../screenshots) ficam para o review
humano (e viram E2E Playwright na implementação).

Arquivos de dados:

- [`audit.json`](./audit.json): 108 entradas completas de página (medições, probes de
  `data-testid`, contraste detalhado, alvos pequenos, texto cortado, overflow, hidden cards,
  `fit` do board, erros, ARIA e screenshot), mais resultados das interações e reduced motion.
- [`summary.json`](./summary.json): resumo por opção (36 páginas cada), problemas (vazio) e
  resultados das interações.
- [`aria/`](./aria): 108 snapshots ARIA (`option-{a,b,c}-{viewport}-{theme}-{state}.txt`).

## Matriz capturada (3 opções × 36 páginas = 108 PNGs + 108 ARIA)

| Viewport                | Tema  | Estados                                                                                                                                                                                                                                                               | Páginas por opção      |
| ----------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| desktop-1440 (1440×900) | dark  | todos os 16: `profile-guest`, `profile-free`, `profile-premium`, `playmats`, `cardbacks`, `deck-editor`, `altart-select`, `altart-no-alt`, `altart-zoom`, `altart-reset`, `reset-loadout`, `saved`, `save-error`, `board-practice`, `board-online`, `board-spectator` | 16                     |
| desktop-1440 (1440×900) | light | `profile-premium`, `playmats`, `cardbacks`, `altart-select`, `board-practice`, `board-online`                                                                                                                                                                         | 6                      |
| mobile-390 (390×844)    | dark  | `profile-guest`, `profile-premium`, `playmats`, `altart-select`, `altart-no-alt`, `altart-reset`, `board-practice`, `board-online`                                                                                                                                    | 8                      |
| mobile-390 (390×844)    | light | `profile-premium`, `altart-select`, `board-practice`                                                                                                                                                                                                                  | 3                      |
| landscape-844 (844×390) | dark  | `playmats`, `board-practice`, `board-online`                                                                                                                                                                                                                          | 3                      |
| **Total**               |       |                                                                                                                                                                                                                                                                       | **36 por opção → 108** |

Arquivos: `screenshots/option-{a,b,c}/{desktop-1440,mobile-390,landscape-844}-{dark,light}-{state}.png`
e `evidence/aria/option-{a,b,c}-{viewport}-{theme}-{state}.txt`.

## Resultado global

`node factory/proposals/cosmetics/tools/capture.mjs` sai com código **0** e
`summary.json.problems = []`:

| Métrica                                            | Opção A | Opção B | Opção C |
| -------------------------------------------------- | ------- | ------- | ------- |
| Páginas auditadas                                  | 36      | 36      | 36      |
| Problemas                                          | 0       | 0       | 0       |
| Alvos < 44 px                                      | 0       | 0       | 0       |
| Texto cortado                                      | 0       | 0       | 0       |
| Overflow horizontal (`outOfBoundsX` / `overflowX`) | 0       | 0       | 0       |
| Falhas de contraste AA                             | 0       | 0       | 0       |
| Contraste mínimo                                   | 4.53:1  | 4.53:1  | 4.82:1  |
| Scroll máximo nos boards (`scrollNeededY`/`X`)     | 0 px    | 0 px    | 0 px    |
| Erros de página                                    | 0       | 0       | 0       |
| Testids duplicados                                 | 0       | 0       | 0       |

Por viewport (somando as 3 opções):

| Viewport      | Páginas | Estados distintos | Alvos < 44 | Cortes | Overflow X | Contraste mínimo | Boards | Scroll máx. board |
| ------------- | ------- | ----------------- | ---------- | ------ | ---------- | ---------------- | ------ | ----------------- |
| desktop-1440  | 66      | 16                | 0          | 0      | 0          | 4.53:1           | 15     | 0 px              |
| mobile-390    | 33      | 8                 | 0          | 0      | 0          | 4.53:1           | 9      | 0 px              |
| landscape-844 | 9       | 3                 | 0          | 0      | 0          | 5.34:1           | 6      | 0 px              |

O menor contraste é 4.53:1 em `desktop-1440 light altart-select` (texto dourado em chip/badge
sobre tint claro, ex. “Alternate art”/“Alt art”). Na primeira passagem de auditoria os chips
`chip-gold`/`badge-gold` do tema claro davam 4.13–4.27:1 (abaixo de AA); a correção foi usar
`--color-primary-pressed` (#6d4910) para o texto nesses tokens no light, subindo para 4.53:1.
No dark e nos tokens normais o mínimo fica acima disso.

## Mesa sem scroll e dentro do viewport

Todos os boards (`board-practice`, `board-online`, `board-spectator`) em todos os viewports e
temas têm `scrollNeededX = 0` e `scrollNeededY = 0` no documento, e as zonas-chave
(`board-stage`, `board-canvas`, `opponent-side`, `battlefields`, `your-side`, `your-hand`,
`match-panel`/`mobile-rail`/`board-tools-mobile`/`mobile-turn` quando visíveis) têm
`within: true` (bounding box dentro de `innerWidth × innerHeight`). Exemplo (Opção A,
`board-practice`):

- **1440×900**: `board-stage` 1160×900 em x=0; `board-canvas` x=8 y=6 w=1144 h=888;
  `opponent-side` y=6 h=119; `battlefields` y=131 h=525; `your-side` y=662 h=132; `your-hand`
  y=800 h=94; `match-panel` x=1160 y=0 w=280 h=900.
- **390×844**: `board-canvas` x=8 y=44 w=374 h=794; `opponent-side` y=44 h=102;
  `battlefields` y=151 h=459; `your-side` y=615 h=102; `your-hand` y=722 h=66; `mobile-rail`
  y=784 h=52; `board-tools-mobile` x=202 y=4 w=182 h=44; `mobile-turn` x=10 y=6 w=150 h=28.
- **844×390**: `board-canvas` x=54 y=24 w=708 h=360; `opponent-side` y=24 h=78;
  `battlefields` y=106 h=126; `your-side` y=236 h=78; `your-hand` y=318 h=66; `mobile-rail`
  x=765 y=93 w=73 h=204 (vertical); `board-tools-mobile` x=4 y=101 w=44 h=188 (vertical);
  `mobile-turn` x=56 y=3 w=150 h=28.

(Todos os valores estão em `audit.json`, campo `fit`, por página.)

## Privacidade e coerência online (medido)

Em todas as páginas de board, o script coleta os elementos `[data-hidden-card]` e
`[data-hidden-hand]` visíveis e verifica:

- nenhum `aria-label`/texto contém nome de carta da lista de cartas usadas (`Vi - Destructive`,
  `Gust`, `Flash`, …); cartas ocultas têm label genérico “Hidden card”; o facedown tem label
  “Facedown card” e role `img`; containers de mão oculta têm `aria-label="Hidden hand"` sem
  texto;
- o `backgroundImage` computado de cada um usa o card back esperado do assento
  (`cardback-archive-gold.svg`, `cardback-chaos.svg`, `cardback-mind.svg`), com
  `data-cardback` correspondente;
- `board-practice`: seu playmat `playmat-fury` no seu lado e `playmat-archive-gold` no Bot;
  `board-online`: seu `playmat-fury` + `cardback-chaos`, oponente `playmat-calm` +
  `cardback-mind` no lado dela (e na mão oculta/deck dela), log com “Bia”;
- `board-spectator` (open-hand #929): `opponent-hand` e `your-hand` visíveis (mãos abertas de
  Player 2/Player 1), os dois playmats (`playmat-calm` no topo, `playmat-fury` embaixo), versos
  `cardback-mind`/`cardback-chaos` nas pilhas/facedown, nenhum “Hidden card” de mão, `0` botões
  primários, texto “Watching · Read-only” e nomes “Player 1”/“Player 2”.

Os arquivos de ARIA mostram as regiões por assento (“Bot side”, “Bia side”, “You side”,
“Player 1 side”/“Player 2 side”), os playmats como `img` com nomes genéricos e os piles como
imagens com contagem (sem nome de carta).

## Interações reais verificadas (por opção, Chromium headless)

Cada opção foi dirigida por cliques/teclado em `?capture=1` (36 páginas), com `problems: []` e
`errors: []` nas três:

1. **Demo**: abrir “Proposal demo” sem `capture=1`, contar 16 estados, trocar para playmats,
   alternar tema para light, fechar.
2. **Conta bloqueada**: `profile-free` → Get Premium mostra `premium-info` (`role="status"`);
   `profile-guest` mostra `cosmetics-locked` e CTA “Sign in”.
3. **Playmat**: perfil → Change playmat → picker (Calm selecionado) → escolher Order Ledger
   (preview muda para `playmat-order.svg`) → Reset to default (Archive Gold selecionado) →
   escolher Order Ledger → salvar (Save changes, ou Save deck em B) → status de salvo e
   seleção/tile atualizados (em B, “Deck saved.” e nome do picker).
4. **Card back**: perfil → Change card back → escolher Order Ledger (`.big-back` muda para
   `cardback-order.svg`) → salvar → status e tile atualizados.
5. **Save error**: alerta presente → retry (Try again em A/C; Save deck em B) limpa o erro,
   preserva a seleção e mostra status de salvo/deck.
6. **Reset cosmetics**: abrir dialog → Cancel fecha sem mudar; reabrir → confirmar → perfil
   mostra “Cosmetics reset to defaults.” e tiles Archive Gold (playmat e card back).
7. **Deck editor/alt art**: abrir Art do Vi (painel/drawer) → Alternate art selecionado →
   escolher Default printing (preview muda para `ogn__036`) → abrir Zoom → nível 100% → + para
   115% → − para 100% → Escape fecha e mantém o painel → escolher Alternate art → Save deck
   (linha “Alternate art” em A/B; status em C) → reabrir Zoom → Use alternate art fecha e mostra
   “Alternate art saved to deck.” → reabrir → Close → fechar painel → Art do Traveling
   Merchant mostra “No alternate art” sem radios → fechar.
8. **Reset alt arts**: `altart-reset` → confirmar → dialog fecha, linha vira “Default printing”,
   badge de contagem some e `deck-status` “Alt arts reset to default printing.”.
9. **Foco**: primeiro Tab move o foco e o anel `:focus-visible` tem `outline-style: solid` e
   largura > 0 (dourado).
10. **Reduced motion**: contexto com `prefers-reduced-motion: reduce`; 0 elementos com
    `animation-name != none`/duração > 0 ou transição > 0 nas três opções.

## Auditoria de dados do catálogo

`tools/catalog-audit.mjs` gera [`../audit/catalog-stats.json`](../audit/catalog-stats.json):
1.121 cartas, 343 com múltiplas impressões, 121 com flag `alternateArt`, 152 impressões
alternativas, 222 cartas com múltiplas impressões sem flag de alt art, 105 com overnumbered, 58
com signature, 19 impressões no máximo (Runes), 0 cartas sem `imageUrl`, 0 impressões com URL de
arte própria no schema atual (`hasPerPrintArtUrl: false`), 18 cartas sem artista em nenhuma
impressão. A análise de onde plugar está em [`../audit.md`](../audit.md).

## O que os screenshots/ARIA cobrem (para o review humano)

- `profile-guest`/`profile-free`: bloqueio com CTA e previews trancados, sem seleção falsa.
- `profile-premium`/`saved`: resumo dos três blocos, mini mesa, status de salvo.
- `playmats`/`cardbacks`: preview grande + grade de 7 cosméticos do manifesto, seleção com
  outline/check, chips Unsaved/Saved.
- `deck-editor` + `altart-*`: linha do deck com badge Alternate art, painel de impressões
  (default × alternate), carta sem alternativa, zoom 100% comparando full cards, dialog de
  reset.
- `save-error`, `reset-loadout`: tratamento de erro e reset.
- `board-practice`/`board-online`/`board-spectator`: playmat por lado, card back em pilhas/mão
  oculta/facedown, prática × online (oponente Bia) × spectator open-hand, 0 scroll nos três
  viewports, dark+light.
