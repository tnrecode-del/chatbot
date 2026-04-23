"use client";

import equal from "fast-deep-equal";
import { Download, ExternalLink } from "lucide-react";
import {
  type MouseEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import useSWR from "swr";
import { useArtifact } from "@/hooks/use-artifact";
import type { Document } from "@/lib/db/schema";
import { deviceProfile } from "@/lib/screen-device";
import {
  downloadScreenHtml,
  openScreenInNewTab,
} from "@/lib/screen-download";
import { cn, fetcher } from "@/lib/utils";
import type { ArtifactKind, UIArtifact } from "./artifact";
import { CodeEditor } from "./code-editor";
import { InlineDocumentSkeleton } from "./document-skeleton";
import {
  CodeIcon,
  FileIcon,
  FullscreenIcon,
  ImageIcon,
  LoaderIcon,
} from "./icons";
import { ImageEditor } from "./image-editor";
import { ScreenContent } from "./screen-content";
import { ScreenGenerationLoader } from "./screen-generation-loader";
import { SpreadsheetEditor } from "./sheet-editor";
import { Editor } from "./text-editor";

type DocumentToolOutput = {
  id: string;
  title: string;
  kind: ArtifactKind;
  content?: string;
};

type DocumentPreviewProps = {
  isReadonly: boolean;
  result?: Partial<DocumentToolOutput>;
  args?: Partial<DocumentToolOutput> & { isUpdate?: boolean };
};

export function DocumentPreview({
  isReadonly: _isReadonly,
  result,
  args,
}: DocumentPreviewProps) {
  const { artifact, setArtifact, metadata: artifactMetadata } = useArtifact();

  const { data: documents, isLoading: isDocumentsFetching } = useSWR<
    Document[]
  >(
    result
      ? `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/document?id=${result.id}`
      : null,
    fetcher,
    {
      // Poll while content is empty (post-import, HTML still resolving).
      // Stops as soon as content lands, OR when the server has marked the
      // doc as errored — without that check we'd poll forever if the
      // background `after()` resolver failed.
      refreshInterval: (latest) => {
        const doc = latest?.[0];
        if (!doc) {
          return 1500;
        }
        if ((doc.content ?? "").length > 0) {
          return 0;
        }
        const meta = (doc.metadata ?? {}) as { importError?: unknown };
        if (meta.importError) {
          return 0;
        }
        return 1500;
      },
    }
  );

  const previewDocument = useMemo(() => documents?.[0], [documents]);
  const hitboxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const boundingBox = hitboxRef.current?.getBoundingClientRect();

    if (artifact.documentId && boundingBox) {
      setArtifact((currentArtifact) => ({
        ...currentArtifact,
        boundingBox: {
          left: boundingBox.x,
          top: boundingBox.y,
          width: boundingBox.width,
          height: boundingBox.height,
        },
      }));
    }
  }, [artifact.documentId, setArtifact]);

  // For screen kind we skip the dedicated `isDocumentsFetching` card —
  // it was rendering a subtly-different chrome (shimmer header, full
  // InlineDocumentSkeleton) than the final state, producing a visible
  // two-flash sequence on fast generations (loader → brief empty card →
  // loader → final iframe). Fall through to the synthetic-document path
  // below so a single card chrome spans fetch, stream, and final render.
  const kind = result?.kind ?? args?.kind ?? artifact.kind;
  if (isDocumentsFetching && kind !== "screen") {
    const title = result?.title ?? args?.title ?? artifact.title;

    return (
      <div className="group/screen relative w-full max-w-[450px] overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[var(--shadow-card)]">
        {title ? (
          <DocumentHeader isStreaming={true} kind={kind} title={title} />
        ) : (
          <div className="flex flex-row items-center justify-between gap-2 border-b border-border/40 px-4 py-3 dark:bg-muted">
            <div className="flex flex-row items-center gap-2.5">
              <div className="size-3.5 animate-pulse rounded bg-muted-foreground/15" />
              <div className="h-3.5 w-24 animate-pulse rounded bg-muted-foreground/15" />
            </div>
            <div className="w-8" />
          </div>
        )}
        <div className="h-[257px] overflow-hidden bg-muted p-6">
          <InlineDocumentSkeleton />
        </div>
      </div>
    );
  }

  // Synthesize a document from the artifact's streaming state when:
  //   • the server is streaming content into it (existing case), OR
  //   • SWR is still loading the real doc but we already have a kind
  //     from the tool output — needed for screen kind so the fetch
  //     window renders the same chrome as the final render.
  const synthetic: Document | null =
    artifact.status === "streaming" || (isDocumentsFetching && kind)
      ? {
          title: result?.title ?? args?.title ?? artifact.title,
          kind: (result?.kind ?? args?.kind ?? artifact.kind) as ArtifactKind,
          content: artifact.content,
          id: artifact.documentId,
          createdAt: new Date(),
          userId: "noop",
          // Pass the in-memory artifact metadata through so the inline
          // card can size by device type during live generation (before
          // SWR revalidates with the persisted doc).
          metadata: (artifactMetadata ?? null) as Record<
            string,
            unknown
          > | null,
        }
      : null;
  const document: Document | null = previewDocument ?? synthetic;

  if (!document) {
    return <LoadingSkeleton artifactKind={artifact.kind} />;
  }

  return (
    <div className="group/screen relative w-full max-w-[450px] cursor-pointer overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[var(--shadow-card)]">
      <HitboxLayer
        hitboxRef={hitboxRef}
        result={result}
        setArtifact={setArtifact}
      />
      <DocumentHeader
        isStreaming={artifact.status === "streaming"}
        kind={document.kind}
        title={document.title}
      />
      <DocumentContent document={document} />
    </div>
  );
}

