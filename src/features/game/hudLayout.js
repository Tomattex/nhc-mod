// The in-game HUD and where each part of it goes. The player arranges it in HudLayoutEditor;
// GameStateGUI draws the scoreboard and the timer, the renderer the FPS, input lag, network graph
// and packet loss texts, all from the layout resolveHudLayout() gives.
//
// Saved in player.hud.elements as { [id]: { visible, inBar, anchor, x, y, scale, opacity, color } }:
// - anchor: the corner, side or center of the game view the element sticks to; the same point of
//   the element sits there (a "bottom-right" element keeps its bottom-right corner there), so a
//   layout fits any screen size.
// - x, y: px from that point (right, down); scale: size multiplier; opacity: 0.1-1.
// - inBar (scoreboard, timer): inside the classic top bar, where anchor, x and y do not apply.
// - color (texts): "#rrggbb", or null where the color shows the connection quality.
// - visible of fps, inputLag and netGraph is not kept here: player.renderer.showFPS, showInputLag
//   and showNetGraph (the renderer's variables) stay the switch for them, see LINKED_TOGGLES.
// Anything missing or invalid falls back to the default, which is the classic layout.

export const HUD_ELEMENTS = ["scoreboard", "timer", "fps", "inputLag", "netGraph", "packetLoss"];
// Page elements (GameStateGUI); the others are texts drawn by the renderer.
export const BAR_ELEMENTS = ["scoreboard", "timer"];
export const TEXT_ELEMENTS = ["fps", "inputLag", "netGraph", "packetLoss"];
export const ANCHORS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"];

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 3;
export const MIN_OPACITY = 0.1;
export const MAX_OFFSET = 4000;

// Renderer variables (and player.renderer settings) that show or hide these elements.
export const LINKED_TOGGLES = { fps: "showFPS", inputLag: "showInputLag", netGraph: "showNetGraph" };

// The renderer's text sizes at scale 1, and the network graph: the ping text line, then the bars.
export const TEXT_FONT_SIZE = { fps: 16, inputLag: 16, netGraph: 16, packetLoss: 14 };
export const NET_GRAPH_SIZE = { width: 120, height: 40, textHeight: 20 };

// Elements whose color can follow the connection quality (color: null).
const QUALITY_COLORED = new Set(["netGraph", "packetLoss"]);

const DEFAULTS = {
  // x and y only apply once moved out of the bar.
  scoreboard: { visible: true, inBar: true, anchor: "top", x: -150, y: 0, scale: 1, opacity: 1 },
  timer: { visible: true, inBar: true, anchor: "top", x: 115, y: 0, scale: 1, opacity: 1 },
  fps: { visible: true, anchor: "top-left", x: 20, y: 20, scale: 1, opacity: 1, color: "#00ff00" },
  inputLag: { visible: true, anchor: "top-left", x: 20, y: 40, scale: 1, opacity: 1, color: "#ffff00" },
  netGraph: { visible: true, anchor: "top-left", x: 20, y: 60, scale: 1, opacity: 1, color: null },
  packetLoss: { visible: false, anchor: "top-left", x: 20, y: 124, scale: 1, opacity: 1, color: null },
};

const ANCHOR_FRACTIONS = {
  "top-left": [0, 0], "top": [0.5, 0], "top-right": [1, 0],
  "left": [0, 0.5], "center": [0.5, 0.5], "right": [1, 0.5],
  "bottom-left": [0, 1], "bottom": [0.5, 1], "bottom-right": [1, 1],
};
const ANCHOR_GRID = [
  ["top-left", "top", "top-right"],
  ["left", "center", "right"],
  ["bottom-left", "bottom", "bottom-right"],
];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const round1 = (value) => Math.round(value * 10) / 10;

export const isBarElement = (id) => BAR_ELEMENTS.includes(id);
export const hasQualityColor = (id) => QUALITY_COLORED.has(id);

export function defaultHudElement(id) {
  return { ...DEFAULTS[id] };
}

export function defaultHudLayout() {
  const layout = {};
  for (const id of HUD_ELEMENTS) layout[id] = defaultHudElement(id);
  return layout;
}

// "#abc" or "#aabbcc" -> "#aabbcc"; anything else -> null.
export function normalizeHexColor(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  const hex = match[1].length === 3 ? match[1].replace(/./g, (c) => c + c) : match[1];
  return "#" + hex.toLowerCase();
}

