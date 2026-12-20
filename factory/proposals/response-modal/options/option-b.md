# Opção B — Resolve guard

**Ideia**: manter exatamente o modal central da Opção A, mas tratar o passe como ação de risco:
clicar em “Pass…” **não** passa na hora — abre uma confirmação interna, com **“Keep responding”**
como primário dourado (foco inicial) e “Pass — let Gust resolve” como secundário neutro. Só o
segundo clique explícito encerra a janela. Responder continua em um clique.

Mockup: [`../mockups/option-b.html`](../mockups/option-b.html).

Screenshots:

- Desktop 1440×900: [`response`](../screenshots/option-b/desktop-1440-response.png),
  [`response-light`](../screenshots/option-b/desktop-1440-response-light.png),
  [`pass-confirm`](../screenshots/option-b/desktop-1440-pass-confirm.png),
  [`response-notimer`](../screenshots/option-b/desktop-1440-response-notimer.png),
  [`minimized`](../screenshots/option-b/desktop-1440-minimized.png),
  [`reconnect`](../screenshots/option-b/desktop-1440-reconnect.png),
  [`no-response`](../screenshots/option-b/desktop-1440-no-response.png),
  [`own-action`](../screenshots/option-b/desktop-1440-own-action.png)
- Mobile 390×844: [`response`](../screenshots/option-b/mobile-390-response.png),
  [`minimized`](../screenshots/option-b/mobile-390-minimized.png),
  [`no-response`](../screenshots/option-b/mobile-390-no-response.png),
  [`own-action`](../screenshots/option-b/mobile-390-own-action.png)
- Paisagem 844×390: [`response`](../screenshots/option-b/landscape-844-response.png),
  [`minimized`](../screenshots/option-b/landscape-844-minimized.png),
  [`no-response`](../screenshots/option-b/landscape-844-no-response.png),
  [`own-action`](../screenshots/option-b/landscape-844-own-action.png)

## Anatomia visual

- **Modal base**: idêntico à Opção A — camada com scrim, cabeçalho “Respond to Bia's spell” /
  “Gust” / meta, timer (`0:18`, “No timer”, “Paused”), “View board”, corpo com arte+regra e lista de
  respostas (Defy/Flash com chip “Payable”), rodapé com primário dourado e Pass neutro.
- **Diferença no rodapé normal**: o botão neutro diz **“Pass…”** (61×44 no desktop; 122×44 no
  celular; 249×44 no paisagem) e o hint diz “Gust resolves only after you confirm.” O primário
  continua “Respond with Defy” (166×44 / 220×44 / 345×44).
- **Confirmação** `.response-guard`: clicar em “Pass…” re-renderiza o mesmo diálogo com a regra de
  Gust em texto secundário e o bloco de aviso (borda `--color-warn`, fundo `--color-warn-bg`):
  - título Archivo “Let Gust resolve?”;
  - texto “No response will be played. Gust resolves and your Defy stays in your hand.” (é o
    `aria-describedby` do diálogo nesse estado);
  - rodapé: **“Keep responding”** dourado (ícone escudo, 156×44, foco inicial) e **“Pass — let
    Gust resolve”** neutro (142×44); 10px de distância.
- **Escape na confirmação**: volta para a lista de respostas (foco em “Pass…”), não minimiza nem
  passa. Escape na lista de respostas minimiza para o pill, como na A.
- **Reconnect**: a confirmação também respeita reconnect — “Keep responding” e “Pass — let Gust
  resolve” ficam desabilitados junto com o timer “Paused”.
- **Altura medida**: diálogo normal 620×392 em x=410 y=253.8 (delta 0); confirmação 620×371.8 em
  x=410 y=264.1 (delta 0); celular 374×323.8; paisagem 620×254.4. Sem scroll interno.
- **Estados do demo**: todos os da A mais `pass-confirm` (também no arco de interação: Pass →
  confirmação → Keep responding → volta; Pass → confirmação → Pass — let Gust resolve → `passed`).

## Prós / contras

**Prós**: proteção máxima contra o clique por hábito em Resolve; o “Keep responding” dourado é o
default seguro; mantém o vocabulário, o layout, o foco e os estados da A; ótimo para quem foi
prejudicado em partida real pelo Resolve acidental.

**Contras / riscos**: cobra um clique a mais de **toda** pessoa que legitimamente quer passar,
inclusive em janelas em que ela já decidiu não responder (fadiga / “só mais um clique”); mais um
estado de diálogo e mais transições de foco/Escape para testar; o benefício só aparece em quem
clica rápido, enquanto o custo aparece em todo passe. Por isso não é a recomendação principal —
fica como opção se o Marco priorizar proteção máxima.

## Aceite específico

- Unit: estado `pass-confirm` só é alcançado a partir de “Pass…” na janela de resposta; “Keep
  responding” volta à lista com a seleção preservada; “Pass — let Gust resolve” despacha
  `passPriority`; Escape na confirmação volta para a lista (não minimiza/passa); foco inicial em
  “Keep responding” (nunca no Pass); reconnect desabilita ambos; `aria-describedby` aponta para o
  texto da confirmação.
- E2E: no fluxo real (1440/390/844), Pass abre “Let Gust resolve?”, Keep responding volta sem
  mudar o jogo, o segundo clique explícito passa e fecha; nenhum caminho de um clique passa;
  Respond with Defy continua em um clique; 0 scroll/overflow, alvos ≥ 44px, contraste AA dark/light,
  foco preso; demais estados (timer/no timer/minimized/reconnect/Undo/rematch/espectador) iguais ao
  contrato compartilhado.
- Visual: revisão humana dos screenshots incluindo `desktop-1440-pass-confirm.png` da B.
