import { describe, expect, it } from "vitest";
import { generateDemoFleet } from "../src/demo.js";
import { renderReportHtml, windowReport } from "../src/report.js";
import { lineChart, sparkline, esc } from "../src/svg.js";

describe("report generator", () => {
  const fleet = generateDemoFleet();
  const input = windowReport({ title: "Q4 2026", slug: "2026-q4", simulated: true, models: fleet.models, days: fleet.days, incidents: fleet.incidents, generatedAt: "2026-12-14T00:00:00Z" }, "2026-10-01", "2026-12-13");
  const html = renderReportHtml(input);
  it("is a self-contained, script-free document with a simulated-data banner", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("Simulated data.");
    expect((html.match(/<svg /g) ?? []).length).toBe(6);
    expect(html).toContain("Atlas Large");
  });
  it("windows days and incidents", () => {
    expect(input.days["sim/atlas-large"]![0]!.day).toBe("2026-10-01");
    expect(input.incidents.every((i) => i.start_day >= "2026-10-01")).toBe(true);
    expect(input.incidents.some((i) => i.model === "sim/relay-auto")).toBe(false);
  });
  it("escapes text and renders charts", () => {
    expect(esc("<a&\"'>")).toBe("&lt;a&amp;&quot;&#39;&gt;");
    const svg = lineChart([{ id: "s", label: "<x>", color: "#000", points: [{ x: 0, y: 1, lo: 0.5, hi: 1.5 }, { x: 1, y: 2, lo: 1.5, hi: 2.5 }] }], { id: "c", title: "T", xLabels: ["a", "b"], yFormat: String, markers: [{ x: 1, label: "m" }] });
    expect(svg).toContain("&lt;x&gt;");
    expect(svg).toContain("<polygon");
    expect(sparkline([1, 2, 3], { label: "s" })).toContain("polyline");
  });
});
