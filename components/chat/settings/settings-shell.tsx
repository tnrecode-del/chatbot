"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import {
  openStitchConnectModal,
  useStitchIntegration,
} from "@/hooks/use-stitch-integration";
import { StitchConnectModal } from "../integrations/stitch-connect-modal";

const BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/integrations/stitch`;

export function SettingsShell() {
  const { t } = useI18n();

  return (
    <div className="flex min-h-dvh flex-col px-6 py-6">
      <header className="mb-8 flex items-center gap-3">
        <Button asChild className="size-8" size="icon" variant="ghost">
          <Link aria-label={t("settings.backToChat")} href="/">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">
          {t("settings.title")}
        </h1>
      </header>
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-medium text-foreground">
            {t("settings.integrationsTitle")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("settings.integrationsDescription")}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <StitchIntegrationCard />
        </div>
      </section>

      <StitchConnectModal />
    </div>
  );
}

function StitchIntegrationCard() {
  const { data, isLoading, mutate } = useStitchIntegration();
  const { t } = useI18n();
  const connected = data?.connected === true;

  async function handleDisconnect() {
    try {
      const res = await fetch(BASE, { method: "DELETE" });
      if (!res.ok) {
        throw new Error(t("settings.stitch.disconnectFailed"));
      }
      await mutate({ connected: false });
      toast.success(t("settings.stitch.disconnectedToast"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings.stitch.disconnectFailed")
      );
    }
  }

  return (
    <div className="flex w-[360px] flex-col gap-4 rounded-xl border border-border/60 bg-card/60 p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Stitch</span>
        {isLoading ? null : connected ? (
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
            {t("settings.stitch.connected")}
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            {t("settings.stitch.notConnected")}
          </span>
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t("settings.stitch.description")}
      </p>
      {connected && data.connected && (
        <p className="truncate text-[11px] text-muted-foreground/70">
          {t("settings.stitch.keyHint").replace("{hint}", data.keyHint)}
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
          {t("settings.stitch.disconnect")}
        </Button>
      ) : (
        <Button
          className="self-start"
          onClick={() => openStitchConnectModal()}
          size="sm"
          type="button"
        >
          {t("settings.stitch.connect")}
        </Button>
      )}
    </div>
  );
}
