# Architecture

## Shape

The studio saves a brief and creates a *run*: a graph of tasks in PostgreSQL. Workers
claim tasks, call an agent's handler, and save its results in the same transaction that
finishes the task. The studio only reads that state, so a refresh or restart loses nothing.

## Decisions

| Decision | Why | Revisit when |
| --- | --- | --- |
| Our own queue in PostgreSQL, not Inngest | State, results and approvals commit together. No extra service. About 300 lines | Runs need schedules, fan-out across machines, or a hosted dashboard |
| Our own email sign-in, not Supabase Auth | Works on any PostgreSQL, including offline | Social sign-in, password reset or multi-factor is needed. Policies already accept Supabase's token subject |
| Two database roles | `prismiq_app` is always limited by row level security. Only the engine, worker and sign-in use the owner | |
| Agents reach the world through one toolbox | Every call checks the permissions fixed on the task, so nothing an agent reads can widen them | |
| Hand-written components, no shadcn/ui yet | The current screens need only native controls | Dialogs, menus or the canvas arrive |

## Rules the code enforces

- **Status changes** follow one table, checked in TypeScript and by a database trigger.
- **Leases** mean a worker that dies, times out or is cancelled cannot save a late result.
- **Agent versions** are immutable. Changing a definition without a new version stops startup.
- **Citations** must name a source that was inspected, or the report is rejected and retried.
- **Unknown cost** is stored as unknown, never as zero.

## Research safety

Page traffic goes through a local proxy that resolves each host, refuses any address that is
not public, and connects to the exact address it checked. This covers redirects, embedded
content and DNS rebinding. robots.txt is honoured, and pages behind a sign-in, a paywall or a
bot check are recorded as not read. Page text reaches a model only as escaped data, and the
agents that read it have no tool that could act on instructions inside it.
