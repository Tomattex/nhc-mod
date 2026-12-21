// The HUD layout being edited in HudLayoutEditor, if any. While it is set, the game shows it
// instead of the saved one (GameStateGUI, and Game.jsx for the renderer), so changes preview live.
import { useSyncExternalStore } from "react";

let preview = null;
const listeners = new Set();

export function getHudPreview() {
  return preview;
}

// layout: a resolved layout (hudLayout.js), or null to go back to the saved one.
export function setHudPreview(layout) {
  if (layout === preview) return;
  preview = layout ?? null;
  listeners.forEach((listener) => listener());
}

export function subscribeHudPreview(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useHudPreview() {
  return useSyncExternalStore(subscribeHudPreview, getHudPreview, getHudPreview);
}
