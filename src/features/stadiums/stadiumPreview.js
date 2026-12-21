// What the stadium manager's preview draws of a node-haxball Stadium: plain shapes in map units, and
// the scale that fits them in the canvas. Kept apart from the canvas code so it can be tested.

// node-haxball colors are integers; -1 is transparent (null here: not drawn).
export function colorToCss(color) {
  if (typeof color !== "number" || !Number.isFinite(color) || color < 0) return null;
  return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

const finite = (...values) => values.every((v) => typeof v === "number" && Number.isFinite(v));

export function stadiumSummary(stadium) {
  return {
    name: stadium?.name ?? "",
    width: stadium?.width ?? 0,
    height: stadium?.height ?? 0,
    goals: stadium?.goals?.length ?? 0,
    discs: stadium?.discs?.length ?? 0,
  };
}

// The area the camera shows (the stadium's width and height go from the center to each side);
// stadiums without one are framed around what they draw.
export function viewBounds(stadium, shapes) {
  const w = stadium?.width;
  const h = stadium?.height;
  if (finite(w, h) && w > 0 && h > 0) return { minX: -w, minY: -h, maxX: w, maxY: h };
  const xs = [];
  const ys = [];
  for (const s of shapes.segments) {
    xs.push(s.x0, s.x1);
    ys.push(s.y0, s.y1);
  }
  for (const d of shapes.discs) {
    xs.push(d.x - d.r, d.x + d.r);
    ys.push(d.y - d.r, d.y + d.r);
  }
  if (!xs.length) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

export function previewShapes(stadium) {
  const segments = [];
  for (const s of stadium?.segments ?? []) {
    const color = colorToCss(s?.color);
    const p0 = s?.v0?.pos;
    const p1 = s?.v1?.pos;
    if (!s?.vis || !color || !p0 || !p1 || !finite(p0.x, p0.y, p1.x, p1.y)) continue;
    const c = s.arcCenter;
    // Curved segments are arcs around arcCenter, from v0 to v1 (as the game draws them).
    const arc = c && finite(c.x, c.y, s.arcRadius)
      ? { cx: c.x, cy: c.y, r: s.arcRadius, a0: Math.atan2(p0.y - c.y, p0.x - c.x), a1: Math.atan2(p1.y - c.y, p1.x - c.x) }
      : null;
    segments.push({ x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, color, arc });
  }
  const goals = [];
  for (const g of stadium?.goals ?? []) {
    if (!g?.p0 || !g?.p1 || !finite(g.p0.x, g.p0.y, g.p1.x, g.p1.y)) continue;
    goals.push({ x0: g.p0.x, y0: g.p0.y, x1: g.p1.x, y1: g.p1.y, team: typeof g.team === "object" ? g.team?.id : g.team });
  }
  const discs = [];
  for (const d of stadium?.discs ?? []) {
    const color = colorToCss(d?.color);
    if (!color || !d?.pos || !finite(d.pos.x, d.pos.y, d.radius) || d.radius <= 0) continue;
    discs.push({ x: d.pos.x, y: d.pos.y, r: d.radius, color });
  }
  const bg = {
    type: stadium?.bgType ?? 0,
    color: colorToCss(stadium?.bgColor) ?? "#718c5a",
    width: finite(stadium?.bgWidth) ? stadium.bgWidth : 0,
    height: finite(stadium?.bgHeight) ? stadium.bgHeight : 0,
    cornerRadius: finite(stadium?.bgCornerRadius) ? Math.max(0, stadium.bgCornerRadius) : 0,
    kickOffRadius: finite(stadium?.bgKickOffRadius) ? Math.max(0, stadium.bgKickOffRadius) : 0,
    goalLine: finite(stadium?.bgGoalLine) ? stadium.bgGoalLine : 0,
  };
  const shapes = { bg, segments, goals, discs };
  shapes.bounds = viewBounds(stadium, shapes);
  return shapes;
}

// Canvas position = map position * scale + offset, with the whole of `bounds` inside the canvas.
export function fitView(bounds, width, height, padding = 4) {
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.max(1e-6, Math.min((width - 2 * padding) / bw, (height - 2 * padding) / bh));
  return {
    scale,
    offsetX: width / 2 - (bounds.minX + bw / 2) * scale,
    offsetY: height / 2 - (bounds.minY + bh / 2) * scale,
  };
}
