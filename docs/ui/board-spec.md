# Spec do campo de jogo: gramática do RiftAtlas aplicada ao Riftbound Trainer

Data: 2026-12-16. Fonte: partida Solo Room → Two-Sided Practice em play.riftatlas.com (conta do Marco, deck "Diana, Lunari / Diana, Scorn of the Moon" contra o deck comunitário "Kai'Sa, Survivor / Kai'Sa, Daughter of the Void V2"), mais um replay público ("Singularity, Kai'Sa vs Riven") para ver um tabuleiro cheio. Os números vêm de `getBoundingClientRect` e `getComputedStyle` no browser, nos viewports 1440x900, 1280x720, 390x844, 360x740 e 844x390. As capturas estão em `factory/ui-refs/ra-live/<viewport>-<NN>-<estado>.png`.

Escopo: este documento descreve **layout e gramática de interação**. Não copiem código, logos, marca, fundos de carta, verso de carta nem outros assets do RiftAtlas. A arte das cartas vem do nosso catálogo. Onde o RiftAtlas é manual (é um simulador de mesa: contadores, buffs, alvo e conquista são decididos pelo jogador), o nosso motor decide as regras. Por isso guardamos **onde** e **como** cada coisa aparece e trocamos o "o jogador faz à mão" por "o motor oferece só o que é legal".

---

## 1. Princípios (resumo)

1. Um único ecrã fixo. **A página nunca rola** em nenhum viewport: `scrollHeight == innerHeight` e `scrollWidth == innerWidth` em todas as medições, com `body { overflow: hidden }`.
2. Mesa espelhada por rotação de 180°: quem joga fica sempre em baixo. O lado de cima é o mesmo layout rodado (cartas do oponente aparecem de cabeça para baixo, incluindo o texto das battlefields do lado dele). Ao trocar de lugar (hot-seat), a mesa inteira roda e a pessoa que passa a jogar fica em baixo (`1440x900-36-switched-to-opponent.png`).
3. Todas as cartas da mesa têm **o mesmo tamanho base** (`--card-width`), calculado pelo tamanho do viewport. Runas, legend, champion, unidades, deck e trash usam esse tamanho. Só a mão (um pouco maior no telemóvel), a battlefield (carta deitada) e o preview (cerca de 3x) fogem dele.
4. A battlefield é **uma carta deitada no centro de uma zona vazia**. A arte dela **não** é fundo da zona. As unidades ficam em fila acima e abaixo da carta, do lado de quem as controla.
5. Pouco cromo: fundo azul-petróleo escuro, linhas de 1px quase invisíveis, sem sombras decorativas. A cor vem da arte das cartas. Usem dourado e teal só para estado (pontuação atual, contestado, seleção) e verde/azul só para a ação principal do momento.
6. Ações contextuais aparecem **junto ao objeto** (popover de conquista ao lado da battlefield, moeda de auto-pay em cima da carta da mão, botão de alvo no canto da carta da chain). Não ficam numa barra global.
7. No desktop a chain vive numa coluna lateral fixa de 248px (com o log e o chat). No telemóvel vira um cartão compacto flutuante de cerca de 125x62px no centro da mesa.

---

## 2. Cores, tipografia e materiais (medidos)

- Fundo da página: `#07101C`, com `linear-gradient(160deg, #1D324D, #1A2B43)`, um radial teal no canto superior esquerdo (`rgba(70,133,130,.32)` até 36%) e um radial dourado no canto inferior direito (`rgba(167,134,76,.22)` até 42%). O efeito é escuro e calmo, sem textura.
- Moldura da mesa: inset de 5px nos quatro lados, `border-radius: 16px`, borda `1px rgba(134,168,246,.42)`. Por cima há uma grelha de 2px quase invisível (`rgba(182,203,255,.01)`).
- Zonas (base, linhas de runas, battlefields): borda `1px rgba(221,232,255,.15)`, raio de cerca de 4px, fundo transparente. A battlefield tem um radial muito leve `rgba(136,168,240,.05)`. Nas zonas de base e runas, a borda é só de cantos e meia-aresta (cantoneiras de cerca de 8px nos cantos), não um retângulo completo.
- Tipografia: uma família grotesca única (no RiftAtlas é Bricolage Grotesque; usem a nossa). Escala medida em 1440x900:
  - Log: 10.8px, peso 400 (verbos a 600).
  - "Turn N": 14.7px / 600.
  - Rótulos em maiúsculas (FLOATING, SWITCH SEAT, PLAY AS …): 8–10px, peso 600, letter-spacing de cerca de 0.06em, cor `rgb(111,132,163)` nos rótulos passivos.
  - Contadores de deck: 16.6px / 800 num chip escuro.
  - Números do track de pontos: 20.6px / 850. O ponto atual: 24.5px, dourado `#F6DCA0`.
  - Contador de unidades no canto da battlefield: 8.6px, `rgb(159,181,227)`.
- Usos de dourado e teal:
  - Pontuação atual do oponente: anel e numeral dourados.
  - Pontuação do jogador local: anel teal `rgba(79,178,159)` com brilho, e uma linha teal que liga os nós já conquistados (0→N).
  - Battlefield contestada ou em showdown: a borda da zona passa a bronze/dourado claro.
  - Seleção de mulligan: borda laranja `rgba(255,174,128,.78)`.
  - Turno ativo: barra vertical teal (jogador local) ou dourada (oponente) à esquerda de "Turn N" no topo do painel lateral.
- Botões:
  - "End Turn": vidro escuro `rgba(8,15,28,.88)`, borda `rgba(220,236,255,.22)`, raio de 3px, 127x54 em 1440.
  - Ação primária de conquistar: verde sólido `rgb(44,133,100)`.
  - "Resolve" da chain: gradiente azul `rgb(96,144,212)` → `rgb(58,98,157)`, borda `rgba(205,228,255,.88)`, peso 800.
  - Secundários: gradiente `rgba(48,67,91,.7)` → `rgba(25,36,53,.84)`.

---

## 3. Layout por viewport

### 3.1 Desktop 1440x900 (referência principal)

