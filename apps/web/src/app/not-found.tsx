import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-6">
      <div className="max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
        <p className="mono text-[12px] uppercase tracking-[0.16em] text-muted">404</p>
        <p className="mt-2 text-[20px] font-semibold">Nothing measured here</p>
        <p className="mt-2 text-[14px] text-muted">That model, incident or report does not exist.</p>
        <Link href="/dashboard" className="mt-5 inline-block rounded-[10px] bg-ink px-4 py-2 text-[14px] font-medium text-white">Back to fleet health</Link>
      </div>
    </div>
  );
}
