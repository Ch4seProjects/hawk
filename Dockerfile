# syntax=docker/dockerfile:1
# Hawk: one full app image (ADR 0012). It includes the source and dev dependencies, so
# `docker compose run --rm app npm test | npm run verify | npm run reset` work in the container.

ARG NODE_VERSION=26

# 1) Install dependencies (cached separately from the source)
FROM node:${NODE_VERSION}-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# 2) Build and run as the unprivileged `node` user
FROM node:${NODE_VERSION}-slim AS app
ENV TZ=Asia/Singapore \
    NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p /app && chown node:node /app
WORKDIR /app
USER node
COPY --chown=node:node --from=deps /app/node_modules ./node_modules
COPY --chown=node:node . .
RUN npm run build

EXPOSE 3000
# Every start resets data/state from data/seed (ADR 0012), then serves on all interfaces.
CMD ["sh", "-c", "npm run reset && exec ./node_modules/.bin/next start -H 0.0.0.0 -p 3000"]
