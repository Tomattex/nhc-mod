// Sound files the player picks in Settings > Sound live in IndexedDB, not in the settings
// (localStorage only holds about 5 MB). The settings keep a reference: "sound:<sha256>".
//
// Files are stored by their content, so the same file picked twice is stored once. A file is not
// deleted when the current settings stop using it: other profiles' settings may still use it.
import { SOUND_REF_PREFIX, isSoundRef } from "./soundSettings.js";

const DB_NAME = "hbclient-sounds";
const STORE = "files";

export const MAX_SOUND_BYTES = 2 * 1024 * 1024;
export const SOUND_FILE_ACCEPT = "audio/ogg,audio/mpeg,audio/wav,audio/x-wav,audio/webm,.ogg,.oga,.opus,.mp3,.wav,.webm";

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// The audio type, from the first bytes (file names and MIME types can lie). "" when it is none
// of the supported ones: OGG (Vorbis/Opus), MP3, WAV and WebM.
export function sniffAudioType(bytes) {
  const b = bytes;
  if (!b || b.length < 12) return "";
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return "audio/ogg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
    && b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45) return "audio/wav";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return "audio/mpeg"; // ID3 tag
  // A bare MPEG audio frame: 11 sync bits, and a layer (00 there is AAC, not supported).
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return "audio/mpeg";
  return "";
}

// Why a file of `size` bytes starting with `bytes` cannot be used, before decoding it:
// "tooBig", "notSound" (also when empty), or null.
export function checkSoundFile(size, bytes) {
  if (!(size > 0)) return "notSound";
  if (size > MAX_SOUND_BYTES) return "tooBig";
  if (!sniffAudioType(bytes)) return "notSound";
  return null;
}

const fileError = (code, message) => Object.assign(new Error(message), { code });

async function sha256hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}

// Checks a picked file (File/Blob), saves it and returns its reference. `decode(arrayBuffer)` must
// resolve to an AudioBuffer, or reject when the file cannot be played. Throws an Error with a
// user-facing `code` ("tooBig" or "notSound") when the file cannot be used.
export async function importSoundFile(file, decode) {
  if (file.size > MAX_SOUND_BYTES) throw fileError("tooBig", "Sound file too big");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = checkSoundFile(bytes.length, bytes);
  if (problem) throw fileError(problem, "Not a supported sound file");
  let buffer = null;
  try {
    // decodeAudioData takes over (detaches) the buffer it gets: give it a copy.
    buffer = await decode(bytes.slice().buffer);
  } catch (e) {
    console.warn("Could not decode the sound file", e);
  }
  if (!(buffer?.duration > 0)) throw fileError("notSound", "The sound file cannot be played");
  const hash = await sha256hex(bytes);
  await run("readwrite", (store) => store.put(new Blob([bytes], { type: sniffAudioType(bytes) }), hash));
  return SOUND_REF_PREFIX + hash;
}

// The Blob of a reference, or null when there is none (or it cannot be read).
export async function loadSoundBlob(ref) {
  if (!isSoundRef(ref)) return null;
  try {
    return (await run("readonly", (store) => store.get(ref.slice(SOUND_REF_PREFIX.length)))) ?? null;
  } catch (e) {
    console.warn("Could not read the stored sound", e);
    return null;
  }
}
