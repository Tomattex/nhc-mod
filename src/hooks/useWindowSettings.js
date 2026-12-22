import { useEffect, useRef } from "react";
import { usePlayerData } from "./usePlayerData";
import { t } from "../i18n/index.js";
import { NATIVE, normalizeDisplayMode, parseResolution } from "../utils/resolutions.js";

// Time NW.js needs to leave fullscreen before the window can be resized.
const LEAVE_FULLSCREEN_MS = 200;

const notify = (success, message) =>
  window.dispatchEvent(new CustomEvent('resolution-result', { detail: { success, message } }));

// The desktop window follows Settings > Display: fullscreen, or a window of the chosen size
// (maximized when none is chosen). The game's own resolution (renderer.resolution) is applied by
// the renderer, which stretches it to the game area.
export function useWindowSettings() {
  const { player, setPlayerField } = usePlayerData();
  const renderer = player?.renderer;
  const displayMode = normalizeDisplayMode(player?.renderer?.displayMode);
  const windowResolution = player?.renderer?.windowResolution ?? NATIVE;
  const appliedRef = useRef(null);

  // F11 switches between the two from anywhere in the app. It changes the setting, so
  // Settings > Display shows the same and it is remembered.
  useEffect(() => {
    if (typeof window.nw === "undefined") return undefined;
    const onKeyDown = (e) => {
      if (e.key !== "F11") return;
      e.preventDefault();
      if (e.repeat) return;
      const next = displayMode === "fullscreen" ? "windowed" : "fullscreen";
      setPlayerField("renderer", { ...renderer, displayMode: next });
    };
    // Capture: before the game or a text field can swallow the key.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [renderer, displayMode, setPlayerField]);

  useEffect(() => {
    if (typeof window.nw === "undefined") return undefined;
    const key = `${displayMode}|${windowResolution}`;
    // The first time only sets up the window; afterwards each change says how it went.
    const first = appliedRef.current === null;
    if (appliedRef.current === key) return undefined;
    appliedRef.current = key;

    let win;
    try {
      win = window.nw.Window.get();
    } catch (err) {
      console.error("[Window] No NW.js window", err);
      return undefined;
    }

    if (displayMode === "fullscreen") {
      try {
        win.enterFullscreen();
        if (!first) notify(true, t("Fullscreen"));
      } catch (err) {
        notify(false, t("Could not change the window: {error}", { error: err?.message ?? err }));
      }
      return undefined;
    }

    const applySize = () => {
      if (appliedRef.current !== key) return; // changed again meanwhile
      try {
        const size = parseResolution(windowResolution);
        win.restore();
        if (size) {
          win.resizeTo(size.width, size.height);
          win.setPosition("center");
          if (!first) notify(true, t("Window resized to {size}", { size: `${size.width}x${size.height}` }));
        } else {
          win.maximize();
          if (!first) notify(true, t("Window maximized"));
        }
      } catch (err) {
        notify(false, t("Could not change the window: {error}", { error: err?.message ?? err }));
      }
    };
    let wasFullscreen = false;
    try {
      wasFullscreen = !!win.isFullscreen;
      if (wasFullscreen) win.leaveFullscreen();
    } catch {
      // not in fullscreen
    }
    if (wasFullscreen) setTimeout(applySize, LEAVE_FULLSCREEN_MS);
    else applySize();
    return undefined;
  }, [displayMode, windowResolution]);
}
