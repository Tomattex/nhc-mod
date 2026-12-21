// Pictures uploaded for the field background, in IndexedDB (localStorage is too small for them).
// They are stored by their SHA-256, and the settings keep a short reference ("custom:<sha256>").
// A picture is never deleted when the settings stop using it: other profiles may still use it,
// and uploading the same picture again just reuses it.
import { sniffImageType } from "../avatar/avatarStore.js";
import { customHash, customRef, isCustomRef } from "./fieldAssets.js";

const DB_NAME = "hbclient-field-images";
const STORE = "files";

export const MAX_FIELD_IMAGE_BYTES = 5 * 1024 * 1024;
export const FIELD_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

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

async function sha256hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}

// Saves a picked file (File/Blob) and returns its reference. Throws an Error with a `code`
// ("tooBig" or "notImage") when the file cannot be used.
export async function saveFieldImage(file) {
  if (file.size > MAX_FIELD_IMAGE_BYTES) throw Object.assign(new Error("Field image too big"), { code: "tooBig" });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) throw Object.assign(new Error("Not an image"), { code: "notImage" });
  const hash = await sha256hex(bytes);
  await run("readwrite", (store) => store.put(new Blob([bytes], { type }), hash));
  return customRef(hash);
}

// The Blob of a reference, or null when it is not stored (or cannot be read).
export async function loadFieldImageBlob(ref) {
  if (!isCustomRef(ref)) return null;
  try {
    return (await run("readonly", (store) => store.get(customHash(ref)))) ?? null;
  } catch (e) {
    console.warn("Could not read a field image", e);
    return null;
  }
}

// An object URL for a reference (kept for the session), or null when the picture is missing.
const urls = new Map();
export async function resolveFieldImageUrl(ref) {
  if (urls.has(ref)) return urls.get(ref);
  const blob = await loadFieldImageBlob(ref);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(ref, url);
  return url;
}
