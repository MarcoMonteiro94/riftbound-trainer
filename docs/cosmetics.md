# Cosméticos premium (#1019, F8)

Implementação da **Opção A — Wardrobe na conta** do craft #1015: playmat e card back ficam na
conta (`profiles.playmat_id` / `credentials.cardback_id`), alt art oficial fica no deck
(`deck_card_arts`), e a mesa aplica cosméticos por assento em prática, online e espectador.

## Flag (#1280)

A área está escondida por padrão atrás de `COSMETICS_ENABLED = false` em
`src/lib/cosmetics.ts`. Com a flag desligada, sidebar, conta, landing e editor de deck não
mostram link nem menção a playmat, verso de carta ou arte alternativa; `/cosmetics` (com ou sem
`?picker=`) redireciona para `/` já no `src/proxy.ts` e as server actions recusam mudanças.
Religar a área é mudar só a flag; tabelas, assets, o que cada conta tem equipado, a mesa e o
protocolo online seguem iguais.

## Superfícies

- **`/cosmetics`** (`src/app/cosmetics/`): rota protegida (#1042; guest vai para `/login?next=/cosmetics`); conta free vê o aviso “Premium isn't active on this account” com
  CTA **Sign in** e previews bloqueados; conta free vê “Premium isn't active on this account” e
  **Get Premium** só mostra um status honesto (sem billing/checkout); conta premium vê o resumo
  (`Playmat`, `Card back`, `Alt art in decks`), o preview “On the table”, o picker de playmat e
  de card back (`role="radiogroup"`, 7 opções cada, Archive Gold default), **Save changes**,
  **Reset to default**, **Reset cosmetics** com dialog de confirmação e erros com **Try again**.
  O link fica na sidebar (desktop) e em `AccountScreen` (`/login` logado).
- **Editor de deck** (`src/app/decks/`): cada linha tem a ação **Art** (44 px, `aria-label`
  `Card art for <carta>`), que abre `CardArtPanel` com as artes oficiais distintas da carta
  (default = `prints[0]`, regra #884), preview full card 5:7, **Zoom** com comparação e nível
  anunciado, **Use default printing**, **Reset alt arts** (com dialog) e **Done**. Carta sem
  alternativa explica “No alternate art”. A escolha entra no dirty guard, no draft e no
  **Save deck** atômico; export/import/legalidade continuam por nome.
- **Mesa** (`src/components/table/`): playmat é uma camada de fundo do lado do assento (variante
  dark/light do SVG, `data-playmat`), card back vira a textura de pilhas, facedown e mãos ocultas
  do dono (`--cardback-tex`, `data-cardback`), e a alt art da carta escolhida substitui a arte
  principal apenas em cartas visíveis. Carta oculta/facedown nunca recebe arte da carta; o
  espectador segue open-hand (#929) e vê os cosméticos dos dois assentos.

## Dados e segurança

- **Migration `0006_cosmetics_1019.sql`**:
  - `profiles.playmat_id`/`cardback_id` (enum fechado por CHECK, default Archive Gold). Grant de
    coluna para `authenticated`; o trigger `profiles_guard` rejeita mudança de cosméticos por
    conta não-premium (só `service_role`/admin ou conta com `premium = true`). `premium` continua
    protegido como antes.
  - `deck_card_arts (deck_id, card_name, print_id)` com FK cascade e RLS espelhando `deck_cards`
    (dono autenticado; guest lê `decks.owner_id is null`).
  - `online_matches.cosmetics`/`card_arts` (jsonb opcional) para reidratar a partida.
- **Server action** `saveCosmeticsAction` (`src/app/cosmetics/`): valida o enum Zod, exige sessão
  e `premium` no servidor (guest/free nunca salvam nem via request direto) e grava só o próprio
  profile. Nenhum billing é simulado.
- **Catálogo**: `CardPrint.artUrl` (RiftHunt, fonte única) preenchido pelo importador e no
  snapshot versionado. `src/lib/sim/cards/printing-art.ts` resolve a URL oficial com fallback
  para a imagem principal, agrupa impressões com a mesma arte (reprints/promos iguais) e valida
  `cardName → riftbound_id` contra as impressões oficiais da carta.
- **Online/protocolo v1**: `DeckChoice` aceita `cosmetics` (enums validados) e `cardArts`
  (print ids validados contra o deck no servidor; URLs nunca vêm do cliente). `MatchSnapshot`
  ganha `cosmetics` por assento (default Archive Gold) e `altArt` por assento contendo só cartas
  visíveis àquele viewer (calculado em `redact.ts`); `state`/`stateSync`/espectador levam os
  mesmos campos. `redact.ts` continua sem `config`/`deckLists` e o oponente não recebe o mapa do
  deck oculto — teste unitário e E2E online cobrem isso. As opções default omitem `cosmetics` do
  `DeckChoice` para manter payloads antigos iguais.

## Como dar Premium manualmente

Premium continua sendo flag manual (sem checkout). Com SQL admin/service role:

```sql
update public.profiles
set premium = true
where id = '<uuid-do-usuário>';
```

Para remover: `set premium = false`. O usuário passa a ver os cosméticos salvos apenas enquanto
premium; contas free continuam com Archive Gold na mesa.

## Deploy

1. Aplicar a migration no Postgres de produção (session pooler, 5432):
   `DIRECT_DATABASE_URL='…' pnpm db:migrate` (aplica `0006_cosmetics_1019`).
2. Redeploy do app Next (Vercel) e do servidor online (Fly, `pnpm online:build`/imagem) para o
   novo protocolo/envio de cosméticos. O protocolo é backwards-compatible: clientes antigos sem
   `cosmetics`/`altArt` caem nos defaults Archive Gold.
3. Os SVGs de `public/cosmetics/` vão no bundle do app; não há asset externo nem de terceiros.

## Testes

- Unit: `tests/unit/cosmetics/` (manifesto/assets, handlers de conta, handlers de deck),
  `tests/unit/cards/printing-art.test.ts`, `tests/unit/app/cosmetics-screen.test.tsx`,
  `tests/unit/app/card-art-panel.test.tsx`, `tests/unit/app/table-cosmetics.test.tsx`,
  `tests/unit/online/cosmetics.test.ts`.
- Banco: `tests/db/cosmetics.test.ts` (`pnpm test:db`) cobre RLS/grants/premium/`deck_card_arts`.
- E2E: `tests/e2e/cosmetics-1019.spec.ts` (guest redirecionado ao login, free/premium, picker salvar/reset, editor de
  deck salvar/reset, mesa de prática com playmat/card back/alt art e ocultas) e
  `tests/e2e/online/cosmetics-1019.spec.ts` (dois assentos + espectador, frames sem vazamento).