Capturas: `1440x900-14-main-phase-t1.png`, `-22-conquered-scored.png`, `-39-showdown-contested.png`, `-47-large-hand.png`, `-59-replay-dense-chain.png`.

Grelha raiz: mesa de 1430x890 (inset de 5px) com `grid-template-columns: 1fr 248px`. O campo ocupa 1180px e o painel lateral 248px. Tamanho base das cartas: `--card-width = 82.75px` (5.172rem) e `--card-height = 115.3px` (rácio de cerca de 0.718). As imagens das cartas na mesa medem 81x113 dentro de um botão de 83x115.

O campo (1180x888) divide-se em três faixas horizontais:

| Faixa             | y       | Altura | Conteúdo                                                                       |
| ----------------- | ------- | ------ | ------------------------------------------------------------------------------ |
| Banda do oponente | 6–361   | 355    | grelha de 2 linhas de 140px + 1 linha de 56px (a mesma da banda local, rodada) |
| Battlefields      | 304–595 | 291    | duas zonas de 451x291 (x=142 e x=600), com cerca de 8px entre elas             |
| Banda local       | 539–894 | 355    | colunas `[rune-play 451] [base 386 (1.5fr)] [ação 113] [95] [95]`              |

As bandas sobrepõem-se às battlefields em cerca de 51px (`--battlefield-overlap` = 3.18rem). As cartas da primeira linha de cada banda encostam à borda da zona de battlefield sem a tapar.

Banda local (de baixo), da esquerda para a direita:

- Track de pontos local: rail de 101x305 em x=31, y=497. São 9 nós em zigue-zague de duas colunas (nós de 43px, linha de 61px, gap de colunas = 0.34 × nó). O 8 fica em cima e o 0 em baixo. O nó atual cresce para 53–55px.
- Placa do jogador (nome e relógio): 128x72 em x=17, y=805. Tem um chip de relógio por baixo.
- Linha de runas: começa em x≈230, y=615. Cada runa é uma carta completa de 81x113, com 16px entre elas. A contagem "prontas/total" (ex.: "1/2") fica no canto superior direito da linha (x≈490, y=609).
- Rune deck: pilha de 94x127 em x=158, y=763 (canto inferior esquerdo), com chip de contagem no canto superior direito ("10"). Ao lado fica o bloco FLOATING Energy/Power (83x74), que no nosso trainer vira só leitura ou desaparece.
- Base: faixa de 441x140 em x=505, y=599 (à direita das runas). As unidades entram em fila horizontal.
- Legend e Champion: duas cartas 83x115 em x=978 e x=1080, y=624 (à direita da base, no canto do jogador).
- Main deck: x=967, y=764, 94x127, com chip "34". Trash à direita (x≈1083, y=776), com a carta do topo visível e um chip de contagem.
- Mão: centrada em baixo (centro em x≈620), cartas de 76–87 x 107–115 (o tamanho base com rotação), topo em y≈793. **A mão sangra para fora do ecrã** em cerca de 20px: só se vê nome, custo e topo do texto. Ver §5.
- Coluna de ação (x=1055, à direita da battlefield direita, entre as bandas): "SWITCH SEAT" 127x39 (y=500) e por baixo "END TURN" 127x54 (y=542).
- Ferramentas: dois ícones de 52x40 em x≈855, y=859, junto à mão (Actions ⚡ e Toggles 👁). No trainer só fica o que o motor precisa (ver regras).

Banda do oponente (rodada 180°): main deck no canto superior esquerdo (131,9) com o trash à esquerda (contagem "0" a x=45); legend e champion em (30,161) e (131,161); base de 441x140 em (246,161); linha de runas à direita em cima (≈720–1050, y=160); rune deck no canto superior direito (941,11); placa do oponente 128x72 em (1048,8); track de pontos do oponente em x=1062, y=98, com o 0 em cima e o 8 em baixo; mão do oponente centrada no topo (y≈-15, sangra para cima). Um botão de olho 26x26 em (841,94) esconde ou mostra a mão do oponente.

Painel lateral (x=1189, largura 242, altura 883), de cima para baixo:

- Cabeçalho (106px): "Turn N" + relógio + código da sala + ícones (definições, recolher, ecrã inteiro); o seletor "PLAY AS TITO | PLAY AS OPPONENT" (dois segmentos de 118x19, o ativo em verde); a linha de ícones Rewind (39x33), Social, "» NEXT" e "LEAVE".
- Log: 278px quando a chain está vazia. Agrupa por "TURN N · JOGADOR" (separador dourado ou teal). Cada linha tem hora, verbo a negrito, miniatura da carta (16px) e o nome da carta a negrito. Quando a chain tem itens, o log encolhe para cerca de 100px (ver `1440x900-25-spell-chain.png`).
- Painel da chain: 108px quando vazio; 418px com itens. Ver §7.
- Chat: 385px, com o campo de escrita no fundo. Os botões Bug e Help ficam no canto inferior esquerdo.

### 3.2 Desktop 1280x720

Capturas: `1280x720-14-main-phase-t1.png`, `-25-spell-chain.png`, `-47-large-hand.png`.

Mesma gramática, escala de 0.956: `--card-width = 79.5px` e altura de 110.8px. Campo de 1020px mais painel de 248px (o painel **não** encolhe). Battlefields de 375x251 em y=234; BF card de 133x95; base de 357x110; legend e champion de 80x111. No painel, o log tem 193px quando há chain e o painel da chain 370px. O track de pontos mantém nós de cerca de 41px. Sem scroll.

### 3.3 Telemóvel retrato 390x844

Capturas: `390x844-14-main-phase-t1.png`, `-17-unit-played-base` (há a versão 360), `-21-conquer-prompt.png`, `-25-spell-chain.png`, `-30-target-arrow.png`, `-39-showdown-contested.png`, `-47-large-hand.png`, `-59-replay-dense-chain.png`.

Sem painel lateral. Tamanho base: `--card-width = 43.2px` (2.699rem) e altura de 60px. As cartas colocadas na mesa ficam um pouco maiores: `--placed-card-width = 49.7px`, 69px de altura. A mesa ocupa os 384x838 inteiros (inset de 3px). De cima para baixo:

