// Where a created room shows up in the room list: the player's own location ("auto") or one the
// host picks ("custom": latitude, longitude and the country whose flag the list shows).

export const LATITUDE_LIMIT = 90;
export const LONGITUDE_LIMIT = 180;

// A coordinate typed in a field: { value, error } with error null, "empty", "invalid" or "range".
// A decimal comma is accepted too ("-34,6").
export function parseCoordinate(text, limit) {
  const clean = String(text ?? "").trim().replace(",", ".");
  if (!clean) return { value: null, error: "empty" };
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(clean)) return { value: null, error: "invalid" };
  const value = Number(clean);
  if (!Number.isFinite(value)) return { value: null, error: "invalid" };
  if (Math.abs(value) > limit) return { value: null, error: "range" };
  return { value, error: null };
}

// For a field: up to 3 decimals (about 100 m), without trailing zeros; "" when unknown.
export function formatCoordinate(value) {
  if (value == null || !Number.isFinite(Number(value))) return "";
  return String(Math.round(Number(value) * 1000) / 1000);
}

// The country (countries.json: { abbr, lat, lon }) whose center is closest to a point: a good
// guess for the flag after picking a spot on the map.
export function nearestCountry(lat, lon, countries) {
  let best = null, bestDistance = Infinity;
  const cos = Math.cos((lat * Math.PI) / 180);
  for (const country of countries ?? []) {
    if (!Number.isFinite(country?.lat) || !Number.isFinite(country?.lon)) continue;
    let dLon = Math.abs(country.lon - lon);
    if (dLon > 180) dLon = 360 - dLon; // across the date line
    const dx = dLon * cos, dy = country.lat - lat;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = country.abbr;
    }
  }
  return best;
}

// The geo node-haxball gets for the room ({ lat, lon, flag }): the custom one when it is complete
// and valid, otherwise the player's own (Utils.getGeo's), otherwise null.
export function roomGeo(geoMode, customGeo, playerGeo) {
  if (geoMode === "custom" && customGeo) {
    const { lat, lon, flag } = customGeo;
    if (Number.isFinite(lat) && Math.abs(lat) <= LATITUDE_LIMIT && Number.isFinite(lon) && Math.abs(lon) <= LONGITUDE_LIMIT) {
      return { lat, lon, flag: flag || playerGeo?.flag || "" };
    }
  }
  return playerGeo ? { lat: playerGeo.lat, lon: playerGeo.lon, flag: playerGeo.flag } : null;
}
