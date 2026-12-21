// Clip settings (playerData.clips) and the small pure helpers around them.
import playerDefaultValues from "../../hooks/PlayerDataDefaultValues.js";
import { normalizeKeys } from "../plugins/keyNames.js";

export const CLIP_DEFAULTS = playerDefaultValues.clips;
export const CLIP_SECONDS = { min: 5, max: 120, step: 5 };
export const GOAL_DELAY = { min: 0, max: 10, step: 1 };

function clampInt(value, { min, max }, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Always a complete, valid settings object, whatever was saved (or hand-edited) before.
export function normalizeClipSettings(value) {
  const v = value && typeof value === "object" ? value : {};
  return {
    enabled: !!v.enabled,
    autoGoal: !!v.autoGoal,
    seconds: clampInt(v.seconds, CLIP_SECONDS, CLIP_DEFAULTS.seconds),
    goalDelay: clampInt(v.goalDelay, GOAL_DELAY, CLIP_DEFAULTS.goalDelay),
    // An empty list is a choice (no hotkey); only a missing or broken value gets the default.
    hotkey: Array.isArray(v.hotkey) || typeof v.hotkey === "string" ? normalizeKeys(v.hotkey) : [...CLIP_DEFAULTS.hotkey],
    folder: typeof v.folder === "string" ? v.folder.trim() : "",
  };
}

// A goal clip needs the buffer too, so it runs when either kind of clip is on.
export const needsBuffer = (settings) => !!(settings.enabled || settings.autoGoal);

// Keys typed into the chat or a settings field are not hotkeys.
export function isTypingTarget(el) {
  return !!el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || !!el.isContentEditable);
}

// The client plugin this feature replaces (it was bundled as plugins/clips.js). Both can't own
// the room's recorder at once, so the native clips wait while it is active.
export const LEGACY_PLUGIN = "clips";

export function legacyPluginActive(room) {
  return !!room?.pluginsMap?.[LEGACY_PLUGIN]?.active;
}
