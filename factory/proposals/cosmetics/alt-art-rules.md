# Regras visuais para alt art oficial (#1015)

Este documento define como exibir arte alternativa oficial de carta **sem quebrar a leitura de
custo, nome, tipo e Might** e sem inventar uma “carta paralela”. A implementação deve seguir
estas regras em editor, preview e mesa.

## O que é a arte oficial

- O catálogo (`src/lib/sim/cards/data/catalog.json`) expõe uma face completa oficial por
  `imageUrl` principal e impressões em `prints` (`riftbound_id`, set, `alternateArt`,
  `overnumbered`, `signature`, raridade, artista). Hoje **não há URL de arte por impressão**;
  a implementação adiciona esse mapeamento (importador/schema) para as impressões que tenham
  arte própria. Ver [`../audit.md`](../audit.md).
- As imagens oficiais são **full card 5:7** (exceto Battlefields, 7:5): nome, custo, símbolos de
  Power, tipo, texto e Might já estão impressos na arte. A UI **não redesenha** a carta e não
  precisa reconstruir o frame para exibir alt art.
- **Default = impressão principal do #884**: `prints[0]` (base, sem
  `alternateArt`/`overnumbered`/`signature`, preferindo sets base). Toda carta sem escolha
  explícita usa a arte principal em biblioteca, detalhe, editor, preview e mesa. A escolha de
  alt art é um override cosmético **no deck**, não um novo default global.

## Como recortar e enquadrar

- **Nunca recortar a face da carta.** Use a imagem inteira em proporção 5:7
  (`aspect-ratio: 5 / 7`, `object-fit: cover`/`background-size: cover`/100% exatos), como o
  `CardImage` já faz. Nada de `object-position` deslocado, zoom de capa ou máscara que corte a
  faixa de custo/nome/Might.
- **Sem scrim sobre a arte.** Overlays de estado (dano, contador de buff, ataque, alvo,
  destaques de log) continuam nos cantos/fora da área de leitura como no `Card.tsx` atual
  (`.cardTop`, `.cardBottom`, `.cardKeywords`), em chips opacos com tokens de status. Não
  coloque gradiente escuro, tarja, blur ou texto novo por cima do nome/custo/Might impressos.
- **Preview e modal**: o card grande usa a mesma imagem full card, sem recorte, com o texto de
  regras em painel separado (`CardPreview`/`RulesText`), nunca por cima da arte. No dialog de
  comparação (`altart-zoom`), as duas opções ficam lado a lado em viewports de mesma altura; o
  zoom é sobre a carta inteira (escala uniforme 80–140%, 5:7), sem cortar bordas; o rótulo da
  impressão (Default · OGN 036 / Alternate art · PR 036a) fica fora do viewport.
- **Miniaturas** (linha do deck, tile do picker, mão): mesma proporção 5:7; a miniatura pode
  ficar pequena, mas não pode ser cortada em outra proporção nem esticada. Em linha de deck
  mostre a arte escolhida + badge textual (“Alternate art”/“Default printing”/“1 printing”),
  para a escolha não depender só da imagem.
- **Fundo/borda**: a carta mantém `--radius-card` (6 px), borda 1 px e sombra de peça flutuante
  quando aplicável; a moldura não cobre a borda impressa da arte. Em preview grande use
  `--shadow`/`--shadow-strong`, nunca sombra colorida.

## Legibilidade de custo, nome e Might

- Os valores que o jogador lê para jogar continuam vindo dos dados/engine: custo em
  `.cardTop`/badge, Might em `.cardBottom`, dano/buff/stunned/exhausted nos chips de estado e
  labels acessíveis (`card.label`). Não confie só no texto impresso na arte para a mesa/estado.
- Em cartas pequenas do celular (48–60 px de largura), o texto impresso pode ficar ilegível; a
  regra existente continua: mostrar custo, Might e badges de estado, com nome/keywords no nome
  acessível e preview ao toque/clique longo. A alt art não muda esse comportamento.