| y (px)       | Faixa                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4–92         | Mão do oponente, centrada (cartas de 61x85)                                                                                                        |
| 100–172      | Linha do oponente: chip do trash, main deck, legend, champion (52x72) e bloco Energy/Power; rune deck no canto direito (46x64, x=337)              |
| 177–254      | Base do oponente (202x77, à esquerda) e linha de runas do oponente (166x77, à direita)                                                             |
| 255–300      | Placa do oponente (90x40) + **track de pontos horizontal** de 9 nós (cerca de 29px cada, 0→8 da esquerda para a direita) + contagem de runas "0/0" |
| 313–468      | Duas battlefields lado a lado, 183x155 cada; BF card de 83x60 encostada ao lado de dentro                                                          |
| 466–525      | "END TURN" (90x59, à esquerda) + track de pontos horizontal local                                                                                  |
| 525–604      | Runas locais (à esquerda) e base local (202x77, à direita)                                                                                         |
| 610–680      | Linha local: rune deck (46x64), Energy/Power, legend e champion (52x72), main deck, trash                                                          |
| 690–775      | Mão local, centrada: cartas de 61x85 (1.35x o tamanho base)                                                                                        |
| 722          | Botão de trocar de lugar (27x27, à esquerda da mão)                                                                                                |
| 777–833      | Placa do jogador (90x55, à esquerda) + rail inferior de pílulas de 42px: [Chat · Log] [Rewind · Next · Leave] [Actions · Toggles]                  |
| 4–103, x=344 | Coluna de 4 ícones de 44x24 no canto superior direito: fullscreen, painel lateral, definições, social                                              |

O preview e os detalhes da carta abrem por cima. A battlefield, o log e o chat abrem como painéis a partir do rail inferior.

### 3.4 Telemóvel retrato 360x740

Capturas: `360x740-17-unit-played-base.png` e o resto da série `360x740-*`.

A mesma pilha que em 390, com escala de 0.45: `--card-width = 37.6px`; cartas colocadas de 43x60; mão de 54x75; battlefields de 168x127 (y=275–402); bases de 186x63; "END TURN" de 90x59; rail inferior de 42px em y=687; mulligan com cartas de 69x98. Tudo cabe sem scroll. É o limite: os textos das cartas da mesa ficam ilegíveis e servem só de reconhecimento por arte. A leitura faz-se sempre no preview.

### 3.5 Telemóvel paisagem 844x390

Capturas: `844x390-14-main-phase-t1.png`, `-21-conquer-prompt.png`, `-25-spell-chain.png`, `-43-look-top-cards.png`, `-47-large-hand.png`, `-59-replay-dense-chain.png`.

O layout é o do desktop comprimido em altura, e o painel lateral vira um **rail vertical de 44px** à direita (x=792, y=8–298). O rail tem dois grupos de ícones de 38x27: [fullscreen, painel, Leave, Next, Rewind, social] e [chat, log, definições], e mais [Actions, Toggles] em baixo. O relógio e "Turn N" ficam no topo do rail.

- `--card-width = 40.9px`, altura de 57px.
- Battlefields: 289x83 (y=154–237), muito baixas. A BF card (68x49) fica ao centro e as unidades à esquerda e à direita dela, sobrepondo-se.
- Bases: 308x60.
- Os tracks de pontos encolhem para nós de cerca de 15px em duas colunas (local à esquerda, oponente à direita).
- "SWITCH SEAT" e "END TURN" ficam numa coluna de 92x44 à esquerda do rail.
- Mão: em baixo ao centro, cartas de 49x68.

Aviso: no replay com tabuleiro cheio (`844x390-59-replay-dense-chain.png`), o track de pontos sobrepõe-se ao rótulo "MAIN PHASE" e a cartas. **Não repliquem esse defeito**: em paisagem, o track e o rótulo de fase precisam de reserva própria.

---

## 4. Como cada zona se desenha

- **Battlefield** (zona): retângulo vazio com borda fina e um canto de contagem (número de unidades controladas, 8.6px, canto superior direito). A BF card fica centrada (132x93 em 1440; 133x95 em 1280; 83x60 em 390; 68x49 em 844), rodada 180° se for do oponente. Há um "+" de 24px no meio da borda esquerda (painel de tokens, manual no RiftAtlas; no trainer não existe). A arte **não** é fundo: a zona é escura e a arte só aparece na carta. Ver `1440x900-14-main-phase-t1.png`.
- **Unidades na battlefield**: fila horizontal colada à BF card. As do jogador local ficam **abaixo** da carta e as do oponente **acima** (`1440x900-39-showdown-contested.png`). Com várias unidades, a fila centra-se e cresce para os lados, com cerca de 6px de gap (`1440x900-59-replay-dense-chain.png`). No telemóvel as unidades sobrepõem-se parcialmente à BF card (`390x844-39-showdown-contested.png`).
- **Might por lado**: um badge "⚔ N" num entalhe da borda da battlefield, no lado de cada jogador (borda inferior para o local, superior para o oponente), com cerca de 40x18. A soma inclui buffs e contadores: "⚔ 2" passou a "⚔ 3" depois de um +1 (`1440x900-41-counter-applied.png`).
- **Base**: faixa larga sem fundo, com as unidades em fila à esquerda. Unidades que acabam de entrar aparecem **rodadas 90°** (exaustas), com 113x81.
- **Runas**: cartas de runa completas e verticais em fila. Runa exausta = carta rodada 90° na mesma posição. A contagem "prontas/total" fica no canto da linha. Com muitas runas, a fila **sobrepõe** as cartas (no replay cheio, 7 runas cabem em 345px, cerca de 50% de sobreposição; no telemóvel, 3 runas já se sobrepõem). As runas nunca quebram linha nem rolam. A reciclagem (botão direito) remove a carta da linha e o rune deck sobe +1 (`1440x900-46-rune-recycled.png`).
- **Rune deck e main deck**: pilha com 3 cartas desfasadas (2–3px) para dar profundidade e um chip escuro com o número (canto superior direito, 16.6px/800). Hover mostra uma legenda de atalhos (DRAW, LOOK, BURN). No trainer, mostrem só a contagem e o tooltip.
- **Trash**: a carta do topo virada para cima com chip de contagem. Vazio = só o chip "0".
- **Legend e Champion**: duas cartas lado a lado no canto do jogador. A legend exausta roda 90° (`1440x900-57-replay-end.png`). Quando o champion sai da zona, fica um placeholder tracejado "No card" (`1440x900-56-replay-midgame.png`).
- **Track de pontos**: 9 nós redondos (gradiente azul escuro, borda fina). Desktop: zigue-zague vertical de duas colunas na margem (local à esquerda em baixo, oponente à direita em cima, espelhados). Telemóvel retrato: linha horizontal de 9 nós por cima de cada metade das battlefields. O nó atual é maior, com anel e brilho. Os nós já conquistados ligam-se por uma linha da cor do jogador.
- **Placa do jogador**: retângulo de 128x72 com o nome centrado e um chip de relógio. É clicável e abre os detalhes do jogador num popover (`1440x900-50-profile-menu.png`).
- **Rótulo de fase**: caixa de 128x52 com "MAIN PHASE" em duas linhas (maiúsculas, 600), na margem esquerda à altura da linha central quando é o turno do oponente, ou na coluna de ação. Ver `1440x900-57-replay-end.png`.
- **Metade ativa**: no replay, a metade de baixo (o jogador em foco) tem um tom ligeiramente mais claro do que a de cima (`1440x900-58-replay-showdown-focus.png`). É um sinal discreto de quem está a jogar.

