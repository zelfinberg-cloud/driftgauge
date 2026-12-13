"use client";

import { useState } from "react";

type Key = { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null };

export function ApiKeys({ initial }: { initial: Key[] }) {
  const [keys, setKeys] = useState(initial);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const json = await res.json();
    if (!res.ok) return setError(json?.error?.message ?? "Could not create key.");
    setCreated(json.key);
    setName("");
    setKeys([{ id: json.id, name: json.name, prefix: json.prefix, created_at: json.created_at, last_used_at: null, revoked_at: null }, ...keys]);
  }

  async function revoke(id: string) {
    const res = await fetch("/api/keys/" + id, { method: "DELETE" });
    if (res.ok) setKeys(keys.map((k) => (k.id === id ? { ...k, revoked_at: new Date().toISOString() } : k)));
  }

  return (
    <div>
      <form onSubmit={create} className="flex flex-wrap gap-2">
        <label htmlFor="key-name" className="sr-only">Key name</label>
        <input id="key-name" data-testid="key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. ci-nightly" maxLength={60} className="min-w-[220px] flex-1 rounded-[10px] border border-line px-3 py-2 text-[14px] outline-none focus:border-link" />
        <button type="submit" data-testid="create-key" disabled={!name.trim()} className="rounded-[10px] bg-ink px-4 py-2 text-[14px] font-medium text-white disabled:opacity-40">Create key</button>
      </form>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
      {created && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3" data-testid="new-key">
          <p className="text-[13px] font-medium text-emerald-800">Copy this key now — it is shown once and stored only as a SHA-256 hash.</p>
          <p className="mono mt-1 break-all text-[12.5px] text-emerald-900">{created}</p>
        </div>
      )}
      <ul className="mt-4 divide-y divide-line rounded-xl border border-line" data-testid="key-list">
        {keys.length === 0 && <li className="px-4 py-3 text-[13.5px] text-muted">No API keys yet.</li>}
        {keys.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div><p className="text-[14px] font-medium">{k.name}</p><p className="mono text-[11.5px] text-muted">{k.prefix}… · created {k.created_at.slice(0, 10)}{k.last_used_at ? " · used " + k.last_used_at.slice(0, 10) : ""}</p></div>
            {k.revoked_at ? <span className="text-[12.5px] text-muted">Revoked</span> : <button type="button" onClick={() => revoke(k.id)} className="rounded-lg border border-line px-2.5 py-1 text-[12.5px] font-medium text-red-700 hover:bg-red-50">Revoke</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
