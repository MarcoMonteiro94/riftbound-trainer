# Riftbound Trainer

Simulador e treinador do card game Riftbound.

Stack: Next.js 16 (Turbopack), React 19, TypeScript strict, Immer, Zod, Supabase + Drizzle ORM,
Vitest, Playwright, ESLint + Prettier, pnpm. Arquitetura em [CLAUDE.md](./CLAUDE.md).

## Requisitos

- Node 22+ e pnpm (`corepack enable`; a versão está fixada em `packageManager`)
- Docker e [Supabase CLI](https://supabase.com/docs/guides/cli) para o banco local

## Rodando

```sh
pnpm install
cp .env.example .env.local   # preencha as chaves com o que `supabase status` imprimir
supabase start               # Postgres + Studio locais (portas 554xx, ver supabase/config.toml)
pnpm db:migrate              # aplica as migrations do Drizzle (depois de `pnpm db:generate`)
pnpm dev                     # http://localhost:3000
```

`supabase stop` derruba os containers. O Studio fica em http://127.0.0.1:55423.

Sem `.env.local` ou sem o banco no ar, o app continua funcionando: os starters embutidos e as partidas
locais rodam normalmente, `/decks` avisa que os decks salvos estão indisponíveis (com Retry e a nota
para configurar o banco), e o deck builder e o import permitem salvar um rascunho local no navegador
(`localStorage`) que reabre em `/decks/local/<id>` e pode ser jogado na prática quando é legal.

## Acesso beta (divulgação)

Leaderboard, Stats/You-stats e Ranked ficam restritos às contas já cadastradas (beta) durante
a divulgação do site; contas novas continuam com Home, Practice, Casual online/sala privada,
Cards e Decks. O gate é decidido no servidor por `BETA_ALLOWLIST_EMAILS` (lista de e-mails
separada por vírgula) e/ou `BETA_ACCESS_CUTOFF` (ISO-8601; contas com `created_at` anterior
ao corte ficam beta). Veja `.env.example` e `src/lib/beta-access.ts`.

## Feedback e bug reports

`/feedback` lista os feedbacks do usuário (ou todos, para contas em `ADMIN_EMAILS`) e o
`/feedback/[id]` mostra descrição, screenshot, snapshot do bug report (turno/fase/placar/log) e a
resposta do admin. O botão **Report a bug** fica no painel lateral (desktop) e no menu (celular) do
board Practice e Online; o snapshot online usa só a view redigida do assento.

- `ADMIN_EMAILS`: e-mails separados por vírgula com acesso admin (resposta, status e GitHub issue).
- `GITHUB_TOKEN` + `GITHUB_REPO`: criam a issue pela API do GitHub a partir do detalhe admin; sem eles
  o diálogo mostra o erro sem quebrar a página. `GITHUB_API_URL` é opcional (testes/locais).
- O screenshot opcional sobe para o bucket público `feedback-screenshots` do Supabase (migration
  `0013_feedback.sql`); sem Supabase o formulário continua funcionando sem anexo.

## Scripts

| Script             | O que faz                                                       |
| ------------------ | --------------------------------------------------------------- |
| `pnpm dev`         | servidor de desenvolvimento (Turbopack)                         |
| `pnpm build`       | build de produção                                               |
| `pnpm lint`        | ESLint (inclui a regra de pureza do engine)                     |
| `pnpm format`      | Prettier em tudo; `format:check` só verifica                    |
| `pnpm typecheck`   | `tsc --noEmit`                                                  |
| `pnpm test`        | Vitest (unit/integration)                                       |
| `pnpm test:e2e`    | Playwright contra o build de produção (rode `pnpm build` antes) |
| `pnpm db:generate` | gera migration a partir de `src/lib/db/schema.ts`               |
| `pnpm db:migrate`  | aplica as migrations no banco de `DATABASE_URL`                 |
| `pnpm db:studio`   | Drizzle Studio                                                  |

Primeira vez no Playwright: `pnpm exec playwright install chromium`.

O CI (`.github/workflows/ci.yml`) roda format, lint, typecheck, test, build e o smoke E2E em todo
PR e push na `main`.