---

## 5. A mão

- Leque com arco ligeiro. A rotação é de 1° por carta a partir do centro (11 cartas = -5°…+5° no desktop) e as das pontas descem cerca de 8px. No telemóvel a rotação é quase nula (±0.7°).
- Sobreposição adaptativa, **sem scroll**:
  - 1440, 5 cartas: passo de cerca de 79px (quase sem sobreposição).
  - 1440, 11 cartas: passo de 40.75px (cerca de 49% da largura). O leque ocupa x=357–859 (cerca de 500px).
  - 390, 11 cartas: passo de 26px (cerca de 43% de 61px), x=45–371.
  - Ver `1440x900-47-large-hand.png` e `390x844-47-large-hand.png`.
- A mão sangra pela borda inferior (cerca de 20% da carta fora do ecrã) no desktop. No telemóvel fica inteira, acima do rail.
- Hover numa carta da mão:
  - a carta sobe 12px;
  - aparece um chip circular de "auto pay" (30–33px, ícone de moedas) no canto superior esquerdo, com a etiqueta "AUTO PAY" por cima;
  - abre o **preview grande** (258x358, cerca de 3.1x a carta) ancorado à direita do campo, ao nível da mão (x=875, y=530 em 1440). Ver `1440x900-15-hover-hand-card.png` e `-23-hand-hover-autopay.png`.
- Clicar numa unidade joga-a para a base (exausta). Arrastar leva-a para a zona onde a largam.
- Cartas reveladas ao oponente mostram um pequeno ícone de olho azul (cerca de 22x14) por cima da carta na mão (`1440x900-56-replay-midgame.png`).

---

## 6. Preview e hover

- Hover numa carta da mesa abre o preview grande **centrado sobre o campo** (256x358, em 1440 x=608–864, y=340–698), por cima de tudo, sem escurecer o fundo (`1440x900-29-target-hover.png`).
- Hover numa carta da mão abre o mesmo preview junto à mão, do lado direito.
- Hover numa runa: a carta sobe cerca de 2px e ganha um contorno branco fino (`1440x900-45-rune-hover.png`).
- Hover numa carta da chain mostra o botão de alvo (círculo de 38px no canto superior direito da carta) (`1440x900-27-chain-card-hover.png`).
- No telemóvel não há hover. O toque abre o preview e o arrasto move a carta.

---

## 7. Chain, prioridade e showdown

Desktop (`1440x900-25-spell-chain.png`, `-59-replay-dense-chain.png`):

- O painel da chain cresce dentro da coluna lateral, entre o log e o chat. De cima para baixo:
  1. Linha de estado: ícone de relógio + "Singularity · Approval pending" ou "Opponent · Approved". Diz quem tem prioridade e se já aprovou.
  2. Botão "Resolve (S)", 230x32, azul.
  3. A carta do topo da chain em tamanho grande (211x294). As cartas por baixo ficam em leque atrás dela, rodadas e desfasadas para a esquerda (`1440x900-59-replay-dense-chain.png`).
  4. Uma tira de miniaturas (36x50) com a ordem da chain, da mais recente à mais antiga, com setas "←".
- Uma unidade jogada com gatilho "when you play me" também entra na chain como item a resolver (`1440x900-37-opp-unit-played.png`).
- Quando a chain esvazia, o painel volta a 108px e o log recupera o espaço.

Telemóvel (`390x844-25-spell-chain.png`, `360x740-25-spell-chain.png`, `844x390-25-spell-chain.png`):

- Um **cartão compacto flutuante**: 122–127x62px (fundo `rgba(16,30,50,.93)`, borda `rgba(140,165,200,.27)`, raio de 6px). Em retrato fica no centro da mesa, por cima do track de pontos local (390: x=179, y=467; 360: x=166, y=401). Em paisagem tem 208x62 e fica à esquerda da coluna de ação (x=476, y=180).
- Conteúdo: miniatura de 36x50 com o custo, ícone de estado (check ou relógio) + nome da carta, e o botão "Resolve" de 74x32 (fonte de 10.4px).
- Tocar na miniatura abre a carta em grande. **Não é um bottom sheet** e não tapa a mesa.

Showdown e combate (`1440x900-39-showdown-contested.png`, `1440x900-58-replay-showdown-focus.png`, `390x844-39-showdown-contested.png`):

