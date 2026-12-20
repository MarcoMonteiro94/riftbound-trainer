# Evidências de craft e auditoria (texto) — #983

Conforme a restrição do ambiente, **nenhum PNG foi aberto/lido** nesta tarefa. A revisão de craft
foi feita com o mockup rodando em Chromium headless via Playwright, medindo `getBoundingClientRect`,
`getComputedStyle`, contraste WCAG calculado, overflow/scroll e snapshots de acessibilidade
(`ariaSnapshot`), além de um teste de interação real dos controles de som/persistência.

Reproduzir tudo (gera 24 screenshots, 21 snapshots ARIA, `evidence/audit.json` e
`evidence/summary.json`):

```bash
node factory/proposals/focus-cue/tools/capture.mjs
```

O script sai com código 0 quando `summary.json.problems` está vazio; cada problema lista
`opção/viewport/estado: motivo`.

## Matriz auditada

Para cada opção A/B/C:

| Viewport      | Tamanho  | Estados auditados                 | Screenshots          |
| ------------- | -------- | --------------------------------- | -------------------- |
| desktop-1440  | 1440×900 | `priority`, `decision`, `waiting` | 3 + `sound-settings` |
| mobile-390    | 390×844  | `priority`, `decision`            | 2                    |
| landscape-844 | 844×390  | `priority`, `decision`            | 2                    |

Total: 21 páginas auditadas + 3 telas de sound-settings = **24 PNGs** em
[`screenshots/option-{a,b,c}/`](./screenshots) e 21 snapshots em
[`evidence/aria/`](./evidence/aria). O audit cobre também os 7 estados do demo (turn, priority,
focus, decision, waiting, opponent passes, result) no HTML navegável; os recortes acima são os
usados para revisão visual/enviados no PR.

## Resultado (`evidence/summary.json`)

```json
{
  "screenshots": 24,
  "auditedPages": 21,
  "problems": []
}
```

### 1. Sem scroll / sem overflow de página

Em todas as 21 páginas: `documentElement.scrollWidth === window.innerWidth` e
`scrollHeight === window.innerHeight` (mesma coisa para `body`), nos três viewports.

### 2. Alvos interativos ≥ 44 px

Todos os botões, links, inputs/range, `role="switch"` visíveis foram medidos (3–7 por página,
conforme o estado): nenhum abaixo de 44×44. Isso inclui: Leave, botão de som (44×44), ação
primária (44 de altura), rail nav (Log/Leave 44), opções de decisão e Confirm (44), e no diálogo
de som: Close, switch, range (altura 44), Test por cue, itens do demo.

### 3. Texto não cortado / sem out-of-bounds

Nenhum elemento textual das superfícies novas (rail, chip, ledger, hero, alerta, decision card/
sheet, ação, confirm, placas) teve `scrollWidth/Height > clientWidth/Height` com overflow
hidden/clip, nem bounding box fora do container. O rail da A no celular cresce para duas linhas
(55.3px) sem truncar; o ledger da C quebra o sub em duas linhas (33.5px) sem ellipsis em texto
essencial.

### 4. Superfícies novas não cobrem cartas/controles

Checagem de interseção > 2px entre as superfícies de cue (rail, chip, ledger, hero, alerta,
decision card/sheet, ação, confirm, placa ativa) e elementos protegidos (`.card-art`,
`.hand-card`, `.bf`, controles do header, rail nav, opções de decisão). **0 interseções** nas
páginas auditadas. No `decision` do celular, o sheet modal existente (comportamento já existente
do app) fica acima do rail nav e o campo reserva a altura do sheet
(`--decision-sheet-h` medido em runtime); o rail/placa continuam livres. No paisagem, o sheet é
modal sobre o campo (comportamento existente), o botão de ação some porque a decisão o substitui e
controle nenhum do header/rail é coberto. O script ignora explicitamente o par
sheet × conteúdo do próprio campo (cartas/mão), que é a natureza modal do sheet.

### 5. Contraste AA (calculado, não estimado)

Cores computadas em Chromium + composição de fundos até opaco; limiar 4.5:1 para texto normal e
3:1 para texto grande/negrito ≥14px. Todas as amostras de texto das superfícies de foco, header,
placas, ação, decision card/sheet e diálogo passaram:

- Dark: mínimo **5.71:1** (C: `decision-alert` gold sobre `primary-soft`; A 5.82, B 5.82).
- Light (`?theme=light`, estado decision nas 3 opções): mínimo **4.57:1** (B/C; A 4.79), 0 falhas.

Os tokens usados são os de `src/app/tokens.css` (copiados no `mockup.css` da proposta).

### 6. Estados, foco e acessibilidade

- **Live regions**: A usa `role="status" aria-live="polite"` no rail visível; B/C usam uma região
  sr-only `role="status" aria-live="polite" aria-atomic="true"` com a frase completa
  (`ariaSnapshot` confirma `status: …`); C adiciona `role="alert"` no alerta persistente de
  decisão. Botões têm `aria-label`/nome acessível (ex.: “Sound cues on”, “Test Your Decision”).
- **Estados cobertos no mockup**: `turn` (Your turn — Main phase), `priority` (You have
  Priority / Chain 1), `focus` (You have Focus / Showdown · Void Gate), `decision` (Your decision
  - decisão “Annie - Dark Child: ready up to 2 runes”), `waiting` (Waiting for Bia), `opponent`
    (Bia passed Priority, cue `opponent-pass`), `result` (Victory + Rematch, cue `result-win`).
