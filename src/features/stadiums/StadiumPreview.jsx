import { useEffect, useRef, useState } from "react";
import grass from "../../assets/images/grass.png";
import concrete from "../../assets/images/concrete.png";
import concrete2 from "../../assets/images/concrete2.png";
import { fitView, previewShapes } from "./stadiumPreview.js";

// The game's own field textures (createGameRenderer.js), loaded once.
const textures = { grass: null, concrete: null, concrete2: null };
let texturesLoading = null;

function loadTextures() {
  texturesLoading ??= Promise.all(
    Object.entries({ grass, concrete, concrete2 }).map(([name, src]) => new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        textures[name] = image;
        resolve();
      };
      image.onerror = () => resolve(); // plain colors then
      image.src = src;
    }))
  );
  return texturesLoading;
}

function texture(ctx, name) {
  const image = textures[name];
  const pattern = image && ctx.createPattern(image, "repeat");
  pattern?.setTransform?.(new DOMMatrix().scale(2)); // as the game draws them
  return pattern || null;
}

function cssVar(name, fallback) {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  } catch {
    return fallback;
  }
}

function fieldPath(ctx, { width, height, cornerRadius }) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-width, -height, 2 * width, 2 * height, Math.min(cornerRadius, width, height));
  else ctx.rect(-width, -height, 2 * width, 2 * height);
}

function line(ctx, x0, y0, x1, y1) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

// Draws in map units: background (grass or hockey field), visible segments, goal lines in the
// teams' colors and colored discs, roughly as the game shows them.
function drawStadium(ctx, shapes, width, height, dpr) {
  const { scale, offsetX, offsetY } = fitView(shapes.bounds, width, height, 4);
  const px = 1 / scale; // one CSS pixel in map units
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
  const { bg } = shapes;
  const left = -offsetX / scale;
  const top = -offsetY / scale;

  ctx.fillStyle = (bg.type === 2 && texture(ctx, "concrete2")) || (bg.type === 2 ? "#555555" : bg.color);
  ctx.fillRect(left, top, width / scale, height / scale);

  if ((bg.type === 1 || bg.type === 2) && bg.width > 0 && bg.height > 0) {
    const hockey = bg.type === 2;
    fieldPath(ctx, bg);
    ctx.fillStyle = texture(ctx, hockey ? "concrete" : "grass") || (hockey ? "#777777" : bg.color);
    ctx.fill();
    ctx.lineWidth = px;
    ctx.strokeStyle = hockey ? "#e9cc6e" : "#c7e6bd";
    ctx.stroke();
    line(ctx, 0, -bg.height, 0, bg.height);
    if (!hockey) {
      ctx.beginPath();
      ctx.arc(0, 0, bg.kickOffRadius, 0, 2 * Math.PI);
      ctx.stroke();
    } else {
      // Hockey: each half of the kick-off circle and goal line in its team's color.
      const delta = bg.goalLine < bg.cornerRadius ? 0 : bg.width - bg.goalLine;
      for (const [color, sign] of [["#85acf3", 1], ["#e18977", -1]]) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(0, 0, bg.kickOffRadius, -Math.PI / 2, Math.PI / 2, sign < 0);
        ctx.stroke();
        if (delta) line(ctx, sign * delta, -bg.height, sign * delta, bg.height);
      }
    }
  }

  ctx.lineWidth = 1.5 * px;
  for (const s of shapes.segments) {
    ctx.strokeStyle = s.color;
    ctx.beginPath();
    if (s.arc) ctx.arc(s.arc.cx, s.arc.cy, s.arc.r, s.arc.a0, s.arc.a1);
    else {
      ctx.moveTo(s.x0, s.y0);
      ctx.lineTo(s.x1, s.y1);
    }
    ctx.stroke();
  }

  ctx.lineWidth = 2 * px;
  const teamColors = { 1: cssVar("--team-red", "#e56e56"), 2: cssVar("--team-blue", "#5689e5") };
  for (const g of shapes.goals) {
    ctx.strokeStyle = teamColors[g.team] ?? "#ffffff";
    line(ctx, g.x0, g.y0, g.x1, g.y1);
  }

  ctx.lineWidth = px;
  ctx.strokeStyle = "#000000";
  for (const d of shapes.discs) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, Math.max(d.r, 1.5 * px), 0, 2 * Math.PI);
    ctx.fillStyle = d.color;
    ctx.fill();
    ctx.stroke();
  }
}

// A small drawing of a node-haxball Stadium (null draws nothing).
export default function StadiumPreview({ stadium, width = 220, height = 132 }) {
  const canvasRef = useRef(null);
  const [texturesReady, setTexturesReady] = useState(() => !!textures.grass);

  useEffect(() => {
    let alive = true;
    loadTextures().then(() => alive && setTexturesReady(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!stadium) return;
    try {
      drawStadium(ctx, previewShapes(stadium), width, height, dpr);
    } catch (e) {
      console.warn("Could not draw the stadium preview", e);
    }
  }, [stadium, width, height, texturesReady]);

  return <canvas ref={canvasRef} className="stadium-preview-canvas" style={{ width, height }} aria-hidden="true" />;
}