- A battlefield contestada ganha borda bronze/dourada e os dois badges "⚔ N" (um por lado).
- No desktop, a decisão de conquistar é um **popover de 138x48 à direita da BF card**: cabeçalho "You ⚔ Opponent" (11.8px/600) com ✕, e o botão verde "Tito: Conquer (Q)" de 138x28.
- No telemóvel é uma **faixa horizontal de 264x47** (fundo `rgba(12,20,34,.94)`) por cima do track de pontos do oponente. Leva ícone de bandeira + "TITO CAPTURES" (rótulo pequeno), o botão verde "Tito: Conquer + Score" (144x38) e um ✕ de 38px.
- No RiftAtlas a passagem de foco e o fim das respostas do showdown aparecem só no log ("Passed focus at Star Spring", "Ended showdown responses at …"). No trainer, o motor deve pôr o mesmo popover ou faixa com a decisão legal ("Passar", "Jogar reação", "Atribuir dano") ao lado da battlefield em causa.

---

## 8. Escolher alvos

- Entrar em modo alvo mostra um **toast no topo ao centro**: pílula de cerca de 330x50 com ícone de mira, "Choose target from Stupefy" e o botão "✕ Cancel" (`1440x900-28-target-mode.png`). O mesmo aparece em todos os viewports (`390x844-28-target-mode.png`).
- O hover sobre um candidato abre o preview dele.
- Com o alvo escolhido, desenha-se uma **seta curva ciano** da carta de origem (na chain) até ao alvo: traço de 2.4px `rgba(135,231,255,.96)` sobre um halo de 5.5px `rgba(95,201,230,.34)`, com ponta de seta no alvo (`1440x900-30-target-chosen.png`, `390x844-30-target-arrow.png`). A seta fica visível enquanto o item estiver na chain.
- O RiftAtlas **não destaca alvos legais**, porque é manual. No trainer, os alvos legais devem ganhar um contorno ciano igual ao da seta e os ilegais devem ficar com opacidade reduzida (cerca de 0.45).

---

## 9. Prompts de decisão

Todos aparecem **sobre a mesa**, com a mesa escurecida mas visível, e com o título numa caixa centrada no eixo horizontal do ecrã (borda fina, "— TÍTULO —", maiúsculas espaçadas).

- **Escolher battlefield** (`1440x900-08-battlefield-choice.png`, `390x844-08-…`, `844x390-08-…`): 3 cartas do oponente em cima (rodadas) e 3 do jogador em baixo, cada uma com cerca de 345x245 em 1440. A escolhida tem borda clara. Há um botão "RANDOM" por baixo de cada fila e o título "CHOOSE BATTLEFIELD" no centro. No telemóvel as cartas encolhem para 104x73 e mantêm as 3 colunas.
- **Quem começa** (`1440x900-10-choose-first.png`, `390x844-10-…`): dois painéis enormes, cada um com metade da altura útil (1110x240 em 1440; 358x225 em 390). Em cima "OPPONENT STARTS", com textura quente avermelhada e borda laranja; em baixo "TITO STARTS", com textura teal escura e borda teal. O título "CHOOSE WHO GOES FIRST" fica entre os dois. O alvo de toque é o painel inteiro.
- **Mulligan** (`1440x900-12-mulligan.png`, `-13-mulligan-selected.png`, as versões 390, 360 e 844):
  - 4 cartas por jogador em fila (cima = oponente, baixo = local) com gap de cerca de 18px, e badges "1st"/"2nd" ao lado.
  - Tamanhos: 200x280 (1440), 175x246 (1280), 77x108 (390), 69x98 (360), 57x81 (844).
  - Uma carta marcada para reciclar fica com escala de 0.92, brilho de 0.83 e borda laranja, e desloca-se 20px para o centro.
  - O botão em baixo ao centro muda de texto conforme a escolha: "LOCK IN BOTH · KEEP BOTH" ou "· MULLIGAN 1".
  - Em hot-seat, os dois mulligans são escolhidos no mesmo ecrã.
- **Sideboard** (`1440x900-11-sideboard.png`): janela central de cerca de 800x790 com duas colunas (Main Deck | Sideboard), linhas de 40px (quantidade, miniatura, nome, seta), abas "YOUR DECK | OPPONENT" e os botões "SKIP BOTH SIDEBOARDS" e "LOCK IN BOTH DECKS".
- **Olhar para as cartas do topo** (`1440x900-42-look-top-prompt.png`, `-43-look-top-cards.png`, `390x844-43-…`, `844x390-43-…`):
  - **Sheet a partir do topo**, largura total, com cerca de 41% da altura (1420x370 em 1440). Tapa a metade do oponente e deixa visível a nossa metade e a mão.
  - Barra de ações na primeira linha: "Look at 1 More", "Recycle All", "Select All", "More", e à direita "N cards", "Reveal All" e "Close".
  - Cartas a cerca de 220x308. Cada uma tem um chip "☐ SELECT" no topo e "To hand" no hover.
  - No telemóvel retrato a sheet ocupa cerca de 35% da altura e as cartas encolhem para 100x140.
- **Ajuda / coach marks** (`1440x900-18-help.png`): overlay escuro com cartões de atalhos ligados por linhas a cada zona. Útil como modelo para o onboarding.
- **Confirmações** (Next game, Leave): popover pequeno ancorado ao botão, com título, uma frase e dois botões (`1440x900-49-next-game-menu.png`, `-51-leave-confirm.png`).

---

## 10. Estados visuais de carta

| Estado          | Como se vê (RiftAtlas)                                               | O que fazemos no trainer                                                                              |
| --------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Normal          | carta completa, sem moldura extra, raio de cerca de 4.8px            | igual                                                                                                 |
| Hover           | sobe 2px (mesa) ou 12px (mão) e abre o preview grande                | igual                                                                                                 |
| Jogável         | (não existe; é manual)                                               | contorno de 2px na cor de ação (teal) + leve elevação; não jogáveis sem contorno e com brilho de 0.85 |
| Selecionada     | borda clara; no mulligan, borda laranja, escala 0.92 e brilho 0.83   | borda dourada de 2px                                                                                  |
| Alvo            | seta ciano curva da origem ao alvo                                   | alvos legais com contorno ciano + seta depois da escolha                                              |
| Exausta         | carta rodada 90° na mesma célula (113x81 em 1440)                    | igual (usem `transform: rotate(90deg)` e reservem a largura)                                          |
| Dano / contador | chip branco com número, centrado por baixo da carta (cerca de 30x26) | chip vermelho de dano no mesmo sítio; o might efetivo no badge                                        |
| Buff            | quadrado dourado de cerca de 22px com seta no canto superior direito | igual em conceito, com ícone nosso                                                                    |
| Contestada (BF) | borda da zona bronze/dourada + badges "⚔ N" por lado                 | igual                                                                                                 |
| Controlada (BF) | contagem no canto e a pontuação sobe no track                        | igual + cor do controlador no entalhe                                                                 |
| Revelada        | ícone de olho azul por cima da carta                                 | igual                                                                                                 |

