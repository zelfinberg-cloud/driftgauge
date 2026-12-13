import { expect, shot, test } from "./fixtures";

test.describe.serial("DriftGauge web", () => {
  test("landing: hero, live demo chart, install command and pricing", async ({ page, guard }) => {
    void guard;
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    expect(res?.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your model changed last Tuesday.");
    await expect(page.getByTestId("install-command")).toContainText("npx @driftgauge/cli run --provider openai");
    await expect(page.getByTestId("pricing")).toContainText("$199");
    await expect(page.getByTestId("pricing")).toContainText("$499");
    await expect(page.locator("svg.dg-chart").first()).toBeVisible();
    await expect(page.getByText("Simulated demo data", { exact: false }).first()).toBeVisible();
    await shot(page, "landing");
  });

  test("dashboard: KPIs, fleet chart, metric tabs, scorecards, heatmap", async ({ page, guard }) => {
    void guard;
    await page.goto("/");
    await page.getByTestId("open-dashboard").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId("sim-banner")).toBeVisible();
    await expect(page.getByTestId("kpi-models")).toContainText("8");
    await expect(page.getByTestId("kpi-open")).toContainText("6");
    await expect(page.getByTestId("fleet-chart").locator("g[data-series]")).toHaveCount(8);
    await expect(page.getByTestId("scorecards").locator("tbody tr")).toHaveCount(8);
    await expect(page.getByTestId("heatmap")).toBeVisible();
    await shot(page, "dashboard");
    await page.getByTestId("metric-tabs").getByRole("link", { name: "p99" }).click();
    await expect(page).toHaveURL(/metric=p99/);
    await expect(page.getByTestId("fleet-chart-card")).toContainText("Tail latency (p99)");
  });

  test("model scorecard: grade, CIs, incidents, charts, bundles", async ({ page, guard }) => {
    void guard;
    await page.goto("/dashboard");
    await page.getByTestId("scorecards").getByRole("link", { name: "Atlas Large" }).click();
    await expect(page).toHaveURL(/\/models\/sim\/atlas-large$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Atlas Large");
    await expect(page.getByTestId("model-grade")).toContainText("B");
    await expect(page.getByTestId("metric-cards")).toContainText("95% CI");
    await expect(page.getByText("Structured output validity fell", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("demo key (simulated)")).toBeVisible();
    await shot(page, "model");
  });

  test("incident timeline with statistical evidence and filter", async ({ page, guard }) => {
    void guard;
    await page.goto("/incidents");
    await expect(page.getByTestId("incident-card")).toHaveCount(8);
    await expect(page.getByTestId("incident-card").first()).toContainText("Effect (95% CI)");
    await shot(page, "incidents");
    await page.getByRole("link", { name: "Open only" }).click();
    await expect(page).toHaveURL(/status=open/);
    await expect(page.getByTestId("incident-card")).toHaveCount(6);
  });

  test("quarterly report: list, render, download", async ({ page, guard }) => {
    void guard;
    await page.goto("/reports");
    await expect(page.getByTestId("report-list").locator("a")).toHaveCount(2);
    await page.getByRole("link", { name: /Q4 2026/ }).click();
    await expect(page).toHaveURL(/\/reports\/2026-q4$/);
    await expect(page.getByTestId("report-body")).toContainText("Key findings");
    await expect(page.getByTestId("report-body")).toContainText("Methodology");
    await expect(page.getByTestId("report-body").locator("svg")).toHaveCount(6);
    await shot(page, "report");
    const dl = await page.request.get("/reports/2026-q4/download");
    expect(dl.status()).toBe(200);
    expect(dl.headers()["content-disposition"]).toContain("attachment");
  });

  test("verify: signed sample is VALID; a one-field tamper is INVALID", async ({ page, guard }) => {
    void guard;
    await page.goto("/verify");
    await page.getByTestId("load-sample").click();
    await expect(page.getByTestId("verify-result")).toHaveAttribute("data-overall", "VALID");
    await expect(page.locator('[data-check="summary"]')).toHaveAttribute("data-ok", "true");
    await shot(page, "verify");
    await page.getByTestId("tamper").click();
    await expect(page.getByTestId("verify-result")).toHaveAttribute("data-overall", "INVALID");
    await expect(page.locator('[data-check="signature"]')).toHaveAttribute("data-ok", "false");
    await expect(page.locator('[data-check="summary"]')).toHaveAttribute("data-ok", "false");
  });

  test("settings: create an API key (shown once); checkout returns 503 until Paddle is configured", async ({ page, guard }) => {
    guard.allow(/api\/billing\/checkout/);
    guard.allow(/503/);
    await page.goto("/settings");
    await page.getByTestId("key-name").fill("ci-nightly");
    await page.getByTestId("create-key").click();
    await expect(page.getByTestId("new-key")).toContainText("dg_live_");
    await expect(page.getByTestId("key-list")).toContainText("ci-nightly");
    await page.getByTestId("checkout-team").click();
    await expect(page.getByTestId("checkout-msg-team")).toContainText("Billing is not configured");
    await shot(page, "settings");
    const key = (await page.getByTestId("new-key").locator("p.mono").innerText()).trim();
    const models = await page.request.get("/api/v1/models", { headers: { authorization: "Bearer " + key } });
    expect(models.status()).toBe(200);
    expect((await models.json()).data).toHaveLength(8);
  });

  test("responsive: mobile dashboard has navigation and no horizontal overflow", async ({ page, guard }) => {
    void guard;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await expect(page.getByRole("navigation", { name: "Primary" }).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.goto("/");
    const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow2).toBeLessThanOrEqual(1);
  });

  test("accessibility basics on every page", async ({ page, guard }) => {
    guard.allow(/does-not-exist/);
    guard.allow(/status of 404/);
    for (const path of ["/", "/dashboard", "/models/sim/cobalt-pro", "/incidents", "/reports", "/reports/2026-q3", "/verify", "/settings"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("h1")).toHaveCount(1);
      const unlabeled = await page.evaluate(() => [...document.querySelectorAll("svg[role=img]")].filter((s) => !s.getAttribute("aria-labelledby") && !s.getAttribute("aria-label")).length);
      expect(unlabeled, path).toBe(0);
      const missingAlt = await page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).length);
      expect(missingAlt, path).toBe(0);
    }
    const missing = await page.goto("/models/does-not-exist");
    expect(missing?.status()).toBe(404);
  });
});
