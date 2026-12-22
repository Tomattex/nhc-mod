// What Discord shows on the player's profile (the "activity" of Rich Presence), built from where
// the player is in the client and their settings (playerData.discord).
import playerDefaultValues from "../../hooks/PlayerDataDefaultValues.js";
import { roomPlayerLimit } from "../game/playerChat.js";
import { t } from "../../i18n/index.js";

export const DISCORD_DEFAULTS = playerDefaultValues.discord;

const TEXT_SETTINGS = ["clientId", "largeImage", "largeText", "smallImage", "smallText", "details", "state"];
const SWITCH_SETTINGS = ["enabled", "showRoomName", "showPlayers", "showElapsed", "showScore", "showJoinButton"];

// Always a complete settings object, whatever was saved before.
export function normalizeDiscordSettings(value) {
  const v = value && typeof value === "object" ? value : {};
  const settings = {};
  for (const key of TEXT_SETTINGS) settings[key] = typeof v[key] === "string" ? v[key].trim() : DISCORD_DEFAULTS[key];
  for (const key of SWITCH_SETTINGS) settings[key] = typeof v[key] === "boolean" ? v[key] : DISCORD_DEFAULTS[key];
  return settings;
}

// A Discord application ID is a snowflake: a number of 17 to 20 digits.
export const isValidClientId = (id) => typeof id === "string" && /^\d{15,22}$/.test(id.trim());

export const roomLink = (roomId) => `https://www.haxball.com/play?c=${encodeURIComponent(roomId)}`;

// The room id in a HaxBall room link (".../play?c=<id>[&p=1]"), or null.
export function roomIdFromLink(link) {
  const match = typeof link === "string" ? link.match(/[?&]c=([^&#\s]+)/) : null;
  return match ? decodeURIComponent(match[1]) : null;
}

// Where the player is: "room" (in a room or sandbox), "joining", "creating", "replay" or "menu".
export function presenceScreen(pathname, inRoom) {
  if (inRoom) return "room";
  const path = String(pathname ?? "");
  if (path.startsWith("/JoinRoom")) return "joining";
  if (path.startsWith("/CreateRoom")) return "creating";
  if (path.startsWith("/Replay")) return "replay";
  return "menu";
}

// What the presence tells about a room (Game publishes it while it shows one).
// roomInfo: what the room list knew about it ({ id, name, maxPlayers, password }), if anything.
export function describeRoom(room, roomInfo, joinedAt) {
  const gameState = room?.gameState;
  const password = room?.isHost
    ? room.password != null && room.password !== ""
    : (typeof roomInfo?.password === "boolean" ? roomInfo.password : null);
  return {
    name: room?.name || roomInfo?.name || "",
    players: room?.players?.length ?? 0,
    max: roomPlayerLimit(room, roomInfo),
    isHost: !!room?.isHost,
    team: room?.currentPlayer?.team?.id ?? null,
    score: gameState ? { red: gameState.redScore ?? 0, blue: gameState.blueScore ?? 0 } : null,
    id: roomInfo?.id ?? roomIdFromLink(room?.link) ?? null,
    password, // null when unknown (joined by link)
    joinedAt,
  };
}

// Fills {room}, {players}, {max}, {score} and {status} in a text written by the player.
export function fillPlaceholders(text, values) {
  return String(text ?? "").replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}

const MAX_TEXT = 128;
// Discord refuses texts shorter than 2 characters or longer than 128: those are left out or cut.
function fitText(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length < 2) return undefined;
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

const roomStatus = (room) => (room.isHost ? t("Hosting") : room.team ? t("Playing") : t("Spectating"));

const SCREEN_DETAILS = {
  menu: () => t("In the menus"),
  joining: () => t("Joining a room"),
  creating: () => t("Creating a room"),
  replay: () => t("Watching a replay"),
};

// presence: { screen, since (ms, when the player got there), room (describeRoom) }.
// settings: playerData.discord. Returns the activity for SET_ACTIVITY.
export function buildActivity(presence, rawSettings) {
  const settings = normalizeDiscordSettings(rawSettings);
  const activity = { instance: false };
  const room = presence?.screen === "room" ? presence.room : null;
  let start = presence?.since;

  if (room) {
    start = room.joinedAt ?? start;
    const status = roomStatus(room);
    const score = room.score ? `${room.score.red} - ${room.score.blue}` : "";
    const values = {
      room: settings.showRoomName && room.name ? room.name : t("a room"),
      players: room.players,
      max: room.max ?? "?",
      score,
      status,
    };
    const stateParts = [status];
    if (settings.showScore && room.score) stateParts.push(t("Red {red} - {blue} Blue", room.score));
    if (settings.showPlayers && !room.max) stateParts.push(t("{count} players", { count: room.players }));
    activity.details = fitText(settings.details && fillPlaceholders(settings.details, values))
      ?? fitText(settings.showRoomName && room.name ? room.name : t("In a room"));
    activity.state = fitText(settings.state && fillPlaceholders(settings.state, values)) ?? fitText(stateParts.join(" · "));
    if (settings.showPlayers && room.max) {
      const players = Math.max(1, room.players);
      activity.party = {
        id: `haxball-${room.id ?? room.name ?? "room"}`.slice(0, 128),
        size: [players, Math.max(players, room.max)],
      };
    }
    if (settings.showJoinButton && room.id && room.password === false) {
      activity.buttons = [{ label: t("Join Room").slice(0, 32), url: roomLink(room.id) }];
    }
  } else {
    activity.details = fitText((SCREEN_DETAILS[presence?.screen] ?? SCREEN_DETAILS.menu)());
  }

  if (settings.showElapsed && Number.isFinite(start)) activity.timestamps = { start: Math.round(start) };

  const assets = {};
  if (settings.largeImage) {
    assets.large_image = settings.largeImage;
    const text = fitText(settings.largeText);
    if (text) assets.large_text = text;
  }
  if (settings.smallImage) {
    assets.small_image = settings.smallImage;
    const text = fitText(settings.smallText);
    if (text) assets.small_text = text;
  }
  if (Object.keys(assets).length) activity.assets = assets;

  for (const key of Object.keys(activity)) if (activity[key] === undefined) delete activity[key];
  return activity;
}
