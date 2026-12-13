"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="rounded-[10px] border border-line bg-surface px-3.5 py-2 text-[14px] font-medium hover:bg-paper">
      Print / save as PDF
    </button>
  );
}