const LoadingSkeleton = ({ artifactKind }: { artifactKind: ArtifactKind }) => (
  <div className="w-full max-w-[450px]">
    <div className="flex flex-row items-center justify-between gap-2 rounded-t-2xl border border-b-0 border-border/50 px-4 py-3 dark:bg-muted">
      <div className="flex flex-row items-center gap-2.5">
        <div className="size-3.5 animate-pulse rounded bg-muted-foreground/15" />
        <div className="h-3.5 w-24 animate-pulse rounded bg-muted-foreground/15" />
      </div>
      <div className="w-8" />
    </div>
    {artifactKind === "image" ? (
      <div className="overflow-hidden rounded-b-2xl border border-t-0 border-border/50 bg-muted">
        <div className="h-[257px] w-full animate-pulse bg-muted-foreground/10" />
      </div>
    ) : (
      <div className="h-[257px] overflow-hidden rounded-b-2xl border border-t-0 border-border/50 bg-muted p-6">
        <InlineDocumentSkeleton />
      </div>
    )}
  </div>
);

const PureHitboxLayer = ({
  hitboxRef,
  result,
  setArtifact,
}: {
  hitboxRef: React.RefObject<HTMLDivElement>;
  result?: Partial<DocumentToolOutput>;
  setArtifact: (
    updaterFn: UIArtifact | ((currentArtifact: UIArtifact) => UIArtifact)
  ) => void;
}) => {
  const handleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const boundingBox = event.currentTarget.getBoundingClientRect();

      setArtifact((artifact) => {
        // If the user switches to a different document while another is
        // streaming, reset content/status so we don't flash the in-flight
        // loader on top of the clicked doc — SWR will repopulate content.
        const switchingDoc = !!result?.id && result.id !== artifact.documentId;
        const streamForDifferentDoc =
          artifact.streamingDocumentId !== null &&
          artifact.streamingDocumentId !== result?.id;
        const shouldResetStream = switchingDoc && streamForDifferentDoc;

        return {
          ...artifact,
          ...(result?.id && { documentId: result.id }),
          ...(result?.title && { title: result.title }),
          ...(result?.kind && { kind: result.kind }),
          ...(shouldResetStream && { content: "", status: "idle" as const }),
          isVisible: true,
          boundingBox: {
            left: boundingBox.x,
            top: boundingBox.y,
            width: boundingBox.width,
            height: boundingBox.height,
          },
        };
      });
    },
    [setArtifact, result]
  );

  return (
    <div
      aria-hidden="true"
      className="absolute top-0 left-0 z-10 size-full rounded-xl"
      onClick={handleClick}
      ref={hitboxRef}
      role="presentation"
    >
      <div className="flex w-full items-center justify-end p-4">
        <div className="absolute top-[13px] right-[9px] rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <FullscreenIcon />
        </div>
      </div>
    </div>
  );
};

