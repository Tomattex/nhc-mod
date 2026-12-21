// Draws a kit on a 2D canvas the way the game's renderer draws a player (renderer.js:
// redrawPlayerDisc for the stripes, the avatar text and the disc border).
import { gameRotation } from "./kits.js";

const AVATAR_FONT = '"Arial Black", "Arial Bold", Gadget, sans-serif';

// ctx: a 2D context; (x, y) the center and `radius` the disc radius in canvas px. `scale` is canvas
// px per game unit (the game's player radius is 15 units), for the border and the text size.
export function drawKitDisc(ctx, kit, { x, y, radius, scale = radius / 15, label = "", lineWidth = 2 }) {
  const n = kit.stripes.length;
  const step = (2 * radius) / n;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, 2 * Math.PI);
  ctx.save();
  ctx.clip();
  ctx.save();
  // Stripes are vertical bands, left to right, turned by the kit angle (as the game rounds it).
  ctx.rotate(gameRotation(kit.angle));
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = "#" + kit.stripes[i];
    // A little overlap, so no seam shows between two stripes.
    ctx.fillRect(-radius + i * step, -radius, step + (i < n - 1 ? 1 : 0), 2 * radius);
  }
  ctx.restore();
  if (label) {
    ctx.fillStyle = "#" + kit.text;
    ctx.font = `900 ${Math.round((15 + 1) * scale)}px ${AVATAR_FONT}`;
    ctx.textAlign = "center";
    // Centered on the font's ascent + descent box, as Pixi centers the text (anchor 0.5).
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ctx.measureText(label);
    if (ascent != null && descent != null) {
      ctx.textBaseline = "alphabetic";
      ctx.fillText(label, 0, (ascent - descent) / 2);
    } else {
      ctx.textBaseline = "middle";
      ctx.fillText(label, 0, 0);
    }
  }
  ctx.restore();
  if (lineWidth > 0) {
    ctx.lineWidth = lineWidth * scale;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
  }
  ctx.restore();
}
