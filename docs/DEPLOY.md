# Deploy de produção — Riftbound Trainer (issue #995)

Runbook do deploy em um VPS Linux (Ubuntu 24.04 + Docker) com domínio próprio:
Postgres 17 persistente, app Next (output standalone), servidor online
(`src/server/online/main.ts`, WebSocket em `/ws`) atrás do Caddy com TLS
automático, hardening do WebSocket público, backup/restore e operação.

> **Escopo:** este repositório entrega os arquivos, o hardening, os testes e o
> runbook. **Não** provisiona VPS nem compra domínio. O cutover do domínio /
> túnel `cloudflared` atual é um passo posterior do Nasus/Marco (veja o fim).

## Arquivos

| Arquivo                         | Papel                                                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `Dockerfile`                    | Multi-stage do app Next (`deps` → `builder` com `NEXT_STANDALONE=1` → `runner` non-root) e alvo `migrator` one-shot. |
| `Dockerfile.online`             | Multi-stage do servidor online: bundlado com esbuild (`pnpm online:build`), runner node alpine mínimo non-root.      |
| `docker-compose.yml`            | `postgres` (17, volume, healthcheck), `migrate` (one-shot), `online` (interno), `app`, `caddy` (80/443, TLS).        |
| `Caddyfile`                     | Proxy HTTP para o app, `/ws` + `/health` + `/readyz` para o online, sobrescreve `X-Forwarded-For`.                   |
| `.dockerignore`                 | Contexto de build sem `.env*`, testes, docs e artefatos locais.                                                      |
| `src/server/online/config.ts`   | Configuração por env (allowlist, limites, rate limits, timeouts, shutdown).                                          |
| `src/server/online/security.ts` | Rate limiter por janela deslizante e resolução de IP atrás de proxy confiável.                                       |
| `src/server/online/log.ts`      | Logs estruturados em JSON sem stack/token.                                                                           |
| `scripts/deploy/backup.sh`      | `pg_dump -Fc` do Postgres do compose com rotação por dias.                                                           |
| `scripts/deploy/restore.sh`     | `pg_restore` transacional parando app/online/caddy e subindo de novo.                                                |

## Configuração por ambiente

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

| Variável                                                                            | Default                    | Efeito                                                                     |
| ----------------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| `ONLINE_STORE`                                                                      | compose fixa `postgres`    | `memory` força fallback local; dev sem `DATABASE_URL` cai em memória.      |
| `MAX_CONNECTIONS`                                                                   | `500`                      | Limite global de sockets WebSocket (excedente recebe HTTP 503 no upgrade). |
| `MAX_CONNECTIONS_PER_IP`                                                            | `200` (compose usa `50`)   | Limite de sockets por IP (503).                                            |
| `MAX_ROOMS_PER_IP`                                                                  | `20`                       | Quartos ativos criados/participados por IP (erro `rate_limited`).          |
| `ONLINE_RATE_LIMIT_MAX` / `_WINDOW_MS`                                              | `60` / `1000`              | Mensagens por conexão na janela (erro `rate_limited`).                     |
| `ONLINE_ACTION_RATE_LIMIT_MAX` / `_WINDOW_MS`                                       | `60` / `10000`             | `create`/`join`/`queue` por IP na janela (erro `rate_limited`).            |
| `ONLINE_HANDSHAKE_TIMEOUT_MS`                                                       | `10000`                    | Fecha socket que não manda `hello`/`queue` em 10 s (código 4008).          |
| `ONLINE_HEARTBEAT_INTERVAL_MS`                                                      | `30000`                    | Ping/pong do WebSocket; socket sem pong em dois intervalos é encerrado.    |
| `ONLINE_HTTP_KEEP_ALIVE_TIMEOUT_MS` / `_HEADERS_TIMEOUT_MS` / `_REQUEST_TIMEOUT_MS` | `5000` / `15000` / `30000` | Timeouts HTTP do Node (health/readyz).                                     |
| `ONLINE_TRUST_PROXY`                                                                | `0` (compose fixa `1`)     | Confia no `X-Forwarded-For` para o IP; só ative atrás do Caddy.            |
| `ONLINE_SHUTDOWN_TIMEOUT_MS`                                                        | `10000`                    | SIGTERM espera drenar salas/persistir; passado o prazo, sai com código 1.  |
| `ONLINE_ACTION_TIMEOUT_MS` / `ONLINE_DISCONNECT_GRACE_MS`                           | `120000` / `90000`         | Timeout de ação e carência de reconexão das salas online.                  |

Notas de segurança:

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

## 1. Provisionar o Ubuntu 24.04 limpo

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

## 2. Primeiro deploy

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
   (veja também o smoke local de compose na seção 7).

## 3. Atualizar a partir de uma `main` nova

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

## 4. Rollback

