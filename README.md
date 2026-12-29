# PRISMIQ

An agent-first studio that researches, designs, builds and checks websites. The full
plan is in [AI_Creative_Design_Studio_Master_Build_Spec.md](AI_Creative_Design_Studio_Master_Build_Spec.md);
what exists today is in [docs/STATUS.md](docs/STATUS.md).

## Run it

You need Node 22 or later and pnpm 10.

```sh
pnpm install
pnpm --filter @prismiq/research-engine exec playwright install chromium
pnpm run setup   # creates .env, the database and the agent registry
pnpm dev         # then open http://localhost:3100
```

Setup uses a bundled PostgreSQL in `.data/`. To use Supabase instead, fill in `.env`
first; the comments in [.env.example](.env.example) say which address to use.

Agents that reason need a model. Add one provider key to `.env` and restart. Without
one, reference sites are still inspected and the run waits, saying what it needs.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Database, worker and studio together |
| `pnpm build`, then `pnpm dev --prod` | The same, on a production build |
| `pnpm test` | Unit and integration tests, on a throwaway PostgreSQL |
| `pnpm e2e` | Drives the running studio in a browser, then removes its data |
| `pnpm typecheck`, `pnpm typecheck:studio`, `pnpm lint` | Static checks |
| `pnpm inspect <folder> <url>` | Runs the research browser on its own |
| `pnpm shoot <folder>` | Renders and checks a finished static design |

## Where things are

| Path | Contents |
| --- | --- |
| `apps/studio` | The Next.js interface |
| `apps/worker` | Runs agent tasks |
| `packages/workflow-engine` | Durable task queue: leases, retries, approvals, budgets |
| `packages/agent-core` | Registry, planner, permission-checked tools, handlers |
| `packages/research-engine` | Guarded browser, robots.txt, search |
| `packages/model-providers` | Provider choice, structured output, cost |
| `packages/database`, `packages/schemas` | Database access and storage; shared types |
| `agents` | Versioned agent definitions |
| `supabase/migrations` | The database schema |
| `design-knowledge` | Reviewed design principles, with provenance |
