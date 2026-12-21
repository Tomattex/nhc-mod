// Small helpers for the 2D canvases of previews (kits, field backgrounds).

// Sizes a canvas for its CSS size and the screen's pixel ratio; returns its context, cleared and
// scaled so it draws in CSS px.
export function prepareCanvas(canvas, width, height) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(width * dpr), h = Math.round(height * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

// A fill style repeating `image`, each image px drawn `scale` canvas px wide, starting at (x, y).
export function imagePattern(ctx, image, { scale = 1, x = 0, y = 0 } = {}) {
  const pattern = ctx.createPattern(image, "repeat");
  if (pattern?.setTransform && typeof DOMMatrix !== "undefined")
    pattern.setTransform(new DOMMatrix().translate(x, y).scale(scale, scale));
  return pattern;
}
