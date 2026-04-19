"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  STITCH_CONNECT_OPEN_EVENT,
  useStitchIntegration,
} from "@/hooks/use-stitch-integration";

const BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/integrations/stitch`;

export function StitchConnectModal() {
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { mutate } = useStitchIntegration();

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener(STITCH_CONNECT_OPEN_EVENT, handler);
    return () => {
      window.removeEventListener(STITCH_CONNECT_OPEN_EVENT, handler);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) {
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      const body = await res.json();

      if (!res.ok || !body.connected) {
        setError(body.error ?? "Failed to connect Stitch");
        return;
      }

      await mutate();
      setApiKey("");
      setOpen(false);
      toast.success("Stitch connected");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect Stitch</DialogTitle>
          <DialogDescription>
            Paste your Stitch API key to generate design screens. Get a key from{" "}
            <a
              className="underline hover:no-underline"
              href="https://stitch.withgoogle.com/"
              rel="noreferrer"
              target="_blank"
            >
              stitch.withgoogle.com
            </a>{" "}
            → Settings → API Keys.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <Input
            autoComplete="off"
            autoFocus
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
            type="password"
            value={apiKey}
          />
          {error ? (
            <p className="text-[12px] text-destructive">{error}</p>
          ) : null}

          <DialogFooter>
            <Button
              disabled={submitting}
              onClick={() => setOpen(false)}
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button disabled={submitting || !apiKey.trim()} type="submit">
              {submitting ? "Connecting..." : "Test & Connect"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
