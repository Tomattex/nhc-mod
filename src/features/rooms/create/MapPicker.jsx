import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import countries from "../../../components/settingsTabs/MiscComponents/countries.json";
import {
  WORLD_VIEW, clampView, fromCanvas, graticuleStep, isOnWorld, panBy, pixelsPerDegree, toCanvas, zoomAt,
} from "./mapProjection.js";
import { formatCoordinate, nearestCountry } from "./roomLocation.js";
import { t, useT } from "../../../i18n/index.js";

// Painted like a HaxBall field: grass land with the field's line color, and the host as a red disc.
const COLORS = {
  land: "#718c5a",
  coast: "#c7e6bd",
  grid: "rgba(199, 230, 189, 0.12)",
  equator: "rgba(199, 230, 189, 0.3)",
  marker: "#e56e56",
  markerEdge: "#000000",
};
const MARKER_RADIUS = 8;
const DRAG_THRESHOLD = 4; // px a press may move and still be a click
const WHEEL_ZOOM = 1.25;
const BUTTON_ZOOM = 1.6;

// The land outlines (scripts/build-world-map.js), loaded the first time the map opens: no need to
// make the app bigger for a dialog that is rarely used.
let landPromise = null;
const loadLand = () => (landPromise ??= import("../../../assets/data/worldLand.json")
  .then((mod) => (mod.default ?? mod).polygons)
  .catch((err) => {
    console.error("Could not load the world map", err);
    landPromise = null;
    return [];
  }));

function oceanColor() {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--bg-secondary").trim();
  return value || "#111619";
}

