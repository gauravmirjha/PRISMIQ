# Phase 0 audit

Written 30 December 2026, before any Phase 1 change. It describes what the code does, not what other documents say.
Timings come from one real run (PRISMIQ's own website) recorded in its run database.

## 1. Summary

- There are **22 agents defined and 21 working**. Visual QA has a definition and no code behind it.
- The engine is sound: versioned agents, leases, retries, approvals, tool permissions and budgets all exist and are tested. **It should be kept, not rewritten.**
- The first design review came after **about 44 minutes**. The opening alone took 26 of them.
- Time follows the number of tokens written. The opening's first answer was 125,574 tokens for a part of about 15,000. The rest was thinking and formatting. Nothing in PRISMIQ sets how hard a model should think.
- Nobody but its own maker sees the opening before the whole site is built around it. In the real run a person then rejected it.
- A repair receives the whole site and the whole building guide, even for one fault.
- robots.txt and the sitemap are written by code and shown in the studio, but **`pnpm make-site` does not save them** with the site.

## 2. Agents

One website uses 14 agents: every row marked "each site", with one of the eight genre masters.

| Agent | Department | Version | Used | State |
| --- | --- | --- | --- | --- |
| orchestrator | orchestration | 1.0.0 | each site | works; writes requirements only, the code does the orchestration |
| browser-research | research | 1.0.0 | each site | works, uses no model |
| research | research | 1.0.0 | each site | works; live web search never tested for real |
| design-intelligence | research | 1.0.0 | each site | works; lessons need a person's approval |
| ux-architect | ux | 1.1.0 | each site | works |
| creative-director | direction | 1.3.0 | each site | works |
| content-strategist | content | 1.0.0 | each site | works |
| seo-specialist | content | 1.0.0 | each site | works, runs after pages and words are fixed |
| picture-master | design | 1.0.0 | each site | works; archives only, no Pexels or Unsplash |
| ui-designer (Structure Master) | design | 1.1.0 | each site | works |
| genre-type, -photograph, -prints, -tool, -shader, -scene, -physics, -journey | genre | 1.0.0 | one of eight | same code for all; only journey has run for real |
| motion-master | design | 1.0.0 | each site | works |
| frontend-builder | build | 2.1.0 | each site | works |
| design-quality-director | quality | 1.1.0 | each site | works, sees finished sites only |
| **visual-qa** | quality | 1.0.0 | never | **planned: no handler, no evaluation** |

The Agent Evolution Master does not exist yet.

## 3. Architecture and flow

- `packages/agent-core/src/plan.ts` makes a fixed task graph. `packages/workflow-engine` hands out tasks. `packages/agent-core/src/handlers.ts` does them. `apps/studio` and `scripts/make-site.ts` start them.
- Each task stores the agent version and the tools it may use when the run is created. `Toolbox` refuses anything else.

```
research  requirements, references -> synthesis
design    ux -> three directions          (lessons beside it)
seo       words -> search plan
build     pictures -> structure -> opening, motion -> build -> review -> improve -> review 2 -> improve 2
```

The four stages wait for each other. The words need only the page plan, yet they wait for the directions. `make-site` uses two workers.

**Agent contract today:** id, name, department, version, mission, responsibilities, non-responsibilities, tools, permissions, models, context, checks, retries, budget, evaluation file. **Missing:** typed inputs and outputs (`input_schema` is empty for every agent and nothing reads `output_schema`), capability level, success metrics, escalation conditions, skills.

**Handoffs today:** saved artifacts with the run, the task and the agent version that made them. There is no record of who hands what to whom, what is still open, or what must be true to accept it.

## 4. SEO: what exists and what is missing

| Exists | Missing |
| --- | --- |
| Search plan per page: intent, searches, title, description, links, structured data types | Search work before the page plan. Today it can only describe pages already decided |
| Rules that refuse invented numbers, repeated titles and unknown pages | Keyword research with a source. Suggested searches are guesses, and say so |
| Page head and structured data written by code | Validation of the structured data in the built pages |
| robots.txt and sitemap functions, with a choice about AI training | **Both files in the finished folder** |
| `pnpm seo <address>` checks a live site: crawlers, titles, noindex, words without scripts | A search check on a site we built, before delivery |
| Three researched knowledge files on search and AI answers | A lead, separate specialists, a page map, local and image search |

## 5. Skills and memory

- **Skills:** none as packages. What acts as a skill is spread over `design-knowledge/` (21 principle files, 3 search files, 9 finished styles), the kit guide and the house guide. There is no registry, state, benchmark or rollback for them.
- **Memory:** `knowledge_items` in the database. Shared lessons come from files. Project lessons wait for a person. They are matched by words, up to 20 for each agent.
- **Separation:** lessons and files are kept apart by workspace and by run.
- **Versions:** an agent that changes without a new version stops start-up. Old versions stay in `agent_versions`, so going back is possible, but there is no command for it and no release log.

## 6. Quality checks

| Exists | Missing |
| --- | --- |
| Rules checked on every answer, with one chance to correct | Severity on faults, an owner, and proof that a fault was solved |
| Browser test at 5 sizes: script errors, outside requests, axe, tap targets, sideways scroll, cut-off text, words without scripts, scenes that never start | Pressing controls, freezes, page weight, loading speed |
| Independent review of up to 22 screenshots, twice at most | Any independent look before the site is complete |
| A repair is kept only if the browser finds no more faults than before | The same protection when the improvement as a whole makes things worse |
| 90 automated tests, two browser test suites | A fixed set of briefs to compare quality before and after a change |

`evaluation_suite` names a test file for most agents. Those tests use prepared answers. **They prove the plumbing, not the quality of an agent's work.**

## 7. Models and tools

- Four kinds of work: fast, reasoning, vision, coding. `MODEL_ROUTES` can send each to another model.
- By default `fast` is Haiku and the rest are Opus. **No agent ever asks for `fast`**, so every call uses Opus.
- **Thinking effort is never set.** Claude Code accepts `--effort`, and the Anthropic interface has the same setting.
- Tools: model, web search, browser reading, site testing, pictures, saving files, recording sources. Each agent has its own list.

## 8. Baseline

One run, Claude Opus 5.6 through Claude Code. One run is not a statistic.

| Step | Tokens in | Tokens out | Time |
| --- | ---: | ---: | ---: |
| Requirements | 3,728 | 3,694 | 36 s |
| Read reference sites (no model) | 0 | 0 | 68 s |
| Compare the evidence | 25,916 | 7,001 | 61 s |
| Page plan | 18,510 | 6,851 | 55 s |
| Three directions | 29,979 | 10,361 | 97 s |
| Lessons | 9,059 | 1,999 | 20 s |
| Words | 24,142 | 8,192 | 71 s |
| Search plan | 11,674 | 3,448 | 31 s |
| Pictures | 8,867 | 1,021 | 44 s |
| Structure | 24,842 | 29,411 | 248 s |
| Movement (beside the opening) | 30,757 | 9,515 | 85 s |
| **Opening, with its redo** | 135,229 | **176,464** | **1,579 s** |
| Build and small repair | 178,448 | 38,173 | 362 s |
| Review | 40,437 | 4,633 | 44 s |
| Improve (stopped by hand) | 98,760 | 98,208 | 816 s |

- Total: about 650,000 tokens in and 399,000 out, in 17 calls. The second review and repair never ran.
- **Delivered against written:** structure 12,500 of 29,400 tokens; movement 3,500 of 9,500; opening 14,900 of 176,500.
- **Cost:** not recorded. The run used a Claude plan, and no prices are set in `MODEL_PRICES`.

## 9. Plan

Each phase ends with the full test set. Nothing goes into use without a comparison against the run above.

| Phase | Main files | Accepted when | Risk |
| --- | --- | --- | --- |
| **1. Contracts and early review** | `schemas/agent.ts`, `schemas/ticket.ts` (new), `schemas/site.ts`, `agent-core/plan.ts`, `handlers.ts`, `toolbox.ts`, `handoff.ts` (new), `model-providers`, all `agent.json`, `scripts/make-site.ts` | An independent agent reviews the opening before the build. Every fault has an id, a severity, an owner and an outcome. Time to first review is measured again | Less thinking may mean weaker design |
| 2. Search department | `agents/search/*`, `schemas/seo.ts`, `plan.ts`, `agent-core/site.ts`, `make-site.ts` | A page map exists before the page plan. The finished folder has robots.txt, a sitemap and valid structured data. A search gate can refuse a site | More steps, so more time |
| 3. Visual QA and other checks | `research-engine/render.ts`, `agents/core/visual-qa`, `handlers.ts` | Controls are pressed, freezes and weight are measured, and no critical fault is delivered | Slower tests |
| 4. Skills and Evolution Master | `skills/`, `agents/core/evolution-master`, a migration, `benchmarks/` | A skill can be tried, compared, approved by a person and rolled back | Learning from too few examples |
| 5. Knowledge and model choice | `agent-core/knowledge.ts`, `model-providers/routing.ts` | Simple work uses a cheaper model with no loss on the benchmark | Matching by meaning adds a dependency |
| 6. Terminal program | `packages/cli`, `scripts/make-site.ts` moved into a package | `prismiq create` works in another folder, resumes, and never overwrites silently | Needs a local database on every computer |
| 7. Continuous improvement | benchmarks and release log | Each release is compared with the last | |

**Test commands:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm typecheck:studio`, `pnpm e2e:design`, and a real `pnpm make-site` for timing and quality.

**Decisions**
- The engine, the database and the artifact store stay as they are.
- The early draft is the opening plus one more section, because a first screen alone says little about a page.
- `skills` is left out of the contract until Phase 4 gives it something to point at.
