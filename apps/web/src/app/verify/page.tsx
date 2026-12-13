import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/ui";
import { Verifier } from "@/components/verifier";

export const metadata: Metadata = { title: "Verify a result bundle" };

export default function VerifyPage() {
  return (
    <AppShell active="/verify">
      <PageHeader eyebrow="Tamper evidence" title="Verify a result bundle" sub="Ed25519 over RFC 8785 canonical JSON, plus a full recomputation of every statistic from the raw probe results." />
      <div className="px-5 py-6 md:px-10"><Verifier /></div>
    </AppShell>
  );
}
