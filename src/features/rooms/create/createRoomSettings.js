// The create room dialog's saved settings (playerData.createRoom) and the limits of its fields.
import playerDefaultValues from "../../../hooks/PlayerDataDefaultValues.js";
import { LATITUDE_LIMIT, LONGITUDE_LIMIT } from "./roomLocation.js";

export const CREATE_ROOM_DEFAULTS = playerDefaultValues.createRoom;
// As many players as HaxBall's own dialog offers.
export const MAX_PLAYERS = { min: 2, max: 20 };
export const ROOM_NAME_MAX_LENGTH = 40;
// The script is kept with the settings (localStorage): a big one would crowd everything else out.
export const MAX_SCRIPT_BYTES = 512 * 1024;

// The room name the dialog offers when the player did not write one.
export const defaultRoomName = (nick) => `${nick || "Player"}'s room`;

const coordinate = (value, limit) => {
  const n = value === null || value === "" ? NaN : Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
};

// Always a complete, valid settings object, whatever was saved (or hand-edited) before.
export function normalizeCreateRoomSettings(value) {
  const v = value && typeof value === "object" ? value : {};
  const geo = v.geo && typeof v.geo === "object" ? v.geo : {};
  const maxPlayers = Math.round(Number(v.maxPlayers));
  return {
    name: typeof v.name === "string" ? v.name.slice(0, ROOM_NAME_MAX_LENGTH) : "",
    maxPlayers: Number.isFinite(maxPlayers) && maxPlayers >= MAX_PLAYERS.min && maxPlayers <= MAX_PLAYERS.max
      ? maxPlayers
      : CREATE_ROOM_DEFAULTS.maxPlayers,
    showInRoomList: v.showInRoomList !== false,
    geoMode: v.geoMode === "custom" ? "custom" : "auto",
    geo: {
      lat: coordinate(geo.lat, LATITUDE_LIMIT),
      lon: coordinate(geo.lon, LONGITUDE_LIMIT),
      flag: typeof geo.flag === "string" ? geo.flag.toLowerCase() : "",
    },
    mode: v.mode === "script" ? "script" : "form",
    script: typeof v.script === "string" ? v.script : "",
  };
}

// UTF-8 size of the script, as it is saved.
export const scriptSize = (code) => new TextEncoder().encode(code ?? "").length;
