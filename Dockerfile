# syntax=docker/dockerfile:1.7
# Imagem de produção do app Next (issue #995): `deps` instala com lockfile,
# `builder` gera o build standalone (NEXT_STANDALONE=1) e `runner` só carrega
# o output traceado como usuário non-root. O alvo `migrator` reaproveita o
# mesmo contexto para o serviço one-shot `migrate` do compose.

ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-alpine AS base
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm:$PATH" \
    NEXT_TELEMETRY_DISABLED=1
RUN apk add --no-cache libc6-compat \
 && corepack enable \
 && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_ONLINE_WS_URL
ENV NEXT_STANDALONE=1 \
    NEXT_PUBLIC_ONLINE_WS_URL=${NEXT_PUBLIC_ONLINE_WS_URL}
RUN pnpm build

# Alvo one-shot do docker compose (`pnpm db:migrate`): inclui drizzle-kit e o
# schema/migrations; usa o mesmo install frozen do estágio de build.
FROM base AS migrator
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-lock.yaml drizzle.config.ts tsconfig.json ./
COPY src ./src
COPY supabase ./supabase
CMD ["pnpm", "db:migrate"]

FROM node:${NODE_VERSION}-alpine AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -g 1001 -S nodejs \
 && adduser -S nextjs -u 1001
WORKDIR /app
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
