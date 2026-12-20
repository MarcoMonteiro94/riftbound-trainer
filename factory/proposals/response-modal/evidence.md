# Evidências de craft e auditoria (texto) — #989

Conforme a restrição do ambiente, **nenhum PNG foi aberto/lido** nesta tarefa. A revisão de craft
foi feita com os mockups rodando em Chromium headless via Playwright, medindo
`getBoundingClientRect`, `getComputedStyle`, contraste WCAG calculado, overflow/scroll, foco e
snapshots de acessibilidade (`ariaSnapshot`), além de um teste de interação real dos fluxos de
Respond/Pass/minimizar/reconectar.

Reproduzir tudo (gera **46 screenshots**, **46 snapshots ARIA**, `evidence/audit.json` e
`evidence/summary.json`):

```bash
node factory/proposals/response-modal/tools/capture.mjs
```

O script sai com código 0 quando `summary.json.problems` está vazio; cada problema lista
`opção/viewport/estado: motivo`.

## Matriz auditada

Para cada opção A/B/C (15 páginas cada; B tem 16 por incluir `pass-confirm` no desktop):

| Viewport      | Tamanho  | Estados auditados                                                                                                                            |
| ------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| desktop-1440  | 1440×900 | `response`, `response-light` (tema claro), `response-notimer`, `minimized`, `reconnect`, `no-response`, `own-action` (+ `pass-confirm` na B) |
| mobile-390    | 390×844  | `response`, `minimized`, `no-response`, `own-action`                                                                                         |
| landscape-844 | 844×390  | `response`, `minimized`, `no-response`, `own-action`                                                                                         |

Total: **46 PNGs** em [`screenshots/option-{a,b,c}/`](./screenshots) e **46 snapshots ARIA** em
[`evidence/aria/`](./evidence/aria). O audit cobre também os estados extras do demo navegável
(`responded`, `passed`) no fluxo de interação.

## Resultado (`evidence/summary.json`)

```json
{
  "screenshots": 46,
  "auditedPages": 46,
  "problems": []
}
```

### 1. Sem scroll / sem overflow de página

Em todas as 46 páginas: `documentElement.scrollWidth === window.innerWidth`,
`scrollHeight === window.innerHeight` (o mesmo para `body`), nos três viewports. O diálogo também
fica dentro do viewport com 0 overflow interno (`scrollWidth === clientWidth`,
`scrollHeight === clientHeight`; corpo com `scrollHeight === clientHeight`).

### 2. Alvos interativos ≥ 44 px

Todos os botões/links/controles visíveis e habilitados foram medidos em todas as páginas (1–8 por
página, conforme o estado): **0 abaixo de 44×44**. Isso inclui linhas de resposta (52px desktop /
48px celular / 44px paisagem), tiles da C, “View board” (44×44+), “Respond with Defy” (44 de
altura em todos os viewports), Pass (44 de altura), pill “Respond to Gust” (185×44), “Respond…” do
painel (238×44) e o “Resolve” do estado sem resposta (104×44). Controles desabilitados no
`reconnect` são excluídos do requisito de alvo ativo e, ainda assim, medem ≥ 44px.

### 3. Texto não cortado / sem out-of-bounds

Nenhum elemento textual dos contêineres do modal/pill/Spotlight/Focus/Chain/ação teve
`scrollWidth/Height > clientWidth/Height` com overflow `hidden`/`clip`, nem bounding box fora do
contêiner (`±2px`). Os snapshots ARIA confirmam os textos completos (título “Gust”, regra de Gust,
“Respond to Bia's spell”, “You can respond with”, “Defy Reaction · Counter Gust (costs 4 or less).
Payable”, “Pass — let Gust resolve”, “No timer”, “Reconnecting…”, etc.).

### 4. Modal: dentro do viewport, centralizado, sem sobreposição de botões

| Opção | Estado                  | Rect (x, y, w×h)      | Centro ΔX | Pass bg            | Gap primário↔Pass | Overflows |
| ----- | ----------------------- | --------------------- | --------: | ------------------ | ----------------: | --------- |
| A     | desktop response        | 410, 253.8, 620×392.3 |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| A     | mobile response         | 8, 260.1, 374×323.8   |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| A     | landscape response      | 112, 67.8, 620×254.4  |         0 | `rgba(0, 0, 0, 0)` |               8px | 0         |
| B     | desktop response        | 410, 253.8, 620×392.3 |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| B     | desktop pass-confirm    | 410, 264.1, 620×371.8 |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| B     | mobile response         | 8, 260.1, 374×323.8   |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| B     | landscape response      | 112, 67.8, 620×254.4  |         0 | `rgba(0, 0, 0, 0)` |               8px | 0         |
| C     | desktop response        | 440, 253.8, 560×392.3 |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| C     | mobile response (sheet) | 0, 455.7, 390×388.3   |         0 | `rgba(0, 0, 0, 0)` |              10px | 0         |
| C     | landscape response      | 142, 57.8, 560×274.4  |         0 | `rgba(0, 0, 0, 0)` |               8px | 0         |

A e B ficam centralizadas em todos os viewports. C fica centralizada no desktop e no paisagem; no
celular retrato é um bottom sheet intencional (largura total, base no fim da tela, campo visível
acima). Nenhum par de botões do diálogo se sobrepõe (`buttonOverlaps: []` em todas as páginas).
Fora do modal (`minimized`, `no-response`, `own-action`), as superfícies novas (pill/faixa/“Respond…”/
Spotlight/Focus/Chain/ação) têm **0 interseção** com cartas (`.card-art`), mão (`.hand-card`),
battlefields (`.bf`), controles do header ou rail; o pill e a faixa de reabertura ocupam fluxo
próprio abaixo do header.

