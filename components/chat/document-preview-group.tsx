"use client";

import { Download, ExternalLink } from "lucide-react";
import {
  type MouseEvent,
  memo,
  useCallback,
  useMemo,
  useState,
} from "react";
import useSWR from "swr";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useArtifact } from "@/hooks/use-artifact";
import { useI18n } from "@/components/i18n-provider";
import { useScreenGroupMetadata } from "@/hooks/use-screen-group-metadata";
import { useScreenSiblings } from "@/hooks/use-screen-siblings";
import type { Document } from "@/lib/db/schema";
import {
  categorizeDevice,
  type DeviceCategory,
  deviceProfile,
} from "@/lib/screen-device";
import {
  downloadScreenHtml,
  openScreenInNewTab,
} from "@/lib/screen-download";
import { cn, fetcher } from "@/lib/utils";
import type { ArtifactKind } from "./artifact";
import { ScreenContent } from "./screen-content";

type DocumentToolOutput = {
  id: string;
  title: string;
  kind: ArtifactKind;
  content?: string;
  siblingIds?: string[];
};

// Cap inline cards so a 47-screen project doesn't render 47 iframes inside
// a chat bubble. Beyond the cap, the last tile becomes a "+N more" /
// "View all M screens" affordance that opens a dialog with the full grid.
const INLINE_CARD_CAP = 6;

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function DocumentPreviewGroup({
  isReadonly,
  result,
}: {
  isReadonly: boolean;
  result?: Partial<DocumentToolOutput>;
}) {
  // `message.tsx` routes only `kind === "screen"` results here — this
  // component owns the entire screen rendering path (single + multi),
  // so no non-screen fallback is needed.
  return <ScreenPreviewGroup isReadonly={isReadonly} result={result} />;
}

