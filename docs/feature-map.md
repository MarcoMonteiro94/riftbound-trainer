# Feature map

Funcionalidades visíveis ao jogador, o caminho na UI, o seletor que prova o valor e o cenário de
jogo real (`tests/e2e/real-play/`) que a cobre. Cada cenário joga a partir da mão contra o bot, com
deck e seed fixos, sem `/dev/table` nem fixtures (`pnpm check:real-play`). Detalhes de como dirigir
cada uma: `.claude/skills/verify-riftbound/features/`.

Rodar um cenário: `pnpm build && pnpm test:e2e:real` (desktop 1440 e mobile 390). Passo a passo manual
com a mesma base: `pnpm play --deck azir --seed 1 --steps "..."` (ver a skill `verify-riftbound`).

| Feature                                   | Rota / UI                                                        | Seletor que prova                                                            | Cenário                           | Estado                                                               |
| ----------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------- |
| Começar partida contra o bot              | `/practice?seed&vs=bot&p1=<deck>`                                | testid `match-header` ("Turn N"), lista `Cards in your hand`                 | todos (via `startMatch`)          | coberto                                                              |
| Gear equipado soma Might                  | Base: `Select <Gear>` → `Equip`                                  | região `Your Base`, label `<Unit>, unit, …, N Might, … attached`             | `gear-might.spec.ts`              | verde (corrigido na #777)                                            |
| Hidden (Hide / jogar do Facedown)         | `Hide card` num battlefield controlado; região `Facedown Zone…`  | `Block … facedown`, botão desabilitado no turno, habilitado no seguinte      | `hidden.spec.ts`                  | coberto                                                              |
| Carta própria no Facedown clicável        | Facedown Zone, botão `Select <Carta>`                            | botão habilitado dentro da região                                            | `hidden.spec.ts` (parte do fluxo) | coberto                                                              |
| Weaponmaster (Azir) prende Gear a Soldier | Jogar Sand Soldier / habilidade do Azir                          | decisão + label `… attached`                                                 | `weaponmaster.spec.ts`            | verde (corrigido na #777)                                            |
| Weaponmaster sem custo pagável            | Jogar unidade com Weaponmaster gastando as runas                 | decisão sem prompt + label `… unequipped`                                    | `weaponmaster-no-cost.spec.ts`    | coberto (#787)                                                       |
| Habilidade da Legend / Empower (Akali)    | menu da carta/legend                                             | item do menu `Activate …`                                                    | `legend-empower.spec.ts`          | verde                                                                |
| Falling Star, segundo alvo                | decisão de alvo                                                  | painel `decision`                                                            | `falling-star.spec.ts`            | verde                                                                |
| Guardian Angel substitui a morte          | Base / log                                                       | log "Guardian Angel" + unidade volta                                         | `guardian-angel.spec.ts`          | verde (morte por Falling Star; combate contra o bot sem cobertura)   |
| Abandoned Hall opcional                   | prompt opcional                                                  | botões `Yes` / `No`                                                          | `abandoned-hall.spec.ts`          | verde (prompt Yes + Might 2→3; caminho `No` e combate sem cobertura) |
| Rematch muda a seed                       | fim de partida → Rematch                                         | URL `seed=`                                                                  | `rematch.spec.ts`                 | verde                                                                |
| Import com Rune Pool                      | editor de decks → Import                                         | lista de runas do deck                                                       | `import-rune-pool.spec.ts`        | verde                                                                |
| Equip (ação)                              | `Equip` no Gear                                                  | label `with <Gear> attached`                                                 | `gear-might.spec.ts`              | verde                                                                |
| Annie: runas na decisão de pronto         | decisão ready                                                    | contagem de runas                                                            | `annie-runes.spec.ts`             | verde                                                                |
| Move here acima das unidades no celular   | Battlefield com unidades do bot + unidade selecionada para mover | `Move here: <Battlefield>` com 49/49 pontos no botão e clique move a unidade | `move-here-units.spec.ts`         | verde (regressão da #792; corrigido na #780)                         |

Ao criar uma feature visível, acrescente a linha aqui e o arquivo em `features/` da skill.
Cenário que falha por bug real vira issue própria com os passos (nunca é pulado sem issue).
