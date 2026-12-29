# Status

Last updated 29 December 2026.

| Phase | State |
| --- | --- |
| 0. Audit and architecture | Done. The repository started empty apart from the specification |
| 1. Foundation | Done |
| 2. Orchestrator and research | Built. Not yet run with a real model or live web search |
| 3 to 8 | Not started. Six agents are defined and versioned but have no handler |

## Evidence

- `pnpm test`: schemas, engine, row level security, research browser, and the whole research
  workflow against a stand-in model server.
- `pnpm e2e`: 22 checks in a real browser against Supabase, including two public websites.
- The public Supabase API was checked from outside and refuses access.

## Known limits

- **Model quality is unproven.** Tests show the plumbing around a model works, not that its
  requirements or research are good.
- **Brave Search** is tested against a stand-in only.
- The database connection is encrypted but does not verify Supabase's certificate.
- There is no password reset, no email verification and no way to invite people to a workspace.
- Anyone who can open the studio can create an account. It listens on this computer only;
  add an invitation step before hosting it.
- Deleting a project does not yet delete its screenshots from storage.
- The specification lists about 50 tables. Only those in use exist; the rest arrive with their phase.

## Next

1. Run research with a real model and review the results by hand.
2. Phase 3: handlers for the UX Architect and Creative Director, with three distinct directions to choose from.
3. Phase 4: design tokens, then the Frontend Builder in an isolated workspace.
4. Phase 5: turn `scripts/shoot-design.ts` into the Visual QA agent's tool.
