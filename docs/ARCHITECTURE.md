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
- **Directions** must differ in at least five visible ways, never share a composition or display
  typeface, keep text at a contrast of 4.5, and use the page plan's name for the main action.
- **A choice** of direction is saved in the same transaction as the approval, or not at all.
- **Broken rules** go back to the agent once with the reasons, before the attempt counts as failed.
- **Words and sites** may not contain a number the client did not give. Missing facts stay in
  [brackets] and are listed for a person.
- **Unknown cost** is stored as unknown, never as zero.

## Design knowledge

Lessons live in `knowledge_items`. Shared ones come from `design-knowledge/` and need either an
exact commit and an open licence, or to be the studio's own method. They are restated, never
copied, and removing a file withdraws them. Lessons drawn from a project stay in its workspace
and are used only after a person approves them. Agents get up to 20, four for each topic, with
the studio's own rules and lessons ranked higher.

Directions are data, and the studio draws them.

## Design preferences

The Design section shows working templates, not mood words. A person likes or rules out each one
and says how much depth and movement they want. The choices are saved on the project and copied into
each run, so a finished design always says what it was asked for. Directions that ignore them go back
to the agent. A template shows the level and the technique. Agents may not reuse its subject. When depth is left open, at least one direction must be
flat and at least one must have depth, so 3D is a choice and never the default.


## Generated sites

A build is a team. Each master makes one part, and only the ones a project needs are called in:

| Order | Master | Makes |
| --- | --- | --- |
| 1 | Picture Master | The free pictures, or the decision to have none |
| 2 | Structure Master | Shared styles, header, footer, and the layout of every section |
| 3 | One of eight Genre Masters | The opening. The chosen direction's medium decides who: type, photograph, prints, tool, light, 3D scene, physics or scroll journey |
| 3 | Motion Master | A few movements for everything after the opening, at the same time as step 3 |
| 4 | Design Quality Director | A judgement of the early draft: the opening with the section after it |
| 5 | The same Genre Master | Exact repairs to the opening, for the tickets it received |
| 6 | Frontend Builder | Everything between the parts |
| 7 | Design Quality Director, then Frontend Builder | A judgement of the whole site and the repairs, twice at most |

Code joins the parts (`packages/schemas/src/team.ts`), so no agent retypes another's work. A missing seam,
such as a section or a movement with no element to act on, is found before the pages are opened. Nobody
judges their own work, and nothing is built on an opening before someone else has seen it. To add a genre, add its medium to `MEDIA`, an example, and `agents/genres/genre-<medium>`.

**Tickets** (`packages/schemas/src/ticket.ts`). Every fault a reviewer reports gets an id, a part, a severity
(critical, high, medium, low), an owner and the screenshots it was seen in. A maker can only mark a ticket as
repaired. The next review closes it or opens it again. A repair is sent the parts its tickets name, not the whole
site, and is dropped when the browser finds more faults than before.

**Contracts.** `agent.json` names what an agent needs (`inputs`) and the only artifacts it may save (`outputs`,
enforced by the `Toolbox`), with its level, its success metrics and when it must stop and ask. `budget_policy.effort`
sets how long the model may think; without it the model decides.

**Handoffs** (`packages/agent-core/src/handoff.ts`) are put together from what a run already stores: who gave what to
whom, the decisions, what is uncertain, open tickets and the promised checks. `pnpm make-site` saves them with times
and tokens in `plan/run.json`.

What these agents write becomes markup. Code checks
it for scripts, outside addresses and invented numbers, then adds the head, fonts and a content
security policy that allows only the script it was given. The pages are opened at five sizes in a
browser with no network. Faults go back once, and the repair is kept only if it is no worse.

Repairs are exact replacements, not a second copy of the site, so a correction cannot quietly change
something else. An edit whose text is missing or occurs twice is refused.

The Design Quality Director then looks at the screenshots beside the studio's own templates. It did not
build the site and cannot change it. Weak work goes back twice at most, then a person decides.

**3D, physics and movement** come from `packages/site-kit`: three.js for scenes, cannon-es for solid
physics, planck for flat physics. A page script may import the kit and those three, and nothing else on
this computer. Physics runs in fixed steps, so it behaves the same on a slow and a fast screen. Only a
page that uses a scene carries its code. GSAP is left out because its licence does not clearly allow
use inside a tool that makes websites.

**Pictures** come from Wikimedia Commons and the Cleveland Museum of Art, and only when marked public
domain or CC0. The agent looks at each one before choosing, and the studio lists the credits.

The studio serves these pages with `sandbox`, which gives each its own origin, so a page's script
cannot read the studio's cookies or act for the person viewing it, in the preview or in its own tab.

## Search and AI answers

The rules in `design-knowledge/search` come from the crawler owners' own documentation, with
addresses and the date they were read. Search crawlers and training crawlers are kept apart, so
declining training never hides a site from search. robots.txt, the sitemap and each page's head
are written by code from the plan, not by a model.

## The Claude Code provider

With `CLAUDE_CODE=1`, prompts go to the `claude` program signed in on this computer. It runs with
no tools, no settings and an empty folder, and gets a short list of environment variables rather
than the studio's secrets. A sign-in problem or a usage limit pauses the run, which can be resumed.

## Research safety

Page traffic goes through a local proxy that resolves each host, refuses any address that is
not public, and connects to the exact address it checked. This covers redirects, embedded
content and DNS rebinding. robots.txt is honoured, and pages behind a sign-in, a paywall or a
bot check are recorded as not read. Page text reaches a model only as escaped data, and the
agents that read it have no tool that could act on instructions inside it.
