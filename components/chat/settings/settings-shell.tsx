"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  openStitchConnectModal,
  useStitchIntegration,
} from "@/hooks/use-stitch-integration";
import { StitchConnectModal } from "../integrations/stitch-connect-modal";

const BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/integrations/stitch`;

export function SettingsShell() {
  return (
    <div className="flex min-h-dvh flex-col px-6 py-6">
      <header className="mb-8 flex items-center gap-3">
        <Button asChild className="size-8" size="icon" variant="ghost">
          <Link aria-label="Back to chat" href="/">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      </header>
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-medium text-foreground">Integrations</h2>
          <p className="text-xs text-muted-foreground">
            Connect third-party tools used by your designs.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <StitchIntegrationCard />
        </div>
      </section>

      {/* Keep the connect modal mounted here so the connect CTA can open it
          without needing the sidebar in this route. */}
      <StitchConnectModal />
    </div>
  );
}

function StitchIntegrationCard() {
  const { data, isLoading, mutate } = useStitchIntegration();
  const connected = data?.connected === true;

  async function handleDisconnect() {
    try {
      const res = await fetch(BASE, { method: "DELETE" });
      if (!res.ok) {
        throw new Error("Disconnect failed");
      }
      await mutate({ connected: false });
      toast.success("Disconnected Stitch");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Disconnect failed"
      );
    }
  }

  return (
    <div className="flex w-[360px] flex-col gap-4 rounded-xl border border-border/60 bg-card/60 p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Stitch</span>
        {isLoading ? null : connected ? (
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
            Connected
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            Not connected
          </span>
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Generate responsive UI designs with Google Stitch and import
        existing projects directly into your chats.
      </p>
      {connected && data.connected && (
        <p className="truncate text-[11px] text-muted-foreground/70">
          Key ending in {data.keyHint}
        </p>
      )}
      {connected ? (
        <Button
          className="self-start"
          onClick={handleDisconnect}
          size="sm"
          type="button"
          variant="outline"
        >
          Disconnect
        </Button>
      ) : (
        <Button
          className="self-start"
          onClick={() => openStitchConnectModal()}
          size="sm"
          type="button"
        >
          Connect
        </Button>
      )}
    </div>
  );
}
