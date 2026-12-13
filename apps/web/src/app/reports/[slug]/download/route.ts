import { reportHtml } from "@/server/reports";

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const slug = (await ctx.params).slug;
  const html = /^\d{4}-q[1-4]$/.test(slug) ? reportHtml(slug) : null;
  if (!html) return new Response("Not found", { status: 404 });
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": `attachment; filename="driftgauge-report-${slug}.html"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
