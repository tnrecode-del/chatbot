import { memo } from "react";
import { useArtifact } from "@/hooks/use-artifact";
import { CrossIcon } from "./icons";

function PureArtifactCloseButton() {
  const { setArtifact } = useArtifact();

  return (
    <button
      className="group flex size-8 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-all duration-150 hover:border-border hover:bg-muted hover:text-foreground active:scale-95"
      data-testid="artifact-close-button"
      onClick={() => {
        // Only toggle visibility — keep documentId/title/kind/content
        // intact so inline previews (DocumentPreview, ScreenCard) can
        // still fall back to artifact state while SWR revalidates. A
        // full reset on close was the cause of the "card flashes back
        // to loader after closing the panel" regression: it destroyed
        // the in-memory copy the card uses as a synthetic document
        // before the DB round-trip returns.
        setArtifact((currentArtifact) => ({
          ...currentArtifact,
          isVisible: false,
        }));
      }}
      type="button"
    >
      <CrossIcon size={16} />
    </button>
  );
}

export const ArtifactCloseButton = memo(PureArtifactCloseButton, () => true);