- Alt art **não** altera layout, tamanho, posição dos badges, hit area (≥ 44 px quando a carta é
  alvo) ou contraste dos chips; a legibilidade não pode depender de qual arte está escolhida.
- Em preview/zoom, mostre também os fatos da impressão em texto (set/número, “Alternate art”/
  “Promo”/“Showcase”, artista quando houver) para a escolha ficar acessível a quem não distingue
  as artes visualmente. 18 cartas não têm artista em nenhuma impressão — o campo simplesmente é
  omitido, nunca “Unknown” inventado.

## Lista de impressões e estados

- Seletor por carta no editor: `role="radiogroup"` com a opção **Default printing** (impressão
  principal) sempre presente e selecionada por padrão; opções adicionais só para impressões
  oficiais cuja arte difere de fato da principal. Cada opção tem preview full card, rótulo
  (Default printing / Alternate art / Overnumbered / Signature / Promo, conforme os flags e o
  set) e meta (set + número + raridade/artista). Não liste 19 “impressões” de uma Rune com a
  mesma arte; agrupe por arte e mostre uma entrada por arte distinta com o número de
  impressões/finishes.
- **Carta sem alternativa** (uma impressão, ou todas as impressões com a mesma arte): estado
  explicativo “No alternate art” com a impressão única (“<Nome> has one official printing
  (OGN 185 · Common). It always uses the default printing.”), a arte default em preview e sem
  radios — nunca um seletor vazio ou opções desabilitadas sem explicação.
- **Reset**: “Use default printing” volta a carta selecionada para a impressão principal no
  draft; “Reset alt arts” (com confirmação) volta todas as cartas do deck para o default,
  preservando playmat e card back. “Done”/fechar não descarta silenciosamente: mudanças fazem
  parte do draft do deck e o dirty guard existente (`unsaved-indicator`/leave confirm) continua
  valendo; **Save deck** aplica tudo.
- **Interação**: setas do radiogroup ou Tab movem o foco; Enter/Espaço selecionam; foco dourado
  `:focus-visible`; zoom com botões −/+ de 44 px, nível anunciado em `role="status"
aria-live="polite"` (sem anunciar a cada transição se não for necessário); Esc fecha o dialog e
  devolve o foco ao elemento que o abriu (Zoom/Art).

## Mesa, preview e privacidade

- A arte escolhida aparece na carta do deck em jogo (mão, Base, battlefield, Trash público),
  no preview grande e no tile do editor/detalhe dentro do contexto do deck; a **biblioteca**
  (`/cards`) e o detalhe público continuam mostrando a impressão principal (#884) — a escolha é
  do deck/jogador.
- **Carta oculta** (mão do oponente, deck, facedown): nunca renderize a arte escolhida; use o
  card back do dono (textura pura) com nome acessível genérico (“Hidden card”/“Facedown card”) e
  sem `defId`/nome/URL da carta no DOM. No online, o frame do oponente/espectador não recebe a
  arte da carta oculta; o espectador open-hand (#929) vê as mãos abertas normalmente, com a arte
  da impressão resolvida do deck de cada assento.
- **Fallback**: se a arte alternativa falhar ao carregar ou não existir URL para a impressão
  escolhida, caia para a arte principal (`CardImage` com fallback textual/arte principal) e
  mostre um aviso discreto no editor; nunca um card quebrado nem um slot vazio.

## Checklist para a implementação

- [ ] `prints[0]`/#884 intacto como default em biblioteca, detalhe, editor, preview, mesa.
- [ ] Resolvedor impressão → arte oficial (schema/importador) com teste de regressão.
- [ ] Seletor só lista artes oficiais distintas; default sempre presente; carta sem alternativa
      explica; reset confirmado; zoom full card 5:7 sem recorte.
- [ ] Overlays de custo/dano/Might/estado inalterados e legíveis; badges acessíveis/fatos da
      impressão em texto.
- [ ] Carta oculta/facedown nunca usa arte da carta; card back só textura; online/spectator sem
      vazamento de defId/nome/URL.
- [ ] Testes unitários + E2E (desktop 1440×900 e mobile 390×844) com o mesmo caminho de jogo real
      da issue.
