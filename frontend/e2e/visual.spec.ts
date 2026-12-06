import { expect, test } from "@playwright/test";

/**
 * Visual capture for comparison with the approved references. Screenshots are written to
 * test-results/visual/ and reviewed by eye against the Command Center reference (animated regions
 * such as the globe make strict pixel diffs meaningless). Also asserts there are no console errors.
 */
const PAGES = ["/", "/command", "/code-map", "/task-lab", "/evaluations", "/replay", "/insights", "/repositories", "/settings"];
const SIZES = [{ w: 1600, h: 900 }, { w: 1920, h: 1080 }, { w: 1366, h: 768 }];

for (const size of SIZES) {
  test(`visual capture ${size.w}x${size.h}`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/DevTools|favicon|Download the React/.test(m.text())) errors.push(m.text()); });
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.addInitScript(() => { sessionStorage.setItem("bc-intro", "1"); sessionStorage.setItem("bc-logo", "1"); });
    for (const path of PAGES) {
      if (size.w !== 1600 && !["/", "/command"].includes(path)) continue;
      await page.goto(path);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await page.waitForTimeout(path === "/command" ? 6500 : 2500);
      const name = path === "/" ? "landing" : path.slice(1);
      await page.screenshot({ path: `test-results/visual/${name}-${size.w}x${size.h}.png` });
    }
    expect(errors).toEqual([]);
  });
}
