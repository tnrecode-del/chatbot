"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deviceProfile } from "@/lib/screen-device";

// Stitch screens are designed at a per-device native width (mobile 390,
// tablet 820, desktop 1440). The iframe renders at the native width and
// is then uniformly scaled to match whatever container it's placed in —
// this preserves the device's intended breakpoint layout instead of the
// mobile-first layout fighting a wide viewport.
export const NATIVE_MOBILE_WIDTH = 390;

type ScreenContentProps = {
  content: string;
  title: string;
  // When true and `content` is empty, render a plain shimmer skeleton
  // that matches the inline card surface (used by ScreenCard /
  // GalleryCard). The rich animated loader lives in the artifact panel
  // via `screenArtifact.content` — not here.
  isGenerating?: boolean;
  // Kept for API compatibility with callers that set a label — the
  // inline skeleton doesn't render text, but the callers pass this to
  // describe the tile in accessibility announcements. No visual use.
  loaderLabel?: string;
  // Device bucket (desktop / tablet / mobile). Controls the iframe's
  // native width so the page renders at the breakpoint it was designed
  // for. Defaults to mobile to match legacy behavior.
  deviceType?: string;
  // Show a failure state (strikethrough icon + reason) instead of
  // "Screen preview unavailable". Used when the doc was saved with
  // `metadata.importError` set.
  error?: string | null;
};

/**
 * The single source of truth for rendering a Stitch screen's HTML inside a
 * pointer-events-none, sandboxed iframe at native mobile width, scaled to
 * the surrounding container. Used by:
 *   • DocumentPreview (single-screen tool result)
 *   • DocumentPreviewGroup → ScreenCard (inline grid)
 *   • DocumentPreviewGroup → GalleryCard (overflow dialog)
 *   • Artifact panel (full-size view)
 *
 * Unifying these paths means one place to fix scaling, sandboxing, loader
 * copy, and the empty/error fallbacks.
 */
export function ScreenContent({
  content,
  title,
  isGenerating = false,
  loaderLabel: _loaderLabel,
  deviceType,
  error,
}: ScreenContentProps) {
  const nativeWidth = deviceProfile(deviceType).width;
  const [dims, setDims] = useState({ scale: 1, height: nativeWidth });
  const observerRef = useRef<ResizeObserver | null>(null);

  // Callback ref: attaches/detaches the ResizeObserver in lockstep with
  // the wrapper element mounting. A `useEffect([], ...)` ref + early-return
  // for empty content meant the wrapper wasn't mounted on the first render,
  // so the observer was never wired up — the iframe stayed at scale=1
  // (390px wide) and clipped in narrower bubbles.
  const setContainer = useCallback(
    (el: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (!el) {
        return;
      }
      const measure = () => {
        const { width, height } = el.getBoundingClientRect();
        if (width === 0) {
          return;
        }
        const scale = width / nativeWidth;
        setDims({ scale, height: height / scale });
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      observerRef.current = observer;
    },
    [nativeWidth]
  );

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, []);

  if (!content) {
    if (error) {
      return (
        <div className="flex h-full w-full items-center justify-center px-6 text-center">
          <div className="max-w-[320px] text-[11px] text-destructive">
            Failed to load{error === "no_html" ? "" : `: ${error}`}
          </div>
        </div>
      );
    }
    if (isGenerating) {
      // Plain card-surface skeleton. The animated ScreenGenerationLoader
      // is reserved for the artifact sidebar panel, where it has room to
      // breathe — here inside a thumbnail it competed visually with the
      // surrounding chat content.
      return (
        <div
          aria-label={`Loading ${title}`}
          className="h-full w-full animate-pulse bg-muted-foreground/10"
        />
      );
    }
    return (
      <div className="flex h-full w-full items-center justify-center px-6 text-center">
        <div className="text-sm text-muted-foreground">
          Screen preview unavailable
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden" ref={setContainer}>
      <iframe
        className="pointer-events-none border-0 bg-background"
        sandbox="allow-scripts"
        srcDoc={content}
        style={{
          width: `${nativeWidth}px`,
          height: `${dims.height}px`,
          transform: `scale(${dims.scale})`,
          transformOrigin: "top left",
        }}
        title={title}
      />
    </div>
  );
}