const HitboxLayer = memo(PureHitboxLayer, (prevProps, nextProps) => {
  if (!equal(prevProps.result, nextProps.result)) {
    return false;
  }
  return true;
});

const PureDocumentHeader = ({
  title,
  kind,
  isStreaming,
}: {
  title: string;
  kind: ArtifactKind;
  isStreaming: boolean;
}) => (
  <div className="flex flex-row items-center justify-between gap-2 border-b border-border/40 px-4 py-3 dark:bg-muted">
    <div className="flex flex-row items-center gap-2.5">
      <div className="text-muted-foreground">
        {isStreaming ? (
          <div className="animate-spin">
            <LoaderIcon size={14} />
          </div>
        ) : kind === "image" ? (
          <ImageIcon size={14} />
        ) : kind === "code" ? (
          <CodeIcon size={14} />
        ) : (
          <FileIcon size={14} />
        )}
      </div>
      <div className="text-sm font-medium">{title}</div>
    </div>
    <div className="w-8" />
  </div>
);

const DocumentHeader = memo(PureDocumentHeader, (prevProps, nextProps) => {
  if (prevProps.title !== nextProps.title) {
    return false;
  }
  if (prevProps.isStreaming !== nextProps.isStreaming) {
    return false;
  }

  return true;
});

const DocumentContent = ({ document }: { document: Document }) => {
  const { artifact } = useArtifact();

  // Screen kind uses a device-aware aspect ratio so a lone desktop
  // preview doesn't get squashed into a phone-height card. Until device
  // type is known (during the brief generation/SWR window), fall back
  // to the same fixed 257 px height every other artifact uses —
  // committing to a 9:16 mobile aspect by default produced an ~800 px
  // loader for what may turn out to be a wide desktop design.
  const isScreen = document.kind === "screen";
  const screenDeviceType = (
    document.metadata as { deviceType?: string } | null
  )?.deviceType;
  const hasKnownDevice = isScreen && !!screenDeviceType;

  const containerClassName = cn(
    "overflow-hidden rounded-b-2xl border border-t-0 border-border/50 dark:bg-muted",
    !hasKnownDevice && "h-[257px]",
    {
      "p-4 sm:px-10 sm:py-10": document.kind === "text",
      "p-0": document.kind === "code" || isScreen,
    }
  );

  const containerStyle: React.CSSProperties | undefined = hasKnownDevice
    ? { aspectRatio: deviceProfile(screenDeviceType).aspect }
    : undefined;

  const commonProps = {
    content: document.content ?? "",
    isCurrentVersion: true,
    currentVersionIndex: 0,
    status: artifact.status,
    saveContent: () => null,
    suggestions: [],
  };

  const handleSaveContent = () => null;

  return (
    <div className={cn(containerClassName, "relative")} style={containerStyle}>
      {document.kind === "text" ? (
        <Editor {...commonProps} onSaveContent={handleSaveContent} />
      ) : document.kind === "code" ? (
        <div className="relative flex w-full flex-1">
          <div className="absolute inset-0">
            <CodeEditor {...commonProps} onSaveContent={handleSaveContent} />
          </div>
        </div>
      ) : document.kind === "sheet" ? (
        <div className="relative flex size-full flex-1 p-4">
          <div className="absolute inset-0">
            <SpreadsheetEditor {...commonProps} />
          </div>
        </div>
      ) : document.kind === "image" ? (
        <ImageEditor
          content={document.content ?? ""}
          currentVersionIndex={0}
          isCurrentVersion={true}
          isInline={true}
          status={artifact.status}
          title={document.title}
        />
      ) : document.kind === "screen" ? (
        <div className="relative h-full w-full">
          {(() => {
            // Resolve the content to render: prefer the persisted doc
            // content, fall back to the in-memory artifact content for
            // the same docId. This bridges the gap between the artifact
            // pane (which receives `data-screenDelta` in real time) and
            // SWR (which only revalidates after `data-finish`), so the
            // inline card stops showing a loader while the sidebar is
            // already painting the final HTML.
            const docContent = (document.content ?? "").length > 0
              ? document.content ?? ""
              : "";
            const artifactContent =
              artifact.documentId === document.id ? artifact.content : "";
            const renderContent = docContent || artifactContent;
            const importErr = (
              document.metadata as { importError?: string } | null
            )?.importError;
            // Show the rich loader while we have NEITHER persisted nor
            // streaming content AND the doc isn't flagged as failed —
            // covers the in-flight generation window AND the post-import
            // HTML-resolve window. Without this gating, isGenerating
            // could flip false (artifact.content arrived) before the
            // synthetic doc switched to using it on the same render
            // tick, briefly painting the "Screen preview unavailable"
            // fallback. That was the flash.
            const showLoader = !renderContent && !importErr;
            return (
              <ScreenContent
                content={renderContent}
                deviceType={
                  (document.metadata as { deviceType?: string } | null)
                    ?.deviceType
                }
                error={importErr ?? null}
                isGenerating={showLoader}
                title={document.title}
              />
            );
          })()}
          {(() => {
            const docContent = (document.content ?? "").length > 0
              ? document.content ?? ""
              : "";
            const artifactContent =
              artifact.documentId === document.id ? artifact.content : "";
            const content = docContent || artifactContent;
            return content ? (
              <ScreenActions content={content} title={document.title} />
            ) : null;
          })()}
        </div>
      ) : null}
      {document.kind !== "screen" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-muted to-transparent dark:from-muted" />
      )}
      {document.kind === "code" && (
        <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-muted to-transparent dark:from-muted" />
      )}
    </div>
  );
};

