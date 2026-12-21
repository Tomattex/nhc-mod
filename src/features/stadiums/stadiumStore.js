// The player's saved stadiums (maps). They live in IndexedDB (stadiumDb.js), but nothing here
// touches IndexedDB or node-haxball: the storage is an adapter and reading .hbs text is a codec,
// so migrating, de-duplicating, searching and sorting are tested in plain node.
//
// A saved stadium is a record { v: 2, name, hbs, hash, addedAt, lastUsedAt, favorite, fileName },
// stored under the key IndexedDB gives it (stable: the UI gets it as `id`, and deletes by it).
//   - name: shown in the list; renaming changes only this, never the .hbs.
//   - hbs: the stadium as .hbs text (the file the player imported, or node-haxball's export).
//   - hash: of the stadium as node-haxball exports it, so the same map saved again (from another
//     file, with other spacing or comments) is found as a duplicate.
// Version 1 of the database held bare values: .hbs strings, or objects.

export const RECORD_VERSION = 2;
export const SORTS = ["name", "recent", "added"];

const MAX_NAME = 100;

// A 64-bit hash of a text as 16 hex digits (two 32-bit FNV-1a style lanes). Not cryptographic:
// it only tells whether two stadiums are the same.
export function hashText(text) {
  const s = String(text ?? "");
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
    h2 ^= h2 >>> 15;
  }
  const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
  return hex(h1) + hex(h2);
}

export const isRecord = (value) => !!value && typeof value === "object" && value.v === RECORD_VERSION;

export function cleanName(name, fallback = "Stadium") {
  const s = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  return s || fallback;
}

// "Big Training.hbs" -> "Big Training"
export function baseName(fileName) {
  return String(fileName ?? "").replace(/^.*[\\/]/, "").replace(/\.(hbs|json5?|txt)$/i, "");
}

// The name written in .hbs text, for text node-haxball can't read.
function nameInText(text) {
  const match = /["']?name["']?\s*:\s*(["'])((?:\\.|(?!\1).)*)\1/.exec(String(text ?? ""));
  return match ? match[2] : null;
}

// codec.read(text) -> { name, canonical }: the stadium's name and its .hbs as node-haxball exports
// it; throws when the text is not a stadium. codec.write(stadium) -> .hbs text of a Stadium.
export function describeText(text, codec) {
  const { name, canonical } = codec.read(text);
  return { name, hash: hashText(canonical) };
}

export function newRecord({ hbs, name, hash, fileName = null }, now) {
  return { v: RECORD_VERSION, name: cleanName(name), hbs, hash, addedAt: now, lastUsedAt: null, favorite: false, fileName: fileName || null };
}

// A value of the version 1 database as a record. Nothing is dropped: text node-haxball can't read
// is kept as it is (picking it tells why it fails), and an object that can't be turned into .hbs
// is kept in `legacy`, so the player can still see, rename or delete it.
export function migrateLegacyValue(value, codec, now) {
  if (isRecord(value)) return value;
  if (typeof value === "string") {
    try {
      const { name, hash } = describeText(value, codec);
      return newRecord({ hbs: value, name, hash }, now);
    } catch {
      return newRecord({ hbs: value, name: nameInText(value), hash: hashText(value) }, now);
    }
  }
  if (value && typeof value === "object") {
    // An object is .hbs as JSON, or a node-haxball Stadium that IndexedDB copied.
    for (const toText of [() => JSON.stringify(value), () => codec.write(value)]) {
      try {
        const hbs = toText();
        const { name, hash } = describeText(hbs, codec);
        return newRecord({ hbs, name, hash }, now);
      } catch {
        // try the next way
      }
    }
    return { ...newRecord({ hbs: null, name: typeof value.name === "string" ? value.name : null, hash: null }, now), legacy: value };
  }
  return { ...newRecord({ hbs: null, name: null, hash: null }, now), legacy: value ?? null };
}

export function findDuplicate(records, hash) {
  if (!hash) return null;
  return records.find((r) => r.hash === hash) ?? null;
}

const normalize = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Every word of the query has to be in the name (or the file it came from).
export function searchStadiums(items, query) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [...items];
  return items.filter((item) => {
    const text = normalize(`${item.name ?? ""}\n${item.fileName ?? ""}`);
    return terms.every((term) => text.includes(term));
  });
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base", numeric: true });
const newestFirst = (key) => (a, b) => (b[key] ?? -Infinity) - (a[key] ?? -Infinity);

// "name": A to Z; "recent": last picked first (never picked last); "added": newest first.
// Ties go by name, then by id, so the order never jumps around.
export function sortStadiums(items, order = "name") {
  const tie = (a, b) => byName(a, b) || String(a.id ?? "").localeCompare(String(b.id ?? ""), undefined, { numeric: true });
  const compare = order === "recent" ? newestFirst("lastUsedAt") : order === "added" ? newestFirst("addedAt") : () => 0;
  return [...items].sort((a, b) => compare(a, b) || tie(a, b));
}

// adapter: { getAll() -> [{ key, value }], get(key), add(value) -> key, put(key, value), delete(key) },
// all async. codec: see describeText.
export function createStadiumStore(adapter, { codec, now = () => Date.now() } = {}) {
  const withId = (record, id) => ({ ...record, id });

  async function list() {
    const records = [];
    for (const { key, value } of await adapter.getAll()) {
      let record = value;
      if (!isRecord(value)) {
        // Left from version 1 (the upgrade could not read it then): migrated now.
        record = migrateLegacyValue(value, codec, now());
        try {
          await adapter.put(key, record);
        } catch (e) {
          console.warn("Could not update a saved stadium", e);
        }
      }
      records.push(withId(record, key));
    }
    return records;
  }

  async function update(id, change) {
    const value = await adapter.get(id);
    if (value === undefined) throw new Error("That stadium is not saved anymore");
    const current = isRecord(value) ? value : migrateLegacyValue(value, codec, now());
    const next = { ...current, ...change(current) };
    await adapter.put(id, next);
    return withId(next, id);
  }

  // Saves .hbs text, unless the same stadium is saved already: then it returns that one with
  // duplicate: true. Throws when the text is not a stadium.
  async function saveText(text, { fileName = null } = {}) {
    const { name, hash } = describeText(text, codec);
    const existing = findDuplicate(await list(), hash);
    if (existing) return { record: existing, duplicate: true };
    const record = newRecord({ hbs: text, name: cleanName(name, cleanName(baseName(fileName))), hash, fileName }, now());
    const id = await adapter.add(record);
    return { record: withId(record, id), duplicate: false };
  }

  return {
    list,
    saveText,
    // A node-haxball Stadium, e.g. the room's current one.
    saveStadium: (stadium) => saveText(codec.write(stadium)),
    rename: (id, name) => update(id, (current) => ({ name: cleanName(name, current.name) })),
    setFavorite: (id, favorite) => update(id, () => ({ favorite: !!favorite })),
    markUsed: (id) => update(id, () => ({ lastUsedAt: now() })),
    remove: (id) => adapter.delete(id),
  };
}
