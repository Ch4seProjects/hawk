# 0012. Docker runtime packaging

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Runtime packaging, environment variables), §14 (Commands); resolves §16 "Docker details"

## Context

The brief requires a README that "runs in one command". Reviewers may not have Node 26 or the right timezone. Spec §14 also lists `docker compose run --rm app npm test` and the `reset` and `verify` scripts as container commands.

## Decision

- **One full app image** (`Dockerfile`): a `deps` stage runs `npm ci` with a BuildKit cache; the `app` stage copies the source, runs `npm run build`, and keeps dev dependencies so tests, `verify` and `reset` run in the container.
- **Base image `node:26-slim`.** Node 26 has been Active LTS since 2026-10-28 (end of life 2029-04-30). Debian slim (glibc) avoids Alpine/musl surprises.
- Runs as the unprivileged **`node` user**; `ENV TZ=Asia/Singapore`, `NEXT_TELEMETRY_DISABLED=1`.
- **Start command:** `npm run reset && next start -H 0.0.0.0 -p 3000`, so **state resets on every start**.
- **`docker-compose.yml`:** one `app` service on port 3000 with `init: true`; `HAWK_DEMO=true`; `HAWK_AI=${HAWK_AI:-mock}`; `env_file: .env` with `required: false`; `./data/state` bind-mounted so state is visible on the host.
- `.dockerignore` keeps `.env*` (except the example), `.git`, `.claude`, `node_modules`, `.next` and `data/state` out of the build context.

## Alternatives considered

- **Slim `output: "standalone"` image plus a separate test target:** smaller, but two targets to maintain and the spec's commands change.
- **Dev image with hot reload:** not reproducible; duplicates the host dev loop (ADR 0013).
- **Named volume that persists state:** risks starting the demo halfway through the week.
- **`node:26-alpine` / `node:24-slim`:** smaller, or more conservative; neither needed.

## Consequences

- The image is large, which is acceptable for a demo.
- Verified 2026-11-27: the page returns 200 with "Demo mode: on" and "AI reader: mock" without a `.env`; `docker compose run --rm app npm test` exits 0; the container runs Node v26.13.1 as `node`.
