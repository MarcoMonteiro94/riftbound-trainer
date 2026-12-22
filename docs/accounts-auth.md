# Contas, sessão e premium (#1003, #1024, F8)

O site é **somente para convidados** (#1307): não existe cadastro pelo app, e o Supabase
(`enable_signup = false` em `[auth]`/`[auth.email]` do `supabase/config.toml` e "Allow new users
to sign up" desligado no painel) recusa novos usuários. Desde a **#1320** o admin gera um link
de convite em `/account` (seção **Invite a friend**), com uso para uma pessoa, validade de 7
dias e situação Waiting/Joined/Expired/Canceled; o amigo abre `/invite/<token>`, informa o
e-mail do Google e o servidor cria (ou corrige) o usuário no Auth com `email_confirm: true` só
com convite válido, seguindo para o OAuth Google com `login_hint`. O passo manual pelo painel
do Supabase continua existindo como alternativa (seção de convites mais abaixo).
Quem já tem conta continua entrando; quem não foi convidado volta ao login com a mensagem fixa
"This site is invite-only. Ask the owner for an invite, then sign in with the invited Google
account." (`signup_disabled` / "Signups not allowed" vira o código `invite_only`).

Login real com **Supabase Auth** (e-mail + senha e **Google OAuth**) usando `@supabase/supabase-js`
e `@supabase/ssr`. Desde a **#1042/#1307** não existe gameplay guest e o site nega por padrão:
só `/login`, `/auth/callback`, `/readyz`, `/sw.js`, `/manifest.webmanifest`, `/robots.txt`,
`/favicon.ico`, `/icon.svg`, `/apple-icon` e `/icons/*` são públicos. Todo o resto (inclusive `/`,
`/audio/*`, `/cosmetics/*`, metadata como `/opengraph-image`/`/sitemap.xml`, jogo, practice,
online, decks, cartas, cosméticos, tutorial, offline, `/account`, dev e todas as APIs) exige
sessão válida. Sem cookie o `src/proxy.ts` redireciona páginas para `/login?next=<path+query>`
(e `/` para `/login`) e devolve 401 JSON em APIs e arquivos; o servidor WS online rejeita
conexões sem access token válido. O matcher do proxy só deixa `_next/static` e `_next/image`
fora.

## Variáveis de ambiente

| Nome                                                                      | Onde                   | Uso                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                                | servidor (runtime)     | URL do projeto (`https://<ref>.supabase.co` ou local).                                                                                                                                                                                                                                                                                                      |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` ou `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | servidor (runtime)     | Chave **pública** (publishable/anon). É a única usada pelo app.                                                                                                                                                                                                                                                                                             |
| `SUPABASE_ANON_KEY` / `SUPABASE_PUBLISHABLE_KEY`                          | servidor (alternativa) | Aceitas como fallback, também públicas.                                                                                                                                                                                                                                                                                                                     |
| `SUPABASE_SECRET_KEY`                                                     | servidor (só convites) | Chave secreta nova (`sb_secret_…`) usada apenas por `src/lib/auth/invite-admin.ts` (`server-only`) para `auth.admin.createUser`/`updateUserById`/`deleteUser` dos convites (#1320). Nunca no bundle do cliente, em log ou em teste (E2E usa valor falso no mock GoTrue). Sem ela a seção mostra "Invites aren't set up yet." e o resto do site segue igual. |
| `SUPABASE_SERVICE_ROLE_KEY`                                               | nunca no app           | Só para SQL/MCP administrativo manual. Nunca importada pelo bundle; os convites não a usam.                                                                                                                                                                                                                                                                 |
| `SITE_URL` (ou `NEXT_PUBLIC_SITE_URL`)                                    | servidor               | Origem pública dos redirects de Auth (ex.: `https://riftbound.prizecard.app`); sem ela vale o host da request.                                                                                                                                                                                                                                              |

`src/lib/auth/config.ts` lê o env em runtime (para o build não congelar valores e o E2E apontar
para o mock local sem rede) e ignora qualquer chave de service role. Sem URL/chave pública o app
trata todo o app como sem sessão (rotas protegidas continuam fechadas) e a tela `/login`
informa que as contas estão indisponíveis.
**Nenhum client secret do Google fica no repositório, no env ou no cliente**: o Client ID/Secret
ficam só no dashboard do Supabase.

## Fluxos

- **Login** em `/login` (`src/app/login/`): só o formulário de entrar (e-mail/senha e Google);
  `/login?mode=create` abre o mesmo login, sem aba, link ou formulário de cadastro. Não há atalho
  “Continue as guest”. As server actions em `src/app/login/actions.ts` validam a entrada
  (`login-validation.ts`), chamam `signInWithPassword` (e `signInWithOAuth` no Google) e mapeiam
  erros para mensagens claras (`src/lib/auth/errors.ts`: credenciais erradas, e-mail não
  confirmado, senha fraca, rate limit, contas indisponíveis, `invite_only`). Não existe
  `signUpAction`: o app nunca chama o `/auth/v1/signup` do Supabase.
- **Keep me signed in** (`#1128`): marcado (padrão) grava os cookies Supabase persistentes
  (`@supabase/ssr`, ~400 dias); desmarcado grava cookies de sessão (`sem maxAge/expires`) no
  login/cadastro por e-mail e no OAuth Google. `src/lib/auth/cookies.ts` remove `maxAge`/`expires`
  das opções de escrita sem tocar nas deleções (`maxAge: 0`); o callback OAuth e o refresh do
  `src/proxy.ts` leem o cookie de sessão `rb-session-only` (httpOnly, sem `maxAge`) para manter a
  mesma política, e o logout apaga o marcador junto dos cookies `sb-…-auth-token`.
- **Google OAuth PKCE** (`#1024`): o botão **Continue with Google** em `/login` fica separado do
  formulário e-mail/senha (o guest continua igual nos dois). A page consulta
  `GET {SUPABASE_URL}/auth/v1/settings` (`googleProviderStatus` em `src/lib/auth/oauth.ts`) e passa
  `googleStatus` ao `LoginScreen`: `enabled` mostra o botão ativo; `disabled` (provider ainda não
  ligado no Supabase) desabilita o botão com mensagem clara em `role="status"`; `unavailable`
  (settings fora/erro) idem com outro texto. Ao clicar, `startGoogleAuthAction` revalida o status e
  chama `signInWithOAuth({ provider: "google", options: { redirectTo } })` no cliente
  `@supabase/ssr` do servidor: o `redirectTo` é `<origem>/auth/callback?next=<destino interno
seguro>` (`googleCallbackUrl`, `safeNextPath`) e o SDK anexa `sb_flow_id` (opção experimental
  `appendPkceFlowIdToRedirects`, PKCE S256) e grava o code verifier em cookie httpOnly. O cliente só
  navega para a URL de autorização devolvida (`aria-busy` + botão desabilitado enquanto isso; erro
  em `role="alert"`).
- **Callback `/auth/callback`** (`src/app/auth/callback/route.ts`, GET): lê `code`, `next` e
  `sb_flow_id`; troca o `code` por sessão com `exchangeCodeForSession(code, { flowId })` (o
  `@supabase/ssr` grava os cookies httpOnly de sessão e remove o cookie do verifier), revalida o
  layout (`revalidatePath("/", "layout")`) e redireciona para `safeNextPath(next)` (padrão `/`;
  nunca `/login`/`/auth/*`, sem loop).
  Qualquer erro — `error`/`error_code`/`error_description` do GoTrue, código ausente, provider
  desabilitado (“Unsupported provider: provider is not enabled”), cancelamento (`access_denied`),
  verifier/fluxo expirado ou falha na troca — é classificado em um código interno
  (`missing_code`, `cancelled`, `invite_only`, `provider_disabled`, `expired`, `failed`,
  `accounts_unavailable`), sem ecoar o texto cru, e redireciona para
  `/login?authError=<código>&next=<seguro>`, onde a tela mostra a mensagem fixa em inglês em
  `role="alert"`. `error_code=signup_disabled` / "Signups not allowed" é reconhecido como
  `invite_only` **antes** da regra de `access_denied`, então o não convidado recebe a mensagem de
  convite em vez de "cancelled". O fluxo implicit (tokens no hash) não é usado.
- **Sessão no servidor** (`src/lib/auth/server.ts`): cliente `@supabase/ssr` com cookies
  `httpOnly`, `SameSite=Lax` (`Secure` em produção fora do E2E). Cada request valida de verdade com
  `auth.getUser()` contra o Auth — nunca confia no cookie sem verificar. `src/proxy.ts` renova o
  token e reescreve os cookies quando a request já traz cookie de sessão (sem tocar em guests). A
  sessão criada pelo OAuth é a mesma das rotas/server actions/RLS do e-mail/senha (`getSessionUser`,
  `getOwnerId`, `getViewer`, `getSessionAccessToken` para o handshake WS online); o nome vem de
  `user_metadata.display_name`/`full_name`/`name`
  (`displayNameFromMetadata`), e o e-mail do Google já vem verificado, sem etapa de confirmação.
- **Redirecionamento seguro**: `next` (query de `/login` e do callback) passa por `safeNextPath`
  (`src/lib/auth/redirect.ts`), que só aceita caminho interno (`/…`, sem `//`, esquema, `\` ou
  controle) e cai em `/` no resto. A action e o callback revalidam o destino.
- **Convites por link (#1320)**: em `/account` só o admin (`ADMIN_EMAILS`/`isAdminEmail`) vê a
  seção **Invite a friend**: campo opcional "For whom?" (apelido, até 80 caracteres), botão
  **Create invite link**, link pronto com **Copy link** (mostrado só logo após criar; o token não
  fica guardado) e lista com apelido, situação (**Waiting**, **Joined**, **Expired**,
  **Canceled**), validade e **Cancel** apenas nos Waiting. O token é aleatório de 32 bytes
  (base64url, 43 caracteres); o banco `account_invites` guarda só o hash SHA-256, nunca o token
  ou o e-mail em log. As rotas `POST/GET /api/invites` e `DELETE /api/invites/[id]` conferem
  sessão + `isAdminEmail` no servidor (não-admin recebe 403 e não vê a seção) e respondem 503
  sem a chave. Abrir `/invite/<token>` (GET) só lê o convite: não muda nada, então WhatsApp e
  abridores de prévia não consomem. O `src/proxy.ts` confere o convite no GET/HEAD antes de
  renderizar para devolver o mesmo 307 para `/login` (com `no-store`, `Referrer-Policy:
no-referrer` e `X-Robots-Tag: noindex`) a inexistente/vencido/usado/cancelado; o POST da
  server action passa pelo próprio `acceptInviteAction`, que também responde redirect igual. O envio do formulário (`acceptInviteAction`) valida o
  convite, cria o usuário (`auth.admin.createUser` com `email_confirm: true`) ou corrige o
  e-mail do usuário já criado (`updateUserById`) enquanto ninguém entrou, e segue para o OAuth
  Google existente com `login_hint`. O e-mail com conta existente não cria outro usuário nem
  gasta o convite: vai ao login normal. Uso simultâneo do mesmo link é serializado por
  `SELECT … FOR UPDATE` no Postgres (no máximo um usuário criado). Antes de `updateUserEmail`
  (correção) e de `deleteUser` (cancelamento), a mesma transação lê o usuário no Auth admin
  (`getUserById`): se `last_sign_in_at` existir, marca o convite **Joined** e devolve `invalid`
  no aceite / `not_waiting` no cancelamento sem tocar no usuário; se o usuário não existe mais
  no Auth (apagado pelo painel), o aceite recria e grava o novo `user_id` e o cancelamento
  marca **Canceled** sem chamar `deleteUser`; qualquer outro erro de leitura devolve
  `unavailable` sem alterar nada. O client admin usa `fetchWithTimeout` (Auth lento não segura
  transação/linha travada/pool). Limite de tentativas por convite e por IP
  (`src/lib/auth/invite-rate-limit.ts`). No primeiro login pelo callback o convite vira
  **Joined**; o nome do profile só é preenchido quando esse `markInviteJoinedOnLogin` devolve o
  convite (conta antiga que loga não tem o nome público alterado). Cancelar um Waiting com
  usuário criado e nunca entrado remove esse usuário (`deleteUser`), e nunca remove quem já
  entrou. Link inexistente, vencido, usado ou
  cancelado tem a mesma resposta: redirect para `/login`, sem motivo. A página tem `no-store`,
  `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`/metadata noindex e nenhum menu, arte ou
  dado do site.
- **Convites manuais (alternativa pelo painel, #1307)**: o cadastro fica desligado no Supabase;
  o dono pode adicionar o convidado diretamente pelo painel:
  1. Supabase Dashboard do projeto → **Authentication** → **Users** → **Add user** →
     **Create new user**;
  2. preencha o **e-mail do Google** da pessoa convidada (e uma senha inicial, se pedido);
  3. marque **Auto Confirm User** e salve.
     No primeiro login com Google, o GoTrue encontra o usuário pelo e-mail e liga a identidade Google
     a ele; o callback preenche `profiles.display_name` com o `full_name`/`name` do Google quando
     ainda não há nome escolhido (vazio ou só o prefixo do e-mail do trigger), inclusive para
     usuário criado à mão no painel, sem nunca sobrescrever um nome escolhido. Quem não está
     na lista recebe `signup_disabled` e volta ao login com a mensagem de convite. O
     `supabase/config.toml` mantém `enable_signup = false` em `[auth]` e `[auth.email]`. No painel
     de produção, "Allow new users to sign up" também está desligado.
- **Logout**: `signOutAction` encerra no Auth, limpa cookies `sb-…-auth-token` e o marcador
  `rb-session-only` (mesmo se a rede falhar) e não re-renderiza a rota protegida atual (sem `revalidatePath`, que redirecionaria para `/login?next=<atual>`). O botão fica na sidebar do shell (desktop) e em `/account` (aba
  “You” do celular e rota protegida da tela de conta), com o badge **Premium** quando o profile
  tem o flag; o `SignOutButton` avisa o service worker (`AUTH_STATE false`) e espera o shell
  protegido, as respostas de API e a arte saírem dos caches antes de navegar. Como `/` exige
  sessão, o sign out cai em `/login`; offline o visitante vê o login ou o aviso neutro de offline,
  nunca página protegida, pacote offline ou API guardada. Usuário logado que visita `/login` volta
  para o `next` seguro (ou `/`).
- **Recuperação de senha**: continua como aviso honesto de indisponível (“Password recovery isn't
  available yet…”).

## Matriz de rotas e guards (#1042/#1307)

- **Público (sem sessão), lista fechada:** `/login`, `/auth/callback`, `/readyz`, `/sw.js`,
  `/manifest.webmanifest`, `/robots.txt`, `/favicon.ico`, `/icon.svg`, `/apple-icon`, `/icons/*` e
  `/invite/<token>` com o formato exato do token (base64url de 32 bytes, 43 caracteres, sem barra
  final). `/invite` e qualquer subcaminho continuam fechados. `/login?mode=create` abre o mesmo
  login (sem cadastro). O `/` do visitante redireciona para `/login`; com sessão, mostra a home.
- **Protegido (sessão Supabase validada com `getUser`):** todo o resto — `/`, `/play`,
  `/practice`, `/online` e filhas (`room`, `watch`), `/decks` (lista/novo/import/edição/local),
  `/cards` e detalhe, `/cosmetics` e `/cosmetics/*`, `/audio/*`, `/tutorial`, `/offline`,
  `/account`, `/you`, `/stats`, `/leaderboard`, `/dev/*`, `/boundary-test`, metadata removida
  (`/opengraph-image`, `/twitter-image`, `/sitemap.xml`) e todas as APIs (inclusive
  `/api/offline/assets` e `/api/offline/pack`). Página sem sessão →
  `307 /login?next=<pathname+query>` (`/` → `/login`); API e arquivo (qualquer extensão,
  `/audio/*`, `/cosmetics/*`) sem sessão → `401 { error: "unauthorized", message: "Sign in to
continue." }` com `cache-control: no-store`, sem redirect. Cookie adulterado, expirado ou
  Supabase fora do ar é tratado como guest (nunca confia no cookie sem `getUser`). O shell/menu
  do workspace nunca renderiza para visitante, inclusive em 404 e erro.
- **Buscadores e prévia:** `robots.txt` bloqueia tudo, o layout manda `robots: noindex, nofollow`
  em todas as rotas, não existe imagem Open Graph e o metadata do login é neutro.
- **Segunda camada:** `src/lib/auth/guard.ts` (`requirePageUser`, `requireApiUser`) é chamado pelas
  páginas protegidas e route handlers; server actions de decks exigem sessão e usam só o
  `ownerId` do usuário (nada de `owner_id null`). `src/lib/auth/routes.ts` concentra o allowlist
  testado em `tests/unit/auth/route-policy.test.ts` e `proxy.test.ts`.
- **Decks locais:** os rascunhos em `localStorage` continuam existindo apenas dentro da área
  logada; dados locais de visitantes anteriores ficam inertes (sem UI guest) até alguém entrar
  na conta no mesmo browser. Não há migração automática.
- **PWA/offline:** o service worker só precacheia `/login` no install (#1307; `/` é protegido);
  rotas protegidas são cacheadas apenas depois de `AUTH_STATE { signedIn: true }` enviado pelo
  `OfflineProvider` (que recebe o viewer do layout), e no sign out o shell protegido, o cache de
  API e o de imagens são apagados antes de navegar. Navegação offline para rota protegida com
  marcador guest responde `302 /login?next=...`; APIs cacheadas offline só são servidas para o
  marcador logado (guest recebe 401). A home `/` é cacheada em chave interna só para a sessão
  logada. Link de convite `/online/room/<code>` de guest passa pelo redirect de login e volta
  para a sala depois do login (`next` preserva a query). Offline sem sessão mostra o login
  cacheado ou um aviso neutro ("Connect to the internet to sign in.").
- **Online WS:** o token vem do servidor (`getSessionAccessToken` → prop das páginas `/online*`)
  e vai em `hello`/`queue`/`resume`/`spectate`. O `RoomManager` exige token verificável em toda
  conexão (sem token inválido ou logout → `unauthorized`, fecha 4003); token de assento só
  retoma o próprio `accountId`; o servidor Fly precisa de `NEXT_PUBLIC_SUPABASE_URL` e
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` públicos para validar via GoTrue (ver `docs/DEPLOY.md`). O
  `ONLINE_TEST_AUTH_SECRET` HMAC continua existindo apenas no processo de teste.
- **E2E:** o projeto Playwright `auth` faz login real no mock local do GoTrue
  (`tests/e2e/support/auth.setup.ts` → `test-results/.auth/*.json`): conta padrão para specs de
  página única e contas extras (`e2e1@...`..`e2e12@...`) para contextos múltiplos online (dois
  assentos não podem ser a mesma conta). Specs guest usam `storageState: { cookies: [], origins: [] }`.
  Nunca há bypass em produção (`NEXT_PUBLIC_E2E=1` só controla hooks de teste já existentes).

## Configurar o Google no Google Cloud + Supabase (Marco/Nasus)

O código funciona sem credenciais do Google no repositório; enquanto o provider não estiver ligado
no Supabase, `/login` mostra o botão desabilitado com a mensagem “Google sign-in isn't enabled yet”.
Passos manuais no painel (não versionar Client Secret):

1. **Google Cloud Console** → Google Auth Platform / Credentials → **Create OAuth client ID** →
   Web application. Authorized JavaScript origins: `https://riftbound.prizecard.app` e
   `http://localhost:3000` (adicione portas locais extras se usar, ex.: `http://localhost:3100`).
   Authorized redirect URI (o callback do Supabase, não o do app):
   **`https://bhymffrrdhxlwvlwxzfe.supabase.co/auth/v1/callback`**.
2. **Supabase Dashboard** (projeto `riftbound-trainer`, ref `bhymffrrdhxlwvlwxzfe`, `sa-east-1`) →
   Authentication → Providers → **Google** → Enable e cole o Client ID/Secret do Google Cloud
   (ficam só no Supabase).
3. **Authentication → URL Configuration**: Site URL `https://riftbound.prizecard.app`; Redirect
   URLs incluem **`https://riftbound.prizecard.app/auth/callback**`** (com `**`, porque `next` e
   `sb_flow_id` vão na query string) e **`http://localhost:3000/auth/callback**`** para dev (ou a
   porta local usada). Em produção o app usa `SITE_URL` para montar o `redirectTo`.
4. Conferir (chave pública, sem segredos):
   `GET https://bhymffrrdhxlwvlwxzfe.supabase.co/auth/v1/settings` com `apikey` deve trazer
   `external.google: true`; a partir daí o botão em `/login` fica ativo. O app não guarda o
   client secret nem precisa de env nova.

## Schema e RLS (`supabase/migrations/0005_accounts_auth.sql`, `0006_cosmetics_1019.sql`, `0008_oauth_profile_name.sql` e `0015_account_invites.sql`)

- **`profiles`**: `id uuid pk` (FK `auth.users(id) on delete cascade`), `display_name text`,
  `premium boolean not null default false`, `playmat_id`/`cardback_id` (enums do pack de
  cosméticos #1019, default Archive Gold), `created_at`, `updated_at`. Veja
  [`cosmetics.md`](./cosmetics.md).
- **Trigger de signup**: `auth.users after insert` cria o profile em `public.profiles`, usando
  `raw_user_meta_data.display_name`, `full_name` (fallback do #1024), `name` ou o prefixo do e-mail;
  `on conflict do nothing`. O Google manda `full_name`, `name`, `avatar_url` e `email_verified` em
  `raw_user_meta_data`; o `avatar_url` não é persistido nem exposto no app. O profile nasce com
  `premium = false` e as policies de `profiles` não mudaram; contas Google são reconhecidas pelo
  mesmo `auth.uid()` das contas e-mail/senha.
- **RLS habilitado** em `profiles`, `decks` e `deck_cards`:
  - `profiles`: `authenticated` lê/insere/atualiza só a própria linha (`id = auth.uid()`).
    `premium` é protegido em três camadas: grant de coluna só para `display_name`/`updated_at`,
    policy de insert exige `premium = false` e o trigger `profiles_guard` rejeita mudança de
    `premium`/`id` por quem não é `service_role`/admin (`postgres`, `supabase_admin`). `anon` não
    tem acesso a profiles.
  - `decks`: `authenticated` lê/cria/edita/apaga só `owner_id = auth.uid()`; `anon` só lê
    `owner_id is null` (modo guest) e não escreve; `service_role` ignora RLS.
  - `deck_cards`: herda o dono via `exists (select 1 from decks …)`; guest lê só cartas de decks
    globais.
- Em Postgres sem Supabase (CI/`pnpm test:db`) a migration cria um stub mínimo de `auth.users` e
  `auth.uid()` para aplicar do zero e testar as policies; no Supabase os objetos existentes são
  preservados (`IF NOT EXISTS`/`DO` guards).
- **`account_invites` (#1320)**: `id`, `token_hash` único (SHA-256 hex), `label` opcional (1–80),
  `email`, `user_id`, `created_by`, `expires_at` (7 dias), `joined_at`, `canceled_at`,
  `created_at`/`updated_at`, com checks de formato/estado. RLS **ligada sem policies** e **sem
  grants para `anon`/`authenticated`** (só o servidor/service_role acessa); `account_invites`
  nunca aparece em API pública. `src/lib/db/invites.ts` é o repositório (transações usam
  `FOR UPDATE`); `src/lib/auth/invite-service.ts` coordena criar/listar/aceitar/cancelar;
  `src/lib/auth/invite-admin.ts` (`server-only`) é o único que lê `SUPABASE_SECRET_KEY` e cria o
  client admin do Supabase Auth; `src/lib/auth/invite-crypto.ts` gera o token/hash e
  `src/lib/auth/invite-rate-limit.ts` limita tentativas.
- **Server actions/rotas de deck**: `getOwnerId()` resolve o `id` do usuário validado no servidor
  (ou `null` para guest). `createDeckAction`/`updateDeckAction`/`deleteDeckAction`/`getDeckAction`/
  `listDecksAction` e as páginas de decks/cartas/prática/online passam esse dono ao repositório
  (`src/lib/db/decks.ts`), que filtra por `owner_id` em todas as operações. O input Zod das actions
  é `strictObject`: um `ownerId` vindo do cliente é rejeitado; nunca é aceito sem a sessão.

### Como dar premium manualmente (Nasus)

Via SQL no projeto Supabase (SQL editor/MCP) ou service role:

```sql
update public.profiles
set premium = true
where id = (select id from auth.users where email = 'pessoa@exemplo.com');
```

Conferir com `select id, display_name, premium from public.profiles where id = …;`. Para remover,
`set premium = false`. O usuário não consegue mudar o próprio `premium` pela API nem pelas actions.

## Online: contrato do token (integrado ao F8/#1008)

- `src/server/online/identity.ts` valida o access token no servidor chamando
  `GET {SUPABASE_URL}/auth/v1/user` com a chave pública (`apikey` + `Authorization: Bearer …`); o
  GoTrue valida assinatura/expiração. Nada é logado (nem o token, nem erro com o token). Para E2E
  hermético existe o caminho HMAC local `ONLINE_TEST_AUTH_SECRET` (só no processo de teste; em
  produção o segredo não é configurado).
- Protocolo v1: `hello` e `queue` carregam `authToken` (limite `MAX_AUTH_TOKEN_LENGTH`) e o
  servidor exige token válido em toda conexão (#1042); sem token/inválido → `unauthorized` e
  close 4003 (nenhum frame de sala/estado é enviado). `ONLINE_TEST_AUTH_SECRET` só vale no E2E.
- O handshake verifica o token **antes** de criar/entrar na sala/fila: inválido → erro
  `unauthorized` (“Invalid account token”); servidor sem contas configurado + token → erro claro
  “Account sign-in is not configured on this server”; sem token → “Sign in to play online” +
  close 4003. O `accountId` verificado
  é associado à conexão e ao assento (runtime e persistido em `RoomRecord.seats` para ranked; o
  cliente nunca envia `accountId`). Filas ranked exigem conta (`account_required`), Elo/temporada
  em `docs/ranked.md`.
- Decks salvos escolhidos no online são escopados pelo dono verificado (`resolveDeck` →
  `getSavedDeck(id, ownerId)` → `getDeck(db, id, ownerId)`): a conta só enxerga os próprios decks;
  área guest foi removida; decks de visitantes antigos (`owner_id is null`) ficam inertes sem UI
  guest.
- O login Google não muda esse contrato: a sessão resultante do OAuth é a mesma sessão Supabase, e
  o cliente/harness continua enviando o access token dela em `authToken` no handshake/ranked.

## Testes

- Unit: `tests/unit/auth/` (redirect seguro, erros incluindo `invite_only`, config sem service
  role, verifier de token, profile/premium, actions sem `signUpAction`, `oauth.test.ts` para status
  do provider/`next` seguro/erros/`full_name`, `callback-route.test.ts` para o GET
  `/auth/callback`, `cookies.test.ts`/`server.test.ts` para a política de persistência #1128) e
  `tests/unit/app/login.test.tsx` (formulário apenas de login, loading, erros, Google
  ativo/desabilitado/erro, acessibilidade).
- Banco: `tests/db/accounts.test.ts` (`pnpm test:db`): trigger/cascade de profiles (incluindo
  metadata Google `full_name`/`name` como conta free), RLS de profiles/decks/deck_cards por
  dono/guest/anon, proteção de `premium` (owner × service role) e ownership do repositório.
- E2E: `tests/e2e/auth-gating-1042.spec.ts` e `tests/e2e/online/auth-gating-1042.spec.ts` cobrem
  allowlist público, redirects `next`, APIs/WS 401/unauthorized, cookie adulterado, logout e PWA
  guest offline; `tests/e2e/login.spec.ts` (desktop e mobile) com um mock local do GoTrue
  (`tests/e2e/support/mock-supabase.ts`, sem rede/segredos) e login real pelo Next: sign in,
  `/login?mode=create` sem cadastro, e-mail não confirmado, credenciais erradas, `next` externo
  bloqueado, guest, badge Premium (quando há `DATABASE_URL`), logout e
  `login-keep-signed-in-1128.spec.ts` (cookies de sessão com o checkbox desmarcado, persistentes
  com ele marcado, inclusive no Google). `tests/e2e/login-wall-1307.spec.ts` varre todas as
  rotas do app e variantes (`\.png`/`.jpg`/`.mp3`, barra final, maiúsculas, `//`, `%2e`, RSC e
  `Next-Router-Prefetch`), cobre sessão adulterada/vencida/Supabase fora do ar, o Google no modo
  cadastro desligado (`invite_only`, convidado entra e não convidado fica sem sessão),
  `/login?mode=create` sem cadastro, `/robots.txt` e o `meta robots` `noindex, nofollow`, e tira
  as screenshots do login nos cinco viewports em claro/escuro. `tests/unit/auth/login-wall-policy.test.ts`
  varre `src/app` e `public/` no disco para que rota nova nasça fechada.
- Convites (#1320): unitários `tests/unit/auth/invites-1320.test.ts` (token/hash, validade,
  status, apelido/e-mail, rate limit e ausência da chave),
  `tests/unit/auth/invite-service-1320.test.ts` (uso único, dois envios simultâneos,
  correção/cancelamento/e-mail existente, usuário que já entrou e falha de leitura com
  repositório em memória), `tests/unit/auth/invite-admin-client-1320.test.ts` (timeout de fetch,
  `getUserById`/`last_sign_in_at` e erro do Auth), `tests/unit/auth/invites-secret-1320.test.ts` (só o módulo `server-only` lê
  `SUPABASE_SECRET_KEY`; nenhum client importa o módulo admin, e chunks do build não contêm a
  variável), `tests/unit/auth/callback-effects-1320.test.ts` (nome do profile só no primeiro login do
  convidado e Joined; conta antiga não muda o nome), `tests/unit/auth/callback-route.test.ts`, `tests/unit/app/invites-route-1320.test.ts`
  (401/403/503, criação/lista/cancelamento) e `tests/unit/app/account-invites-1320.test.tsx`
  (seção só do admin, mensagem sem chave, estados e Cancel só em Waiting). Banco:
  `tests/db/invites-1320.test.ts` (RLS sem policies/grants, hash, expiração, uso único,
  concorrência criando no máximo um usuário, correção de e-mail, e-mail existente sem consumir,
  cancelamento removendo só quem não entrou, limites). E2E `tests/e2e/invites-1320.spec.ts` (mock
  GoTrue com admin create/update/delete exigindo a chave falsa `MOCK_SUPABASE_SECRET_KEY`, admin
  cria e copia, amigo entra e cai na home, Joined, link usado/inexistente/vencido/cancelado com
  a mesma resposta, GET não consome, e-mail existente não gasta convite, cancelar remove usuário
  não entrado, não-admin 403 e screenshots de `/account` e `/invite/<token>` em 1440x900 e
  390x844 claro/escuro). O `/login` também ganhou E2E de alinhamento dos campos em 844x390.
- E2E Google: `tests/e2e/login-google.spec.ts` (desktop e mobile) contra o mock local do GoTrue,
  que expõe `/auth/v1/settings`, `/auth/v1/authorize` e `/auth/v1/token?grant_type=pkce` e valida o
  S256 code verifier: cobre o botão, o callback PKCE sem rede externa, cookies de sessão httpOnly
  sem verifier sobrando, `next` seguro, conta free, logout e erros do callback sem ecoar o texto
  cru do provider.
- Online: `tests/unit/online/ranked-auth.test.ts`, `queue-modes.test.ts` e `decks.test.ts`
  (handshake create/join/fila, verifier Supabase/HMAC, token inválido/sem config, guest intacto e
  protocolo; o dono do deck salvo). `tests/e2e/online/ranked-1008.spec.ts` cobre o fluxo real.

## Pendências

- Habilitar o provider Google no dashboard do Supabase com o Client ID/Secret do Google Cloud
  (passos acima); até lá o app mostra o estado desabilitado/erro claro e o smoke real contra
  produção/cloud não roda. O smoke local/E2E usa o mock do GoTrue.
