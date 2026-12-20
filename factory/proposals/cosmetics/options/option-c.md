# Opção C — Live preview drawer

**Ideia**: manter o contexto à vista e escolher olhando um preview vivo. O perfil premium ganha
um primário **Customize cosmetics**; playmat, card back e alt art abrem num **drawer** lateral
(560 px) no desktop e num **bottom sheet** (até 88dvh) no celular, por cima da página com scrim.
No editor de deck, a ação **Art** abre o mesmo drawer com o seletor de impressões e um primário
**Save deck**. O fundo fica `inert` e sem testids duplicados; Esc/scrim/Close fecham; foco vai
para o diálogo.

Mockup: [`../mockups/option-c.html`](../mockups/option-c.html). Screenshots (36 em
[`../screenshots/option-c/`](../screenshots/option-c)).

## Anatomia e diferenças

- **Cromo e tokens iguais** às outras opções (`SiteShell`, conta, tipografia, cores). No perfil
  premium, além do resumo e do preview “On the table”, há o primário **Customize cosmetics**
  (único dourado da página) e **Open deck editor** secundário; `profile-guest`/`profile-free`
  mantêm o bloqueio e os CTAs.
- **Drawer de pickers** (`playmats`, `cardbacks`, `save-error`): `<aside class="drawer"
role="dialog" aria-modal="true" aria-labelledby="drawer-title">` com cabeçalho (kicker, `h2`
  Playmat/Card back, lede, X de 44 px), depois `.drawer-body` com preview + grade de 3 colunas
  (2 no celular) e ações no rodapé do drawer: **Save changes** (primário único), **Reset to
  default**, **Close**; alerta de erro e **Try again** quando `save-error`. O scrim cobre o
  perfil (que fica `inert` e sem `data-testid` para não duplicar probes); salvar fecha o drawer e
  volta ao perfil com `saved-status`.
- **Drawer de alt art** (`altart-select`, `altart-no-alt`): aberto por cima do editor de deck
  (`inert` no fundo), com o painel de impressões (radios full card, preview grande, fatos),
  ações no rodapé **Save deck** (primário do drawer), **Zoom**, **Use default printing**,
  **Reset alt arts** e **Close** (ou só Save deck/Close na carta sem alternativa). `deck-status`
  aparece dentro do drawer depois de salvar.
- **Dialogs** (`altart-zoom`, `altart-reset`, `reset-loadout`): mesma anatomia das Opções A/B
  (zoom 80–140% com comparação full card, reset com Cancel autofoco e botão danger), com fundo
  `inert`.
- **Mesa**: idêntica às outras opções (prática/online/espectador, playmats por assento, card
  backs sem identidade, spectator open-hand #929, 0 scroll).
- **Mobile**: o drawer vira bottom sheet de largura total (max 88dvh, rolagem interna), cantos
  arredondados no topo; o restante do layout e os boards seguem os mesmos breakpoints.

## Trade-offs

- **Prós**: preview ao vivo sem sair do perfil/editor; troca rápida entre opções; um só
  componente de picker serve perfil e editor.
- **Contras**: é um overlay no caminho normal (o `DESIGN.md` prefere evitar modais no fluxo);
  exige cuidado de foco/Esc/inert, scrim e altura no celular; em paisagem o drawer compete com
  os 390 px de altura; mais estado de abertura/fechamento para sincronizar.
- **Recomendação**: não é a escolhida; a Opção A entrega o mesmo preview grande sem overlay por
  cima da página, mantendo o padrão do produto de fluxo direto no conteúdo.

## Medições e aceite

Mesmo crivo da Opção A via `tools/capture.mjs`: 36 páginas, 0 problemas, 0 alvos < 44 px, 0
texto cortado, 0 overflow X, contraste mínimo **4.82:1** (AA), boards com 0 scroll em
1440×900/390×844/844×390, interações de drawer (abrir, selecionar, salvar, fechar, Save deck,
zoom, reset) sem erros, reduced motion desligado e privacidade preservada.