// Hover overlay shared in spirit (not in code) with the project-group
// cards: two icon-buttons stacked top-right that let the user pop the
// screen open standalone or grab the raw HTML. Matches the affordances
// that already existed on multi-screen cards.
function ScreenActions({ content, title }: { content: string; title: string }) {
  const handleOpen = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      event.preventDefault();
      openScreenInNewTab(content);
    },
    [content]
  );

  const handleDownload = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      event.preventDefault();
      downloadScreenHtml(content, title);
    },
    [content, title]
  );

  return (
    <div className="pointer-events-none absolute top-2 right-2 z-20 flex gap-1 opacity-0 transition-opacity group-hover/screen:opacity-100">
      <button
        aria-label={`Open ${title} in new tab`}
        className="pointer-events-auto flex size-7 items-center justify-center rounded-md border border-border/60 bg-background/90 text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
        onClick={handleOpen}
        title="Open in new tab"
        type="button"
      >
        <ExternalLink className="size-3.5" />
      </button>
      <button
        aria-label={`Download ${title}`}
        className="pointer-events-auto flex size-7 items-center justify-center rounded-md border border-border/60 bg-background/90 text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
        onClick={handleDownload}
        title={`Download ${title}.html`}
        type="button"
      >
        <Download className="size-3.5" />
      </button>
    </div>
  );
}
