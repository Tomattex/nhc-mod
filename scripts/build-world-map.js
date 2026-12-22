// Builds src/assets/data/worldLand.json, the land outlines the room location map draws
// (src/features/rooms/create/MapPicker.jsx), from Natural Earth's 1:110m land (public domain) as
// the world-atlas package ships it in TopoJSON:
//
//   curl -L -o land-110m.json https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json
//   node scripts/build-world-map.js land-110m.json
//
// Output: { polygons: [[ring, ...], ...] }, each ring a flat [lon, lat, lon, lat, ...] list rounded
// to PRECISION decimals (a point every ~10 km is far more than the map can show).
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const PRECISION = 1;
const OUTPUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/assets/data/worldLand.json");

const input = process.argv[2];
if (!input) {
  console.error("Usage: node scripts/build-world-map.js <land-110m.json>");
  process.exit(1);
}
const topology = JSON.parse(fs.readFileSync(input, "utf8"));

// TopoJSON arcs are quantized and delta-encoded: decode them to [lon, lat] points.
const { scale = [1, 1], translate = [0, 0] } = topology.transform ?? {};
const arcs = topology.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return topology.transform ? [x * scale[0] + translate[0], y * scale[1] + translate[1]] : [dx, dy];
  });
});

// A ring is a list of arc indexes; ~i is arc i walked backwards. Consecutive arcs share their joint.
function ringPoints(indexes) {
  const points = [];
  for (const index of indexes) {
    const arc = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
    arc.forEach((point, i) => {
      if (i > 0 || points.length === 0) points.push(point);
    });
  }
  return points;
}

const round = (value) => Math.round(value * 10 ** PRECISION) / 10 ** PRECISION;

function flatRing(points) {
  const flat = [];
  let lastX = null, lastY = null;
  for (const [lon, lat] of points) {
    const x = round(lon), y = round(lat);
    if (x === lastX && y === lastY) continue;
    flat.push(x, y);
    lastX = x;
    lastY = y;
  }
  return flat.length >= 6 ? flat : null; // fewer than 3 points: too small to see
}

const polygons = [];
for (const object of Object.values(topology.objects)) {
  const geometries = object.type === "GeometryCollection" ? object.geometries : [object];
  for (const geometry of geometries) {
    const list = geometry.type === "Polygon" ? [geometry.arcs] : geometry.type === "MultiPolygon" ? geometry.arcs : [];
    for (const polygon of list) {
      const rings = polygon.map(ringPoints).map(flatRing).filter(Boolean);
      if (rings.length) polygons.push(rings);
    }
  }
}

fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, JSON.stringify({ source: "Natural Earth 1:110m land (public domain), via world-atlas", polygons }));
console.log(`${polygons.length} polygons, ${fs.statSync(OUTPUT).size} bytes -> ${OUTPUT}`);