---

## 11. Regras concretas para a implementação

1. A página nunca rola em nenhum viewport (`overflow: hidden` no body; `scrollHeight == innerHeight`). A mesa ocupa 100% de `100dvh` × `100vw`, menos um inset de 5px (desktop) ou 3px (telemóvel).
2. Calcular um único `--card-width` a partir do viewport e derivar tudo dele: altura = largura × 1.393, BF card deitada ≈ 1.6 × largura, preview ≈ 3.1 × largura, mão = 1.0x no desktop e 1.35x no telemóvel retrato.
3. Valores de referência de `--card-width`: 82.75px em 1440x900; 79.5px em 1280x720; 43px em 390x844 (cartas colocadas 50x69); 37.6px em 360x740 (colocadas 43x60); 40.9px em 844x390.
4. No desktop (≥1024px de largura), o painel lateral tem 248px fixos e o campo fica com o resto. O painel não encolhe abaixo de 248px.
5. O painel lateral tem três blocos na vertical: cabeçalho (cerca de 106px), log (flexível) + chain (108px vazia; cerca de 418px com itens, roubando espaço ao log) e chat (flexível). No trainer, o chat pode dar lugar a "Decisão pendente".
6. Duas battlefields lado a lado, do mesmo tamanho (451x291 em 1440; 375x251 em 1280; 183x155 em 390; 168x127 em 360; 289x83 em 844), com 8px entre elas, centradas na faixa do meio.
7. A BF card é uma carta deitada centrada na zona. A arte nunca é fundo da zona.
8. Unidades locais em fila abaixo da BF card e unidades do oponente em fila acima. Com mais unidades do que cabem, sobrepor em leque horizontal (não quebrar linha, não rolar).
9. O lado do oponente é o lado local rodado 180°: os mesmos sítios relativos, as cartas de cabeça para baixo. Quem joga fica sempre em baixo. Ao trocar de lugar, a mesa inteira roda.
10. Cantos fixos por jogador (do ponto de vista dele): rune deck no canto inferior esquerdo, runas à direita do rune deck, base ao centro, legend + champion à direita da base, main deck + trash no canto inferior direito, placa do jogador no canto extremo esquerdo.
11. O track de pontos (0–8) vive na margem e nunca no cabeçalho. Desktop: zigue-zague vertical de duas colunas (local à esquerda em baixo com o 8 em cima; oponente à direita em cima com o 0 em cima). Telemóvel retrato: uma linha horizontal de 9 nós por cima de cada metade das battlefields. Nós de 43px no desktop e cerca de 29px no telemóvel; o atual um pouco maior, com anel.
12. A mão é um leque centrado com 1° de rotação por carta a partir do centro e arco ligeiro. O passo entre cartas encolhe até cerca de 45% da largura antes de qualquer outra coisa. A mão nunca rola. No desktop sangra cerca de 20% pela borda inferior; no telemóvel fica inteira por cima do rail inferior.
13. O preview grande (≈3.1× a carta) abre ao centro do campo para cartas da mesa e junto à mão para cartas da mão. Fecha ao sair do hover. No toque, abre ao tocar e fecha ao tocar fora.
14. A chain no desktop fica na coluna lateral: estado de prioridade, botão primário, a carta do topo grande e a tira de miniaturas pela ordem. No telemóvel é um cartão flutuante de cerca de 125x62px no centro da mesa (retrato) ou à esquerda da coluna de ação (paisagem). Nunca é um modal que tapa a mesa.
15. A decisão de conquista, showdown ou combate aparece junto à battlefield: popover à direita da BF card no desktop (cerca de 140x50) e faixa horizontal de cerca de 264x47 por cima do track no telemóvel. O botão principal é verde e diz a ação ("Conquistar e pontuar").
16. O modo alvo mostra um toast no topo ao centro ("Escolha um alvo para X" + Cancelar). Os alvos legais ganham contorno ciano. Com o alvo escolhido, desenha-se uma seta ciano curva da origem ao alvo.
17. Escolhas de setup (battlefield, quem começa, mulligan, sideboard) são overlays sobre a mesa com título centrado. "Quem começa" usa dois painéis do tamanho de meio ecrã cada. O mulligan mostra as cartas grandes em fila (200x280 em 1440; 77x108 em 390).
18. "Olhar para o topo do deck" e escolhas semelhantes (escolher entre cartas reveladas) usam uma sheet que desce do topo, com cerca de 41% da altura, a largura toda e as ações numa linha no topo. Tapa a metade do oponente e deixa a mão visível.
19. Exausto = carta rodada 90° no mesmo sítio, nunca uma opacidade diferente. Runas exaustas também rodam.
20. As runas são cartas completas em fila. Com muitas, sobrepõem-se e nunca quebram linha. A contagem "prontas/total" fica no canto da linha.
21. Cores: fundo `#07101C` com o gradiente azul descrito em §2; linhas de 1px a ≤15% de opacidade; teal para o jogador local; dourado para o oponente e para destaques de estado; verde só para a ação de avançar o jogo; azul para "Resolver".
22. Os botões de turno (Trocar de lugar, Terminar turno) ficam numa coluna à direita das battlefields, à altura da linha central entre as duas bandas: 127x39 + 127x54 no desktop, 92x44 em paisagem. No telemóvel retrato, "Terminar turno" (90x59) fica à esquerda, no início do track local.
23. No telemóvel retrato não há painel lateral. Há um rail inferior de 42px com grupos de pílulas (Chat/Log · Rewind/Next/Leave · Ações) e uma coluna de 4 ícones de 44x24 no canto superior direito. Em paisagem, o rail é vertical (44px) à direita.
24. A mão do oponente fica sempre visível no topo (de costas num jogo real). Em hot-seat há um botão de olho para a esconder.
25. Em 844x390, reservem espaço próprio para o track de pontos e para o rótulo de fase: o RiftAtlas sobrepõe-nos ao campo com tabuleiro cheio. Não copiem esse defeito.