function ScreenPreviewGroup({
  isReadonly,
  result,
}: {
  isReadonly: boolean;
  result?: Partial<DocumentToolOutput>;
}) {
  const { artifact, setArtifact } = useArtifact();

  const primaryId = result?.id;

  // Siblings come from two sources:
  //   • the persisted tool output (`result.siblingIds`) — always present
  //     for screen projects, written by the server when the primary doc
  //     was reserved;
  //   • `data-screenSibling` stream events that arrive progressively
  //     during a live generation — merged in as each sibling's DB row is
  //     ready so the grid can render without waiting for the whole
  //     project to finish.
  const streamedSiblings = useScreenSiblings(primaryId);

  const siblingIds = useMemo(() => {
    const base = result?.siblingIds ?? [];
    if (streamedSiblings.length === 0) {
      return base;
    }
    const seen = new Set(base);
    const merged = [...base];
    for (const id of streamedSiblings) {
      if (!seen.has(id)) {
        seen.add(id);
        merged.push(id);
      }
    }
    return merged;
  }, [result?.siblingIds, streamedSiblings]);

  const [galleryOpen, setGalleryOpen] = useState(false);

  // Stable across renders — uses functional setArtifact so we don't need
  // to depend on artifact state. Without this, every artifact change
  // invalidated the callback and re-rendered every card.
  const handleOpen = useCallback(
    (
      id: string,
      next: { title?: string; kind?: ArtifactKind },
      boundingBox?: DOMRect
    ) => {
      setArtifact((current) => {
        // Same doc already visible? No-op.
        if (current.documentId === id && current.isVisible) {
          return current;
        }
        return {
          ...current,
          documentId: id,
          isVisible: true,
          ...(next.title && { title: next.title }),
          ...(next.kind && { kind: next.kind }),
          ...(boundingBox && {
            boundingBox: {
              left: boundingBox.x,
              top: boundingBox.y,
              width: boundingBox.width,
              height: boundingBox.height,
            },
          }),
          // Different doc — don't inherit in-flight streaming content.
          ...(current.streamingDocumentId &&
          current.streamingDocumentId !== id
            ? { content: "", status: "idle" as const }
            : {}),
        };
      });
    },
    [setArtifact]
  );

  const handleSelectFromGallery = useCallback(
    (id: string, next: { title?: string; kind?: ArtifactKind }) => {
      handleOpen(id, next);
      setGalleryOpen(false);
    },
    [handleOpen]
  );

  const allIds = useMemo(
    () => (primaryId ? [primaryId, ...siblingIds] : siblingIds),
    [primaryId, siblingIds]
  );

  // Cap the inline grid; everything beyond fits behind a "+N more" tile.
  const overflows = allIds.length > INLINE_CARD_CAP;
  const visibleInlineIds = useMemo(
    () => (overflows ? allIds.slice(0, INLINE_CARD_CAP - 1) : allIds),
    [allIds, overflows]
  );
  const overflowCount = overflows ? allIds.length - visibleInlineIds.length : 0;

  // Single-screen project (0 siblings) still flows through
  // InlineDeviceSections so the card uses the exact same device-aware
  // rendering, loader, content-merge, and sizing as a group card.
  // No fall-through to DocumentPreview — that would duplicate the
  // render path and drift apart from the grouped case.
  if (!primaryId) {
    return null;
  }

  const activeId =
    artifact.isVisible && allIds.includes(artifact.documentId)
      ? artifact.documentId
      : null;

  return (
    <div className="flex w-full max-w-[560px] flex-col gap-3">
      <InlineDeviceSections
        activeId={activeId ?? null}
        ids={visibleInlineIds}
        onOpen={handleOpen}
        overflowButton={
          overflows ? (
            <OverflowTile
              onOpen={() => setGalleryOpen(true)}
              overflowCount={overflowCount}
              totalCount={allIds.length}
            />
          ) : null
        }
        primaryId={primaryId}
        primaryTitle={result?.title}
      />

      <ScreenGalleryDialog
        activeId={activeId ?? undefined}
        ids={allIds}
        onOpenChange={setGalleryOpen}
        onSelect={handleSelectFromGallery}
        open={galleryOpen}
        primaryId={primaryId}
        primaryTitle={result?.title}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-device sections

// Each device bucket gets its own grid so cards within a section all share
// the same aspect ratio. Mixing a 9:16 mobile card with a 16:10 desktop one
// in a shared grid forces the desktop card into an awkwardly tall row.
const COLUMNS_BY_CATEGORY: Record<DeviceCategory, string> = {
  desktop: "grid-cols-1 sm:grid-cols-2",
  tablet: "grid-cols-2 sm:grid-cols-3",
  mobile: "grid-cols-3",
};

function InlineDeviceSections({
  activeId,
  ids,
  onOpen,
  overflowButton,
  primaryId,
  primaryTitle,
}: {
  activeId: string | null;
  ids: string[];
  onOpen: ScreenCardOpen;
  overflowButton: React.ReactNode;
  primaryId: string;
  primaryTitle?: string;
}) {
  const { t } = useI18n();
  const { byCategory } = useScreenGroupMetadata(ids);
  // Stable category render order: desktop → tablet → mobile. Empty
  // categories are skipped so single-device projects don't render
  // multiple headers.
  const categories = (
    ["desktop", "tablet", "mobile"] as DeviceCategory[]
  ).filter((cat) => byCategory[cat].length > 0);
  const showHeaders = categories.length > 1;

  // The overflow tile lives on whichever section it'd fit cleanly into —
  // we attach it to the last rendered bucket so the "+N more" tile is
  // the trailing grid item overall.
  const lastCategory = categories.at(-1);

  return (
    <div className="flex flex-col gap-3">
      {categories.map((cat) => {
        const sectionIds = byCategory[cat];
        return (
          <section className="flex flex-col gap-1.5" key={cat}>
            {showHeaders ? (
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <span>{t(`device.${cat}` as const)}</span>
                <span className="text-muted-foreground/50">
                  · {sectionIds.length}
                </span>
              </div>
            ) : null}
            <div className={cn("grid gap-2", COLUMNS_BY_CATEGORY[cat])}>
              {sectionIds.map((id) => (
                <ScreenCard
                  fallbackTitle={
                    id === primaryId ? (primaryTitle ?? "Screen") : "Screen"
                  }
                  id={id}
                  isActive={id === activeId}
                  key={id}
                  onOpen={onOpen}
                />
              ))}
              {cat === lastCategory ? overflowButton : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function OverflowTile({
  onOpen,
  overflowCount,
  totalCount,
}: {
  onOpen: () => void;
  overflowCount: number;
  totalCount: number;
}) {
  return (
    <button
      aria-label={`View all ${totalCount} screens`}
      className="group/more flex flex-col overflow-hidden rounded-xl border border-border/50 bg-muted text-left transition-colors hover:border-border hover:bg-muted/80"
      onClick={onOpen}
      type="button"
    >
      <div className="flex aspect-[9/16] w-full flex-col items-center justify-center gap-1 px-2 text-center">
        <div className="text-base font-medium text-foreground">
          +{overflowCount}
        </div>
        <div className="text-[11px] text-muted-foreground">more screens</div>
      </div>
      <div className="border-t border-border/40 px-2 py-1.5">
        <div className="truncate text-[11px] font-medium text-foreground/80">
          View all {totalCount}
        </div>
      </div>
    </button>
  );
}

type ScreenCardOpen = (
  id: string,
  next: { title?: string; kind?: ArtifactKind },
  boundingBox?: DOMRect
) => void;

// ---------------------------------------------------------------------------
// Card

const ScreenCard = memo(function ScreenCard({
  id,
  fallbackTitle,
  isActive,
  onOpen,
}: {
  id: string;
  fallbackTitle: string;
  isActive: boolean;
  onOpen: (
    id: string,
    next: { title?: string; kind?: ArtifactKind },
    boundingBox?: DOMRect
  ) => void;
}) {
  const { t } = useI18n();
  const { artifact, metadata: artifactMetadata } = useArtifact();
  const { data: documents, isLoading } = useSWR<Document[]>(
    `${BASE_PATH}/api/document?id=${id}`,
    fetcher,
    {
      // Poll while the doc is still pending HTML (post-import). Stops once
      // content lands OR the import route flagged the doc as failed.
      refreshInterval: (latest) => {
        const doc = latest?.[0];
        if (!doc) {
          return 1500;
        }
        if ((doc.content ?? "").length > 0) {
          return 0;
        }
        const meta = doc.metadata as { importError?: string } | null;
        if (meta?.importError) {
          return 0;
        }
        return 1500;
      },
    }
  );
  // `/api/document?id=X` returns every version (ascending by createdAt);
  // tail = latest revision. Taking `[0]` would freeze the card on the
  // original content after any edit.
  const document = documents?.at(-1);
  const title = document?.title ?? fallbackTitle;
  const docContent = document?.content ?? "";
  const metadata = document?.metadata as
    | { importError?: string; deviceType?: string }
    | null;
  const importError = metadata?.importError;
  // Device type comes from the persisted doc OR from whatever the
  // artifact stream already set in memory (same-card, live generation).
  // Without the artifact fallback the card uses the default mobile
  // aspect until SWR settles, causing a visible reflow mid-generation.
  const deviceType =
    metadata?.deviceType ??
    (artifact.documentId === id
      ? (artifactMetadata as { deviceType?: string } | null | undefined)
          ?.deviceType
      : undefined);
  // Merge the live artifact content when SWR's cached copy is still
  // empty for the same id — the artifact pane paints via
  // `data-screenDelta` as soon as the server streams it, so the group
  // card should too instead of stalling on the persisted-doc fetch.
  const artifactContent =
    artifact.documentId === id ? artifact.content : "";
  const content = docContent || artifactContent;
  const isStreamingHere =
    artifact.documentId === id && artifact.status === "streaming";
  // Only show the generation loader when we genuinely have nothing to
  // render — neither the persisted doc content nor the live artifact
  // content has landed and there's no error flag.
  const isPending = !content && !importError;

  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const boundingBox = event.currentTarget.getBoundingClientRect();
      onOpen(id, { title, kind: "screen" }, boundingBox);
    },
    [id, onOpen, title]
  );

  return (
    <div
      className={cn(
        "group/card relative flex flex-col overflow-hidden rounded-xl border bg-muted transition-all",
        isActive
          ? "border-foreground/60 ring-2 ring-foreground/20"
          : "border-border/50 hover:border-border"
      )}
    >
      <button
        aria-label={t("artifact.openTitle").replace("{title}", title)}
        aria-pressed={isActive}
        className="flex w-full cursor-pointer flex-col text-left"
        onClick={handleClick}
        type="button"
      >
        <div
          className="w-full items-stretch overflow-hidden bg-background"
          style={{ aspectRatio: deviceProfile(deviceType).aspect }}
        >
          {/* Only short-circuit to CardSkeleton while the SWR fetch is in
              flight AND we have NO live artifact content for this id.
              During/after a live generation, `artifactContent` is
              populated before the doc SWR returns — without this gate
              the card would flash an empty skeleton between the end of
              streaming and the SWR revalidation. */}
          {isLoading && !content ? (
            <CardSkeleton />
          ) : (
            <ScreenContent
              content={content}
              deviceType={deviceType}
              error={importError ?? null}
              isGenerating={isStreamingHere || isPending}
              loaderLabel={title}
              title={title}
            />
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/40 px-2 py-1.5">
          <div
            className="truncate text-[11px] font-medium text-foreground/80"
            title={title}
          >
            {title}
          </div>
          {deviceType ? (
            <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
              {t(`device.${categorizeDevice(deviceType)}` as const)}
            </span>
          ) : null}
        </div>
      </button>
      {content && (
        <div className="pointer-events-none absolute top-1.5 right-1.5 z-10 flex gap-1 opacity-0 transition-opacity group-hover/card:opacity-100">
          <CardActionButton
            ariaLabel={t("artifact.openTitleInNewTab").replace(
              "{title}",
              title
            )}
            icon={<ExternalLink className="size-3" />}
            onClick={(event) => openHtmlInNewTab(event, content)}
            tooltip={t("artifact.openInNewTab")}
          />
          <CardActionButton
            ariaLabel={t("artifact.downloadTitle").replace("{title}", title)}
            icon={<Download className="size-3" />}
            onClick={(event) => downloadHtml(event, content, title)}
            tooltip={t("artifact.downloadTitleHtml").replace(
              "{title}",
              title
            )}
          />
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// Gallery dialog (overflow)

function ScreenGalleryDialog({
  open,
  onOpenChange,
  ids,
  activeId,
  primaryId,
  primaryTitle,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ids: string[];
  activeId?: string;
  primaryId?: string;
  primaryTitle?: string;
  onSelect: (
    id: string,
    next: { title?: string; kind?: ArtifactKind }
  ) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>
            {t("artifact.allScreens").replace("{count}", String(ids.length))}
          </DialogTitle>
        </DialogHeader>
        <div className="max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3 p-1 sm:grid-cols-3 md:grid-cols-4">
            {ids.map((id) => (
              <GalleryCard
                fallbackTitle={
                  id === primaryId
                    ? (primaryTitle ?? t("artifact.screenFallback"))
                    : t("artifact.screenFallback")
                }
                id={id}
                isActive={id === activeId}
                key={id}
                onActivate={onSelect}
              />
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const GalleryCard = memo(function GalleryCard({
  id,
  fallbackTitle,
  isActive,
  onActivate,
}: {
  id: string;
  fallbackTitle: string;
  isActive: boolean;
  onActivate: (
    id: string,
    next: { title?: string; kind?: ArtifactKind }
  ) => void;
}) {
  const { t } = useI18n();
  const { artifact, metadata: artifactMetadata } = useArtifact();
  // Gallery dialog is opened on demand. If a user opens it while an
  // import is still resolving, poll for content the same way ScreenCard
  // does — otherwise the tile shows "Unavailable" permanently.
  const { data: documents } = useSWR<Document[]>(
    `${BASE_PATH}/api/document?id=${id}`,
    fetcher,
    {
      refreshInterval: (latest) => {
        const doc = latest?.[0];
        if (!doc) {
          return 1500;
        }
        if ((doc.content ?? "").length > 0) {
          return 0;
        }
        const meta = doc.metadata as { importError?: string } | null;
        if (meta?.importError) {
          return 0;
        }
        return 1500;
      },
    }
  );
  // Latest revision, not oldest — see ScreenCard above for the rationale.
  const document = documents?.at(-1);
  const title = document?.title ?? fallbackTitle;
  const docContent = document?.content ?? "";
  const metadata = document?.metadata as
    | { importError?: string; deviceType?: string }
    | null;
  const importError = metadata?.importError;
  // Same live-content merge as ScreenCard — without it, reopening the
  // gallery during an import shows "Unavailable" even when the artifact
  // pane already has the HTML in memory.
  const artifactContent =
    artifact.documentId === id ? artifact.content : "";
  const content = docContent || artifactContent;
  const deviceType =
    metadata?.deviceType ??
    (artifact.documentId === id
      ? (artifactMetadata as { deviceType?: string } | null | undefined)
          ?.deviceType
      : undefined);
  const isPending = !content && !importError;

  const handleClick = useCallback(() => {
    onActivate(id, { title, kind: "screen" });
  }, [id, onActivate, title]);

  return (
    <div
      className={cn(
        "group/gcard relative flex flex-col overflow-hidden rounded-xl border bg-muted transition-colors",
        isActive
          ? "border-foreground/60 ring-2 ring-foreground/20"
          : "border-border/50 hover:border-border"
      )}
    >
      <button
        aria-label={t("artifact.openTitle").replace("{title}", title)}
        aria-pressed={isActive}
        className="flex flex-col text-left"
        onClick={handleClick}
        type="button"
      >
        <div
          className="w-full items-stretch overflow-hidden bg-background"
          style={{ aspectRatio: deviceProfile(deviceType).aspect }}
        >
          <ScreenContent
            content={content}
            deviceType={deviceType}
            error={importError ?? null}
            isGenerating={isPending}
            loaderLabel={title}
            title={title}
          />
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/40 px-2 py-1.5">
          <div
            className="truncate text-[11px] font-medium text-foreground/80"
            title={title}
          >
            {title}
          </div>
          {deviceType ? (
            <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
              {t(`device.${categorizeDevice(deviceType)}` as const)}
            </span>
          ) : null}
        </div>
      </button>
      {content && (
        <div className="pointer-events-none absolute top-1.5 right-1.5 z-10 flex gap-1 opacity-0 transition-opacity group-hover/gcard:opacity-100">
          <CardActionButton
            ariaLabel={t("artifact.openTitleInNewTab").replace(
              "{title}",
              title
            )}
            icon={<ExternalLink className="size-3" />}
            onClick={(event) => openHtmlInNewTab(event, content)}
            tooltip={t("artifact.openInNewTab")}
          />
          <CardActionButton
            ariaLabel={t("artifact.downloadTitle").replace("{title}", title)}
            icon={<Download className="size-3" />}
            onClick={(event) => downloadHtml(event, content, title)}
            tooltip={t("artifact.downloadTitleHtml").replace(
              "{title}",
              title
            )}
          />
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// Shared bits

function CardSkeleton() {
  return <div className="h-full w-full animate-pulse bg-muted-foreground/10" />;
}

function CardActionButton({
  ariaLabel,
  icon,
  tooltip,
  onClick,
}: {
  ariaLabel: string;
  icon: React.ReactNode;
  tooltip: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      aria-label={ariaLabel}
      className="pointer-events-auto flex size-6 items-center justify-center rounded-md border border-border/60 bg-background/90 text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
      onClick={onClick}
      title={tooltip}
      type="button"
    >
      {icon}
    </button>
  );
}

// Thin event-handler adapters around the shared utils — these stop card
// propagation so clicking the action button doesn't also trigger the
// "open this screen in the artifact panel" gesture on the wrapper.
function openHtmlInNewTab(
  event: MouseEvent<HTMLButtonElement>,
  content: string
) {
  event.stopPropagation();
  event.preventDefault();
  openScreenInNewTab(content);
}

function downloadHtml(
  event: MouseEvent<HTMLButtonElement>,
  content: string,
  title: string
) {
  event.stopPropagation();
  event.preventDefault();
  downloadScreenHtml(content, title);
}
