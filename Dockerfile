# syntax=docker/dockerfile:1

FROM node:25-slim AS base
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# --- Builder ---
FROM base AS builder
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/database/package.json packages/database/
COPY apps/bot/package.json apps/bot/
COPY apps/dashboard/package.json apps/dashboard/

RUN npm ci

COPY packages ./packages
COPY apps ./apps

RUN npm run db:generate
RUN npm run build

# --- Runtime: Bot Discord ---
FROM base AS bot
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/database ./packages/database
COPY --from=builder /app/apps/bot/package.json ./apps/bot/package.json
COPY --from=builder /app/apps/bot/dist ./apps/bot/dist

RUN mkdir -p /app/data

CMD ["sh", "-c", "npx prisma db push --schema=packages/database/prisma/schema.prisma --skip-generate && node apps/bot/dist/index.js"]

# --- Runtime: Dashboard Web & API ---
FROM base AS dashboard
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/database ./packages/database
COPY --from=builder /app/apps/dashboard/package.json ./apps/dashboard/package.json
COPY --from=builder /app/apps/dashboard/dist-server ./apps/dashboard/dist-server
COPY --from=builder /app/apps/dashboard/dist-client ./apps/dashboard/dist-client

RUN mkdir -p /app/data

EXPOSE 3001

CMD ["sh", "-c", "npx prisma db push --schema=packages/database/prisma/schema.prisma --skip-generate && node apps/dashboard/dist-server/index.js"]
