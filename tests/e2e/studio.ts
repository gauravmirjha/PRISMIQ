import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { connect, storageFromEnv } from "@prismiq/database";
import { loadEnv, need, ROOT } from "../../scripts/env";

// pnpm e2e: drives the running studio as a new person, then deletes everything it made.
// Without a model key the run must stop with a clear reason after collecting real evidence.
loadEnv();
const BASE = "http://localhost:3100";
const out = path.join(ROOT, "output", "e2e");
await mkdir(out, { recursive: true });
const email = `e2e-${randomUUID()}@example.test`;
const check = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`Failed: ${what}`);
  console.log(`ok  ${what}`);
};
const browser = await chromium.launch();
const errors: string[] = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });

  await page.goto(BASE);
  check(page.url().endsWith("/sign-in"), "a visitor is sent to sign in");
  await shot("1-sign-in");
  await page.goto(`${BASE}/sign-up`);
  await page.getByLabel("Your name").fill("Test Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Use at least 10 characters").waitFor();
  check((await page.getByLabel("Email").inputValue()) === email, "a mistake keeps what was typed");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("heading", { name: "Projects" }).waitFor();
  const cookie = (await context.cookies()).find((c) => c.name === "prismiq_session");
  check(cookie?.httpOnly && cookie.sameSite === "Lax", "the session cookie is protected");

  await page.getByLabel("Project name").fill("PRISMIQ studio");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("heading", { name: "PRISMIQ studio" }).waitFor();
  const projectUrl = page.url();
  await page.getByLabel("Industry").fill("Creative software");
  await page.getByLabel("Reference sites").fill("not a url");
  await page.getByRole("button", { name: "Save brief" }).click();
  await page.getByText("Enter a full web address").waitFor();
  check((await page.getByLabel("Industry").inputValue()) === "Creative software", "a rejected brief keeps its text");
  await page.getByLabel("Reference sites").fill("https://ractrotech.com/\nhttps://linear.app/\nhttp://169.254.169.254/latest/meta-data");
  await page.getByRole("button", { name: "Save brief" }).click();
  await page.getByText("Saved as version 1").waitFor();
  await page.goto(`${projectUrl}/research`);
  await page.getByText("Research needs more from the brief").waitFor();
  check(true, "a partial brief saves but cannot start research");

  await page.goto(projectUrl);
  await page.getByLabel("Who it is for").fill("Designers and studio leads who run several client sites at once");
  await page.getByLabel("What the brand does").fill("A studio where specialised agents research, design, build and check websites");
  await page.getByLabel("Main goal of the site").fill("See what each agent is doing and decide what needs a person");
  await page.getByLabel("Pages needed").fill("Projects\nBrief\nResearch\nAgents");
  await page.getByRole("button", { name: "Save brief" }).click();
  await page.getByText("Saved as version 2").waitFor();
  await page.reload();
  check((await page.getByLabel("Pages needed").inputValue()).includes("Research"), "the brief survives a reload");
  await shot("2-brief");

  await page.goto(`${projectUrl}/research`);
  await page.getByRole("button", { name: "Start research" }).click();
  await page.getByRole("button", { name: "Cancel run" }).waitFor();
  await shot("3-working");
  await page.getByRole("heading", { name: "Sources" }).waitFor({ timeout: 90_000 });
  await page.getByRole("status").getByText(/Needs setup|Waiting for your approval/).waitFor({ timeout: 240_000 });
  check(await page.getByText("unsafe address").isVisible(), "a private address in the brief is refused");
  const images = page.locator("article img");
  check((await images.count()) === 4, "both public sites have desktop and phone images");
  for (const img of await images.all()) {
    await img.scrollIntoViewIfNeeded();
    await img.evaluate((el) => (el as HTMLImageElement).decode());
  }
  check(true, "screenshots load from private storage");
  const imageUrl = new URL((await images.first().getAttribute("src"))!, BASE).href;
  if (await page.getByText("No model is set up").first().isVisible()) console.log("ok  the run explains that no model is set up");
  await shot("4-research");
  for (const [name, p] of [["5-agents", "/agents"], ["6-settings", "/settings"], ["7-projects", "/"]] as const) {
    await page.goto(BASE + p);
    await shot(name);
  }
  await page.goto(`${BASE}/`);
  check(await page.getByText(/needs setup|waiting for your approval/i).first().isVisible(), "the dashboard says what each project needs");
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [name, p] of [["projects", BASE], ["brief", projectUrl], ["research", `${projectUrl}/research`], ["agents", `${BASE}/agents`]] as const) {
      await page.goto(p);
      check(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${name} fits a ${width}px screen`);
      if (width === 390) await shot(`mobile-${name}`);
    }
  }
  const outsider = await browser.newContext();
  check((await outsider.request.get(imageUrl)).status() === 404, "screenshots are hidden from people who are not signed in");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/sign-in");
  check(!(await context.cookies()).some((c) => c.name === "prismiq_session" && c.value), "signing out ends the session");
  check(errors.length === 0, `no browser errors ${errors.join(" | ")}`);
} finally {
  await browser.close();
  const sql = connect(need("DATABASE_SERVICE_URL"), 1);
  const files = await sql`select s.storage_key from reference_screenshots s join workspace_members m on m.workspace_id = s.workspace_id
    join users u on u.id = m.user_id where u.email = ${email}`;
  await storageFromEnv().remove(files.map((f) => f.storage_key));
  await sql`delete from workspaces where id in (select workspace_id from workspace_members m join users u on u.id = m.user_id where u.email = ${email})`;
  await sql`delete from users where email = ${email}`;
  await sql.end();
}