---

## 12. Comportamento no telemóvel (resumo)

- Retrato: a pilha vertical do §3.3. As duas battlefields continuam lado a lado (não ficam empilhadas). Os tracks de pontos passam a horizontais e ficam entre as bandas e as battlefields. A mão fica inteira. Os painéis (log, chat, ações) abrem a partir do rail inferior. A chain é um cartão compacto e a conquista uma faixa compacta. Sheets (deck peek) descem do topo.
- Paisagem: o layout do desktop comprimido. O painel lateral vira um rail de 44px à direita, as battlefields ficam muito baixas (83px) com as unidades ao lado da BF card, e os tracks de pontos têm nós minúsculos (15px). A chain e as decisões são cartões flutuantes de cerca de 208x62 junto à coluna de ação.
- Em nenhum dos dois há scroll. Toda a leitura de texto de carta acontece no preview.

---

## 13. O que não seguir

- Os controlos manuais do RiftAtlas: Energy/Power flutuante com +/-, adicionar contadores, buff manual, duplicar, etiquetas, dar controlo, emotes, dados, painel de tokens "+" em cada zona, definir a pontuação clicando no track, "Auto Score From Hold". O nosso motor aplica as regras. Mostramos estados e só as ações legais.
- Os atalhos de teclado como única forma de agir (Q para conquistar, S para resolver, T para alvo). Podem existir, mas cada ação tem de ter um botão visível.
- O verso de carta com logotipo, a marca, os ícones e as texturas dos painéis "STARTS". Usem a nossa identidade.
- A sobreposição do track de pontos em 844x390 (§3.5).

---

## 14. RADIANCE (set novo)

- No lobby, o modo "Radiance Sealed" (Quick Match, 1v1 BO1) tem os botões "Open packs", "Create Pool" e "Choose Registration" (`1440x900-53-radiance-mode.png`). Não criei pool para não gravar dados na conta.
- No índice de sets do RiftAtlas: **RAD, Radiance, 5.º set, lançamento a 23 de outubro de 2026, 167 cartas** (a lista tem 184 impressões com variantes A/S/P/SP). Os anteriores são OGN (Origins), SFD (Spiritforged), UNL (Unleashed) e VEN (Vendetta).
- **Nenhum dos 172 nomes RAD existe no nosso `src/lib/sim/cards/data/catalog.json`**. Os prints do catálogo só têm OGN, SFD, UNL, VEN, OPP, OGS, PR e JDG, e `set-names.ts` não tem RAD. Decks da comunidade já usam cartas RAD: o Kai'Sa tem Bilgewater Tracker (RAD-003) e The Empyrean (RAD-060); o deck Diana do Marco tem An Offer You Can't Refuse (RAD-101) no sideboard. A battlefield Packed Amphitheater aparece como "RAD · 164/167".
- Champions e legends com versões RAD: Ahri, Akali, Aphelios, Ekko, Evelynn, Ezreal, Graves, Heimerdinger, Jarvan IV, K'Sante, Kai'Sa, Kayn, Lulu, Mordekaiser, Neeko, Orianna, Riven, Seraphine, Sett, Yone e Ziggs.
- Battlefields RAD: Bandle Scouts' Academy (157), Black Market (158), Black Rose Sanctum (159), Cosmic Vista (160), Durand Memorial (161), Firelights' Hideout (162), Hunters' Circle (163), Packed Amphitheater (164/184), Rakelstake (165) e Ruined Monastery (166).
- Lista completa (código e nome), apanhada em riftatlas.com/search?q=s:rad:

