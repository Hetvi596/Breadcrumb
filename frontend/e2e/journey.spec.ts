import { expect, test, type Page } from "@playwright/test";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const H = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN ?? "dev-local-token"}` };

async function noConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" && !/Download the React DevTools|favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

test("full user journey from landing page to exported insights", async ({ page, request }) => {
  test.setTimeout(900_000);
  const errors = await noConsoleErrors(page);
  // 1-2. open Breadcrumb and enter the workspace
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Every change leaves a trail/ })).toBeVisible();
  await page.getByRole("button", { name: /Enter Workspace/ }).click();
  await expect(page).toHaveURL(/\/command/);
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 5000 }).catch(() => undefined);

  // 3-4. load and analyse a repository (demo), wait until tasks are certified
  await page.goto("/repositories");
  await page.getByRole("button", { name: "Load demo workspace" }).click();
  await expect.poll(async () => {
    try {
      const repos = await (await request.get(`${API}/api/v1/repos`, { headers: H, timeout: 30_000 })).json();
      const demo = repos.find((r: { source: string }) => r.source === "demo");
      return demo && demo.status === "ready" && (demo.tasks.certified ?? 0) > 0;
    } catch {
      return false; // the API is busy certifying; a dropped poll is not a failure
    }
  }, { timeout: 600_000, intervals: [5000] }).toBe(true);

  // 5-6. code map and a data path
  await page.goto("/code-map");
  await expect(page.getByText("Order lifecycle")).toBeVisible();
  await page.getByText("Order lifecycle").click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible();

  // 7-8. generated, certified task with seven gates
  await page.goto("/task-lab");
  await expect(page.getByText("Certified").first()).toBeVisible();
  await expect(page.getByRole("img", { name: /Certification trail: 7 of 7 gates passed/ }).first()).toBeVisible({ timeout: 300_000 });

  // 9-11. run an agent (deterministic fixture adapter) and see layer scores
  await page.goto("/evaluations");
  const taskSelect = page.locator("#eval-task");
  await expect.poll(() => taskSelect.locator("option").count(), { timeout: 120_000 }).toBeGreaterThan(1);
  await taskSelect.selectOption({ index: 1 });
  await page.locator("#eval-agent").selectOption({ label: "Fixture · Call-chain explorer" });
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.getByText(/Task (not )?solved/)).toBeVisible({ timeout: 180_000 });
  await expect(page.getByText("Hidden tests").first()).toBeVisible();

  // 12-13. replay the execution and inspect a failed dependency
  await page.getByRole("link", { name: /Open replay for run/ }).click();
  await expect(page.getByText("Event timeline").first()).toBeVisible();
  await page.getByRole("button", { name: "Step forward" }).click();
  await page.getByLabel("Replay position").focus();
  await page.keyboard.press("End");
  await expect(page.getByText("Failure diagnosis").first()).toBeVisible();

  // 14-15. insights and export
  await page.goto("/insights");
  await expect(page.getByText(/What the evidence says/)).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  expect(errors).toEqual([]);
});

test("command center renders the codebase universe and widgets", async ({ page }) => {
  await page.goto("/command");
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 5000 }).catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Repository Overview" })).toBeVisible();
  await expect(page.getByRole("img", { name: /3D map/ })).toBeVisible({ timeout: 60_000 });
  for (const t of ["Code Map", "Evaluations", "Task Lab", "Agent Replay", "Insights"]) await expect(page.getByRole("heading", { name: t })).toBeVisible();
  await page.screenshot({ path: "test-results/command-center.png", fullPage: true });
});

test("pages have no horizontal overflow @responsive", async ({ page }) => {
  for (const path of ["/", "/command", "/code-map", "/task-lab", "/evaluations", "/replay", "/insights", "/repositories", "/settings"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
  }
});

test("keyboard users can reach navigation", async ({ page }) => {
  await page.goto("/command");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
});

test("redesigned interactions: capsules, profile menu, watch demo", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("bc-intro", "1"));
  await page.goto("/command");
  const routes = page.getByRole("button", { name: /^Routes: API layer/ });
  await expect(routes).toBeVisible({ timeout: 60_000 });
  await routes.hover();
  await expect(page.getByText(/click to inspect/)).toBeVisible();
  await routes.click();
  await expect(page).toHaveURL(/\/code-map\?layer=api/);
  await page.getByRole("button", { name: "Profile and workspace menu" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await page.goto("/");
  await page.getByRole("link", { name: /Watch Demo/ }).click();
  await expect(page).toHaveURL(/\/replay/);
  await expect(page.getByText("Event timeline").first()).toBeVisible({ timeout: 60_000 });
});

test("compact navigation on small screens @responsive", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/command");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Insights", exact: true }).click();
  await expect(page).toHaveURL(/\/insights/);
});
