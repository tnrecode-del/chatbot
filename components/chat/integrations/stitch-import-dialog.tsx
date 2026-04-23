"use client";

import { Check, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  openStitchConnectModal,
  type StitchProject,
  useStitchIntegration,
  useStitchProjects,
} from "@/hooks/use-stitch-integration";
import { cn } from "@/lib/utils";
import { getChatHistoryPaginationKey } from "../sidebar-history";

const BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/integrations/stitch`;

function getProjectId(project: StitchProject): string | null {
  const candidate = project.project_id ?? project.id ?? project.name;
  if (!candidate) {
    return null;
  }
  return candidate.includes("/")
    ? (candidate.split("/").at(-1) ?? candidate)
    : candidate;
}

export function StitchImportDialog({
  chatId,
  open,
  onOpenChange,
}: {
  chatId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { data: integration } = useStitchIntegration();
  const { data, isLoading, mutate: refreshProjects } = useStitchProjects(
    open && integration?.connected === true,
    { unboundOnly: true }
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const connected = integration?.connected === true;
  const projects = data?.projects ?? [];

  // Reset selection whenever the dialog reopens or the project list changes,
  // so a stale selection from a previous open can't be auto-imported.
  useEffect(() => {
    if (!open) {
      setSelectedId(null);
      setIsImporting(false);
    }
  }, [open]);

  const selectedProject = projects.find(
    (p) => getProjectId(p) === selectedId
  );

  async function handleConfirmImport() {
    if (isImporting || !selectedProject) {
      return;
    }
    const projectId = getProjectId(selectedProject);
    if (!projectId) {
      toast.error("Invalid project");
      return;
    }
    setIsImporting(true);

    const title = selectedProject.title ?? projectId;
    const messagesKey = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/messages?chatId=${chatId}`;

    try {
      const response = await fetch(`${BASE}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId, projectId, projectTitle: title }),
      });
      if (!response.ok) {
        const payload = await response
          .json()
          .catch(() => ({ error: "Import failed" }));
        throw new Error(payload.error ?? "Import failed");
      }
      // Refresh server state BEFORE closing/navigating so the chat the user
      // lands on already has the new messages painted on first frame —
      // dialog-await ensures the assistant's `data-stitchImport` part is
      // already persisted by the time we navigate.
      await Promise.all([
        mutate(messagesKey),
        mutate(unstable_serialize(getChatHistoryPaginationKey)),
        refreshProjects(),
      ]);
      onOpenChange(false);
      router.push(`/chat/${chatId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import failed");
      setIsImporting(false);
      // Leave the dialog open so the user can retry or cancel cleanly.
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Import Stitch project</DialogTitle>
          <DialogDescription>
            Pick a project to link to this chat. All of its screens will be
            loaded as a group.
          </DialogDescription>
        </DialogHeader>

        {!connected ? (
          <div className="flex flex-col items-start gap-3 py-4">
            <p className="text-sm text-muted-foreground">
              Connect Stitch first to import existing projects.
            </p>
            <Button
              onClick={() => {
                onOpenChange(false);
                openStitchConnectModal();
              }}
              type="button"
            >
              Connect Stitch
            </Button>
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : projects.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            All your Stitch projects are already linked to a chat.
          </p>
        ) : (
          <ul
            aria-label="Stitch projects"
            className="max-h-[320px] overflow-y-auto py-1"
            role="radiogroup"
          >
            {projects.map((project) => {
              const projectId = getProjectId(project);
              const isSelected = projectId !== null && projectId === selectedId;
              return (
                <li key={project.name}>
                  <button
                    aria-checked={isSelected}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left transition-colors",
                      isSelected
                        ? "bg-muted"
                        : "hover:bg-muted/60"
                    )}
                    disabled={isImporting}
                    onClick={() => {
                      if (projectId) {
                        setSelectedId(projectId);
                      }
                    }}
                    role="radio"
                    type="button"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {project.title ?? projectId ?? "Untitled project"}
                      </div>
                      {projectId && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {projectId}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="size-4 shrink-0 text-foreground" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <DialogFooter>
          <Button
            disabled={isImporting}
            onClick={() => onOpenChange(false)}
            type="button"
            variant="ghost"
          >
            Cancel
          </Button>
          {connected && projects.length > 0 && (
            <Button
              disabled={!selectedProject || isImporting}
              onClick={handleConfirmImport}
              type="button"
            >
              {isImporting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Importing…
                </>
              ) : (
                "Import"
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
