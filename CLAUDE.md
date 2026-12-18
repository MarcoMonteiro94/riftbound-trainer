# Riftbound Trainer

Simulador e treinador do card game Riftbound. Next.js 16 (App Router, Turbopack), React 19,
TypeScript strict, Immer, Zod, Supabase + Drizzle, Vitest, Playwright, pnpm. Tudo roda local;
não há deploy.

Mapa do repo (camadas, módulos, onde ficam testes e fixtures): [docs/CODEMAP.md](./docs/CODEMAP.md).
Leia antes de explorar o código e mantenha-o atualizado quando mover ou criar módulos.

## Arquitetura do simulador: 3 camadas

```
src/lib/sim/
  engine/   1. Engine de regras: TypeScript puro
  scripts/  2. Card scripts declarativos: DSL validada com Zod, interpretada pelo engine
  cards/    Catálogo de cartas impressas (data/catalog.json) e o adapter para CardDefinition
  ai/       Bots: jogam um assento com a visão projetada e os intents legais; runner bot × bot
  client/   3. Driver React: guarda o estado, despacha ações, expõe hooks para a UI (inclui o controller remoto online e `react/online.ts`)
  online/   Núcleo do jogo online (F7): protocolo v1, redação, sessão, timeouts, store port, decks e cliente WS (docs/online-architecture.md)
```

As dependências só descem: `client` e `online` importam `engine` e `scripts`; `client` importa
`ai`; `ai` importa `engine`, `scripts` e `cards`; `scripts` importa `engine`; o `engine` não
importa nenhuma das outras (e `engine`, `scripts` e `cards` não importam `ai`).

### O engine é puro

`src/lib/sim/engine/`, `src/lib/sim/scripts/`, `src/lib/sim/cards/` e `src/lib/sim/ai/`:

- nada de React, Next, Supabase, Drizzle, `@/lib/db`, `client`, `online` ou `@/app`;
- nada de `Math.random`, `Date`, `Date.now`, `performance.now`, `crypto`, `fetch`, `window`,
  `document` ou storage;
- aleatoriedade vem de um RNG com seed guardado no estado (um bot recebe o seu, derivado de uma
  seed de bot separada da seed da partida, do assento e do `seq`); tempo, quando preciso, entra como argumento;
- transições são `(state, action) => state`, deterministas e reproduzíveis (Immer para produzir o
  próximo estado).

O ESLint (`eslint.config.mjs`) aplica essas regras; não desligue a regra com `eslint-disable`.
Se o engine precisa de algo de fora, a camada de cima passa como dado.

### Bots

Um bot joga com a informação de um humano: recebe `BotInput` (`projectState` do assento, os
`legalIntents` calculados pelo host e só as definições das cartas visíveis), nunca o estado
completo. `playMatch` roda bot × bot e devolve um log que `replay` reproduz.

### Card scripts

O comportamento de cada carta é dado, não código: um objeto na DSL de `scripts/`, validado por um
schema Zod e executado pelo engine. Carta nova = script novo, não um `if` novo no engine.

### Catálogo de cartas

`src/lib/sim/cards/data/catalog.json` é um snapshot versionado da RiftHunt (fonte única de todos os sets), um
item por nome canônico. Atualize com `pnpm cards:import` (`tools/import-rifthunt.ts`, o único
código que acessa a rede); testes nunca acessam a rede. `data/overrides.json` é editado à mão:
`powerCost` dá os símbolos de Power de uma carta multi-domínio quando não são todos [C] (o padrão,
135.2.e.6.c; confira cartas novas na imagem), `textSource` escolhe
a impressão quando as impressões de um nome divergem em texto ou custo (o importador falha e lista
as divergências sem override), e `rulesText` substitui as linhas impressas quando o texto do
RiftHunt está incompleto.

## Outras pastas

- `src/app/`: rotas e UI (App Router).
- `src/lib/db/`: Drizzle. `schema.ts` é a fonte do schema; migrations vão para
  `supabase/migrations` (`pnpm db:generate`). `index.ts` é só para código de servidor.
- `supabase/config.toml`: Supabase local (portas 554xx). `supabase start` sobe via Docker.
- `tests/unit/` (Vitest, ambiente node; use `// @vitest-environment jsdom` onde precisar de DOM),
  `tests/e2e/` (Playwright contra o build de produção na porta 3100).

## Banco

`pnpm test:db` roda os testes de integração (`tests/db/`, `vitest.db.config.ts`) contra `DATABASE_URL`: cada execução cria um banco novo, aplica `supabase/migrations` do zero e o descarta. `pnpm test` não usa banco. O CI tem o job `test-db` com service `postgres`.

## Antes de entregar

`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`. O CI
(`.github/workflows/ci.yml`) roda isso e o smoke E2E do Playwright em todo PR e push na `main`.

## Regras do repo

- Segredos só em `.env.local` (ignorado); `.env.example` tem apenas os valores locais padrão.
- Commits com mensagem de uma linha.
- `AGENTS.md` aponta para este arquivo; mantenha só um.
