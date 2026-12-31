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

Agents that reason need a model. Add one provider key to `.env`, or set `CLAUDE_CODE=1` to
use the Claude Code program signed in on this computer (it counts towards that plan's
limits, and is for your own use, not for hosting). Then restart. Without either, reference sites are still inspected and the run waits, saying what it needs.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Database, worker and studio together |
| `pnpm build`, then `pnpm dev --prod` | The same, on a production build |
| `pnpm test` | Unit and integration tests, on a throwaway PostgreSQL. GitHub runs them on every push |
| `pnpm e2e` | Drives the running studio in a browser, then removes its data |
| `pnpm e2e:design` | Drives design, content, SEO and the site build on its own throwaway database, after `pnpm build` |
| `pnpm typecheck`, `pnpm typecheck:studio`, `pnpm lint` | Static checks |
| `pnpm inspect <folder> <url>` | Runs the research browser on its own |
| `pnpm seo <url>` | Checks how a live site looks to search engines and AI crawlers. Needs no model |
| `pnpm make-site <brief.json>` | Runs every agent from brief to finished site, without the studio. Continues where it stopped; `--redo design` starts again from a stage, and `--budget 4000000` raises the token limit of each stage. A site the gate refuses is saved as `site-not-ready`; run the same command again to have it repaired. Each result goes to a new folder in `output/sites/<slug>`; nothing already there is changed or deleted |
| `pnpm shoot <folder or file>` | Renders and checks a finished static design |
| `pnpm import-site <project id> <page.html>` | Checks a finished one-page site and puts it in a project's Site section |
| `pnpm styles [names]` | Rebuilds the style templates shown in the Design section, and photographs them |

## Where things are

| Path | Contents |
| --- | --- |
| `apps/studio` | The Next.js interface |
| `apps/worker` | Runs agent tasks |
| `packages/workflow-engine` | Durable task queue: leases, retries, approvals, budgets |
| `packages/agent-core` | Registry, planner, permission-checked tools, handlers |
| `packages/research-engine` | Guarded browser, robots.txt, search |
| `packages/model-providers` | Provider choice, structured output, cost |
| `packages/site-kit` | 3D, physics, shaders and scroll for generated sites, with the guide the builder reads |
| `packages/database`, `packages/schemas` | Database access and storage; shared types |
| `agents` | Versioned agent definitions |
| `supabase/migrations` | The database schema |
| `design-knowledge` | Reviewed design lessons, with provenance and credit. `styles` holds the working templates |