function drawMap(ctx, width, height, view, land, marker) {
  ctx.fillStyle = oceanColor();
  ctx.fillRect(0, 0, width, height);

  const point = (lon, lat) => toCanvas(lon, lat, view, width, height);
  ctx.beginPath();
  for (const polygon of land) {
    for (const ring of polygon) {
      for (let i = 0; i < ring.length; i += 2) {
        const { x, y } = point(ring[i], ring[i + 1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
  }
  ctx.fillStyle = COLORS.land;
  ctx.fill("evenodd");
  ctx.lineWidth = 1;
  ctx.strokeStyle = COLORS.coast;
  ctx.stroke();

  // Graticule, the equator a bit brighter.
  const step = graticuleStep(view.zoom);
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += step) {
    const a = point(lon, 90), b = point(lon, -90);
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(Math.round(a.x) + 0.5, a.y);
    ctx.lineTo(Math.round(b.x) + 0.5, b.y);
    ctx.stroke();
  }
  for (let lat = -90; lat <= 90; lat += step) {
    const a = point(-180, lat), b = point(180, lat);
    ctx.strokeStyle = lat === 0 ? COLORS.equator : COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(a.x, Math.round(a.y) + 0.5);
    ctx.lineTo(b.x, Math.round(b.y) + 0.5);
    ctx.stroke();
  }

  if (marker) {
    const { x, y } = point(marker.lon, marker.lat);
    ctx.beginPath();
    ctx.arc(x, y, MARKER_RADIUS, 0, 2 * Math.PI);
    ctx.fillStyle = COLORS.marker;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.markerEdge;
    ctx.stroke();
  }
}

// Picks where the room is: click the map to put the host there; the wheel zooms, dragging moves it.
// lat/lon: the current location (or null); onPick({ lat, lon, flag }) when the player confirms it
// (flag: the country nearest to the spot, a guess they can change afterwards).
export default function MapPicker({ lat, lon, onPick, onClose }) {
  useT();
  const canvasRef = useRef(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const pressRef = useRef(null); // { pointerId, x, y, view, dragged }
  const start = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  const [marker, setMarker] = useState(start);
  const [view, setView] = useState(WORLD_VIEW);
  const [hover, setHover] = useState(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [land, setLand] = useState([]);

  useEffect(() => {
    let alive = true;
    loadLand().then((polygons) => alive && setLand(polygons));
    return () => { alive = false; };
  }, []);

  // The canvas follows its box (the dialog shrinks on small windows), in device pixels.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const update = () => {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (width > 0 && height > 0) setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  sizeRef.current = size;

  // Enter picks the spot from the start, not the create dialog's button behind.
  useEffect(() => {
    canvasRef.current?.focus();
  }, []);

  // Starts close to the current location when there is one.
  const centeredRef = useRef(false);
  useEffect(() => {
    if (centeredRef.current || !size.width || !start) return;
    centeredRef.current = true;
    setView(clampView({ zoom: 3, lon: start.lon, lat: start.lat }, size.width, size.height));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const { width, height } = size;
    if (!canvas || !width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMap(ctx, width, height, clampView(view, width, height), land, marker);
  }, [view, marker, size, land]);

  const pointAt = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const placeAt = (x, y) => {
    const { width, height } = sizeRef.current;
    const spot = fromCanvas(x, y, clampView(view, width, height), width, height);
    if (!isOnWorld(spot)) return;
    setMarker({ lat: Math.round(spot.lat * 1000) / 1000, lon: Math.round(spot.lon * 1000) / 1000 });
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pressRef.current = { pointerId: e.pointerId, ...pointAt(e), view, dragged: false };
  };
  const onPointerMove = (e) => {
    const { x, y } = pointAt(e);
    const { width, height } = sizeRef.current;
    const press = pressRef.current;
    if (press && press.pointerId === e.pointerId) {
      const dx = x - press.x, dy = y - press.y;
      if (press.dragged || Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        press.dragged = true;
        setView(panBy(clampView(press.view, width, height), dx, dy, width, height));
      }
    }
    const spot = fromCanvas(x, y, clampView(view, width, height), width, height);
    setHover(isOnWorld(spot) ? spot : null);
  };
  const onPointerUp = (e) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    pressRef.current = null;
    if (!press.dragged) {
      const { x, y } = pointAt(e);
      placeAt(x, y);
    }
  };

  // The wheel zooms where the pointer is (a listener of its own: React's is passive).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const { width, height } = sizeRef.current;
      const factor = e.deltaY < 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM;
      setView((current) => zoomAt(clampView(current, width, height), factor, e.clientX - rect.left, e.clientY - rect.top, width, height));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (factor) => {
    const { width, height } = sizeRef.current;
    setView((current) => zoomAt(clampView(current, width, height), factor, width / 2, height / 2, width, height));
  };

  const confirm = useCallback(() => {
    if (!marker) return;
    onPick?.({ lat: marker.lat, lon: marker.lon, flag: nearestCountry(marker.lat, marker.lon, countries) });
    onClose?.();
  }, [marker, onPick, onClose]);

  const onKeyDown = (e) => {
    e.stopPropagation(); // the create dialog's Enter must not create the room from here
    if (e.key === "Enter") {
      e.preventDefault();
      confirm();
    }
  };

  const pixels = size.width ? pixelsPerDegree(clampView(view, size.width, size.height), size.width) : 0;
  return (
    <div className="dialog map-picker-view" onKeyDown={onKeyDown}>
      <h1>{t("Room location")}</h1>
      <p className="create-room-hint">{t("Click the map to put the room there. Scroll to zoom, drag to move.")}</p>
      <canvas
        ref={canvasRef}
        className="map-picker-canvas"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { pressRef.current = null; }}
        onPointerLeave={() => setHover(null)}
      />
      <div className="map-picker-info">
        <span>
          {marker
            ? t("Selected: {lat}, {lon}", { lat: formatCoordinate(marker.lat), lon: formatCoordinate(marker.lon) })
            : t("Nothing selected yet")}
        </span>
        <span className="map-picker-hover">
          {hover ? `${formatCoordinate(hover.lat)}, ${formatCoordinate(hover.lon)}` : ""}
        </span>
      </div>
      <div className="row map-picker-buttons">
        <button type="button" onClick={() => zoomBy(BUTTON_ZOOM)} title={t("Zoom in")} disabled={pixels === 0}>+</button>
        <button type="button" onClick={() => zoomBy(1 / BUTTON_ZOOM)} title={t("Zoom out")} disabled={view.zoom <= 1}>-</button>
        <button type="button" onClick={() => setView(WORLD_VIEW)}>{t("Whole world")}</button>
        <button type="button" onClick={onClose}>{t("Cancel")}</button>
        <button type="button" className="confirm-primary" onClick={confirm} disabled={!marker}>{t("Select")}</button>
      </div>
    </div>
  );
}
