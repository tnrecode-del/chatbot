// Helpers shared between the single-screen preview, the project-group
// thumbnails, and the gallery dialog. Each card surfaces the same two
// affordances on hover: open the screen as a standalone page, and
// download the raw HTML.

export function sanitizeScreenFilename(title: string): string {
  return (
    title
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 80) || "screen"
  );
}

export function downloadScreenHtml(content: string, title: string): void {
  const blob = new Blob([content], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = `${sanitizeScreenFilename(title)}.html`;
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function openScreenInNewTab(content: string): void {
  const blob = new Blob([content], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
  // Give the browser time to load the blob into the new tab before
  // revoking the object URL — revoking too early breaks the new-tab page.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
