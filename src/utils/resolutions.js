// The two resolutions of Settings > Display, as "WIDTHxHEIGHT" strings ("native" = none):
//   renderer.resolution        the size the game is drawn at, stretched to fill the game area (only
//                              the game: menus, chat and the room view keep the window's size)
//   renderer.windowResolution  the size of the desktop window in windowed mode ("native" = maximized)
// The display is never switched to another mode: the old "exclusive" fullscreen did that with
// xrandr / ChangeDisplaySettingsEx, which failed on Xwayland and changed the whole desktop.

export const NATIVE = "native";

// Offered on every system, next to what the system reports (getSupportedResolutions).
export const COMMON_RESOLUTIONS = [
  "640x480", "800x600", "1024x768", "1152x864", "1280x720", "1280x800", "1280x960", "1280x1024",
  "1366x768", "1440x900", "1600x900", "1680x1050", "1920x1080", "1920x1200", "2560x1080",
  "2560x1440", "3440x1440", "3840x2160",
];

export const MIN_SIDE = 160;
export const MAX_SIDE = 7680;

// { width, height } of a "WIDTHxHEIGHT" value, or null for "native" and anything unusable.
export function parseResolution(value) {
  if (typeof value !== "string") return null;
  const match = /^\s*(\d{2,5})\s*[x×*]\s*(\d{2,5})\s*$/i.exec(value);
  if (!match) return null;
  const width = Number(match[1]), height = Number(match[2]);
  if (width < MIN_SIDE || height < MIN_SIDE || width > MAX_SIDE || height > MAX_SIDE) return null;
  return { width, height };
}

// The setting value of a typed resolution ("1280 x 720" → "1280x720"), or null when invalid.
export function resolutionValue(text) {
  const size = parseResolution(text);
  return size ? `${size.width}x${size.height}` : null;
}

// "windowed" or "fullscreen". Older settings saved "borderless" (fullscreen window) and
// "exclusive" (fullscreen at another display mode): both are a fullscreen window now.
export function normalizeDisplayMode(mode) {
  return mode === "windowed" || mode == null ? "windowed" : "fullscreen";
}

// Renderer settings saved before the window and renderer resolutions were apart (they have no
// windowResolution). In a window, `resolution` was the window's size and the game was not
// stretched: it becomes the window resolution. In fullscreen the game was drawn at that size
// (borderless) or the monitor was switched to it (exclusive): it stays the renderer resolution.
export function migrateResolutionSettings(renderer) {
  if (!renderer || typeof renderer !== "object" || "windowResolution" in renderer) return renderer;
  if (normalizeDisplayMode(renderer.displayMode) === "windowed") {
    return { ...renderer, windowResolution: renderer.resolution ?? NATIVE, resolution: NATIVE };
  }
  return { ...renderer, windowResolution: NATIVE };
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const ASPECTS = { "4:3": 4 / 3, "5:4": 5 / 4, "16:9": 16 / 9, "16:10": 16 / 10, "21:9": 64 / 27, "3:2": 3 / 2 };

// "16:9" for 1920x1080; the reduced ratio when it is none of the usual ones.
export function aspectLabel({ width, height }) {
  const ratio = width / height;
  for (const [label, value] of Object.entries(ASPECTS)) {
    if (Math.abs(ratio - value) < 0.02) return label;
  }
  const d = gcd(width, height);
  return `${width / d}:${height / d}`;
}

// Entries of resolutions.json: strings or { value } objects (older files: { label, value }).
function fileValues(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => (typeof entry === "string" ? entry : entry?.value)).filter((v) => v !== NATIVE);
}

// The choices of a resolution select, smallest first and without repeats:
// [{ value, width, height, aspect, system }]. `detected` are the system's resolutions (marked as
// such), `extra` the entries of resolutions.json, and `current` is always listed (a custom size).
export function resolutionChoices({ detected = [], extra = [], current = null } = {}) {
  const byValue = new Map();
  const add = (raw, system) => {
    const value = resolutionValue(raw);
    if (!value) return;
    const known = byValue.get(value);
    if (known) {
      known.system ||= system;
      return;
    }
    const size = parseResolution(value);
    byValue.set(value, { value, ...size, aspect: aspectLabel(size), system });
  };
  COMMON_RESOLUTIONS.forEach((value) => add(value, false));
  detected.forEach((value) => add(value, true));
  fileValues(extra).forEach((value) => add(value, false));
  if (current && current !== NATIVE) add(current, false);
  return [...byValue.values()].sort((a, b) => a.width - b.width || a.height - b.height);
}
