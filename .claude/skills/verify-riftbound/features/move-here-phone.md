# Move here acima das unidades no celular

Numa battlefield lotada por unidades do bot, o destino `Move here` fica inteiro acima das unidades,
fora do caminho delas, e o toque move a unidade selecionada (#792).

## Sub-features

- `move-here-visible` garante o botão `Move here` inteiro dentro da janela e o rótulo visível.
- `move-here-above-units` mantém o destino acima das unidades do bot no centro de cada carta.
- `move-here-click` move a unidade do Base para a battlefield pelo botão.

## How to get to it (user POV)

- No turno 6, selecione uma unidade pronta no Base (`Move <unit>`) e toque em `Move here: <Battlefield>`
  na battlefield que o bot ocupa.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `azir`, seed `1`: `Clockwork Keeper` fica pronto no Base; no turno 6 o bot tem
  `Garen - Commander` e `Vanguard Attendant` em `Trifarian War Camp`.

- **Spec.** `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/move-here-units.spec.ts --workers=1`
  roda nos projetos desktop e mobile; no mobile (390x844) o botão cobre 49/49 pontos da grade 7x7 e os
  centros das duas unidades do bot caem dentro do botão.
- **Proof.** Screenshots `1-move-here-over-bot-units` e `2-keeper-moved-to-trifarian-war-camp`,
  vídeo e trace em `test-results/`.

## Gotchas

- São cinco `endTurn` a partir do turno 1 para o bot encher `Trifarian War Camp`; o teste leva ~30s
  por viewport e usa timeout de 120s.
- A regra que mantém o destino acima das unidades mora em `src/components/table/play.module.css`
  (`[data-area="battlefield"] > .destination[data-move]`, z-index 7 no retrato de celular).