1. Aponte o código de volta para o commit/tag anterior e faça rebuild:

   ```sh
   git log --oneline -5          # escolha o commit anterior ao deploy
   git checkout <commit-anterior>
   docker compose build
   docker compose up -d
   ```

2. As migrations do Drizzle são para frente; se a versão nova aplicou uma
   migration incompatível com o código antigo, restaure o backup feito antes
   da atualização (seção 5) depois de voltar o código. Para voltar em seguida à
   `main`, use `git switch main`.

3. Verifique `/health`, `/readyz` e `/online` e os logs do Caddy/online.

## 5. Backup, restore e rotação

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
  periodicamente num ambiente de teste. Monitore o log do cron e espaço em
  disco (`df -h`).

## 6. Troubleshooting

- **WebSocket não conecta / upgrade falha:**
  - `docker compose logs caddy online` e `docker compose ps` (online precisa
    `healthy` em `/readyz`).
  - `/ws` é proxy para `online:3001`; o browser precisa abrir
    `wss://<DOMAIN>/ws`. Confirme `NEXT_PUBLIC_ONLINE_WS_URL` no build do app
    (se mudou o domínio, rebuilde a imagem `app`).
  - Upgrade com HTTP 403: `Origin` fora de `ALLOWED_ORIGINS` (ou ausente).
    Confira `ALLOWED_ORIGINS` igual a `SITE_URL` (sem barra final) e o log JSON
    `origin_rejected`.
  - Upgrade com HTTP 503: limites `MAX_CONNECTIONS`/`MAX_CONNECTIONS_PER_IP`
    atingidos (log `connection_limit_rejected`); erro `rate_limited` no cliente
    pode ser mensagens por conexão, ações `create`/`join`/`queue` por IP ou
    `MAX_ROOMS_PER_IP` (logs `action_rate_limited`/`room_limit_rejected`).
  - Atraso/fechamento por inatividade: heartbeat do online (`ONLINE_HEARTBEAT_INTERVAL_MS`)
    e timeout de handshake; clientes atrás de proxy precisam responder ping/pong
    do WebSocket normalmente.
- **Caddy / TLS:**
  - O Caddy precisa das portas 80 e 443 (TCP e UDP) abertas e o DNS já
    apontando para o VPS na primeira emissão; veja `docker compose logs caddy`.
  - Não apague os volumes `caddy_data`/`caddy_config` sem motivo: guardam os
    certificados/estado da CA; recriá-los força nova emissão.
  - Teste a sintaxe: `docker compose exec caddy caddy validate --config
/etc/caddy/Caddyfile --adapter caddyfile`.
  - `curl -v https://<DOMAIN>/health` mostra se o proxy está chegando no online;
    o admin local do Caddy responde em `http://127.0.0.1:2019/config/` dentro do
    container (usado no healthcheck).
- **Postgres / migrations:**
  - `docker compose ps` (healthcheck `pg_isready`), `docker compose logs postgres
migrate`.
  - `/readyz` 503 com `/health` 200 indica banco fora ou inacessível; confira se
    `postgres` está `healthy` e se `POSTGRES_PASSWORD`/usuário/banco do `.env`
    são os mesmos usados nas URLs.
  - Conexões esgotadas/espaço em disco: veja logs do postgres e volume `pgdata`.
    Nunca remova o volume `pgdata` sem backup verificado.
  - Restauração: use `scripts/deploy/restore.sh`; se o alvo estiver com
    conexões abertas, pare `app`/`online` antes (o script já faz isso).
- **App não sobe:**
  - `docker compose logs app`; healthcheck usa `GET /` na porta 3000 interna.
  - Mudou `NEXT_PUBLIC_ONLINE_WS_URL`? Rebuilde a imagem `app` (é build-time).
- **Logs e disco:** todos os serviços usam `json-file` com rotação
  (`max-size: 10m`, `max-file: 3`); `docker compose logs` lê o stdout JSON do
  online/servidor. Não coloque tokens em logs; o logger já redige campos
  sensíveis e não imprime stack.

## 7. Smoke local do compose (validação deste PR)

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

## 8. Pendente (fora deste repositório)

- Provisionar o VPS Ubuntu 24.04 e comprar/configurar o domínio próprio.
- Apontar o DNS do domínio para o VPS e emitir o primeiro certificado no Caddy
  (automático após o DNS).
- Definir os segredos de produção (`POSTGRES_PASSWORD`, chaves SSH, eventual
  `.env` real) fora do git.
- **Cutover do domínio e do túnel `cloudflared` atual:** passo posterior do
  Nasus/Marco; o stack novo pode subir em paralelo e o tráfego só é trocado
  depois da verificação de `/health`, `/readyz` e um smoke real de partida.
- Opcional: registry/versionamento de imagens e backup offsite automatizado
  (o cron acima é sugestão operacional).