// A complete, valid element from whatever was saved for it.
export function normalizeHudElement(id, saved) {
  const defaults = DEFAULTS[id];
  const item = isObject(saved) ? saved : {};
  const result = {
    visible: typeof item.visible === "boolean" ? item.visible : defaults.visible,
    anchor: ANCHORS.includes(item.anchor) ? item.anchor : defaults.anchor,
    x: isNumber(item.x) ? round1(clamp(item.x, -MAX_OFFSET, MAX_OFFSET)) : defaults.x,
    y: isNumber(item.y) ? round1(clamp(item.y, -MAX_OFFSET, MAX_OFFSET)) : defaults.y,
    scale: isNumber(item.scale) ? clamp(item.scale, MIN_SCALE, MAX_SCALE) : defaults.scale,
    opacity: isNumber(item.opacity) ? clamp(item.opacity, MIN_OPACITY, 1) : defaults.opacity,
  };
  if (isBarElement(id)) result.inBar = typeof item.inBar === "boolean" ? item.inBar : defaults.inBar;
  else if (item.color === null && hasQualityColor(id)) result.color = null;
  else result.color = normalizeHexColor(item.color) ?? defaults.color;
  return result;
}

// The layout to draw: player.hud, with the visibility of the linked elements taken from the
// renderer settings (player.renderer, or anything with showFPS/showInputLag/showNetGraph). This is
// also what migrates players from before the HUD layout: they keep the classic spots and toggles.
export function resolveHudLayout(savedHud, toggles) {
  const elements = isObject(savedHud) && isObject(savedHud.elements) ? savedHud.elements : {};
  const layout = {};
  for (const id of HUD_ELEMENTS) layout[id] = normalizeHudElement(id, elements[id]);
  for (const [id, toggle] of Object.entries(LINKED_TOGGLES)) {
    if (typeof toggles?.[toggle] === "boolean") layout[id].visible = toggles[toggle];
  }
  return layout;
}

// What player.hud keeps of a layout: everything but the visibility the renderer toggles hold.
export function savedHudLayout(layout) {
  const elements = {};
  for (const id of HUD_ELEMENTS) {
    const item = normalizeHudElement(id, layout?.[id]);
    if (LINKED_TOGGLES[id]) delete item.visible;
    elements[id] = item;
  }
  return { elements };
}

// The renderer toggles of a layout: { showFPS, showInputLag, showNetGraph }.
export function hudToggles(layout) {
  const toggles = {};
  for (const [id, toggle] of Object.entries(LINKED_TOGGLES)) toggles[toggle] = !!layout?.[id]?.visible;
  return toggles;
}

// player.hud with one element changed (e.g. its visibility from Settings > Video).
export function updateSavedHudElement(savedHud, id, patch) {
  const hud = isObject(savedHud) ? savedHud : {};
  const elements = isObject(hud.elements) ? hud.elements : {};
  return { ...hud, elements: { ...elements, [id]: { ...(isObject(elements[id]) ? elements[id] : {}), ...patch } } };
}

// The element with its classic place, size, opacity and color, keeping whether it is shown.
export function resetHudElement(id, item) {
  return { ...defaultHudElement(id), visible: item?.visible ?? DEFAULTS[id].visible };
}

export function resetHudLayout(layout) {
  const result = {};
  for (const id of HUD_ELEMENTS) result[id] = resetHudElement(id, layout?.[id]);
  return result;
}

export function sameHudElement(a, b) {
  return Object.keys({ ...a, ...b }).every((key) => a?.[key] === b?.[key]);
}

export function anchorFractions(anchor) {
  const [ax, ay] = ANCHOR_FRACTIONS[anchor] ?? ANCHOR_FRACTIONS["top-left"];
  return { ax, ay };
}

// Where the element's anchor point goes on a view of width x height (px, from its top-left
// corner), kept inside the view so a layout made on a bigger screen still shows; ax and ay say
// which point of the element that is (0 = left/top, 0.5 = middle, 1 = right/bottom).
export function hudAnchorPoint(item, width, height) {
  const { ax, ay } = anchorFractions(item.anchor);
  return {
    x: clamp(ax * width + item.x, 0, width),
    y: clamp(ay * height + item.y, 0, height),
    ax,
    ay,
  };
}

// The anchor for a box (left, top, width, height) on a view: the third of the view its center is in.
export function anchorForBox(box, width, height) {
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const column = cx < width / 3 ? 0 : cx > (2 * width) / 3 ? 2 : 1;
  const row = cy < height / 3 ? 0 : cy > (2 * height) / 3 ? 2 : 1;
  return ANCHOR_GRID[row][column];
}

