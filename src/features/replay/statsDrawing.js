// The field, heatmaps and shot maps of the statistics dialog, drawn on a canvas in the normalized
// coordinates of replayStats.js (x and y from -1 to 1 between the field's lines, the team
// attacking to the right). The field keeps the proportions of the stadium the stats come from.

const MARGIN = 0.1; // drawn around the lines, in half-field units (room for the goals)
const GRASS = "#718c5a";
const GRASS_STRIPE = "#779461";
const OUTSIDE = "#627a4d";
const LINES = "#c7e6bd";
const STRIPES = 10;

// Height / width of the drawing of `field`.
export function pitchAspect(field) {
  const halfWidth = (Math.max(1, field?.goalLine ?? 1) + MARGIN) * (field?.width || 370);
  const halfHeight = (1 + MARGIN) * (field?.height || 170);
  return halfHeight / halfWidth;
}

// Where normalized field coordinates land on a canvas `width` CSS pixels wide.
export function pitchLayout(width, field) {
  const fieldWidth = field?.width || 370, fieldHeight = field?.height || 170;
  const height = width * pitchAspect(field);
  const scale = width / (2 * (Math.max(1, field?.goalLine ?? 1) + MARGIN) * fieldWidth); // pixels per stadium unit
  return {
    width,
    height,
    toX: (x) => width / 2 + x * fieldWidth * scale,
    toY: (y) => height / 2 + y * fieldHeight * scale,
    unit: scale,
    fieldWidth,
    fieldHeight,
  };
}

export function drawPitch(ctx, layout, field) {
  const { width, height, toX, toY, unit, fieldWidth } = layout;
  ctx.fillStyle = OUTSIDE;
  ctx.fillRect(0, 0, width, height);
  const left = toX(-1), right = toX(1), top = toY(-1), bottom = toY(1);
  ctx.fillStyle = GRASS;
  ctx.fillRect(left, top, right - left, bottom - top);
  ctx.fillStyle = GRASS_STRIPE;
  const stripe = (right - left) / STRIPES;
  for (let i = 0; i < STRIPES; i += 2) ctx.fillRect(left + i * stripe, top, stripe, bottom - top);

  ctx.strokeStyle = LINES;
  ctx.lineWidth = 2;
  ctx.strokeRect(left, top, right - left, bottom - top);
  ctx.beginPath();
  ctx.moveTo(toX(0), top);
  ctx.lineTo(toX(0), bottom);
  ctx.stroke();
  const kickOff = (field?.kickOffRadius ?? 0) * fieldWidth * unit;
  if (kickOff > 0) {
    ctx.beginPath();
    ctx.arc(toX(0), toY(0), kickOff, 0, 2 * Math.PI);
    ctx.stroke();
  }

  // Goals: the posts on each goal line and the net behind them.
  const goalLine = field?.goalLine ?? 1, goalHalf = field?.goalHalf ?? 0.38;
  const depth = 18 * unit;
  for (const side of [-1, 1]) {
    const x = toX(side * goalLine), y0 = toY(-goalHalf), y1 = toY(goalHalf);
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(side > 0 ? x : x - depth, y0, depth, y1 - y0);
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + side * depth, y0);
    ctx.lineTo(x + side * depth, y1);
    ctx.lineTo(x, y1);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    for (const y of [y0, y1]) {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2.5, 8 * unit), 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }
}

// The color of a heatmap cell holding `share` (0-1) of the busiest cell: from a light yellow
// for a little time to a deep red for the most.
export function heatColor(share) {
  const v = Math.max(0, Math.min(1, share));
  if (v <= 0) return [0, 0, 0, 0];
  const t = Math.pow(v, 0.6);
  return [255, Math.round(235 * (1 - t) + 30 * t), Math.round(90 * (1 - t)), Math.round(255 * (0.18 + 0.67 * t))];
}

// heat: cols x rows counts, row by row, over the field (from replayStats.js).
export function drawHeatmap(ctx, layout, heat, cols, rows) {
  let max = 0;
  for (let i = 0; i < heat.length; i++) if (heat[i] > max) max = heat[i];
  if (!max) return;
  const cells = document.createElement("canvas");
  cells.width = cols;
  cells.height = rows;
  const cellsCtx = cells.getContext("2d");
  const image = cellsCtx.createImageData(cols, rows);
  for (let i = 0; i < heat.length; i++) {
    const [r, g, b, a] = heatColor(heat[i] / max);
    image.data[i * 4] = r;
    image.data[i * 4 + 1] = g;
    image.data[i * 4 + 2] = b;
    image.data[i * 4 + 3] = a;
  }
  cellsCtx.putImageData(image, 0, 0);
  const left = layout.toX(-1), top = layout.toY(-1);
  const width = layout.toX(1) - left, height = layout.toY(1) - top;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.filter = `blur(${Math.max(2, Math.round(width / cols / 2))}px)`;
  ctx.drawImage(cells, left, top, width, height);
  ctx.restore();
}

// Radius in pixels of a shot of the given xG.
export const shotRadius = (xG) => 4 + 12 * Math.sqrt(Math.max(0, xG));

// colors: { 1: red team color, 2: blue team color }; hovered: the shot under the pointer.
export function drawShots(ctx, layout, shots, colors, hovered = null) {
  const goalX = layout.toX(1), goalY = layout.toY(0);
  // Smaller shots on top of bigger ones, so all of them can be pointed at.
  const ordered = [...shots].sort((a, b) => b.xG - a.xG);
  for (const shot of ordered) {
    const x = layout.toX(shot.x), y = layout.toY(shot.y), r = shotRadius(shot.xG);
    const color = colors[shot.team] ?? "#fff";
    if (shot === hovered) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(goalX, goalY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    switch (shot.outcome) {
      case "goal":
        ctx.fillStyle = "#ffdb72";
        ctx.fill();
        ctx.strokeStyle = "#fff";
        break;
      case "saved":
        ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
        ctx.fill();
        ctx.strokeStyle = color;
        break;
      case "blocked":
        ctx.fillStyle = "rgba(40, 40, 40, 0.75)";
        ctx.fill();
        ctx.strokeStyle = color;
        break;
      default: // off target, woodwork
        ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        ctx.fill();
        ctx.strokeStyle = color;
    }
    ctx.lineWidth = shot === hovered ? 3.5 : 2;
    ctx.stroke();
  }
}

// The shot drawn under the point (x, y) of the canvas, or null.
export function shotAtPoint(layout, shots, x, y) {
  let best = null, bestDistance = Infinity;
  for (const shot of shots) {
    const d = Math.hypot(layout.toX(shot.x) - x, layout.toY(shot.y) - y);
    if (d <= shotRadius(shot.xG) + 3 && d < bestDistance) {
      best = shot;
      bestDistance = d;
    }
  }
  return best;
}
