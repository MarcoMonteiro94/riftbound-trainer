# Contas, sessão e premium (#1003, F8)

Login real com **Supabase Auth** (e-mail + senha) usando `@supabase/supabase-js` e
`@supabase/ssr`. O modo **Local play, no account** (guest) continua igual: sem cookie, o app lê os
starters e os decks globais (`owner_id is null`), e os E2E/túnel não mudam.

## Variáveis de ambiente

| Nome                                                                      | Onde                   | Uso                                                                                         |
| ------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                                | servidor (runtime)     | URL do projeto (`https://<ref>.supabase.co` ou local).                                      |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` ou `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | servidor (runtime)     | Chave **pública** (publishable/anon). É a única usada pelo app.                             |
| `SUPABASE_ANON_KEY` / `SUPABASE_PUBLISHABLE_KEY`                          | servidor (alternativa) | Aceitas como fallback, também públicas.                                                     |
| `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY`                       | nunca no app           | Só para SQL/MCP administrativo. Nunca importadas pelo bundle nem usadas em `src/lib/auth/`. |

`src/lib/auth/config.ts` lê o env em runtime (para o build não congelar valores e o E2E apontar
para o mock local sem rede) e ignora qualquer chave de service role. Sem URL/chave pública o app
trata todo mundo como guest e a tela `/login` informa que as contas estão indisponíveis.

## Fluxos

- **Login/cadastro** em `/login` (`src/app/login/`): sign in, create account, alternar modos,
  “Continue as guest”. As server actions em `src/app/login/actions.ts` validam a entrada
  (`login-validation.ts`), chamam `signInWithPassword`/`signUp` e mapeiam erros para mensagens
  claras (`src/lib/auth/errors.ts`: credenciais erradas, e-mail não confirmado, conta existente,
  senha fraca, rate limit, contas indisponíveis).
- **Sessão no servidor** (`src/lib/auth/server.ts`): cliente `@supabase/ssr` com cookies
  `httpOnly`, `SameSite=Lax` (`Secure` em produção fora do E2E). Cada request valida de verdade com
  `auth.getUser()` contra o Auth — nunca confia no cookie sem verificar. `src/proxy.ts` renova o
  token e reescreve os cookies quando a request já traz cookie de sessão (sem tocar em guests).
- **Redirecionamento seguro**: `next` (query de `/login`) passa por `safeNextPath`
  (`src/lib/auth/redirect.ts`), que só aceita caminho interno (`/…`, sem `//`, esquema, `\` ou
  controle) e cai em `/` no resto. A action revalida o destino.
- **Confirmação de e-mail**: o `signUp` respeita a configuração do projeto Supabase. Quando não vem
  sessão (confirmação obrigatória), a tela mostra “Check your email to confirm your account, then
  sign in” e mantém o CTA de guest; com sessão (auto-confirm), entra direto. O projeto atual está
  sem mudanças de configuração global; se o Nasus quiser auto-confirm para amigos, isso é uma
  decisão de painel/MCP, não do código.
- **Logout**: `signOutAction` encerra no Auth, limpa cookies `sb-…-auth-token` (mesmo se a rede
  falhar) e revalida o layout. Fica na sidebar do shell (desktop) e em `/login` quando já logado
  (tela de conta, também o “You” do celular), com o badge **Premium** quando o profile tem o flag.
- **Google / recuperação de senha**: continuam como avisos honestos de indisponível (“use email
  and password or continue as guest”); fora do escopo desta issue.

## Schema e RLS (`supabase/migrations/0005_accounts_auth.sql` e `0006_cosmetics_1019.sql`)

- **`profiles`**: `id uuid pk` (FK `auth.users(id) on delete cascade`), `display_name text`,
  `premium boolean not null default false`, `playmat_id`/`cardback_id` (enums do pack de
  cosméticos #1019, default Archive Gold), `created_at`, `updated_at`. Veja
  [`cosmetics.md`](./cosmetics.md).
- **Trigger de signup**: `auth.users after insert` cria o profile em `public.profiles`, usando
  `raw_user_meta_data.display_name`/`name` ou o prefixo do e-mail; `on conflict do nothing`.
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
- Protocolo v1 backwards-compatible: `hello` e `queue` aceitam `authToken?: string` opcional
  (limite `MAX_AUTH_TOKEN_LENGTH`). Cliente guest/E2E/túnel sem token continua igual.
- O handshake verifica o token **antes** de criar/entrar na sala/fila: inválido → erro
  `unauthorized` (“Invalid account token”); servidor sem contas configurado + token → erro claro
  “Account sign-in is not configured on this server”; sem token → guest. O `accountId` verificado
  é associado à conexão e ao assento (runtime e persistido em `RoomRecord.seats` para ranked; o
  cliente nunca envia `accountId`). Filas ranked exigem conta (`account_required`), Elo/temporada
  em `docs/ranked.md`.
- Decks salvos escolhidos no online são escopados pelo dono verificado (`resolveDeck` →
  `getSavedDeck(id, ownerId)` → `getDeck(db, id, ownerId)`): a conta só enxerga os próprios decks;
  guest continua nos decks globais (`owner_id is null`).

## Testes

- Unit: `tests/unit/auth/` (redirect seguro, erros, config sem service role, verifier de token,
  profile/premium, actions) e `tests/unit/app/login.test.tsx` (formulário, loading, erros, modos,
  acessibilidade).
- Banco: `tests/db/accounts.test.ts` (`pnpm test:db`): trigger/cascade de profiles, RLS de
  profiles/decks/deck_cards por dono/guest/anon, proteção de `premium` (owner × service role) e
  ownership do repositório.
- E2E: `tests/e2e/login.spec.ts` (desktop e mobile) com um mock local do GoTrue
  (`tests/e2e/support/mock-supabase.ts`, sem rede/segredos) e login real pelo Next: sign in, sign
  up com/sem sessão, e-mail não confirmado, credenciais erradas, conta duplicada, `next` externo
  bloqueado, guest, badge Premium (quando há `DATABASE_URL`) e logout.
- Online: `tests/unit/online/ranked-auth.test.ts`, `queue-modes.test.ts` e `decks.test.ts`
  (handshake create/join/fila, verifier Supabase/HMAC, token inválido/sem config, guest intacto e
  protocolo; o dono do deck salvo). `tests/e2e/online/ranked-1008.spec.ts` cobre o fluxo real.