### 5. Pass é secundário, nunca “Resolve”

Em todos os estados com modal: o botão de Pass tem fundo computado `rgba(0, 0, 0, 0)` (transparente
sobre o rodapé neutro), borda `--color-border-hover`, texto começa com “Pass” e nunca é “Resolve”;
o primário é dourado (`--color-primary`, texto `--color-on-primary`) com “Respond with Defy/Flash”
ou, na confirmação da B, “Keep responding”; distância entre os dois ≥ 8px. O foco inicial é a
resposta selecionada (Defy) — ou “Keep responding” na confirmação da B — **nunca** o Pass.

### 6. Contraste AA (calculado, não estimado)

Cores computadas em Chromium + composição de fundos até opaco; limiar 4.5:1 para texto normal e
3:1 para texto grande/negrito ≥14px. Textos de elementos desabilitados/`inert` são excluídos do
limiar AA (WCAG 1.4.3), mas continuam medidos.

- Dark, mínimo por opção: **A 5.34:1**, **B 5.34:1**, **C 5.82:1**; 0 falhas.
- Light (`?theme=light`, estado `response`): mínimo **A 4.51:1**, **B 4.51:1**, **C 4.98:1**;
  0 falhas e 0 overflow.
- Os tokens são os de `src/app/tokens.css` (copiados no `mockup.css` da proposta).

### 7. Acessibilidade e estados

- **Diálogo**: `role="dialog"`, `aria-modal="true"`, `aria-labelledby="response-title"` (texto
  “Gust”), `aria-describedby` apontando para a regra do oponente (ou para o texto da confirmação na
  B). Enquanto aberto, `#match-root` tem `aria-hidden="true"` e `inert`; os snapshots ARIA mostram
  só o diálogo (título, textos, timer, respostas, botões). Com o modal fechado/minimizado, o
  snapshot volta a mostrar a mesa e o pill.
- **Timer**: `role="timer"` com `aria-label` “Time left 0:18” / “No timer” / “Timer paused”.
  Reconnect tem faixa `role="status"` “Reconnecting… Actions are paused until the table reconnects.”.
- **Foco e teclado**: 12 Tabs consecutivos permanecem dentro do diálogo (focus trap); clicar no
  scrim não muda de estado; “View board”/Escape minimizam e mandam foco ao pill; reabrir pelo pill
  manda foco para Defy; Escape na confirmação da B volta para a lista de respostas (não passa).
- **Reduced motion**: em A, B e C, com `reducedMotion: "reduce"`, `.response-dialog` e
  `.response-layer` ficam `animationName: none`, `animationDuration: 0s`, `transitionDuration: 0s`;
  estados, foco e contraste continuam.
- **Dark/light**: 46 páginas + auditoria extra de light nas 3 opções; tokens de `tokens.css`; nenhum
  texto depende só de cor (ícone + rótulo, chip “Payable” textual, `aria-pressed` + contorno + check).

### 8. Interações reais (A, B e C)

Teste em Chromium 1440×900 (`?capture=1`) nas 3 opções, resultado em `audit.interactions`:

| Verificação                                                                                         | A                 | B                                                           | C                 |
| --------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------- | ----------------- |
| Diálogo visível no estado `response`, `role=dialog`, `aria-modal=true`, título “Gust”               | sim               | sim                                                         | sim               |
| Foco inicial na opção Defy (não Pass)                                                               | sim               | sim                                                         | sim               |
| Clicar Flash muda o primário para “Respond with Flash”                                              | sim               | sim                                                         | sim               |
| Clicar Defy volta para “Respond with Defy”                                                          | sim               | sim                                                         | sim               |
| Focus trap em 12 Tabs                                                                               | sim               | sim                                                         | sim               |
| Scrim click não passa                                                                               | sim               | sim                                                         | sim               |
| “View board” → `minimized`, pill visível, foco no pill                                              | sim               | sim                                                         | sim               |
| Pill reabre e foca Defy                                                                             | sim               | sim                                                         | sim               |
| Escape minimiza (não passa) e foca o pill                                                           | sim               | sim                                                         | sim               |
| Fluxo de Pass                                                                                       | direto → `passed` | confirmação → Keep responding volta; Pass anyway → `passed` | direto → `passed` |
| “Respond with Defy” → `responded`, Defy na Chain + log, modal fecha                                 | sim               | sim                                                         | sim               |
| `reconnect`: diálogo visível, primário/Pass `disabled`, texto “Reconnecting…”, timer “Timer paused” | sim               | sim                                                         | sim               |
| `response-notimer`: chip “No timer”                                                                 | sim               | sim                                                         | sim               |
| `no-response`: 0 diálogo/pill, “Resolve” existente, nota “No legal response.”                       | sim               | sim                                                         | sim               |
| `own-action`: 0 diálogo/pill, “Waiting for Bia”, “Controller: You”, sem “Respond…”                  | sim               | sim                                                         | sim               |
| Erros de página                                                                                     | `[]`              | `[]`                                                        | `[]`              |

### 9. Limitações do mockup

- Os mockups são artefatos de revisão estáticos (HTML/CSS/JS de demo), **não** a produção. O timer
  do mockup é um valor de exemplo (“0:18”) e não conta; a lógica real deve usar
  `MatchClocks.actionDeadlineAt[seat]` e expiração do servidor (ver README).
- O estado `reconnect` é demonstrado por troca de estado no demo (mesmo layout/copy), não por uma
  conexão WebSocket real.
- A garantia final de comportamento visual/funcional é a revisão humana dos PNGs (o agente não lê
  imagens) mais o CI/E2E da implementação futura; este PR não altera produção.
