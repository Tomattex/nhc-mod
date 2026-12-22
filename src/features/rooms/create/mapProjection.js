// The room location map (MapPicker.jsx): an equirectangular world map drawn on a canvas twice as
// wide as it is tall, so at zoom 1 the whole world fits exactly. A view is { zoom, lon, lat }: how
// much it is enlarged and the point at the center of the canvas.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 12;
export const WORLD_VIEW = Object.freeze({ zoom: 1, lon: 0, lat: 0 });

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const pixelsPerDegree = (view, width) => (width / 360) * view.zoom;

export function toCanvas(lon, lat, view, width, height) {
  const scale = pixelsPerDegree(view, width);
  return { x: width / 2 + (lon - view.lon) * scale, y: height / 2 - (lat - view.lat) * scale };
}

export function fromCanvas(x, y, view, width, height) {
  const scale = pixelsPerDegree(view, width);
  return { lon: view.lon + (x - width / 2) / scale, lat: view.lat - (y - height / 2) / scale };
}

// Keeps the zoom in range and the world filling the canvas (no empty space past its edges).
export function clampView(view, width, height) {
  const zoom = clamp(Number(view.zoom) || MIN_ZOOM, MIN_ZOOM, MAX_ZOOM);
  const scale = pixelsPerDegree({ zoom }, width);
  const halfLon = width / 2 / scale, halfLat = height / 2 / scale;
  return {
    zoom,
    lon: halfLon >= 180 ? 0 : clamp(view.lon, -180 + halfLon, 180 - halfLon),
    lat: halfLat >= 90 ? 0 : clamp(view.lat, -90 + halfLat, 90 - halfLat),
  };
}

// Zooms by `factor` keeping the point under (x, y) where it is (mouse wheel).
export function zoomAt(view, factor, x, y, width, height) {
  const point = fromCanvas(x, y, view, width, height);
  const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const scale = pixelsPerDegree({ zoom }, width);
  return clampView({ zoom, lon: point.lon - (x - width / 2) / scale, lat: point.lat + (y - height / 2) / scale }, width, height);
}

// Moves the map along with a drag of (dx, dy) pixels.
export function panBy(view, dx, dy, width, height) {
  const scale = pixelsPerDegree(view, width);
  return clampView({ zoom: view.zoom, lon: view.lon - dx / scale, lat: view.lat + dy / scale }, width, height);
}

// Degrees between graticule lines: denser as the map gets closer.
export const graticuleStep = (zoom) => (zoom >= 6 ? 5 : zoom >= 3 ? 10 : 30);

// Whether a point of the canvas is on the world (not past the poles or the date line).
export const isOnWorld = ({ lat, lon }) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
