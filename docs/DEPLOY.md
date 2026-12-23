# Deploy de produção — Riftbound Trainer

Arquitetura principal (issue #1001): **Vercel** (app Next no projeto existente
`prj_NGZBwP0assGcVRzduAWSDu2OKjMW`) + **Fly.io** (só o servidor online WS de
`src/server/online/main.ts`) + **Supabase Postgres** (região `sa-east-1`).

> **Escopo:** este repositório entrega artefatos, configuração, validação,
> testes e o runbook. **Não** provisiona recursos pagos nem grava segredos. O
> projeto Supabase já foi provisionado em `sa-east-1` com as credenciais fora do
> git em `~/.config/riftbound/supabase.env`; o login no Fly.io e as
> envs/segredos de produção dependem do item 660 (Marco/Nasus). O alvo VPS +
> Docker Compose do #995 continua documentado no fim como alternativa/fallback.

## Arquitetura e arquivos

| Peça                | Onde                                                                   | Papel                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App web             | Vercel (`prj_NGZBwP0assGcVRzduAWSDu2OKjMW`)                            | Next em runtime serverless; domínio custom `https://riftbound.prizecard.app`; build padrão (sem standalone).                                             |
| Servidor online WS  | Fly.io (`fly.toml` + `Dockerfile.online`)                              | 1 máquina `shared-cpu-1x` 512 MB em `iad`, `internal_port = 3011`, `force_https`, para quando ociosa.                                                    |
| Postgres            | Supabase `sa-east-1`                                                   | Runtime pelo transaction pooler (6543, `?sslmode=require`); migrations pela session pooler 5432 (6543 não).                                              |
| Cliente Postgres    | `src/lib/db/connection.ts`, `pool.ts`, `index.ts`, `drizzle.config.ts` | `pg` Pool + `drizzle-orm/node-postgres` + `attachDatabasePool` (#1135): pooler 6543, pool 10, timeouts 10/20/10s; migrations usam `DIRECT_DATABASE_URL`. |
| Proxy/allowlist     | `src/server/online/config.ts`, `security.ts`, `server.ts`              | Origin allowlist e IP real por `X-Forwarded-For` (Caddy) ou `Fly-Client-IP` (Fly, `ONLINE_CLIENT_IP_HEADER`).                                            |
| Validação local     | `scripts/deploy/validate-target.ts` (`pnpm deploy:validate`)           | Confere `fly.toml`, `.env.example`, este runbook e o standalone opt-in do `next.config.ts`; roda nos testes.                                             |
| Fallback VPS (#995) | `Dockerfile`, `Dockerfile.online`, `docker-compose.yml`, `Caddyfile`   | Mesmo servidor online atrás do Caddy com TLS; backup/restore em `scripts/deploy/`.                                                                       |

`vercel.json` limita a Vercel à branch `main`: `git.deploymentEnabled` desliga
todas as outras branches (`"**": false`, sem preview por PR/branch) e o
`ignoreCommand` pula o build se algum deploy de outra ref escapar. A produção
continua deployando a cada merge na `main`.

`next.config.ts` só usa `output: "standalone"` quando `NEXT_STANDALONE=1`
(imagem Docker); o build da Vercel fica no output serverless padrão. Não há
CSP/headers restringindo `connect-src` hoje; se um dia forem adicionados,
inclua `wss://ws.riftbound.prizecard.app` em `connect-src`.

## Variáveis por ambiente

**Vercel (Production; repita em Preview se quiser testar online no preview):**

| Variável                    | Valor                                                                                                              | Nota                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `NEXT_PUBLIC_ONLINE_WS_URL` | `wss://ws.riftbound.prizecard.app/ws`                                                                              | **Build-time** (entra no bundle do cliente); mudar exige redeploy.            |
| `SITE_URL`                  | `https://riftbound.prizecard.app`                                                                                  | Metadata/og:image e origem pública.                                           |
| `DATABASE_URL`              | `postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require` | Transaction pooler do Supabase; runtime serverless (`= DATABASE_URL_POOLER`). |
| `DIRECT_DATABASE_URL`       | `postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require` | Só migrations/scripts (`pnpm db:migrate`, `= DATABASE_URL_SESSION`).          |

**Fly.io (segredos via `fly secrets set`, nunca em `fly.toml`):**

| Variável                                                                                                                                          | Origem                      | Nota                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                                                                                                    | secret (`fly secrets set`)  | Supabase transaction pooler (`aws-1-sa-east-1.pooler.supabase.com:6543`, `?sslmode=require`, `= DATABASE_URL_POOLER`); o servidor usa `pg` Pool. |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`                                                                                      | secrets (`fly secrets set`) | Validação do access token das conexões WS online contra o GoTrue (#1042); só chaves públicas, nunca service role.                                |
| `ONLINE_STORE=postgres`                                                                                                                           | `[env]` do `fly.toml`       | Persistência das salas/partidas.                                                                                                                 |
| `ALLOWED_ORIGINS=https://riftbound.prizecard.app`                                                                                                 | `[env]`                     | Allowlist de Origin do upgrade `/ws` (igual a `SITE_URL`, sem barra final).                                                                      |
| `ONLINE_TRUST_PROXY=1`                                                                                                                            | `[env]`                     | Confia no proxy da Fly.                                                                                                                          |
| `ONLINE_CLIENT_IP_HEADER=fly-client-ip`                                                                                                           | `[env]`                     | Usa `Fly-Client-IP` (não forjável), ignorando o `X-Forwarded-For` enviado pelo cliente.                                                          |
| `ONLINE_HOST=0.0.0.0` / `ONLINE_PORT=3011`                                                                                                        | `[env]`                     | O `internal_port` do `fly.toml` também é 3011.                                                                                                   |
| Limites/timeouts (`MAX_CONNECTIONS`, `MAX_CONNECTIONS_PER_IP`, `MAX_ROOMS_PER_IP`, `ONLINE_RATE_LIMIT_*`, `ONLINE_ACTION_RATE_LIMIT_*`, timeouts) | `[env]`                     | Defaults do #995/#998; todos presentes no `fly.toml`.                                                                                            |

**Supabase Postgres (`sa-east-1`):** guarde a senha do banco fora do git.
O arquivo local `~/.config/riftbound/supabase.env` (`chmod 600`, fora do git)
guarda `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`,
`DATABASE_URL_POOLER` (transaction, 6543), `DATABASE_URL_SESSION` (session, 5432) e `DATABASE_URL_DIRECT` (direct, IPv6-only). Use `DATABASE_URL_POOLER`
como `DATABASE_URL` de runtime (`aws-1-sa-east-1.pooler.supabase.com:6543`,
`?sslmode=require`) na Vercel e na Fly, e `DATABASE_URL_SESSION` como
`DIRECT_DATABASE_URL` das migrations/scripts (`aws-1-sa-east-1.pooler.supabase.com:5432`).
O host direct `db.<project-ref>.supabase.co` é IPv6-only e pode não resolver em
runners IPv4; prefira a session pooler na 5432 (o transaction pooler 6543 não
serve para `drizzle-kit migrate`). O helper `src/lib/db/connection.ts` usa `pg`
Pool + `drizzle-orm/node-postgres` + `attachDatabasePool` (#1135): normaliza o
pooler Supabase para a porta 6543, mantém pool 10, timeouts de connect 10s,
query 20s e idle 10s, `maxLifetimeSeconds` 30min e `keepAlive`; em hosts remotos
o TLS usa `rejectUnauthorized:false` (CA própria do Supabase fora do bundle do
Node) e dev local/túnel seguem sem TLS, como antes.

`pnpm db:migrate` (#1238) roda `scripts/deploy/migrate.ts` com `pg` Pool +
`drizzle-orm/node-postgres/migrator` e `pgMigrationPoolOptions`: aceita a URL
documentada com `?sslmode=require` sem ajuste manual (o `sslmode` é removido no
host remoto e o TLS usa a mesma política do app, `rejectUnauthorized:false`),
mantendo o Postgres local/CI sem TLS. Diferente do `drizzle-kit migrate`, um
erro de conexão aparece no log (`db:migrate: migration failed: ...`) com a URL
e a senha redigidas e sai com código 1. `pnpm deploy:check` usa a mesma política
de TLS e o mesmo redaction; `drizzle.config.ts` (`db:push`/`db:studio`) também
passa as credenciais parseadas para não cair no `verify-full` do `sslmode=require`.

## 1. Supabase Postgres (criar/conectar e migrations)

1. No dashboard do Supabase (org Pro existente), crie o projeto na região
   **South America (São Paulo) — `sa-east-1`** com senha longa e aleatória
   (item 660; não commite a senha).
2. Em **Project Settings → Database → Connection string**, copie:
   - **Transaction pooler** (porta 6543, `aws-1-sa-east-1.pooler.supabase.com`):
     será o `DATABASE_URL` de runtime na Vercel e o secret da Fly
     (`= DATABASE_URL_POOLER` no arquivo local);
   - **Session pooler** (porta 5432, `aws-1-sa-east-1.pooler.supabase.com`):
     será o `DIRECT_DATABASE_URL` das migrations (`= DATABASE_URL_SESSION` no
     arquivo local), pois o host direct `db.<project-ref>.supabase.co` é
     IPv6-only.

   Acrescente `?sslmode=require` se a URL copiada não trouxer. Exemplos:

   ```dotenv
   DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require
   DIRECT_DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require
   ```

3. Aplique as migrations de `supabase/migrations/` no banco usando a session
   pooler (porta 5432, `?sslmode=require`):

   ```sh
   DIRECT_DATABASE_URL='postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require' pnpm db:migrate
   ```

   A URL documentada com `?sslmode=require` funciona como está: não é preciso
   acrescentar `&uselibpqcompat=true` (o `db:migrate` aplica o TLS do app e a
   session pooler na 5432 é preservada). Se a conexão falhar, o log mostra o
   erro redigido e `pnpm db:migrate` sai com código 1.

   Depois confira em **Table Editor** (ou `psql "$DIRECT_DATABASE_URL"`) que
   existem `decks`, `deck_cards`, `online_rooms` e `online_matches`. As
   migrations deste repo já foram aplicadas nesse projeto via session pooler, e
   o helper validou `select 1` na transaction pooler (`6543`) e na session
   pooler (`5432`) com as quatro tabelas
   visíveis.

   A migration `0006_cosmetics_1019` (cosméticos: colunas de `profiles`, `deck_card_arts` e
   colunas de `online_matches`) entra no mesmo `pnpm db:migrate`; veja `docs/cosmetics.md`.

4. O CI já prova que as migrations aplicam do zero num Postgres 17 limpo em
   `pnpm test:db` (cada execução cria um banco novo, roda as migrations e o
   descarta). Para repetir localmente com Docker/Postgres local:

   ```sh
   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres pnpm test:db
   ```

5. Verificação do pooler: no app implantado (passo 2), crie um deck em
   `/decks/new` e salve; ele deve aparecer em `/decks`. Em logs não deve haver
   erro de conexão/pooler (o helper usa `pg` Pool + `attachDatabasePool`). No Fly, o
   `GET /readyz` faz `select 1` no Postgres (503 se o banco estiver fora).

## 2. Vercel (app Next + domínio custom)

1. Confirme o projeto existente `prj_NGZBwP0assGcVRzduAWSDu2OKjMW` conectado ao
   repositório `MarcoMonteiro94/riftbound-trainer` com produção na `main`.
2. Em **Settings → Environment Variables**, cadastre (Production):
   - `DATABASE_URL` = URL do transaction pooler do Supabase (passo 1);
   - `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` (chave pública) para login/SSR/guards (#1042);
   - `NEXT_PUBLIC_ONLINE_WS_URL=wss://ws.riftbound.prizecard.app/ws`;
   - `SITE_URL=https://riftbound.prizecard.app`.

   Não grave `DIRECT_DATABASE_URL` como runtime; ele fica só para migrations.
   Como `NEXT_PUBLIC_ONLINE_WS_URL` é build-time, salvar essa env exige um novo
   deploy (a Vercel só a injeta no próximo build).

3. Faça o deploy da `main` (push na `main` ou Redeploy no dashboard). O build
   deve passar sem `NEXT_STANDALONE`; o `next.config.ts` só ativa standalone
   quando essa variável é `1` (imagem Docker). Confira também `/api/cards` em
   produção.
4. Adicione o domínio custom `riftbound.prizecard.app` em **Settings →
   Domains** e crie o DNS pedido (CNAME para `cname.vercel-dns.com` ou
   nameservers da Vercel). A proteção SSO de deployment da Vercel tem default
   `all_except_custom_domains`: o domínio custom fica acessível publicamente.
   Aguarde o certificado e valide:

   ```sh
   curl -fsS -o /dev/null -w '%{http_code}\n' https://riftbound.prizecard.app/
   curl -fsS -o /dev/null -w '%{http_code}\n' https://riftbound.prizecard.app/api/cards
   ```

5. O CI existente cobre format, lint, typecheck, test, build, `test:db` e E2E;
   não há mudança de `output`/headers que quebre o build serverless da Vercel.

## 3. Fly.io (apenas o servidor online WS)

Pré-requisito: `flyctl` instalado e login do Marco (item 660). O `app` em
`fly.toml` é `riftbound-ws` (app real já em uso) e a região é `iad` (deploy real
em `iad`; `gru` está deprecated no Fly e recusa novas máquinas). Se precisar
recriar, ajuste `app` e use o mesmo nome nos comandos abaixo. Não há volume: o
estado vive no Supabase.

1. Crie o app (sem deploy ainda) ou use `fly launch --no-deploy --copy-config`
   a partir do repo; não crie volume nem banco na Fly:

   ```sh
   fly apps create riftbound-ws --org <org>
   ```

2. Grave o segredo do Postgres (nunca no git/`fly.toml`):

   ```sh
   fly secrets set --app riftbound-ws \
     NEXT_PUBLIC_SUPABASE_URL="https://<project-ref>.supabase.co" \
     NEXT_PUBLIC_SUPABASE_ANON_KEY="<chave-publica>" \
     DATABASE_URL='postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require'
   ```

   Use `DATABASE_URL_POOLER` do arquivo local (transaction pooler 6543); o
   servidor já usa `pg` Pool. Não use a session/direct na Fly como
   `DATABASE_URL` de runtime.

   O resto (`ONLINE_STORE=postgres`, `ALLOWED_ORIGINS`, `ONLINE_TRUST_PROXY=1`,
   `ONLINE_CLIENT_IP_HEADER=fly-client-ip`, `ONLINE_HOST=0.0.0.0`,
   `ONLINE_PORT=3011`, limites e timeouts do #998) já está em `[env]` no
   `fly.toml`.

3. Valide o arquivo localmente e faça o deploy a partir da raiz do repo, com
   uma única máquina:

   ```sh
   pnpm deploy:validate
   fly deploy --config fly.toml --ha=false --app riftbound-ws
   fly scale count 1 --app riftbound-ws
   fly status --app riftbound-ws
   fly checks list --app riftbound-ws
   ```

   O `Dockerfile.online` empacota `src/server/online/main.ts` com esbuild num
   bundle non-root; o healthcheck usa `ONLINE_PORT`. O `fly.toml` fixa
   `shared-cpu-1x`/512 MB em `iad` (deploy real em `iad`; `gru` está deprecated e recusa novas máquinas), `internal_port = 3011`, `force_https = true`,
   `auto_stop_machines = "stop"`, `auto_start_machines = true` e
   `min_machines_running = 0`: a máquina para quando não há conexões (custo) e o
   proxy da Fly a religa na próxima requisição (cold start de alguns segundos no
   primeiro WS). Conexões WS abertas mantêm a máquina ligada; as salas vivem no
   Postgres e são reidratadas depois de um stop. O check HTTP da Fly bate em `/health`; `/readyz`
   é o readiness com `select 1` no banco. Com `ONLINE_PERSONAS=1` e
   `ONLINE_PERSONA_TABLES>0` (#1317), as mesas persona × persona rodam sem
   conexão de cliente: no default acima a máquina para quando o último cliente
   sai (as mesas pausam e retomam do Postgres no próximo wake/restart). Para
   mantê-las rodando sem interrupção é preciso `auto_stop_machines = "off"` (ou
   `min_machines_running = 1`), com o custo de 1 máquina `shared-cpu-1x` 512 MB
   sempre ligada; detalhes e o agendador em `docs/personas.md`.
   A partir da #1318 as personas jogam com o planejador de turno (mais CPU que a
   heurística; medição em `docs/personas-learning-1318.md`) e, com a migration
   0017, guardam versões e trocam de deck. Sem a 0017 o servidor joga com o
   catálogo. Migration e servidor novo só com o OK do Marco.

4. Valide o servidor pelo hostname da Fly:

   ```sh
   curl -fsS https://riftbound-ws.fly.dev/health
   curl -fsS https://riftbound-ws.fly.dev/readyz
   ```

5. Adicione o certificado do domínio WS e o DNS (`ws` apontando para o app):

   ```sh
   fly certs add ws.riftbound.prizecard.app --app riftbound-ws
   fly certs show ws.riftbound.prizecard.app --app riftbound-ws
   ```

   No provedor de DNS de `prizecard.app`, crie `CNAME ws -> riftbound-ws.fly.dev`
   (ou o alvo que o `fly certs show` indicar). Espere a emissão do TLS e
   valide:

   ```sh
   dig +short ws.riftbound.prizecard.app
   curl -fsS https://ws.riftbound.prizecard.app/health
   curl -fsS https://ws.riftbound.prizecard.app/readyz
   ```

   O WebSocket é `wss://ws.riftbound.prizecard.app/ws`. A Fly sobrescreve
   `Fly-Client-IP` e o servidor lê esse header (`ONLINE_CLIENT_IP_HEADER=fly-client-ip`)
   quando `ONLINE_TRUST_PROXY=1`, então limites/rate limits usam o IP real do
   cliente e um `X-Forwarded-For` forjado não fura o limite. Não ponha
   Cloudflare/proxy na frente sem revisar essa configuração; o allowlist de
   Origin exige `Origin: https://riftbound.prizecard.app` no upgrade.

## 4. Verificação ponta a ponta

1. `curl -fsS https://riftbound.prizecard.app/` e `/online` respondem 200;
   `curl -fsS https://ws.riftbound.prizecard.app/health` e `/readyz` retornam
   `{"ok":true,...}`.
2. Smoke real online contra os domínios públicos (sem servidor fixture):

   ```sh
   pnpm online:flow --flows quick --runs 1 \
     --base-url https://riftbound.prizecard.app \
     --ws-url wss://ws.riftbound.prizecard.app/ws
   ```

   O harness abre dois contextos de browser, joga Quick match pela UI real
   e falha em erro de console/WS, travamento ou dead-end. Guarde o
   `out/online-flow/<timestamp>/report.json`.

3. Crie/salve um deck em `https://riftbound.prizecard.app/decks/new` e confira
   em `/decks` (server action + Supabase pooler).
4. Rode `pnpm deploy:validate` e `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`
   antes de cada mudança de deploy.

## 5. Observabilidade, logs e troubleshooting

- **Fly:** `fly logs --app riftbound-ws` (linhas JSON estruturadas; campos
  sensíveis são redigidos e stacks não aparecem), `fly status`, `fly checks list`,
  `fly metrics`/dashboard. Eventos úteis: `online_server_started` (host, port,
  store, `clientIpHeader`), `origin_rejected`, `connection_limit_rejected`,
  `action_rate_limited`, `room_limit_rejected`, `readiness_failed`,
  `shutdown_started`/`shutdown_complete`.
- **Vercel:** logs do deployment/runtime em **Deployments → Functions**;
  erros de banco aparecem nas server actions/rotas de decks. Para mudar
  `NEXT_PUBLIC_ONLINE_WS_URL` ou qualquer env de build, faça Redeploy.
- **Supabase:** **Reports/Logs** de Postgres e uso de conexões; acompanhe
  conexões do pooler (limite do plano) e backups (seção 7).

Troubleshooting:

- **Upgrade `/ws` com 403 `origin_rejected`:** o browser mandou Origin fora de
  `ALLOWED_ORIGINS` (ou sem Origin). Confirme
  `ALLOWED_ORIGINS=https://riftbound.prizecard.app` (sem barra final) e que o
  app foi buildado com `NEXT_PUBLIC_ONLINE_WS_URL=wss://ws.riftbound.prizecard.app/ws`.
- **403 em `curl` sem Origin:** esperado no upgrade WS; `/health` e `/readyz`
  são HTTP simples e não exigem Origin.
- **Upgrade com 503 ou erro `rate_limited`:** limites globais/por IP/por
  quarto ou rate limits do #998; veja os logs e ajuste `[env]` no `fly.toml`
  se necessário. Se o IP estiver errado, confira `ONLINE_CLIENT_IP_HEADER=fly-client-ip`
  e `ONLINE_TRUST_PROXY=1`.
- **`/readyz` 503 com `/health` 200:** banco fora, projeto Supabase pausado ou
  `DATABASE_URL`/senha/SSL errados; teste a URL via `psql` e confira o secret
  na Fly (`fly secrets list`).
- **Erro de prepared statement / muitas conexões:** verifique se o runtime usa
  a transaction pooler em `aws-1-sa-east-1.pooler.supabase.com:6543` com
  `?sslmode=require` (o app usa `pg` Pool max 10 e `attachDatabasePool` na Vercel, #1135).
  Migrations devem usar `DIRECT_DATABASE_URL`/`DATABASE_URL_SESSION` na **5432**
  (session pooler), não o pooler de transação; o host direct
  `db.<project-ref>.supabase.co` é IPv6-only.
- **WebSocket não conecta / fecha 1006:** certificate ainda propagando (`fly certs show`),
  CNAME `ws` ausente/errado, `force_https` ok mas URL do cliente ainda é a antiga
  (rebuild/redeploy do app) ou socket aberto sem `hello`/`queue` em 10 s
  (`ONLINE_HANDSHAKE_TIMEOUT_MS`).
- **App não sobe na Vercel:** veja o log do build; não defina
  `NEXT_STANDALONE=1` na Vercel. `SITE_URL`/`DATABASE_URL` ausentes derrubam
  metadata/persistência, mas o app continua com starters/rascunhos locais.
- **Dados de salas/replays:** expiram por TTL (`ONLINE_ROOM_TTL_MS`, default do
  store) e ficam no Postgres do Supabase; um restart da máquina Fly não perde
  salas/partidas persistidas.

## 6. Rollback

- **Vercel:** **Deployments → Promote/Instant Rollback** para o deployment
  anterior, ou `git revert` do commit na `main` e push. Mudanças de env exigem
  novo deploy; confira `/` e `/api/cards` depois.
- **Fly:** `fly releases --app riftbound-ws` mostra o histórico;
  `fly releases rollback <versão> --app riftbound-ws` (ou `git revert` +
  `fly deploy --ha=false`) volta a imagem anterior. As salas em andamento podem
  reconectar quando o servidor subir (grace de reconexão).
- **Banco:** migrations do Drizzle são para frente; se um deploy novo aplicar
  migration incompatível com o código antigo, volte o código e restaure o
  backup/PITR do Supabase (seção 7) numa janela de manutenção.

## 7. Backup e restore do Postgres (Supabase)

- O plano Pro do Supabase oferece backups automáticos diários e PITR no
  dashboard (**Database → Backups**); confirme que estão ligados e defina a
  retenção antes do corte. Para cópia extra/offsite, use a URL direta:

  ```sh
  pg_dump "$DIRECT_DATABASE_URL" --format=custom --no-owner --no-privileges \
    --file="riftbound-$(date -u +%Y%m%dT%H%M%SZ).dump"
  ```

  Agende o dump (cron/CI) e guarde fora do provedor. Teste o restore
  periodicamente num projeto/banco de teste:

  ```sh
  pg_restore --clean --if-exists --no-owner --no-privileges \
    --single-transaction --exit-on-error -d "$DIRECT_DATABASE_URL" backup.dump
  ```

- Depois de um restore, rode `pnpm db:migrate` com `DIRECT_DATABASE_URL` para
  confirmar o alinhamento das migrations e valide `GET /readyz` da Fly.
- No fallback VPS, os scripts `scripts/deploy/backup.sh` e
  `scripts/deploy/restore.sh` fazem o mesmo para o Postgres do compose.

## 8. Pendente de credenciais/execução real (item 660)

- Projeto Supabase `sa-east-1` já provisionado/migrado; confirmar as envs
  `DATABASE_URL`/`DIRECT_DATABASE_URL` nos secrets e manter a senha fora do git.
- Cadastrar as envs na Vercel (`prj_NGZBwP0assGcVRzduAWSDu2OKjMW`), adicionar o
  domínio `riftbound.prizecard.app` e redeployar.
- `fly auth login`, criar o app `riftbound-ws`, gravar o secret
  `DATABASE_URL`, fazer o deploy, emitir o certificado de
  `ws.riftbound.prizecard.app` e criar o CNAME `ws`.
- Rodar o smoke `pnpm online:flow` contra produção e guardar o relatório; os
  itens acima só podem ser executados com as credenciais/conta (item 660).

## 9. Release: banco e servidor WS acompanhando a main (#1229)

A Vercel publica o app a cada merge na `main`; o banco (Supabase) e o servidor
WS (Fly, `riftbound-ws`) precisam de um passo explícito. O endpoint
`GET /version` do servidor online responde `{"version":"<sha>"}` com o commit
passado no build (`ARG GIT_SHA` -> `ONLINE_BUILD_SHA` -> `pnpm online:build`;
sem SHA responde `{"version":"unknown"}`), sem expor segredo.

### Checagem local/CI (`pnpm deploy:check`)

Somente leitura, não altera banco nem faz deploy. Compara as migrations de
`supabase/migrations/meta/_journal.json` com `drizzle.__drizzle_migrations`
(usando `DIRECT_DATABASE_URL`/session pooler 5432; faz só `SELECT`) e compara o
SHA de `GET /version` do WS com o SHA da `main` (`DEPLOY_MAIN_SHA`, ou
`origin/main`/`main`/`HEAD`).

```sh
DIRECT_DATABASE_URL='postgresql://postgres.<project-ref>:<password>@aws-1-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require' \
  pnpm deploy:check
```

- `DEPLOY_WS_URL` sobrescreve a URL do servidor (default
  `https://ws.riftbound.prizecard.app`).
- Lista as migrations faltantes (tags) e, para o WS, só considera atraso quando
  mudou código que entra no bundle do servidor (`src/server/online/`,
  `src/lib/sim/{online,engine,scripts,cards}/`, os módulos de banco/auth usados
  pelo servidor, `Dockerfile.online` e dependências). Mudança só de UI/docs não
  exige redeploy do WS.
- `unknown` (ou um servidor antigo sem `/version`, HTTP 404) é tratado como
  atraso/não confirmado.
- Saída: `0` tudo em dia; `1` há atraso; `2` erro de conexão/ambiente. Nunca
  imprime a URL com senha nem tokens. A conexão usa a mesma política de TLS do
  app/session pooler 5432 (URL com `?sslmode=require` sem ajuste manual).

### Workflow de release (manual por enquanto)

`.github/workflows/release.yml` tem apenas `workflow_dispatch` (o `ci.yml` não
foi alterado). Rode em **Actions -> Release -> Run workflow** na `main`. Na
ordem, parando no primeiro erro: valida os secrets e falha com a lista clara de
qual falta sem imprimir valores; roda `pnpm deploy:check` (se houver atraso,
segue para corrigir; erro de conexão para); aplica as migrations pela session
pooler (`pnpm db:migrate` com `DIRECT_DATABASE_URL`); e faz o deploy do Fly
passando o SHA (`flyctl deploy --config fly.toml --ha=false --app riftbound-ws
--build-arg GIT_SHA=<sha>`).

Secrets necessários em **Settings -> Secrets and variables -> Actions**:

| Secret                | Valor                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DIRECT_DATABASE_URL` | URL da session pooler do Supabase (`aws-1-sa-east-1.pooler.supabase.com:5432`, `?sslmode=require`), como em `~/.config/riftbound/supabase.env` (`DATABASE_URL_SESSION`). |
| `FLY_API_TOKEN`       | Token do Fly.io do app `riftbound-ws` (`fly tokens create deploy --app riftbound-ws`).                                                                                   |

Depois do primeiro deploy, confira `curl -fsS https://ws.riftbound.prizecard.app/version`
(sem segredo no corpo) e `pnpm deploy:check` de novo: deve sair `0` com
`deploy:check: OK`.

Para passar a automático depois do CI verde na `main`, troque o gatilho por
`workflow_run` (`workflows: [CI]`, `types: [completed]`, condição
`github.event.workflow_run.conclusion == 'success'` e
`github.event.workflow_run.head_branch == 'main'`) usando
`github.event.workflow_run.head_sha` como `DEPLOY_MAIN_SHA`/`GIT_SHA`, ou
proteja a branch `main` exigindo o CI verde antes do merge. Mantenha a
concorrência serial (`release-production`) para dois releases não aplicarem
migrations/deploy ao mesmo tempo.

---

## Alvo alternativo/fallback: VPS Linux + Docker Compose (#995)

Runbook original do VPS (Ubuntu 24.04 + Docker) com Postgres 17 persistente,
app Next (output standalone), servidor online atrás do Caddy com TLS
automático, hardening do WebSocket público, backup/restore e operação. Mantido
como alternativa caso a arquitetura Vercel+Fly+Supabase não seja usada.

**Arquivos do fallback:** `Dockerfile` (app standalone + alvo `migrator`),
`Dockerfile.online` (servidor online esbuild/non-root), `docker-compose.yml`
(`postgres`, `migrate`, `online`, `app`, `caddy`), `Caddyfile`, `.dockerignore`,
`scripts/deploy/backup.sh`, `scripts/deploy/restore.sh`. O hardening e o
`.env.example` continuam compartilhados com o alvo principal.

### VPS: configuração por ambiente

Copie `.env.example` para `.env` no servidor (`chmod 600 .env`) e preencha a
seção de produção. **Nada de segredo vai para o git**; `.env` é ignorado.

Obrigatórias no `docker compose` (o compose falha cedo se faltarem):

| Variável                        | Exemplo                        | Nota                                                                                                |
| ------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------- |
| `DOMAIN`                        | `trainer.example.com`          | Hostname público do Caddy; TLS automático (Let's Encrypt) na primeira subida.                       |
| `SITE_URL`                      | `https://trainer.example.com`  | Origem pública usada em metadata do app.                                                            |
| `NEXT_PUBLIC_ONLINE_WS_URL`     | `wss://trainer.example.com/ws` | **Build-time** do Next (entra no build arg da imagem `app`); mudar exige rebuild da imagem.         |
| `ALLOWED_ORIGINS`               | `https://trainer.example.com`  | Allowlist de Origin do upgrade `/ws` (lista separada por vírgula). Em produção, igual a `SITE_URL`. |
| `POSTGRES_PASSWORD`             | senha longa aleatória          | Credencial do serviço Postgres; também monta `DATABASE_URL` interna.                                |
| `POSTGRES_USER` / `POSTGRES_DB` | `riftbound` / `riftbound`      | Opcionais (defaults `riftbound`).                                                                   |

Hardening do servidor online (também em `.env.example`; defaults seguros em
`src/server/online/config.ts`):

| Variável                                                                            | Default                    | Efeito                                                                                 |
| ----------------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| `ONLINE_STORE`                                                                      | compose fixa `postgres`    | `memory` força fallback local; dev sem `DATABASE_URL` cai em memória.                  |
| `MAX_CONNECTIONS`                                                                   | `500`                      | Limite global de sockets WebSocket (excedente recebe HTTP 503 no upgrade).             |
| `MAX_CONNECTIONS_PER_IP`                                                            | `200` (compose usa `50`)   | Limite de sockets por IP (503).                                                        |
| `MAX_ROOMS_PER_IP`                                                                  | `20`                       | Quartos ativos criados/participados por IP (erro `rate_limited`).                      |
| `ONLINE_RATE_LIMIT_MAX` / `_WINDOW_MS`                                              | `60` / `1000`              | Mensagens por conexão na janela (erro `rate_limited`).                                 |
| `ONLINE_ACTION_RATE_LIMIT_MAX` / `_WINDOW_MS`                                       | `60` / `10000`             | `create`/`join`/`queue` por IP na janela (erro `rate_limited`).                        |
| `ONLINE_HANDSHAKE_TIMEOUT_MS`                                                       | `10000`                    | Fecha socket que não manda `hello`/`queue` em 10 s (código 4008).                      |
| `ONLINE_HEARTBEAT_INTERVAL_MS`                                                      | `30000`                    | Ping/pong do WebSocket; socket sem pong em dois intervalos é encerrado.                |
| `ONLINE_HTTP_KEEP_ALIVE_TIMEOUT_MS` / `_HEADERS_TIMEOUT_MS` / `_REQUEST_TIMEOUT_MS` | `5000` / `15000` / `30000` | Timeouts HTTP do Node (health/readyz).                                                 |
| `ONLINE_TRUST_PROXY`                                                                | `0` (compose fixa `1`)     | Confia no `X-Forwarded-For` para o IP; só ative atrás do Caddy.                        |
| `ONLINE_CLIENT_IP_HEADER`                                                           | `x-forwarded-for`          | Header do IP real atrás do proxy (`x-forwarded-for` no Caddy; `fly-client-ip` na Fly). |
| `ONLINE_SHUTDOWN_TIMEOUT_MS`                                                        | `10000`                    | SIGTERM espera drenar salas/persistir; passado o prazo, sai com código 1.              |
| `ONLINE_ACTION_TIMEOUT_MS` / `ONLINE_DISCONNECT_GRACE_MS`                           | `120000` / `90000`         | Timeout de ação e carência de reconexão das salas online.                              |

Notas de segurança do fallback:

- O serviço `online` não publica porta no host (só `expose` na rede interna);
  o Postgres também não. O único ponto público é o Caddy em 80/443.
- `/health` e `/readyz` são HTTP simples (sem Origin) para probes de loopback e
  do compose; o allowlist de Origin vale para o upgrade WebSocket `/ws`. Em
  smoke local via `curl`/`node`, use `http://127.0.0.1:3001` dentro do
  container (`docker compose exec online node -e ...`) ou bata em
  `http://127.0.0.1/health` pelo Caddy. Para WebSocket, o cliente precisa
  mandar `Origin` presente em `ALLOWED_ORIGINS` (browsers mandam sempre).
- `/readyz` faz `select 1` no Postgres (store `postgres`): devolve 503 quando o
  banco está fora; `/health` continua 200 (liveness).
- Erros internos chegam ao cliente como mensagem genérica (`Something went
wrong on the server` / `The room could not be saved`), sem stack/token; logs
  são JSON no stdout com campos sensíveis redigidos.
- `X-Forwarded-For` é sobrescrito pelo Caddy com `{remote_host}`; o servidor só
  confia nele com `ONLINE_TRUST_PROXY=1` (compose).

### VPS: provisionar o Ubuntu 24.04 limpo

1. Crie o VPS Ubuntu 24.04 com acesso SSH por chave (não use senha) e anote o
   IP público.
2. Aponte o DNS do domínio: registro `A` (e `AAAA` se houver IPv6) para o IP
   do VPS. Espere a propagação (`dig +short "$DOMAIN"` no seu terminal deve
   mostrar o IP) **antes** de subir o Caddy, senão a emissão do certificado
   falha e pode consumir rate limit.
3. Atualize o sistema e instale utilitários básicos:

   ```sh
   sudo apt-get update && sudo apt-get upgrade -y
   sudo apt-get install -y ca-certificates curl git ufw unattended-upgrades
   ```

4. Instale Docker Engine + plugin Compose pelo repositório oficial da Docker
   (Ubuntu 24.04 `noble`):

   ```sh
   sudo install -m 0755 -d /etc/apt/keyrings
   curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
   sudo chmod a+r /etc/apt/keyrings/docker.gpg
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu noble stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
   sudo apt-get update
   sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   sudo systemctl enable --now docker
   sudo usermod -aG docker "$USER"   # saia e entre de novo no SSH depois
   ```

5. Firewall: libere SSH e somente 80/443 (HTTP/HTTPS + QUIC):

   ```sh
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw allow 443/udp
   sudo ufw enable
   sudo ufw status
   ```

   Opcional recomendado: `unattended-upgrades` para patches de segurança do
   host. Não exponha 3000, 3001 nem 5432.

### VPS: primeiro deploy

1. Clone o repositório em `/opt/riftbound-trainer` (ou outro diretório) e
   entre na branch/main desejada:

   ```sh
   sudo mkdir -p /opt && sudo chown "$USER":"$USER" /opt
   git clone https://github.com/MarcoMonteiro94/riftbound-trainer.git /opt/riftbound-trainer
   cd /opt/riftbound-trainer
   ```

2. Crie o `.env` de produção a partir do `.env.example`:

   ```sh
   cp .env.example .env
   chmod 600 .env
   # edite .env: DOMAIN, SITE_URL, NEXT_PUBLIC_ONLINE_WS_URL, ALLOWED_ORIGINS,
   # POSTGRES_PASSWORD (e ajuste MAX_CONNECTIONS_PER_IP/limites se quiser)
   ```

   Para um domínio `trainer.example.com`:

   ```dotenv
   DOMAIN=trainer.example.com
   SITE_URL=https://trainer.example.com
   NEXT_PUBLIC_ONLINE_WS_URL=wss://trainer.example.com/ws
   ALLOWED_ORIGINS=https://trainer.example.com
   POSTGRES_PASSWORD=<senha longa aleatória>
   ```

3. Valide a configuração do compose e faça o build das imagens:

   ```sh
   docker compose config >/dev/null
   docker compose build
   ```

4. Suba o stack. O `migrate` roda as migrations (`drizzle-kit migrate`) e sai;
   `online` só fica saudável depois de `/readyz` (Postgres respondendo); `app`
   sobe depois de `online` saudável; o Caddy emite o TLS e fica na frente.

   ```sh
   docker compose up -d
   docker compose ps
   docker compose logs -f migrate online app caddy
   ```

5. Verifique saúde e o app:

   ```sh
   curl -fsS https://trainer.example.com/health
   curl -fsS https://trainer.example.com/readyz
   curl -fsS -o /dev/null -w '%{http_code}\n' https://trainer.example.com/online
   ```

   Esperado: `/health` e `/readyz` com `{"ok":true,...}` e o `/online` com
   `200`. O certificado é automático; acompanhe `docker compose logs caddy` se
   não emitir.

6. Faça o primeiro backup antes de anunciar o ambiente:

   ```sh
   scripts/deploy/backup.sh
   ```

7. Opcional (smoke de jogo real): de uma máquina com Node 22 + Playwright
   instalado, rode `pnpm online:flow --flows quick --runs 1 --base-url https://trainer.example.com --ws-url wss://trainer.example.com/ws`
   (veja também o smoke local de compose abaixo).

### VPS: atualizar a partir de uma `main` nova

1. Faça um backup antes da atualização:

   ```sh
   cd /opt/riftbound-trainer
   scripts/deploy/backup.sh
   ```

2. Atualize o código (fast-forward para a `main` nova; se houver alterações
   locais, elas não deveriam existir em produção):

   ```sh
   git fetch origin
   git switch main
   git pull --ff-only origin main
   ```

3. Rebuild e aplique as migrations antes de trocar app/online:

   ```sh
   docker compose build
   docker compose run --rm migrate
   docker compose up -d --remove-orphans
   ```

   `docker compose up -d` recria somente o que mudou (se o `NEXT_PUBLIC_*` ou
   o código do app mudou, a imagem é rebaixada e o container recriado). Se você
   mudou `DOMAIN`, `SITE_URL` ou `NEXT_PUBLIC_ONLINE_WS_URL` no `.env`, faça
   `docker compose build --no-cache app` para garantir o novo valor embutido no
   build do Next.

4. Valide de novo (`docker compose ps`, `/health`, `/readyz`, `curl` no
   `/online`) e acompanhe os logs JSON (`docker compose logs --tail=100 online`).

### VPS: rollback

1. Aponte o código de volta para o commit/tag anterior e faça rebuild:

   ```sh
   git log --oneline -5          # escolha o commit anterior ao deploy
   git checkout <commit-anterior>
   docker compose build
   docker compose up -d
   ```

2. As migrations do Drizzle são para frente; se a versão nova aplicou uma
   migration incompatível com o código antigo, restaure o backup feito antes
   da atualização (seção de backup abaixo) depois de voltar o código. Para
   voltar em seguida à `main`, use `git switch main`.

3. Verifique `/health`, `/readyz` e `/online` e os logs do Caddy/online.

### VPS: backup, restore e rotação

- Backup manual (formato custom do `pg_dump`, seguro para `pg_restore`):

  ```sh
  scripts/deploy/backup.sh            # gera backups/riftbound-<UTC>.dump
  BACKUP_DIR=/var/backups/riftbound scripts/deploy/backup.sh
  ```

  O script executa `docker compose exec -T postgres pg_dump -U "$POSTGRES_USER"
-d "$POSTGRES_DB" --format=custom --no-owner --no-privileges`, grava num
  arquivo temporário (não deixa dump parcial se falhar), aplica `chmod 600` e
  apaga dumps locais com mais de `BACKUP_RETENTION_DAYS` (default 14). Também
  aceita `COMPOSE_FILE` para um compose alternativo.

- Restore:

  ```sh
  scripts/deploy/restore.sh backups/riftbound-20260101T031500Z.dump
  ```

  O script para `app`, `online` e `caddy` (mantém o `postgres`), roda
  `pg_restore --clean --if-exists --no-owner --no-privileges
--single-transaction --exit-on-error` e sobe `migrate`, `online`, `app` e
  `caddy` de novo. Confira `/health`, `/readyz` e `/online` depois.

- Backup diário sugerido (cron do usuário do deploy, 03:15 UTC) e cópia
  offsite:

  ```cron
  15 3 * * * cd /opt/riftbound-trainer && BACKUP_DIR=/var/backups/riftbound BACKUP_RETENTION_DAYS=14 ./scripts/deploy/backup.sh >> /var/log/riftbound-backup.log 2>&1
  ```

  Copie os dumps para fora do VPS (ex.: `rsync`/objeto S3) porque backup no
  mesmo disco não protege contra perda do host. Teste um restore
  periodicamente num ambiente de teste. Monte o log do cron e espaço em disco
  (`df -h`).

### VPS: troubleshooting

- **WebSocket não conecta / upgrade falha:** `docker compose logs caddy online`
  e `docker compose ps` (online precisa `healthy` em `/readyz`). `/ws` é proxy
  para `online:3001`; o browser precisa abrir `wss://<DOMAIN>/ws`. Confirme
  `NEXT_PUBLIC_ONLINE_WS_URL` no build do app. Upgrade 403: `Origin` fora de
  `ALLOWED_ORIGINS`; 503: limites do #995/#998 (logs `connection_limit_rejected`,
  `rate_limited` etc.).
- **Caddy / TLS:** portas 80/443 TCP/UDP abertas e DNS já apontando na primeira
  emissão; não apague os volumes `caddy_data`/`caddy_config` sem motivo; valide
  com `docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile
--adapter caddyfile`; o admin local responde em
  `http://127.0.0.1:2019/config/` dentro do container.
- **Postgres / migrations:** `docker compose ps` e logs `postgres migrate`;
  `/readyz` 503 com `/health` 200 indica banco fora/inacessível; nunca remova o
  volume `pgdata` sem backup verificado; use `scripts/deploy/restore.sh` para
  restaurar (parando app/online antes).
- **App não sobe:** `docker compose logs app`; healthcheck `GET /` na 3000
  interna; mudou `NEXT_PUBLIC_ONLINE_WS_URL`? Rebuild da imagem `app`.
- **Logs e disco:** todos os serviços usam `json-file` com rotação
  (`max-size: 10m`, `max-file: 3`); o logger do online redige campos sensíveis e
  não imprime stack.

### VPS: smoke local do compose (validação do #995)

Em uma máquina com Docker e Node 22 + Playwright (sem provisionar VPS), o stack
inteiro pode ser validado sem TLS público usando Caddy em HTTP:

```sh
DOMAIN=http://localhost \
SITE_URL=http://localhost \
NEXT_PUBLIC_ONLINE_WS_URL=ws://localhost/ws \
ALLOWED_ORIGINS=http://localhost \
POSTGRES_PASSWORD=local-smoke-password \
docker compose up -d --build

docker compose ps
curl -fsS http://localhost/health
curl -fsS http://localhost/readyz
scripts/deploy/backup.sh backups/smoke
pnpm online:flow --flows quick --runs 1 --base-url http://localhost --ws-url ws://localhost/ws
scripts/deploy/restore.sh backups/smoke/riftbound-*.dump
docker compose down -v
```

Validação básica de sintaxe sem subir containers: `docker compose config`
(com as mesmas variáveis de ambiente) e `docker compose build`.