- **`prefers-reduced-motion: reduce`** (em A, B e C, estado priority): `focusRail`/ação/placa/
  confirm ficam com `animationName: none`, `animationDuration: 0s`, `transitionDuration: 0s`. O
  estado visual final permanece estático e legível.
- **Teclado/foco**: `:focus-visible` usa `outline: 2px solid var(--color-focus)` (token gold) em
  todos os botões/links/inputs; o diálogo usa `<dialog>.showModal()` (Escape/Close nativos) e
  `aria-expanded` no botão de som.

### 7. Interações reais do diálogo de som (A, B e C)

Teste de ponta a ponta no Chromium (contexto 1440×900, `?capture=1`), em cada opção:

| Verificação                          | Resultado                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Abrir o diálogo pelo botão do header | `dialogOpen: true`                                                                              |
| `aria-checked` inicial               | `"true"`                                                                                        |
| Desligar switch                      | localStorage `riftbound.cues.enabled` = `"false"`                                               |
| Religar switch                       | localStorage = `"true"`                                                                         |
| Mover volume para 70                 | localStorage `riftbound.cues.volume` = `"0.7"`; output `"70%"`                                  |
| Após gesto (pointerdown)             | status `"Audio ready. Cues play on focus changes."`                                             |
| Clicar `Test` do cue Your Decision   | Last cue `"Your Decision · HH:MM:SS"`; `data-last-cue="your-decision"`; `riftbound:cue` emitido |
| Fechar                               | diálogo fechado                                                                                 |
| Reload                               | `aria-checked="true"` e volume `"70"` preservados                                               |
| Clicar na ação primária              | `data-last-cue="your-priority"`                                                                 |
| Erros de página                      | `[]`                                                                                            |

O mockup implementa a síntese WebAudio de verdade (11 receitas por opção), o unlock no primeiro
gesto e o `CustomEvent("riftbound:cue")`; o “Last cue” serve para revisar sem ouvir. O store usa
as chaves propostas (`riftbound.cues.enabled`, `.volume`, `.haptics`) e localStorage com
fallback silencioso.

## Craft critique (auto-revisão por texto, sem abrir imagens)

Seguindo `impeccable`/`craft` + `critique` adaptados ao ambiente (sem subagentes de revisão):

- **Hierarquia**: A — rail é a primeira linha de conteúdo (40px desktop / 55px mobile), título
  display + detalhe + chip; a ação primária é o único gold forte além do chip. B — chip no header
  - hero no painel dão o título maior no desktop (Archivo 20px) e o chip 14px no mobile; a placa
    e o beacon são secundários. C — ledger curto no header (13px) + linhas `You/Bia` no painel +
    alerta em decision; a ação fica 2px. Nenhuma das três usa mais de um primário gold na tela.
- **Espaço/ritmo**: A troca o `PriorityNotice` do painel pelo rail (não duplica); B não cria
  linha nova e usa o espaço do painel; C usa linhas de 8px de padding no ledger. O board mantém
  proporções; nenhum scroll.
- **AI slop / DESIGN.md**: sem gradiente em texto, sem glassmorphism, sem neon, sem cards
  repetidos; tokens Rune gold/petróleo + Archivo/Barlow/JetBrains Mono; sem logos/marca Riot;
  1 primário gold; estado nunca só por cor; ícones simples `aria-hidden`.
- **O que corrigi durante a revisão**: (1) separei o cue de “You have Priority” do de “oponente passou” por precedência para não tocar dois sons no mesmo snapshot; (2) evitei que o sheet de
  decisão cobrisse o rail no celular reservando a altura medida do sheet e subindo o sheet acima
  do rail nav; (3) troquei o botão “Answer decision” desabilitado por um dock vazio no decision
  (igual ao app, o `ChainAction` sai quando a decisão é sua); (4) no celular ocultei a zona de
  runas decorativa para a coluna de ação não sobrepor cartas; (5) removi um pseudo-label “Ready”
  que poderia ser cortado em paisagem; (6) aumentei opções de decisão para 44px.
- **Riscos para a revisão humana**: como não lemos os PNGs, vale olhar principalmente os
  screenshots `mobile-390-decision` (sheet + rail + placa + mão no mesmo quadro),
  `landscape-844-priority` (densidade do board + chip/rail) e `desktop-1440-sound-settings`
  (rolagem interna do diálogo com todos os 11 cues) antes do OK.

## Como revisar manualmente

1. Abra `mockups/index.html` no navegador (ou `option-a.html`, etc.) e use **Proposal demo** para
   percorrer os estados. O primeiro clique já libera o áudio; o botão de alto-falante no header
   abre os controles e o catálogo de cues com `Test`/“Last cue”.
2. Compare os 3 caminhos: mude entre A/B/C no diálogo do demo; teste `?theme=light` e
   `prefers-reduced-motion` no DevTools.
3. Use os PNGs em `screenshots/option-a|b|c/` em 1440×900, 390×844 e 844×390; os snapshots ARIA
   equivalentes estão em `evidence/aria/`.
4. Se aprovar uma opção, a implementação segue o plano de `README.md`/`sound-plan.md` e os
   critérios de aceite da página `options/option-*.md` (unit + E2E online real, sem estado
   injetado). Nada de produção foi alterado neste PR.
