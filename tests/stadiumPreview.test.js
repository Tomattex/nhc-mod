import test from "node:test";
import assert from "node:assert/strict";
import { colorToCss, fitView, previewShapes, stadiumSummary } from "../src/features/stadiums/stadiumPreview.js";

const vertex = (x, y) => ({ pos: { x, y } });
const STADIUM = {
  name: "Tiny",
  width: 200,
  height: 100,
  bgType: 1,
  bgColor: 0x718c5a,
  bgWidth: 150,
  bgHeight: 80,
  bgCornerRadius: 0,
  bgKickOffRadius: 40,
  bgGoalLine: 0,
  segments: [
    { v0: vertex(-150, -80), v1: vertex(150, -80), vis: true, color: 0xffffff, arcCenter: null, arcRadius: 0 },
    { v0: vertex(0, -10), v1: vertex(10, 0), vis: true, color: 0, arcCenter: { x: 0, y: 0 }, arcRadius: 10 },
    { v0: vertex(0, 0), v1: vertex(5, 5), vis: false, color: 0 },
    { v0: vertex(0, 0), v1: vertex(5, 5), vis: true, color: -1 },
  ],
  goals: [
    { p0: { x: -150, y: -30 }, p1: { x: -150, y: 30 }, team: { id: 1 } },
    { p0: { x: 150, y: -30 }, p1: { x: 150, y: 30 }, team: { id: 2 } },
  ],
  discs: [
    { pos: { x: 0, y: 0 }, radius: 10, color: 0xffffff },
    { pos: { x: 150, y: 30 }, radius: 8, color: -1 },
  ],
};

test("colorToCss reads node-haxball colors, -1 is not drawn", () => {
  assert.equal(colorToCss(0xff8800), "#ff8800");
  assert.equal(colorToCss(0), "#000000");
  assert.equal(colorToCss(-1), null);
  assert.equal(colorToCss(undefined), null);
});

test("previewShapes keeps what is visible: segments (and arcs), goals and discs", () => {
  const shapes = previewShapes(STADIUM);
  assert.equal(shapes.segments.length, 2);
  assert.equal(shapes.segments[0].arc, null);
  const { arc } = shapes.segments[1];
  assert.equal(arc.r, 10);
  assert.equal(arc.a0, -Math.PI / 2);
  assert.equal(arc.a1, 0);
  assert.deepEqual(shapes.goals.map((g) => g.team), [1, 2]);
  assert.equal(shapes.discs.length, 1, "transparent discs are not drawn");
  assert.equal(shapes.bg.color, "#718c5a");
  assert.deepEqual(shapes.bounds, { minX: -200, minY: -100, maxX: 200, maxY: 100 });
  assert.deepEqual(stadiumSummary(STADIUM), { name: "Tiny", width: 200, height: 100, goals: 2, discs: 2 });
});

test("a stadium without width and height is framed around what it draws", () => {
  const shapes = previewShapes({ ...STADIUM, width: 0, height: 0 });
  // The ball (radius 10 at the center) reaches lowest; the transparent disc is not drawn.
  assert.deepEqual(shapes.bounds, { minX: -150, minY: -80, maxX: 150, maxY: 10 });
  assert.deepEqual(previewShapes({}).bounds, { minX: -100, minY: -100, maxX: 100, maxY: 100 });
});

test("fitView centers the bounds and keeps their proportions", () => {
  const view = fitView({ minX: -200, minY: -100, maxX: 200, maxY: 100 }, 220, 140, 10);
  assert.equal(view.scale, 0.5);
  assert.equal(view.offsetX, 110);
  assert.equal(view.offsetY, 70);
});
