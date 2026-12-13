"use client";

import { useState } from "react";

type Check = { id: string; ok: boolean; detail: string };
type Result = { valid: boolean; trusted: boolean | null; sha256: string | null; key_id: string | null; checks: Check[] };

const LABEL: Record<string, string> = { schema: "Bundle format", signature: "Ed25519 signature", signer: "Signer key id", summary: "Summary ↔ raw results", suite: "Probe-suite digest", trust: "Trusted signer" };

export function Verifier() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function verify(body = text) {
    setBusy(true);
    setError(null);
    try {
      JSON.parse(body);
    } catch {
      setBusy(false);
      setResult(null);
      setError("That is not valid JSON.");
      return;
    }
    const res = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      setResult(null);
      setError(json?.error?.message ?? "Verification failed.");
      return;
    }
    setResult(json);
  }

  async function loadSample() {
    const res = await fetch("/api/demo/bundle?model=sim/atlas-large");
    const t = JSON.stringify(await res.json(), null, 2);
    setText(t);
    setNote("Loaded a signed, SIMULATED bundle for sim/atlas-large (192 probe calls).");
    await verify(t);
  }

  async function tamper() {
    try {
      const b = JSON.parse(text);
      const r = b.results.find((x: { pass: boolean }) => !x.pass) ?? b.results[0];
      r.pass = !r.pass;
      r.failure = r.pass ? null : "tampered";
      const t = JSON.stringify(b, null, 2);
      setText(t);
      setNote(`Flipped the verdict of one probe result (${r.probe_id} #${r.rep}). Nothing else changed.`);
      await verify(t);
    } catch {
      setError("Load a bundle first.");
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) return setError("File is larger than 4 MB.");
    const t = await file.text();
    setText(t);
    setNote("Loaded " + file.name);
    await verify(t);
  }

  const overall = result ? (result.valid ? "VALID" : "INVALID") : null;
  return (
    <div className="grid gap-6 xl:grid-cols-[1.15fr_1fr]">
      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="load-sample" onClick={loadSample} className="rounded-[10px] bg-ink px-3.5 py-2 text-[13.5px] font-medium text-white hover:bg-ink/90">Load signed sample</button>
          <button type="button" data-testid="tamper" onClick={tamper} disabled={!text} className="rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2 text-[13.5px] font-medium text-red-700 hover:bg-red-100 disabled:opacity-40">Tamper with one result</button>
          <label className="cursor-pointer rounded-[10px] border border-line px-3.5 py-2 text-[13.5px] font-medium hover:bg-paper">
            Upload bundle…
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
        </div>
        <label htmlFor="bundle" className="mt-4 block text-[13px] font-medium text-sub">Result bundle JSON</label>
        <textarea id="bundle" data-testid="bundle-input" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder='{"schema":"driftgauge.bundle.v1", …}' className="mono mt-1.5 h-[380px] w-full resize-y rounded-xl border border-line bg-paper/60 p-3 text-[12px] leading-relaxed text-ink outline-none focus:border-link" />
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[12.5px] text-muted" aria-live="polite">{note}</p>
          <button type="button" data-testid="verify" onClick={() => verify()} disabled={!text || busy} className="rounded-[10px] bg-link px-4 py-2 text-[14px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40">{busy ? "Verifying…" : "Verify"}</button>
        </div>
      </section>
      <section aria-live="polite" className="rounded-2xl border border-line bg-surface p-5" data-testid="verify-result" data-overall={overall ?? "NONE"}>
        {!result && !error && <p className="text-[14px] text-muted">Load the signed sample or paste a bundle. Verification is stateless: nothing is stored.</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[14px] text-red-700">{error}</p>}
        {result && (
          <>
            <div className={"flex items-center gap-3 rounded-xl px-4 py-3 " + (result.valid ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800")}>
              <span className={"grid size-9 place-items-center rounded-full text-[18px] font-bold text-white " + (result.valid ? "bg-emerald-500" : "bg-red-500")} aria-hidden="true">{result.valid ? "✓" : "✕"}</span>
              <div><p className="text-[16px] font-semibold" data-testid="verify-status">{overall}</p><p className="text-[12.5px] opacity-80">{result.valid ? "Every byte and every statistic matches what was signed." : "This bundle was modified after signing or is malformed."}</p></div>
            </div>
            <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
              {result.checks.map((c) => (
                <li key={c.id} data-check={c.id} data-ok={c.ok ? "true" : "false"} className="flex items-start gap-3 px-4 py-3">
                  <span className={"mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white " + (c.ok ? "bg-emerald-500" : "bg-red-500")} aria-hidden="true">{c.ok ? "✓" : "✕"}</span>
                  <div className="min-w-0"><p className="text-[13.5px] font-medium">{LABEL[c.id] ?? c.id}</p><p className="mono break-words text-[11.5px] text-muted">{c.detail}</p></div>
                </li>
              ))}
            </ul>
            {result.sha256 && <p className="mono mt-3 break-all text-[11px] text-muted">sha256 {result.sha256}<br />signer {result.key_id}</p>}
          </>
        )}
      </section>
    </div>
  );
}
