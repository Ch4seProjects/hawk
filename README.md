# Hawk

Hawk watches promises made in team chat and tells a manager, with proof, when something has really changed. This build is one watcher for one request: *"Tell me when I can test both of our mobile apps."*

**The AI reads, code decides.** An LLM reads each chat message and returns what it says (item, value, exact quote). Plain, tested code checks every reading and decides what counts.

> **Status: Milestone 0 (foundations).** The app currently serves a placeholder page. The full README (data, answer key, trap messages, what's simulated) arrives in Milestone 9.

## Run it

**One command** (needs Docker):

```bash
docker compose up
```

Then open <http://localhost:3000>. Demo mode is on and the AI reader uses mock readings, so no API key is needed. Every start resets the demo state.

**On the host** (Node 22 or newer; Node 26 recommended, see `.nvmrc`):

```bash
npm install
npm run dev        # http://localhost:3000
npm test
```

## Configuration

Copy `.env.example` to `.env` (git-ignored) to change settings. All variables are documented there:

| Variable | Default | Purpose |
|---|---|---|
| `HAWK_AI` | `mock` | `real` uses the Anthropic API; anything else uses mock readings |
| `HAWK_LLM_MODEL` | `claude-sonnet-5-5` | Model for the real reader |
| `ANTHROPIC_API_KEY` | (none) | Needed only when `HAWK_AI=real`; server-side only |
| `HAWK_DEMO` | `true` in Docker | Enables the dev panel and `/api/dev/*` routes |

## Docs

- [Build spec](docs/build-spec.md): what Hawk does and the rules it enforces (the source of truth)
- [Architecture decision records](docs/adr/): why it's built this way
- [Milestone plans](docs/plans/)
