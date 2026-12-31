import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { json } from "@prismiq/database";
import { DEPTH, emptyBrief, STYLE_IDS, STYLES } from "@prismiq/schemas";
import { chromium, type Page } from "playwright";
import { loadEnv, ROOT } from "../../scripts/env";
import { startPostgres } from "../../scripts/postgres";
import { prepareDatabase } from "../../scripts/prepare-database";
import { connect } from "@prismiq/database";
import { seedResearch } from "../support/database";
import { CONCEPTS, designAnswer, REQUIREMENTS, STRUCTURE, SYNTHESIS } from "../support/design-fixtures";
import { standInModel } from "../support/model";

// pnpm e2e:design: walks the design workflow in a browser. It has its own database, files, worker
// and studio, and a stand-in model with prepared answers, so it never touches real projects.
const PORT = 3101;
const PG_PORT = 54_390;
const BASE = `http://localhost:${PORT}`;
const out = path.join(ROOT, "output", "e2e-design");
await mkdir(out, { recursive: true });
const dir = await mkdtemp(path.join(os.tmpdir(), "prismiq-design-"));
// The person picks direction B below, so the prepared site has to use B's typefaces.
const type = CONCEPTS.concepts[1]!.tokens.type;
const inB = { ...STRUCTURE, css: STRUCTURE.css.replace("Bricolage Grotesque Variable", `${type.display} Variable`).replace("Hanken Grotesk Variable", `${type.text} Variable`) };
const model = await standInModel((prompt) => (prompt.startsWith("Design the structure") ? inB : designAnswer(prompt)));
const pg = await startPostgres({ dir: path.join(dir, "pg"), port: PG_PORT, password: "test-owner-password", flags: ["-c", "fsync=off"] });
// Set before .env is read: values that exist already are kept, even empty ones.
Object.assign(process.env, model.env, {
  DATABASE_SERVICE_URL: pg.url(), DATABASE_URL: pg.url("prismiq_app", "test-studio-password"),
  LOCAL_POSTGRES_PORT: "", SUPABASE_URL: "", SUPABASE_SECRET_KEY: "", STORAGE_DIR: path.join(dir, "files"),
  ANTHROPIC_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "", OPENROUTER_API_KEY: "", CLAUDE_CODE: "", BRAVE_SEARCH_API_KEY: "",
});
loadEnv();
await prepareDatabase();
const sql = connect(pg.url(), 2);
const studio = path.join(ROOT, "apps", "studio");
const children = [
  spawn(process.execPath, ["--import", "tsx", path.join(ROOT, "apps", "worker", "src", "main.ts")], { cwd: ROOT, stdio: "inherit" }),
  spawn(process.execPath, [path.join(studio, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "localhost", "-p", String(PORT)], { cwd: studio, stdio: "ignore" }),
];
const check = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`Failed: ${what}`);
  console.log(`ok  ${what}`);
};
const browser = await chromium.launch();
const errors: string[] = [];
async function sound(page: Page, name: string) {
  await page.evaluate("document.fonts.ready");
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  check(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${name} never scrolls sideways`);
  // A previewed site is a document of its own, and the build has already checked it.
  const { violations } = await new AxeBuilder({ page }).exclude("iframe").analyze();
  check(violations.length === 0, `${name} accessibility ${violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`).join("; ")}`);
}
try {
  for (let i = 0; !(await fetch(`${BASE}/sign-in`).then((r) => r.ok, () => false)); i++) {
    if (i > 60) throw new Error("The studio did not start");
    await new Promise((r) => setTimeout(r, 500));
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}/sign-up`);
  await page.getByLabel("Your name").fill("Test Person");
  await page.getByLabel("Email").fill("design@example.test");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Project name").fill("Harbour pottery (test)");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("heading", { name: "Harbour pottery (test)" }).waitFor();
  const project = page.url();
  await page.goto(`${project}/design`);
  await page.getByText("Design builds on approved research").waitFor();
  check((await page.getByRole("button", { name: "Start design" }).count()) === 0, "design cannot start without approved research");

  // How the person wants it to look: opened, chosen, saved and still there after a reload.
  const card = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
  check((await page.getByRole("link", { name: /Open it and try it/ }).count()) === STYLE_IDS.length, "every style is shown with a picture and a live template");
  const popup = context.waitForEvent("page");
  await card(STYLES.pith.name).getByRole("link", { name: /Open it and try it/ }).click();
  const template = await popup;
  await template.locator("h1").waitFor();
  check((await template.evaluate(() => { try { return document.cookie + localStorage.length; } catch { return "sealed"; } })) === "sealed", "a style template opens, sealed off from the studio");
  await template.close();
  await card(STYLES.pith.name).getByText("I like this").click();
  await card(STYLES.moths.name).getByText("Not for us").click();
  await page.getByLabel(DEPTH.flat).check();
  await page.getByLabel("In your own words").fill("Never use purple");
  await page.getByRole("button", { name: "Save choices" }).click();
  await page.getByText("Saved. The next design follows these choices").waitFor();
  await page.reload();
  check(await card(STYLES.pith.name).getByLabel("I like this").isChecked() && await page.getByLabel(DEPTH.flat).isChecked(), "the choices are saved");
  await page.evaluate(async () => { for (const i of document.images) { i.loading = "eager"; await i.decode(); } });
  await sound(page, "0-styles");
  await page.setViewportSize({ width: 390, height: 844 });
  await sound(page, "0-styles-phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  const projectId = project.split("/").at(-1)!;
  const [p] = await sql`select workspace_id, created_by from projects where id = ${projectId}`;
  const brief = { ...emptyBrief(), industry: "Ceramics", primaryGoal: "Fill evening classes", domain: "https://harbour-pottery.co.uk", location: "The Quay, Whitby" };
  const [b] = await sql`insert into project_briefs (workspace_id, project_id, version, content, created_by)
    values (${p!.workspace_id}, ${projectId}, 2, ${json(sql, brief)}, ${p!.created_by}) returning id`;
  await seedResearch(sql, { workspaceId: p!.workspace_id, projectId, briefId: b!.id, userId: p!.created_by }, { requirements: REQUIREMENTS, synthesis: SYNTHESIS });

  await page.reload();
  await page.getByRole("button", { name: "Start design" }).click();
  await page.getByRole("heading", { name: "Three directions" }).waitFor({ timeout: 60_000 });
  await page.getByRole("status").getByText("Waiting for your approval").waitFor({ timeout: 30_000 });
  check((await page.locator(".specimen").count()) === 3, "three directions are drawn");
  const asked = model.prompts.find((x) => x.startsWith("Propose three"))!;
  check([STYLES.pith.name, STYLES.moths.name, "Never use purple"].every((x) => asked.includes(x)), "the choices reach the Creative Director");
  const faces = await page.locator(".sp-h:first-of-type").evaluateAll(async (all) => {
    await document.fonts.ready;
    const loaded = new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', "")));
    return [...new Set(all.map((e) => getComputedStyle(e).fontFamily.split(",")[0]!.replaceAll('"', "")))].filter((f) => loaded.has(f));
  });
  check(faces.length === 3, `each uses its own typeface (${faces.join(", ")})`);
  await page.getByText("One reusable lesson is waiting").waitFor();
  await sound(page, "1-choose");
  for (const [i, s] of (await page.locator(".specimen").all()).entries()) await s.screenshot({ path: path.join(out, `specimen-${"ABC"[i]}.png`) });

  await page.getByRole("button", { name: "Choose direction" }).click();
  await page.getByText("Pick one of the three directions first").waitFor();
  check(true, "choosing nothing is explained, not recorded");
  await page.getByLabel(/^Note/).fill("Mix A with the type from C");
  await page.getByRole("button", { name: "Ask for changes or a mix" }).click();
  await page.waitForFunction(() => !document.querySelector('input[name="choice"]'), null, { timeout: 30_000 });
  await page.locator('input[name="choice"][value="B"]').waitFor({ timeout: 60_000 });
  check(model.prompts.some((x) => x.includes("Mix A with the type from C")), "the note reaches the Creative Director");
  await page.locator('input[name="choice"][value="B"]').check();
  await page.getByRole("button", { name: "Choose direction" }).click();
  await page.getByRole("heading", { name: "Chosen direction" }).waitFor({ timeout: 30_000 });
  const [d] = await sql`select content from artifacts where project_id = ${projectId} and kind = 'direction'`;
  check(d?.content.concept.key === "B" && d.content.chosenBy === "person", "the choice is saved as the person's");
  await page.getByRole("status").getByText("Finished").waitFor({ timeout: 15_000 }).catch(() => {});
  await page.getByText("Reasoning, tokens and risks").first().click();
  await page.locator("summary", { hasText: "Page plan" }).click();
  await sound(page, "2-chosen");
  await page.setViewportSize({ width: 390, height: 844 });
  await sound(page, "3-phone");

  // Content and SEO: words, then the search plan, then a person's approval.
  await page.goto(`${project}/build`);
  await page.getByText("The site is built from the approved words").waitFor();
  check((await page.getByRole("button", { name: "Build the site" }).count()) === 0, "a site cannot be built before its words are approved");
  await page.goto(`${project}/seo`);
  await page.getByLabel("Site address").fill("http://10.0.0.1/");
  await page.getByRole("button", { name: "Check site" }).click();
  await page.locator("main").getByText(/could not be checked/).waitFor({ timeout: 40_000 });
  check(true, "a private address is refused with a reason");
  await page.getByRole("button", { name: "Write content and search plan" }).click();
  await page.getByRole("heading", { name: "Only you can supply these" }).waitFor({ timeout: 60_000 });
  await page.getByRole("heading", { name: "Being cited by AI assistants" }).waitFor({ timeout: 60_000 });
  await page.getByRole("status").getByText("Waiting for your approval").waitFor({ timeout: 30_000 });
  await sound(page, "6-seo-phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("summary", { hasText: "robots.txt" }).click();
  check(/User-agent: GPTBot[^]*Disallow: \/\s/.test(await page.locator("pre").first().innerText()), "robots.txt shows the training choice");
  await sound(page, "7-seo");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("link", { name: "Go to the site" }).click();

  // The site: built, tested in a browser by the worker, and shown sealed off from the studio.
  const words = await sql`select content ->> 'language' as language from artifacts where project_id = ${projectId} and kind = 'content'`;
  check(words.length > 0 && words.every((w) => w.language === "en"), "the words remember their language");
  const newBrief = (language: string) => sql`insert into project_briefs (workspace_id, project_id, version, content, created_by)
    select workspace_id, project_id, version + 1, jsonb_set(content, '{language}', to_jsonb(${language}::text)), created_by from project_briefs where project_id = ${projectId} order by version desc limit 1`;
  await newBrief("de");
  await page.getByRole("button", { name: "Build the site" }).click();
  await page.getByRole("alert").getByText(/The words are in English, but the brief now asks for German/).waitFor();
  check((await sql`select 1 from workflow_runs where project_id = ${projectId} and kind = 'build'`).length === 0, "a build in the wrong language does not start");
  await newBrief("en");
  await page.getByRole("button", { name: "Build the site" }).click();
  await page.getByRole("heading", { name: "No faults found" }).or(page.getByText("Stopped by a problem")).first().waitFor({ timeout: 120_000 });
  check(await page.getByRole("heading", { name: "No faults found" }).isVisible(), "the site is built and passes its own checks");
  await page.getByRole("heading", { name: "What the reviewing agent saw" }).waitFor({ timeout: 60_000 });
  check(true, "a second agent judged the screenshots");
  await page.frameLocator("iframe").getByRole("heading", { level: 1, name: "What the kiln is doing this week" }).waitFor();
  check(true, "the finished home page is shown in the studio");
  await sound(page, "8-site");
  const inside = page.frames().find((f) => f.url().includes("/sites/"))!;
  const SEALED = "(() => { try { return document.cookie + localStorage.length } catch { return 'sealed' } })()";
  check((await inside.evaluate(SEALED)) === "sealed", "a generated page cannot read the studio's cookies or storage");
  const address = inside.url();
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Open the site" }).click();
  const tab = await opened;
  await tab.getByRole("link", { name: "Classes", exact: true }).click();
  await tab.getByRole("heading", { level: 1, name: "Find a class" }).waitFor();
  check(true, "links between the pages work in their own tab");
  check((await tab.evaluate(SEALED)) === "sealed", "it is sealed off in its own tab too");
  await tab.close();
  check((await fetch(address)).status === 404, "someone who is not signed in cannot open it");
  await page.getByRole("link", { name: "Phone", exact: true }).click();
  await page.waitForURL(/size=phone/);
  check((await page.locator("iframe").boundingBox())!.width <= 392, "the phone view is phone sized");
  await page.setViewportSize({ width: 390, height: 844 });
  await sound(page, "9-site-phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  const [robots, sitemap] = await Promise.all(["robots.txt", "sitemap.xml"].map(async (f) => (await context.request.get(new URL(f, address).href)).text()));
  check(robots!.includes("Sitemap: https://harbour-pottery.co.uk/sitemap.xml") && sitemap!.includes("<loc>https://harbour-pottery.co.uk/classes/</loc>"), "the site carries its own robots.txt and sitemap");

  // Another domain in the brief: the old files may not be approved, and new ones are made without a model.
  await page.goto(project);
  await page.getByLabel("Domain of the site").fill("example.com");
  await page.getByRole("button", { name: "Save brief" }).click();
  await page.getByText("Enter only the real domain").waitFor();
  await page.getByLabel("Domain of the site").fill("whitby-pots.co.uk");
  await page.getByRole("button", { name: "Save brief" }).click();
  await page.getByText(/Saved as version/).waitFor();
  await sound(page, "9-brief");
  await page.goto(`${project}/build`);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("alert").getByText(/cannot be approved yet/).waitFor();
  check(true, "a site with an old domain cannot be approved");
  const calls = model.prompts.length;
  await page.getByRole("button", { name: "Use the new details" }).click();
  // The button changes its words at once, so wait for the work itself: both new steps done, and the run waiting again.
  const renewed = async () => (await sql`select r.status, (select count(*)::int from agent_tasks t where t.run_id = r.id and t.key in ('finish-r2', 'gate-r2') and t.status = 'succeeded') as done
    from workflow_runs r where r.project_id = ${projectId} and r.kind = 'build' order by r.created_at desc limit 1`)[0]!;
  for (let i = 0; i < 60 && !((await renewed()).done === 2 && (await renewed()).status === "waiting_for_approval"); i++) await page.waitForTimeout(500);
  check((await renewed()).done === 2 && model.prompts.length === calls, "the new domain is written in without asking a model");
  const newest = await sql`select content from artifacts where project_id = ${projectId} and kind = 'site' order by created_at desc limit 1`;
  check(newest[0]!.content.place.domain === "https://whitby-pots.co.uk", "the newest site names the new domain");
  await page.reload();
  check((await page.getByRole("button", { name: "Use the new details" }).count()) === 0, "the notice goes away when the site is up to date");

  // A critical fault holds the site back, on the screen and on the server.
  const [b1] = await sql`select run_id, task_id, content from artifacts where project_id = ${projectId} and kind = 'tickets' order by created_at desc limit 1`;
  const ticket = { id: "T1", part: "shared", page: "home", where: "home at 390 px", seen: "The words cannot be read", fix: "Use dark ink", severity: "critical", foundBy: { task: "review", agent: "x" }, evidence: [], owner: "frontend-builder", status: "repaired", history: [] };
  const setTickets = (tickets: unknown[]) => sql`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by) values (${p!.workspace_id}, ${projectId}, ${b1!.run_id}, ${b1!.task_id}, 'tickets', ${json(sql, { tickets })}, 'test')`;
  await setTickets([ticket]);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("alert").getByText(/Critical fault T1 is not solved/).waitFor();
  check((await sql`select status from agent_tasks where run_id = ${b1!.run_id} and kind = 'approval'`).every((t) => t.status === "waiting_for_approval"), "a critical fault cannot be approved away");
  await setTickets([{ ...ticket, status: "closed" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("status").getByText("Finished").waitFor({ timeout: 20_000 });
  check(true, "the site can be approved");

  // A finished page made elsewhere can be put in the project, and earlier sites are kept.
  const imported = path.join(ROOT, "apps", "studio", "public", "styles", "machine", "index.html");
  const code = await new Promise((r) => spawn(process.execPath, ["--import", "tsx", path.join(ROOT, "scripts", "import-site.ts"), projectId, imported], { cwd: ROOT, stdio: "inherit" }).once("exit", r));
  check(code === 0, "a finished page passes the checks and is added");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${project}/build`);
  await page.frameLocator("iframe").getByRole("heading", { level: 1, name: "We build everything behind the button" }).waitFor();
  await page.waitForTimeout(3000);
  await sound(page, "10-imported");
  check((await sql`select count(*)::int as n from artifacts where project_id = ${projectId} and kind = 'site'`)[0]!.n > 1, "the earlier site is still there");

  await page.getByRole("link", { name: "Guide", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "How we design websites: skills, tools and checks" }).waitFor();
  check((await page.locator("main table").count()) === 3 && (await page.getByRole("checkbox").count()) === 11, "the design guide shows its tables and checklist");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy the prompt" }).click();
  await page.getByText("Copied").waitFor();
  check((await page.evaluate(() => navigator.clipboard.readText())).startsWith("Design a website for [type of business]"), "the prompt can be copied");
  await sound(page, "11-guide");
  await page.setViewportSize({ width: 390, height: 844 });
  await sound(page, "11-guide-phone");

  await page.goto(`${BASE}/library`);
  await sound(page, "4-library-phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  const lesson = page.getByRole("listitem").filter({ hasText: "Put availability before the story" });
  check(await lesson.getByRole("button", { name: /^Approve/ }).isVisible(), "a new lesson waits for a person");
  await sound(page, "5-library");
  await lesson.getByRole("button", { name: /^Approve/ }).click();
  await page.getByRole("heading", { name: "Learned in your projects" }).waitFor();
  check((await sql`select reviewed_by from knowledge_items where status = 'approved' and workspace_id is not null`).length === 1, "approval is recorded");
  await page.getByText("Put availability before the story").click();
  check(await lesson.getByRole("button", { name: /^Reject/ }).filter({ hasText: "Withdraw" }).isVisible(), "an approved lesson can be withdrawn");
  await page.getByLabel("Search lessons").fill("phone number five seconds");
  await page.keyboard.press("Enter");
  await page.waitForURL(/q=/);
  check((await page.locator("main li h3").count()) > 0, "search finds a house rule");
  await page.goto(BASE);
  await page.getByText(/Site: /).waitFor();
  check((await page.locator(`a[href="/projects/${projectId}/build"]`).count()) > 0, "the dashboard opens the latest work");
  check(errors.length === 0, `no browser errors ${errors.join("; ")}`);
} catch (e) {
  // Say what the person would have seen, not only which step timed out.
  const [last] = browser.contexts().flatMap((c) => c.pages());
  await last?.screenshot({ path: path.join(out, "failed.png"), fullPage: true }).catch(() => {});
  for (const x of await sql`select type, message from execution_events order by id desc limit 6`) console.error(`${x.type}: ${x.message.slice(0, 700)}`);
  throw e;
} finally {
  await browser.close();
  for (const c of children) c.kill();
  await Promise.all(children.map((c) => (c.exitCode === null && c.signalCode === null ? new Promise((r) => c.once("exit", r)) : null)));
  await sql.end();
  await model.close();
  await pg.stop();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
