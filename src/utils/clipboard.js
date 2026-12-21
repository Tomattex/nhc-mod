// Copies text: with NW.js's clipboard on the desktop app, the browser's elsewhere (Android).
export async function copyText(text) {
  const nwClipboard = window.nw?.Clipboard?.get?.();
  if (nwClipboard) {
    nwClipboard.set(text, "text");
    return;
  }
  await navigator.clipboard.writeText(text);
}
