// Small previews of the field background (Settings > Video), drawn on a 2D canvas the way
// renderer.js initBackground draws it: same textures, scales, line colors and kick-off marks.
import { imagePattern } from "../../utils/canvas.js";

// Field sizes like the default stadiums' backgrounds (Classic and Hockey), in game units.
const GRASS_FIELD = { width: 370, height: 170, kickOffRadius: 75, cornerRadius: 0, color: "#718c5a" };
const HOCKEY_FIELD = { width: 398, height: 182, kickOffRadius: 75, cornerRadius: 75, goalLine: 300 };

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

// ctx: prepared for a canvas of width x height CSS px. images/scales: { grass, grassOutside } for
// "grass", { hockey, hockeyOutside } for "hockey" (image elements, and their texture scales; no
// grassOutside picture: the stadium's color around the field).
export function drawFieldPreview(ctx, kind, { width, height, images, scales }) {
  const field = kind === "grass" ? GRASS_FIELD : HOCKEY_FIELD;
  // Game units -> CSS px, leaving some of the surroundings visible.
  const zoom = Math.min(width / (2 * field.width + 80), height / (2 * field.height + 60));
  const cx = width / 2, cy = height / 2;
  const left = cx - field.width * zoom, top = cy - field.height * zoom;
  const w = 2 * field.width * zoom, h = 2 * field.height * zoom;
  const lineWidth = Math.max(1, 3 * zoom);
  ctx.lineWidth = lineWidth;

  if (kind === "grass") {
    ctx.fillStyle = images.grassOutside ? imagePattern(ctx, images.grassOutside, { scale: scales.grassOutside * zoom }) : field.color;
    ctx.fillRect(0, 0, width, height);
    roundRect(ctx, left, top, w, h, field.cornerRadius * zoom);
    if (images.grass) ctx.fillStyle = imagePattern(ctx, images.grass, { scale: scales.grass * zoom, x: left, y: top });
    ctx.fill();
    ctx.strokeStyle = "#c7e6bd";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx, top + h);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, field.kickOffRadius * zoom, 0, 2 * Math.PI);
    ctx.stroke();
    return;
  }

  ctx.fillStyle = images.hockeyOutside ? imagePattern(ctx, images.hockeyOutside, { scale: scales.hockeyOutside * zoom }) : "#575757";
  ctx.fillRect(0, 0, width, height);
  roundRect(ctx, left, top, w, h, field.cornerRadius * zoom);
  ctx.fillStyle = images.hockey ? imagePattern(ctx, images.hockey, { scale: scales.hockey * zoom, x: left, y: top }) : "#6d6d6d";
  ctx.fill();
  ctx.strokeStyle = "#e9cc6e";
  ctx.stroke();
  // Dashed center line (the game alternates yellow and gray).
  ctx.save();
  ctx.setLineDash([7.5 * zoom * 2, 7.5 * zoom * 2]);
  ctx.beginPath();
  ctx.moveTo(cx, top + 8 * zoom);
  ctx.lineTo(cx, top + h);
  ctx.stroke();
  ctx.restore();
  const delta = (field.width - field.goalLine) * zoom;
  const kickOff = (color, x, ccw) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, field.kickOffRadius * zoom, -Math.PI / 2, Math.PI / 2, ccw);
    ctx.moveTo(cx + x, top);
    ctx.lineTo(cx + x, top + h);
    ctx.stroke();
  };
  kickOff("#85ACF3", delta, false);
  kickOff("#E18977", -delta, true);
}
