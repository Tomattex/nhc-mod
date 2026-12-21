// Sound settings (player.sound) and the volumes they give each sound.
//
// player.sound keeps the keys older versions saved, with the same meaning:
//   main: all sounds on/off; gain: master volume, 0-1 (also the in-game volume button);
//   chat, highlight, crowd: that sound on/off.
// and adds goal, kick, join, leave (on/off), volumes: { [sound]: 0-1 } and
// files: { [sound]: "sound:<sha256>" (a file of the player's, in soundStore.js) | null (the default) }.
//
// Older versions also played the join and nick highlight sounds only with the "chat" switch on.
// Their settings have no `version`, so normalizeSoundSettings() keeps that until the player changes
// something here (which saves the version). It cannot be told from the defaults otherwise: the
// saved settings are merged with them (useLocalStorageState), so `join` is always there.
import playerDefaultValues from "../../hooks/PlayerDataDefaultValues.js";

// In the order the Sound settings list them.
export const SOUND_NAMES = ["goal", "kick", "chat", "highlight", "join", "leave", "crowd"];
export const SOUND_SETTINGS_VERSION = 2;
export const SOUND_REF_PREFIX = "sound:";

const DEFAULTS = playerDefaultValues.sound ?? {};

export const isSoundRef = (value) => typeof value === "string" && /^sound:[0-9a-f]{64}$/.test(value);

const flag = (value, fallback) => (typeof value === "boolean" ? value : fallback);

// A volume between 0 and 1, or `fallback` when the value is not a number.
export function clampVolume(value, fallback = 1) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) return fallback;
  return Math.min(1, Math.max(0, number));
}

// Complete, valid settings from whatever was saved (any version, missing or broken keys).
// Always returns new objects, so callers can change the result.
export function normalizeSoundSettings(sound) {
  const saved = sound && typeof sound === "object" ? sound : {};
  const result = {
    version: SOUND_SETTINGS_VERSION,
    main: flag(saved.main, DEFAULTS.main ?? true),
    gain: clampVolume(saved.gain, DEFAULTS.gain ?? 1),
    volumes: {},
    files: {},
  };
  for (const name of SOUND_NAMES) {
    result[name] = flag(saved[name], DEFAULTS[name] ?? true);
    result.volumes[name] = clampVolume(saved.volumes?.[name], DEFAULTS.volumes?.[name] ?? 1);
    result.files[name] = isSoundRef(saved.files?.[name]) ? saved.files[name] : null;
  }
  if (!(saved.version >= SOUND_SETTINGS_VERSION)) {
    result.join = result.chat;
    result.highlight = result.highlight && result.chat;
  }
  return result;
}

// Settings with one sound changed: change = { enabled, volume, file } (each one optional).
export function withSoundChange(sound, name, { enabled, volume, file } = {}) {
  const result = normalizeSoundSettings(sound);
  if (!SOUND_NAMES.includes(name)) return result;
  if (enabled !== undefined) result[name] = !!enabled;
  if (volume !== undefined) result.volumes[name] = clampVolume(volume, result.volumes[name]);
  if (file !== undefined) result.files[name] = isSoundRef(file) ? file : null;
  return result;
}

// Settings with the master switch and/or volume changed: change = { main, gain }.
export function withMasterChange(sound, { main, gain } = {}) {
  const result = normalizeSoundSettings(sound);
  if (main !== undefined) result.main = !!main;
  if (gain !== undefined) result.gain = clampVolume(gain, result.gain);
  return result;
}

// The gain of the master volume and of each sound, as the sound engine chains them
// (sound -> its gain -> master gain): a switch that is off makes its gain 0.
export function soundGains(sound) {
  const settings = normalizeSoundSettings(sound);
  const sounds = {};
  for (const name of SOUND_NAMES) sounds[name] = settings[name] ? settings.volumes[name] : 0;
  return { master: settings.main ? settings.gain : 0, sounds };
}

// The volume a sound is heard at, 0-1: master switch × master volume × its switch × its volume.
export function effectiveVolume(sound, name) {
  const { master, sounds } = soundGains(sound);
  return master * (sounds[name] ?? 0);
}

// Whether a chat message mentions the player the way the chat's @ autocomplete writes it:
// "@" and the name with its spaces as "_" (as HaxBall does), not followed by more of a name.
export function mentionsPlayer(message, name) {
  if (typeof message !== "string" || typeof name !== "string" || !name) return false;
  const tag = ("@" + name.replace(/ /g, "_")).toLowerCase();
  const text = message.toLowerCase();
  for (let i = text.indexOf(tag); i !== -1; i = text.indexOf(tag, i + 1)) {
    const next = text[i + tag.length];
    if (next === undefined || !/[\p{L}\p{N}_]/u.test(next)) return true;
  }
  return false;
}

// The sound of a chat message: the nick highlight when someone else mentions the player.
export function chatMessageSound(message, playerName, ownMessage = false) {
  return !ownMessage && mentionsPlayer(message, playerName) ? "highlight" : "chat";
}

// The sound a room announcement asks for (its `sound` argument): 1 = chat, 2 = highlight.
export function announcementSound(sound) {
  if (sound === 1) return "chat";
  if (sound === 2) return "highlight";
  return null;
}
