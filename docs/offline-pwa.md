# Offline PWA e prática sem rede (#997)

O app é instalável como PWA e continua útil sem conexão para o que é local: a prática contra o
bot, o catálogo de cartas, o deck builder e os decks/rascunhos locais. Online (criar/entrar em
sala, Quick match, convite, watch), WebSocket e qualquer mutação continuam exigindo rede e
mostram um estado offline claro, sem tentativa de reconexão em loop.

## Manifest e instalação

- `src/app/manifest.ts` (servido em `/manifest.webmanifest`): name/short_name, `display:
standalone`, `start_url: /play`, `scope: /`, cores dos tokens (`#0f171c`), ícones 192/512 e um
  maskable 512 em `public/icons/`, além de atalhos para Play/Cards/Decks.
- `src/app/layout.tsx` liga o manifest, `apple-touch-icon`, `appleWebApp` e `theme-color`
  (dark/light via `viewport`).
- `src/components/offline/PwaInstall.tsx` escuta `beforeinstallprompt`, oferece **Install app**
  no bloco Offline de `/account` e mostra **Installed as an app.** quando roda em standalone.
- O service worker só é registrado em produção (`NODE_ENV === "production"`), em
  `src/components/offline/OfflineProvider.tsx`; dev e os testes que não usam o fluxo offline não
  têm SW ativo. No build de E2E (`NEXT_PUBLIC_E2E=1`) o registro exige o opt-in explícito
  `window.__RIFTBOUND_E2E_SW__ = true` que `tests/e2e/offline.spec.ts` define; assim os outros
  E2Es (online, real-play, property) não pagam o precache nem mudam de cache.

## Service worker (`public/sw.js`)

Versão em `VERSION` (hoje `v3`), com quatro caches versionados:

