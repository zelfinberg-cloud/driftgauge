/** Dependency-free, server-renderable SVG charts shared by the report generator and the web app. */

export const PALETTE = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#0d9488", "#65a30d", "#0891b2", "#ca8a04"];

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export interface ChartPoint {
  x: number;
  y: number;
  lo?: number;
  hi?: number;
}

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: ChartPoint[];
  emphasis?: boolean;
}

export interface ChartMarker {
  x: number;
  label: string;
  color?: string;
}

export interface ChartOptions {
  id: string;
  title: string;
  desc?: string;
  width?: number;
  height?: number;
  xLabels: string[];
  yFormat: (v: number) => string;
  yMin?: number;
  yMax?: number;
  markers?: ChartMarker[];
  dark?: boolean;
}

function niceStep(range: number, target: number): number {
  const raw = range / Math.max(target, 1);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** Multi-series line chart with optional confidence bands and vertical incident markers. */
export function lineChart(series: ChartSeries[], o: ChartOptions): string {
  const W = o.width ?? 920;
  const H = o.height ?? 280;
  const L = 56;
  const R = 14;
  const T = 18;
  const B = 30;
  const all = series.flatMap((s) => s.points.flatMap((p) => [p.y, p.lo ?? p.y, p.hi ?? p.y]));
  let yMin = o.yMin ?? Math.min(...all);
  let yMax = o.yMax ?? Math.max(...all);
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    yMin = 0;
    yMax = 1;
  }
  if (yMax - yMin < 1e-9) yMax = yMin + 1;
  const step = niceStep(yMax - yMin, 4);
  if (o.yMin === undefined) yMin = Math.floor(yMin / step) * step;
  if (o.yMax === undefined) yMax = Math.ceil(yMax / step) * step;
  const n = Math.max(1, o.xLabels.length - 1);
  const sx = (x: number) => L + (x / n) * (W - L - R);
  const sy = (y: number) => T + (1 - (Math.min(Math.max(y, yMin), yMax) - yMin) / (yMax - yMin)) * (H - T - B);
  const grid = o.dark ? "#2a3a53" : "#e6eaf1";
  const text = o.dark ? "#8a9ab0" : "#6b7789";
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-labelledby="${o.id}-t ${o.id}-d" class="dg-chart" preserveAspectRatio="xMidYMid meet" font-family="Inter, ui-sans-serif, system-ui, sans-serif">`);
  parts.push(`<title id="${o.id}-t">${esc(o.title)}</title><desc id="${o.id}-d">${esc(o.desc ?? o.title)}</desc>`);
  for (let v = yMin; v <= yMax + step / 1000; v += step) {
    const y = f1(sy(v));
    parts.push(`<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${grid}" stroke-width="1"/>`);
    parts.push(`<text x="${L - 8}" y="${y}" dy="4" text-anchor="end" font-size="11" fill="${text}">${esc(o.yFormat(v))}</text>`);
  }
  const ticks = Math.min(6, o.xLabels.length);
  for (let i = 0; i < ticks; i++) {
    const idx = Math.round((i / Math.max(ticks - 1, 1)) * n);
    const anchor = i === 0 ? "start" : i === ticks - 1 ? "end" : "middle";
    parts.push(`<text x="${f1(sx(idx))}" y="${H - 8}" text-anchor="${anchor}" font-size="11" fill="${text}">${esc(o.xLabels[idx] ?? "")}</text>`);
  }
  for (const mk of o.markers ?? []) {
    const x = f1(sx(mk.x));
    const c = mk.color ?? "#ef4444";
    parts.push(`<g><title>${esc(mk.label)}</title><line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="${c}" stroke-width="1.25" stroke-dasharray="3 3" opacity="0.85"/><circle cx="${x}" cy="${T + 3}" r="3.5" fill="${c}"/></g>`);
  }
  for (const s of series) {
    const band = s.points.filter((p) => p.lo !== undefined && p.hi !== undefined);
    if (band.length > 1) {
      const top = band.map((p) => `${f1(sx(p.x))},${f1(sy(p.hi!))}`);
      const bottom = [...band].reverse().map((p) => `${f1(sx(p.x))},${f1(sy(p.lo!))}`);
      parts.push(`<polygon points="${[...top, ...bottom].join(" ")}" fill="${s.color}" opacity="0.13"/>`);
    }
  }
  for (const s of series) {
    if (!s.points.length) continue;
    const d = s.points.map((p, i) => `${i ? "L" : "M"}${f1(sx(p.x))} ${f1(sy(p.y))}`).join("");
    const last = s.points[s.points.length - 1]!;
    parts.push(`<g data-series="${esc(s.id)}"><title>${esc(s.label)}: latest ${esc(o.yFormat(last.y))}</title><path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.emphasis ? 2.4 : 1.6}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${f1(sx(last.x))}" cy="${f1(sy(last.y))}" r="3" fill="${s.color}"/></g>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

/** Tiny inline trend line. */
export function sparkline(values: number[], o: { width?: number; height?: number; color?: string; label: string }): string {
  const W = o.width ?? 120;
  const H = o.height ?? 30;
  if (!values.length) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${f1((i / Math.max(values.length - 1, 1)) * (W - 4) + 2)},${f1(H - 3 - ((v - min) / span) * (H - 6))}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.label)}"><polyline points="${pts.join(" ")}" fill="none" stroke="${o.color ?? "#2563eb"}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}

/** Centred moving average over a window (used to de-noise daily series for charts only — never for detection). */
export function rolling(values: number[], window = 7): number[] {
  return values.map((_, i) => {
    const from = Math.max(0, i - window + 1);
    const slice = values.slice(from, i + 1);
    return slice.reduce((s, v) => s + v, 0) / slice.length;
  });
}
