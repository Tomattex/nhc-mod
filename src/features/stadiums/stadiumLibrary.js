// The player's saved stadiums as the app uses them: stadiumStore.js on IndexedDB (stadiumDb.js),
// reading and writing .hbs with node-haxball (window.API).
import { cleanName, createStadiumStore, migrateLegacyValue } from "./stadiumStore.js";
import { indexedDbAdapter } from "./stadiumDb.js";

const utils = () => window.API.Utils;

// A node-haxball Stadium from .hbs text. Throws when it is not a stadium (node-haxball throws its own
// error objects, without a message, so callers say which file failed instead).
export function parseHbs(text) {
  if (typeof text !== "string") throw new Error("There is no .hbs to read");
  const stadium = utils().parseStadium(text.replace(/^\uFEFF/, ""));
  if (!stadium) throw new Error("Not a stadium");
  return stadium;
}

export const hbsCodec = {
  read(text) {
    const stadium = parseHbs(text);
    return { name: stadium.name, canonical: utils().exportStadium(stadium) };
  },
  write: (stadium) => utils().exportStadium(stadium),
};

let store = null;

export function getStadiumStore() {
  store ??= createStadiumStore(
    indexedDbAdapter({
      // Without node-haxball the old values stay as they are until the store lists them.
      migrate: window.API ? (value) => migrateLegacyValue(value, hbsCodec, Date.now()) : null,
    }),
    { codec: hbsCodec }
  );
  return store;
}

export function getDefaultStadiums() {
  try {
    return window.API?.Utils?.getDefaultStadiums?.() ?? [];
  } catch (e) {
    console.error("Could not read the default stadiums", e);
    return [];
  }
}

// A file name for an exported stadium: its name without the characters file systems refuse.
export function exportFileName(name) {
  // eslint-disable-next-line no-control-regex
  return `${cleanName(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")}.hbs`;
}
