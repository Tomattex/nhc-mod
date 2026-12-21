// Puts text in the clipboard (NW.js has its own clipboard; elsewhere the browser's).
export async function copyText(text) {
  const nwClipboard = window.nw?.Clipboard?.get?.();
  if (nwClipboard) {
    nwClipboard.set(text, "text");
    return;
  }
  await navigator.clipboard.writeText(text);
}
