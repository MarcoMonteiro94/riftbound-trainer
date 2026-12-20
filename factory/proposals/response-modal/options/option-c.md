# Opção C — Card-first sheet

**Ideia**: a mesma janela de resposta, mas com as cartas como protagonistas. As respostas legais
viram **tiles de carta grandes** (arte 5:7, nome, “Payable”, check), e a superfície se adapta ao
dispositivo: sheet central de 560px no desktop e no paisagem; **bottom sheet** de largura total
(72dvh) no celular retrato, com o tabuleiro visível acima e os botões na zona do polegar. O scrim
é mais leve que o das opções A/B.

Mockup: [`../mockups/option-c.html`](../mockups/option-c.html).

Screenshots:

- Desktop 1440×900: [`response`](../screenshots/option-c/desktop-1440-response.png),
  [`response-light`](../screenshots/option-c/desktop-1440-response-light.png),
  [`response-notimer`](../screenshots/option-c/desktop-1440-response-notimer.png),
  [`minimized`](../screenshots/option-c/desktop-1440-minimized.png),
  [`reconnect`](../screenshots/option-c/desktop-1440-reconnect.png),
  [`no-response`](../screenshots/option-c/desktop-1440-no-response.png),
  [`own-action`](../screenshots/option-c/desktop-1440-own-action.png)
- Mobile 390×844: [`response`](../screenshots/option-c/mobile-390-response.png),
  [`minimized`](../screenshots/option-c/mobile-390-minimized.png),
  [`no-response`](../screenshots/option-c/mobile-390-no-response.png),
  [`own-action`](../screenshots/option-c/mobile-390-own-action.png)
- Paisagem 844×390: [`response`](../screenshots/option-c/landscape-844-response.png),
  [`minimized`](../screenshots/option-c/landscape-844-minimized.png),
  [`no-response`](../screenshots/option-c/landscape-844-no-response.png),
  [`own-action`](../screenshots/option-c/landscape-844-own-action.png)

## Anatomia visual

- **Camada** `.response-layer`: scrim mais leve (`color-mix(in srgb, var(--color-overlay) 72%,
transparent)`), centralizado com 12px de margem; no celular retrato `align-items: flex-end;
padding: 0` para o sheet encostar na base.
- **Sheet/diálogo** `.response-dialog` (mesmo papel semântico `role="dialog" aria-modal="true"`):
  560px no desktop/paisagem; largura total e `border-radius: 8px 8px 0 0`, `max-height: 72dvh` no
  celular retrato. Medidas: desktop 560×392 em x=440 y=253.8 (delta 0); celular 390×388.3 em
  x=0 y=455.7 (delta 0, bottom sheet); paisagem 560×274.4 em x=142 y=57.8 (delta 0). Sem scroll
  interno.
- **Cabeçalho**: mesmo do A/B — kicker “Respond to Bia's spell”, “Gust”, meta, timer (`0:18` /
  “No timer” / “Paused”) e “View board” (44px).
- **Corpo**: coluna da arte do oponente (64px no paisagem, 78px no celular, 132px desktop) + regra
  de Gust e rótulo “You can respond with”; as respostas são `.response-tiles` — botões `.response-tile`
  com arte 5:7, nome, chip “Payable” e check dourado quando selecionado (`aria-pressed="true"` com
  contorno dourado 2px + `--color-primary-soft`). No desktop cada tile mede 88px de largura; no
  celular os tiles dividem a linha, até 116px; no paisagem 64px. O check é `aria-hidden` para não
  duplicar “Selected” no nome acessível.
- **Rodapé**: idêntico ao da A — primário dourado “Respond with Defy” e Pass neutro “Pass — let
  Gust resolve” (medidas 166×44 / 142×44 no desktop; 189.5×44 / 168.5×44 no celular;
  277.5×44 / 256.5×44 no paisagem; gap 8–10px; Pass com fundo transparente).
- **Minimizado**: mesmo pill no fluxo (185×44) e “Respond…” no painel; no celular fica abaixo do
  header sem cobrir o campo.
- **Estados**: mesmos da A (response, response-notimer, minimized, reconnect, no-response,
  own-action, responded, passed).

## Prós / contras

**Prós**: a arte das respostas aparece grande e legível, ajudando quem reconhece carta por arte;
no celular o bottom sheet fica perto do polegar e mantém o campo visível acima; o scrim mais leve
deixa o contexto da mesa mais presente; contraste mínimo mais alto do estudo (5.82 dark / 4.98
light); mantém o Pass secundário e o primário dourado.

**Contras / riscos**: no celular deixa de ser um modal central (vira sheet) — diverge da direção
literal do Marco “modal no meio da tela” nesse viewport; no paisagem os tiles gastam mais altura e
o texto de regra/resumo fica menor; menos texto por resposta que a lista da A (custo/timing/
resumo ficam condensados no chip/nome); mais CSS responsivo e mais estados de tile/foco para
testar; o scrim mais leve exige atenção redobrada ao contraste do fundo (medido AA no mockup).

## Aceite específico

- Unit: tiles renderizam uma entrada por resposta legal (sem duplicar a mesma carta), nome acessível
  inclui nome + “Payable” sem depender do check; selecionar tile atualiza `aria-pressed` e o
  primário “Respond with Defy/Flash”; Pass neutro nunca é foco inicial; no celular retrato o
  contêiner usa bottom sheet (ancorado à base) e `role="dialog"`/`aria-modal="true"` continuam;
  reconnect/timer/Undo/rematch/espectador iguais ao contrato compartilhado.
- E2E: 1440×900 e 844×390 sheet centralizado (delta X = 0) e dentro do viewport; 390×844 bottom
  sheet encostado na base, campo visível acima, sem scroll/overflow; tiles ≥ 44px; contraste AA
  dark/light; texto não cortado; Respond with Defy funciona; Pass fecha; minimizar/reabrir e Escape
  como na A; foco preso no sheet.
- Visual: revisão humana dos screenshots (incluindo `mobile-390-response.png` e
  `landscape-844-response.png`) para validar a direção “cartas como estrela” vs o custo de altura.
