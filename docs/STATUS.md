# Status

Last updated 31 December 2026.

| Phase | State |
| --- | --- |
| 0. Audit and architecture | Done. The repository started empty apart from the specification |
| 1. Foundation | Done |
| 2. Orchestrator and research | Built, and run once with a real model. Live web search is still untested |
| 3. UX and creative direction | Built. Design preferences chosen from nine working templates, a page plan, three directions, choice or revision, and a library of lessons. Run with a real model |
| Content and SEO (added) | Built. Words for every page, a plan for search engines and AI answers, and a check for any live site |
| 4. Site build | Built for static sites, by a team: pictures, structure, one of eight genre masters, motion, then a stitcher. Includes 3D, physics, shaders and scroll from `packages/site-kit`, free pictures, browser tests, exact repairs, preview and approval. No code export to a framework |
| 5. Visual QA | First part built: a second agent judges every page and sends weak work back, twice at most, and a gate holds back a site that is not ready. It does not press the controls |
| 6 to 8 | Not started. The agents defined for them have no handler |

## Evidence

- Every push to GitHub is checked: types, lint and `pnpm test` (`.github/workflows/checks.yml`). No keys are used there.
- `pnpm test`: schemas, engine, row level security, research browser, and the whole research
  workflow against a stand-in model server.
- `pnpm e2e`: 22 checks in a real browser against Supabase, including two public websites.
- `pnpm e2e:design`: design, content, SEO and the site build in a real browser on its own
  database, with prepared answers instead of a model. It covers revising, choosing, approving,
  the library, phones, and that a generated page cannot reach the studio's sign-in.
- `pnpm make-site`: one real four-page site from a real brief, on Claude Opus. 17 model calls,
  about 610,000 tokens. The browser found two faults and the agent repaired both. A person then
  found one the checks had missed: a decoration covering a word.
- Physics: free fall lands within 6 cm of the exact 4.91 m at 30, 60 and 144 frames a second, and eight
  stacked boxes stay standing and repeat exactly.
- The review of every page, the gate, repairs with screenshots and the search files are tested with prepared
  answers only. No real model has been through them yet, so their effect on quality, time and tokens is not known.
- PRISMIQ's own website is in `sites/prismiq`. The agents made its words and lower pages; its opening (glass that
  falls under real gravity while the light is traced through it) and the three designs below it were remade by hand
  after a person rejected the agents' version as cluttered. `pnpm tsx sites/prismiq/build.ts` writes it to
  `output/prismiq-website`. PRISMIQ's own browser checks find no fault in it.
- `pnpm shoot`: finished pages at six sizes, including tap targets and first-load weight.
- The public Supabase API was checked from outside and refuses access.

## Known limits

- **Model quality rests on very few real runs.** The first generated site looked generic, which led to the
  templates, the site kit and the reviewer. One good site does not show the next will be good.
- An imported page (`pnpm import-site`) has no parts to edit, so agents cannot revise it.
- **The build checks miss some faults a person sees**, such as a decoration over text, and they do
  not press buttons. Look at every page and try every control before approving.
- **Nobody can promise a ranking or an AI citation.** Suggested searches are guesses at wording,
  not measured demand. Rules for Bing and Copilot could not be confirmed, so they are left out.
- **A build now uses more tokens**, because every page is reviewed and repairs see pictures. A studio build may use
  seven times `RUN_TOKEN_BUDGET`. When that is not enough it stops, and goes on after the limit is raised.
- A refused site has no "deliver anyway". If the reviewer is wrong about a critical fault, ask for changes and say so.
- An invented street address without a number, or an invented name, is not found by code. Read the words before approving.
- The typefaces hold Latin letters only. A site in Arabic or Hindi gets the right language and direction, but the
  visitor's own typeface.
- Structured data for prices, events, articles and people is left out, because the brief has no fields for those facts.
- Generated contact forms check their fields but send nothing until they are connected.
- **Lessons are matched by words**, not meaning, so a lesson phrased differently can be missed.
- Direction previews show the opening only, and describe pictures and 3D instead of showing them.
- The studio shows the latest site only. Earlier ones stay in the database.
- **Brave Search** is tested against a stand-in only.
- The database connection is encrypted but does not verify Supabase's certificate.
- There is no password reset, no email verification and no way to invite people to a workspace.
- Anyone who can open the studio can create an account. It listens on this computer only;
  add an invitation step before hosting it.
- Deleting a project does not yet delete its screenshots from storage.
- The specification lists about 50 tables. Only those in use exist; the rest arrive with their phase.

## Next

1. One complete real build, compared with the measurements from before.
2. Run several different briefs and compare the sites with each other, not only with the rules.
3. Phase 5, the rest: press the controls, and test on a slow computer.
4. Phase 4, the rest: export to a framework, and a contact form that sends.