// The element placed so that it covers box on a view of width x height: anchored as given (or by
// where the box is) with the offsets that keep it there. A bar element leaves the bar.
export function placeHudBox(item, box, width, height, anchor = anchorForBox(box, width, height)) {
  const { ax, ay } = anchorFractions(anchor);
  const placed = {
    ...item,
    anchor,
    x: round1(clamp(box.left + ax * box.width - ax * width, -MAX_OFFSET, MAX_OFFSET)),
    y: round1(clamp(box.top + ay * box.height - ay * height, -MAX_OFFSET, MAX_OFFSET)),
  };
  if ("inBar" in item) placed.inBar = false;
  return placed;
}

// Moves a dragged box (left, top, width, height) so that its sides or middle line up with the
// view's sides and center, or with the other boxes, when they are within threshold px.
// Returns { left, top, guideX, guideY }: the lines it snapped to (null if none).
export function snapHudBox(box, width, height, others = [], threshold = 6) {
  const xs = [0, width / 2, width];
  const ys = [0, height / 2, height];
  for (const other of others) {
    xs.push(other.left, other.left + other.width / 2, other.left + other.width);
    ys.push(other.top, other.top + other.height / 2, other.top + other.height);
  }
  const snap = (start, size, lines) => {
    let best = null;
    for (const line of lines) {
      for (const part of [0, 0.5, 1]) {
        const distance = line - (start + part * size);
        if (Math.abs(distance) <= threshold && (!best || Math.abs(distance) < Math.abs(best.distance))) {
          best = { distance, line };
        }
      }
    }
    return best ? { position: start + best.distance, guide: best.line } : { position: start, guide: null };
  };
  const x = snap(box.left, box.width, xs), y = snap(box.top, box.height, ys);
  return { left: x.position, top: y.position, guideX: x.guide, guideY: y.guide };
}

// The size the renderer lays its texts out in on a width x height game area: the chosen
// resolution when it is stretched to the screen (as the renderer's resizeCanvas does), or the
// area itself.
export function hudViewSize(rendererSettings, width, height, isDesktopWindow) {
  const stretched = isDesktopWindow ? rendererSettings?.displayMode === "borderless" : true;
  const resolution = rendererSettings?.resolution;
  if (stretched && typeof resolution === "string" && resolution !== "native" && resolution !== "custom") {
    const [w, h] = resolution.split("x").map(Number);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return { width, height };
}

const HIDDEN_STYLE = { display: "none" };
const percent = (fraction) => `${fraction * 100}%`;

// How GameStateGUI places the scoreboard and timer (React styles):
// { free, empty, tall, scoreboard: { free, style }, timer: { free, style } }.
// free: some element is out of the bar, placed over the whole game area; empty: none is left in
// the bar; tall: one in the bar is bigger than it. The classic layout gives no styles at all.
export function hudBarPlacement(layout) {
  const inBar = (id) => layout[id].visible && layout[id].inBar;
  const place = (id) => {
    const item = layout[id];
    if (!item.visible) return { free: false, style: HIDDEN_STYLE };
    if (item.inBar) {
      const style = {};
      if (item.scale !== 1) style.zoom = item.scale;
      if (item.opacity !== 1) style.opacity = item.opacity;
      return { free: false, style };
    }
    const { ax, ay } = anchorFractions(item.anchor);
    const style = {
      left: `clamp(0px, calc(${percent(ax)} + ${item.x}px), 100%)`,
      top: `clamp(0px, calc(${percent(ay)} + ${item.y}px), 100%)`,
      transform: `translate(${percent(-ax)}, ${percent(-ay)}) scale(${item.scale})`,
      transformOrigin: `${percent(ax)} ${percent(ay)}`,
    };
    if (item.opacity !== 1) style.opacity = item.opacity;
    return { free: true, style };
  };
  const scoreboard = place("scoreboard"), timer = place("timer");
  // The scoreboard keeps its gap to the timer only while the timer is next to it.
  if (inBar("scoreboard") && !inBar("timer")) scoreboard.style = { ...scoreboard.style, marginRight: 0 };
  return {
    free: scoreboard.free || timer.free,
    empty: !inBar("scoreboard") && !inBar("timer"),
    tall: BAR_ELEMENTS.some((id) => inBar(id) && layout[id].scale > 1),
    scoreboard,
    timer,
  };
}