| Cache                 | Conteúdo                                                                                                                                                                                                                                            | Estratégia                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `riftbound-shell-v3`  | só `/login` como shell público (#1307), manifest/ícones e, só após `AUTH_STATE signedIn`, rotas protegidas (inclui as rotas fixas da nav S9 `/you`, `/stats`, `/leaderboard`, `/cosmetics` e `/decks/import`, #1124) + root logado em chave interna | install precacheia `/login` sem cookies; sessão logada precacheia o shell protegido, o root autenticado e re-busca `/api/offline/assets` (protegida); navegação é network-first com fallback pelo pathname (ignorando query); guest offline em rota protegida recebe 302 `/login?next=...` e o fallback neutro só oferece login; sign out apaga o root/RSC logado, o shell protegido, o cache de API e o de imagens antes de navegar |
| `riftbound-assets-v3` | `/_next/static/**` (chunks, CSS, fontes, chunk lazy do worker)                                                                                                                                                                                      | cache-first; o install lê `/api/offline/assets` para precarecer todos os arquivos hash do build (a rota é prerenderizada no build com a lista de `.next/static`, então funciona na Vercel sem `.next/static` no runtime da função; #1170)                                                                                                                                                                                            |
| `riftbound-images-v3` | artes de cartas                                                                                                                                                                                                                                     | cache-first por `/_next/image` online; o pacote offline guarda a resposta de `/_next/image?url=...&w=744&q=90` e o fallback offline procura essa chave canônica pelo parâmetro `url`                                                                                                                                                                                                                                                 |
| `riftbound-api-v3`    | somente GETs de catálogo (`/api/cards`, `/api/cards/details`, `/api/decks/catalog`, `/api/offline/catalog`, `/api/offline/pack`)                                                                                                                    | network-first com fallback do cache                                                                                                                                                                                                                                                                                                                                                                                                  |

Regras de segurança/consistência:

- só `GET` é interceptado; POST/mutations de server actions nunca entram em cache;
- desde a #1042 o service worker não serve shell/API protegidos para guest offline: o
  `OfflineProvider` envia `AUTH_STATE { signedIn }` (viewer do layout), o sign out limpa as rotas
  protegidas e o cache de API; respostas redirecionadas (`/play` → `/login`) nunca são cacheadas;
- desde a #1121 o `/` tem HTML/RSC separado por sessão: a landing guest é precacheada com
  `credentials: "omit"`, o root logado fica numa chave interna (`/__auth_shell__`) que o sign out
  apaga, e navegação/RSC de `/` online não sobrescreve a cópia guest;
- desde a #1123 o **Sign out** offline não finge logout: sem conexão o botão não chama a server
  action, mostra um aviso (`role="alert"`) de que precisa de internet e mantém sessão, cookie e
  UI logada; com rede, a server action limpa o cookie, o `AUTH_STATE` limpa o shell protegido e o
  app volta à landing guest;
- `/ws`, `/ws/*` e requisições WebSocket são ignoradas; `/online` só pode vir do precache de
  navegação como qualquer rota do shell, nunca o socket;
- HTML novo nunca é servido com JS velho: navegação é network-first, assets hash são imutáveis
  e uma versão nova do SW fica em `waiting`; o app mostra **A new version is ready.** com
  **Reload**, que envia `SKIP_WAITING` e recarrega no `controllerchange`. `src/lib/offline/sw-update.ts`
  (#1181) centraliza esse ciclo: toda aba com atualização pendente recarrega quando o novo worker
  assume o controle, inclusive quando outra aba pediu o `SKIP_WAITING`; `applyUpdate` recarrega (em
  vez de mandar mensagem) se o worker já está `activated`, limpa o banner se está `redundant` ou
  ausente, e solta o estado se o `postMessage` falhar;
- `activate` apaga caches `riftbound-*` de versões antigas e chama `clients.claim()`;
- enquanto offline, cliques em links internos viram navegação de documento (o router do Next
  pediria um payload RSC não cacheado); o handler em `OfflineProvider` não intercepta áreas com
  guarda própria (mesa, editor de deck, lobby online) nem links marcados com
  `data-no-offline-intercept` (os pickers de `/cosmetics` e o `BackLink` da carta, que tratam o clique
  no React, #1182), e `navigation.ts` usa `location` para `router.push/replace` quando
  `navigator.onLine === false`.

## Publicação nova numa aba aberta (#1459)

A Vercel atende cada aba pela publicação dela (skew protection), então só uma carga de documento
traz a nova, e `public/sw.js` não muda a cada publicação. `GET /version` (pública, sem cache, só
`{ id }`) é chamada sem cookies e sem `x-deployment-id` e comparada com o id da página
(`data-dpl-id`, que o Next move para `globalThis.NEXT_DEPLOYMENT_ID`): ao abrir, ao trocar de
página, ao voltar à aba e a cada 5 minutos com ela visível. Sem id, sem internet ou com erro, nada
acontece.

Com versão nova aparece o mesmo aviso com **Reload** (no fluxo da página, abaixo da barra do topo),
e a próxima troca de página (link, `navigateTo` ou voltar do navegador) é um documento novo, uma vez
por versão (`riftbound.update.tried` em `sessionStorage`). As telas dizem o que seguram com
`useUpdateHold`: `live` (partida, fila, sala) não avisa nem recarrega; `table` leva o aviso para o
cartão de resultado (rotas de mesa, `isTableRoute`, não mostram o aviso de página); `unsaved` (deck, importação, cosméticos, feedback) avisa mas não carrega
sozinho. Tela nova com partida ou trabalho não salvo precisa declarar o seu.

## Dados offline (IndexedDB)

`src/lib/offline/idb.ts` abre o banco `riftbound-offline` (versão 1) com as stores `decks`,
`preferences`, `history`, `catalog` e `meta`, com fallback em memória para SSR/jsdom/modo
privado. `src/lib/offline/store.ts` valida tudo com Zod na leitura:

- `decks/savedDecks.v1`: snapshot da lista de decks (`PlayDeckView`) gravado por
  `DeckSnapshotSync` em `/play` e `/decks`; offline o hub usa o snapshot para completar o que
  faltar no HTML cacheado. `DeckSnapshotSync` só grava quando o navegador está online (inclusive
  não grava ao hidratar HTML cacheado offline nem ao reconectar antes do `router.refresh()`), para
  que a lista antiga do shell cacheado nunca apague um deck salvo do snapshot (#1122). No sign out
  o `SignOutButton` limpa `savedDecks.v1` e o histórico da prática (localStorage + snapshot), para
  que a conta seguinte no mesmo dispositivo nunca veja decks da conta anterior no `/play` offline
  (#1180), e também apaga a partida prática em andamento (`riftbound.practice.activeMatch`), os
  rascunhos do deck builder (`riftbound.deck-draft.*`) e os resíduos do online
  (`riftbound.online.*` em localStorage/sessionStorage, #1233); o nome escolhido no hub é
  escopado por `accountId` (`riftbound.online.name.<id>`, #1243), então a troca de conta na mesma
  aba nunca reutiliza o nome da conta anterior;
- `preferences`: tema, música (quando ligada), `boardTextScale`, nível do bot, skip animation,
  auto-resolve, deck equipado e rascunhos locais (`riftbound.localDecks`). Cada writer de
  preferência continua usando `localStorage` (fonte síncrona) e espelha no IndexedDB via
  `rememberPreference`; `hydratePreferencesFromIdb` restaura chaves faltantes sem sobrescrever as
  existentes. Chaves desconhecidas — inclusive tokens de sessão online — são ignoradas;
- `history`: os últimos resultados da prática são espelhados a cada
  `recordMatchResult`/`deleteMatchResult`/`clearMatchResults` e restaurados se o
  `localStorage` estiver vazio;
- `catalog/catalog.v1`: catálogo completo (`CatalogCard[]`) gravado pelo pacote offline;
- `meta/offlinePack.v1`: metadados do pacote (decks, contagem de cartas/imagens, URLs cacheadas
  e falhas, tamanho, `persisted`, data).

De volta à rede, `DeckSnapshotSync` dispara `router.refresh()` nas telas de hub/decks para
recarregar os decks salvos do Postgres; rascunhos locais continuam intactos, e salvar um deck
salvo enquanto offline cria uma cópia local (rascunho) em vez de perder a edição.

## Pacote offline

`src/lib/offline/pack.ts` + `src/components/offline/OfflinePack.tsx`, em `/account`
(`src/app/account/account-offline-pack.tsx`, #1301): o pacote leva o deck equipado e o deck do Bot
escolhido em `/play`:

1. `navigator.storage.persist()` é pedido quando disponível (best-effort);
2. o cliente busca `/api/offline/catalog` (catálogo completo) e `/api/offline/pack?p1=&p2=&cards=`
   (artes das cartas dos dois decks + todos os tokens; `cards=` cobre rascunhos locais);
3. o catálogo vai para o IndexedDB e uma mensagem `CACHE_URLS` ao SW cacheia os endpoints de
   catálogo e cada arte via `/_next/image?...&w=744&q=90`;
4. o bloco mostra status (`aria-live`), contagem de cartas/imagens, estimativa de storage
   (`navigator.storage.estimate()`), se o storage foi protegido e um botão **Clear pack** que
   envia `CLEAR_OFFLINE_PACK` (apaga caches de API/imagens e catálogo/metadata, mantendo o app
   shell e as preferências).

## Catálogo e deck builder offline

- `CatalogBrowser`: se `/api/cards` falha (offline), filtra o snapshot do IndexedDB com
  `libraryPage`/`parseCatalogFilters`, então busca e filtros continuam funcionando.
- `DeckEditor`: `/api/decks/catalog` e `/api/cards/details` caem para `deckCatalogPage`/
  `catalogCardsByNames` sobre o snapshot; **Save deck** offline grava um rascunho local
  (`writeLocalDeck`) em vez de chamar a server action; apagar um deck salvo offline mostra
  mensagem pedindo conexão.
- O aviso global `OfflineStatusBanner` (shell e mesa de prática) usa os tokens do design system.

## Prática contra o bot offline

`/practice` é precacheado; com o pacote baixado, a partida contra o bot abre e joga a partir da
mão sem rede. O worker do bot (chunk lazy) pode não carregar sob o service worker offline
(`Missing worker bootstrap config`); `src/lib/sim/client/bot-runner.ts` agora responde a falha de
carga do worker com o fallback síncrono do heurístico (mesmo caminho do timeout), em vez de
deixar o turno sem jogada. O tutorial (`/tutorial`) também é rota precacheada.

## Online offline

- `OnlineHub`: banner `role="status"` ("You're offline. Online play needs a connection — practice
  vs the bot still works offline from Play."), formulários e botões Create/Join/Quick
  match/Watch desabilitados, e submit defensivo devolve a mesma mensagem.
- `OnlineRoom` e `OnlineWatch`: quando `navigator.onLine` é falso o efeito não abre conexão
  (descarta a existente e mostra estado offline/`You're offline`); ao voltar online reconecta
  com `resume`/`spectate` uma vez. Nada de backoff em loop offline e nenhum frame WS em cache.

## Limitações conhecidas

- **iOS**: o Safari pode despejar Cache Storage/IndexedDB sob pressão de espaço mesmo com
  `persist()`; a UI avisa ("iOS can evict offline data") e o pacote pode precisar ser baixado de
  novo. Em modo privado o storage pode estar indisponível.
- Rotas dinâmicas (`/decks/<id>`, `/decks/local/<id>`, `/cards/<slug>`, `/you/matches/<id>`) só abrem
  offline depois de visitadas online (ou caem no fallback offline); as rotas fixas do shell
  (incluindo `/you`, `/stats`, `/leaderboard` e `/cosmetics`), `/decks/new`, `/practice` e o
  catálogo funcionam offline com o pacote. O rascunho salvo offline fica na lista
  de `/decks` e pode ser jogado em `/practice?p1=local-...`.
- Editar um deck salvo offline vira um rascunho local; a sincronização de volta ao Postgres é
  manual (salve/abra online).
- O worker do bot roda no processo principal quando o chunk dinâmico não carrega; decisões de
  nível `dificil`/`mestre` podem ficar mais lentas na mesa offline.
- O cache de imagens do pacote usa uma única arte canônica (w=744) e o fallback offline a serve
  para qualquer largura pedida; o tamanho baixado é o de cartas dos decks + tokens, não do
  catálogo inteiro.

## Como testar

```bash
pnpm test                                   # inclui tests/unit/offline/* (SW, store IDB, pacote, UI, manifest)
pnpm exec playwright test tests/e2e/offline.spec.ts --project=desktop
pnpm exec playwright test tests/e2e/offline.spec.ts --project=mobile
pnpm exec playwright test tests/e2e/pwa-root-cache-1121.spec.ts --project=desktop
pnpm exec playwright test tests/e2e/pwa-root-cache-1121.spec.ts --project=mobile
pnpm exec playwright test tests/e2e/pwa-s9-offline-1124.spec.ts --project=desktop
pnpm exec playwright test tests/e2e/pwa-s9-offline-1124.spec.ts --project=mobile
pnpm exec playwright test tests/e2e/offline-signout-1123.spec.ts --project=desktop --project=mobile
pnpm exec playwright test tests/e2e/offline-cross-account-1180.spec.ts --project=desktop --project=mobile
```

O E2E sobe o build de produção, baixa o pacote, força `context.setOffline(true)` e verifica
reload do shell, catálogo com busca offline, deck builder com rascunho persistido, prática vs
bot com uma jogada confirmada na tela (Might 2 na Base), persistência de tema/deck, bloqueio do
hub online e a página honesta de sala offline. Para provar à mão: `pnpm build && pnpm start`,
abrir `/play`, baixar o pacote, DevTools → Network → Offline, recarregar.

## Como atualizar

1. Ao mudar estratégias/caches do SW, incremente `VERSION` em `public/sw.js` (os caches
   `riftbound-*` de versões antigas são apagados no `activate`).
2. Se adicionar um GET de catálogo cacheável, inclua no `API_ALLOWLIST` e nos testes do SW.
3. Se mudar o schema do IndexedDB, incremente `OFFLINE_DB_VERSION` em `src/lib/offline/idb.ts`
   e trate a migração em `onupgradeneeded`; os leitores já rejeitam registros inválidos.
4. Ícones novos: mantenha 192/512 + maskable 512 em `public/icons/` e o teste de manifest.
5. Rode `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` e o E2E
   offline nas duas larguras antes do PR.