RAD-001 Amateur Demolitionist; RAD-002 Banner of Conquest; RAD-003 Bilgewater Tracker; RAD-004 Brawl; RAD-005 Lingering Animus; RAD-006 Scorched Earth; RAD-007 Rally for War; RAD-008 War Scout; RAD-009 Antagonistic Apparatus; RAD-010 Forbidden Technique; RAD-011 Incorrigible Construct; RAD-012 Runeblade Anvil; RAD-013 Lost to the Sands; RAD-014 Shimmering Swimmer; RAD-015 Akali, Brash; RAD-016 Coalesced Energy; RAD-017 Detonation Amplifier; RAD-018 Drakehound Packmaster; RAD-019 Firebrand Raider; RAD-020 Mordekaiser, Twice Slain; RAD-021 Ekko, Revolutionary; RAD-022 Whirling Twirligig; RAD-023 Ziggs, Short-Fused; RAD-024 Blossoming Dreamroot; RAD-025 Consult the Heavens; RAD-026 Entrenched Boar; RAD-027 Iridescent Avian; RAD-028 Ki Burst; RAD-029 Life from Stone; RAD-030 Sanctum Conservator; RAD-031 Stoic Ferryman; RAD-032 Battle Preparations; RAD-033 Command: Attack; RAD-034 Hunker Down; RAD-035 Invigorating Bloom; RAD-036 Storm Raptor; RAD-037 Watchful Curator; RAD-038 Ahri, Confident; RAD-039 Ephemeral Ward; RAD-040 Heartening Soul; RAD-041 Hush; RAD-042 Orianna, Exquisite; RAD-043 Riven, Broken Blade; RAD-044 Hunting Blind; RAD-045 K'Sante, Dauntless; RAD-046 Resplendent Rostrum; RAD-047 Fanfare; RAD-048 High Note; RAD-049 Industrious Mechsmith; RAD-050 Mysterious Chronomancer; RAD-051 Parallel Convergence; RAD-052 Resource Extractor; RAD-053 Strigian Oracle; RAD-054 Trinket Peddler; RAD-055 Clanging Sentry; RAD-056 Improvised Projectile; RAD-057 Piltovan Guidebot; RAD-058 Riptide Mage; RAD-059 Supernova; RAD-060 The Empyrean; RAD-061 Ekko, Ingenious; RAD-062 Gravity Field; RAD-063 Kai'Sa, Rebel; RAD-064 Scrutinizing Scope; RAD-065 Seraphine, Inspiring; RAD-066 Spirit of the Forge; RAD-067 Clocktower Guardian; RAD-068 Orianna, Mechanical Marvel; RAD-069 Zero Point Inflection; RAD-070 Hold 'Em; RAD-071 Nazuman Ntofo; RAD-072 Overloaded Traveler; RAD-073 Pillaged Armory; RAD-074 Raving Witness; RAD-075 Skystrike Squadron; RAD-076 Sneaky Zeebles; RAD-077 Wrath of the Freljord; RAD-078 Armored Tusker; RAD-079 Avalanche; RAD-080 Bloodscent Swarm; RAD-081 Elnuk Herd; RAD-082 Primordial Roar; RAD-083 Stalwart Goatherd; RAD-084 Cataclysm; RAD-085 Graves, Blasting Through; RAD-086 K'Sante, Courageous; RAD-087 Portable Portal; RAD-088 Staunch Survivor; RAD-089 Titanic Shrine; RAD-090 Evelynn, Consuming; RAD-091 Jarvan IV, Martial Paragon; RAD-092 Seraphic Wyvern; RAD-093 Disposal Expert; RAD-094 Explosimian; RAD-095 Momentary Companion; RAD-096 Satchel Charge; RAD-097 Siren of the Shallows; RAD-098 Siren's Song; RAD-099 Suave Negotiator; RAD-100 The Waters' Wage; RAD-101 An Offer You Can't Refuse; RAD-102 Demon Shade; RAD-103 Gutter Guardian; RAD-104 Pitiless Stalker; RAD-105 Reckless Innovator; RAD-106 The Good Stuff; RAD-107 Bedeviling Stranger; RAD-108 Bushwhack Trap; RAD-109 Evelynn, in Control; RAD-110 Lulu, Whimsical; RAD-111 Mechanical Bandit; RAD-112 Ziggs, Explosive; RAD-113 Angler Wyrm; RAD-114 Riven, Deserter; RAD-115 Transpositionist; RAD-116 Concert Poster; RAD-117 For Demacia!; RAD-118 Herald of the Emperor; RAD-119 Hunting Dog; RAD-120 Meticulous Restorationist; RAD-121 One-Two Punch; RAD-122 Party Crasher; RAD-123 Protector's Shield; RAD-124 Burn Away; RAD-125 Dune Devourer; RAD-126 Mournful Spirit; RAD-127 Rousing Display; RAD-128 Steadfast Outrider; RAD-129 Trifarian Captain; RAD-130 Battlefield Armorer; RAD-131 Demacian Illuminators; RAD-132 Heimerdinger, Academy Instructor; RAD-133 Jarvan IV, Royal Heir; RAD-134 Raucous Anthem; RAD-135 Remember the Fallen; RAD-136 Dockside Lock-Up; RAD-137 Mordekaiser, Dominating; RAD-138 Seraphine, Not Alone; RAD-139 Ekko, Boy Who Shattered Time; RAD-140 Chronobreak; RAD-141 Ziggs, Hexplosives Expert; RAD-142 Hexplosive Minefield; RAD-143 Mordekaiser, Iron Revenant; RAD-144 Realm of Death; RAD-145 Orianna, Lady of Clockwork; RAD-146 The Ball; RAD-147 K'Sante, Pride of Nazumah; RAD-148 Ntofo Strikes; RAD-149 Riven, The Exile; RAD-150 Blade of the Exile; RAD-151 Seraphine, Starry-Eyed Songstress; RAD-152 Encore; RAD-153 Evelynn, Agony's Embrace; RAD-154 Last Caress; RAD-155 Jarvan IV, Exemplar of Demacia; RAD-156 Demacian Standard; RAD-157 Bandle Scouts' Academy; RAD-158 Black Market; RAD-159 Black Rose Sanctum; RAD-160 Cosmic Vista; RAD-161 Durand Memorial; RAD-162 Firelights' Hideout; RAD-163 Hunters' Circle; RAD-164 Packed Amphitheater; RAD-165 Rakelstake; RAD-166 Ruined Monastery; RAD-167 Neeko, Blending In; RAD-179 Aphelios, Exalted; RAD-180 Ezreal, Dashing; RAD-181 Yone, Blademaster; RAD-182 Kayn, Unleashed; RAD-183 Sett, Kingpin. (Os números 168–178 e 184 são versões alternativas de champions e battlefields já listados.)

---

## 15. Índice de capturas (ra-live/)

Estados capturados nos 5 viewports (1440x900, 1280x720, 390x844, 360x740, 844x390):
08-battlefield-choice, 10-choose-first, 12-mulligan, 13-mulligan-selected, 14-main-phase-t1, 17-unit-played-base, 21-conquer-prompt, 22-conquered-scored, 25-spell-chain, 28-target-mode, 30-target-arrow, 35-turn2-opponent, 39-showdown-contested, 43-look-top-cards, 47-large-hand, 57-replay-end, 58-replay-showdown-focus, 59-replay-dense-chain.

Só em 1440x900 (interações de hover e passo a passo):
00-lobby-decks, 01-lobby-deck-selected, 05-lobby-signedin, 06-solo-start (Goldfish vs Two-Sided), 07-after-opp-deck, 09-after-bf, 11-sideboard, 15-hover-hand-card, 16-click-hand-card, 18-help, 19-dragging-unit, 20-unit-on-battlefield, 23-hand-hover-autopay, 24-spell-on-chain (runa exausta após auto-pay), 27-chain-card-hover, 29-target-hover, 30-target-chosen, 31-resolved, 32-board-actions-panel, 33-buff-counter, 34-end-turn-click, 36-switched-to-opponent, 37-opp-unit-played, 38-drag-to-contest, 40-counter-armed, 41-counter-applied, 42-look-top-prompt, 44-opp-conquered, 45-rune-hover, 46-rune-recycled, 48-score8, 49-next-game-menu, 50-profile-menu, 51-leave-confirm, 52-after-leave, 53-radiance-mode, 54-history, 55-replay-open, 56-replay-midgame.

O ficheiro `ra-live/00-play.png` já existia antes deste estudo e não é meu.
