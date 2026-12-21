import test from "node:test";
import assert from "node:assert/strict";
import {
  RECORD_VERSION, baseName, cleanName, createStadiumStore, findDuplicate, hashText, isRecord, migrateLegacyValue, searchStadiums,
  sortStadiums,
} from "../src/features/stadiums/stadiumStore.js";

// Stands in for IndexedDB: autoIncrement keys, values copied in and out as IndexedDB does.
function memoryAdapter(initial = []) {
  const data = new Map();
  let next = 1;
  for (const value of initial) data.set(next++, structuredClone(value));
  return {
    data,
    getAll: async () => [...data.entries()].sort(([a], [b]) => a - b).map(([key, value]) => ({ key, value: structuredClone(value) })),
    get: async (key) => (data.has(key) ? structuredClone(data.get(key)) : undefined),
    add: async (value) => {
      const key = next++;
      data.set(key, structuredClone(value));
      return key;
    },
    put: async (key, value) => {
      data.set(key, structuredClone(value));
    },
    delete: async (key) => {
      data.delete(key);
    },
  };
}

// Stands in for node-haxball: .hbs is JSON with a name and vertexes, and the canonical form does not
// depend on spacing or key order (as node-haxball's export does not depend on the file).
const sortKeys = (value) =>
  Array.isArray(value) ? value.map(sortKeys)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]))
    : value;
const codec = {
  read(text) {
    const stadium = JSON.parse(text);
    if (!stadium || typeof stadium.name !== "string" || !Array.isArray(stadium.vertexes)) throw { code: 16 }; // not an Error, like node-haxball
    return { name: stadium.name, canonical: JSON.stringify(sortKeys(stadium)) };
  },
  // A Stadium object as node-haxball gives it; IndexedDB copies lose this (as they lose the class).
  write(stadium) {
    if (typeof stadium?.toHbs !== "function") throw new TypeError("not a Stadium");
    return stadium.toHbs();
  },
};
const hbs = (name, extra = {}) => JSON.stringify({ name, width: 420, height: 200, vertexes: [], ...extra });

function clock(start = 1000) {
  let time = start;
  const now = () => time;
  now.tick = (ms = 1000) => (time += ms);
  return now;
}

test("hashText is stable and tells texts apart", () => {
  assert.equal(hashText("abc"), hashText("abc"));
  assert.notEqual(hashText("abc"), hashText("abd"));
  assert.match(hashText(""), /^[0-9a-f]{16}$/);
});

test("names are cleaned, and file names give a name without the extension", () => {
  assert.equal(cleanName("  Big   Futsal \n x4 "), "Big Futsal x4");
  assert.equal(cleanName("   "), "Stadium");
  assert.equal(cleanName("", "Fallback"), "Fallback");
  assert.equal(baseName("C:\\maps\\Real Soccer.hbs"), "Real Soccer");
  assert.equal(baseName("futsal.json5"), "futsal");
});

test("legacy .hbs strings become records that keep the text", () => {
  const text = hbs("Futsal x3");
  const record = migrateLegacyValue(text, codec, 5);
  assert.ok(isRecord(record));
  assert.equal(record.v, RECORD_VERSION);
  assert.equal(record.name, "Futsal x3");
  assert.equal(record.hbs, text);
  assert.equal(record.hash, hashText(codec.read(text).canonical));
  assert.equal(record.addedAt, 5);
  assert.equal(record.lastUsedAt, null);
  assert.equal(record.favorite, false);
  // Text node-haxball can't read is kept too, named from the text when possible.
  const broken = migrateLegacyValue('{ "name": "Half done", vertexes: [', codec, 5);
  assert.equal(broken.hbs, '{ "name": "Half done", vertexes: [');
  assert.equal(broken.name, "Half done");
  assert.equal(migrateLegacyValue("garbage", codec, 5).name, "Stadium");
});

test("legacy objects become .hbs: JSON objects, and Stadium objects through node-haxball's export", () => {
  const fromJson = migrateLegacyValue(JSON.parse(hbs("Json map")), codec, 1);
  assert.equal(fromJson.name, "Json map");
  assert.deepEqual(JSON.parse(fromJson.hbs), JSON.parse(hbs("Json map")));
  const stadium = { toHbs: () => hbs("Exported") };
  const fromStadium = migrateLegacyValue(stadium, codec, 1);
  assert.equal(fromStadium.name, "Exported");
  assert.equal(fromStadium.hbs, hbs("Exported"));
  // An object that can't be turned into .hbs is kept whole, so nothing is lost.
  const odd = { k: [1, 2], O: { x: 1 } };
  const kept = migrateLegacyValue(odd, codec, 1);
  assert.ok(isRecord(kept));
  assert.equal(kept.hbs, null);
  assert.deepEqual(kept.legacy, odd);
  assert.equal(kept.name, "Stadium");
  // Records are left alone.
  assert.equal(migrateLegacyValue(fromJson, codec, 9), fromJson);
});

test("list migrates the values of the old database under the same keys", async () => {
  const adapter = memoryAdapter([hbs("Old one"), JSON.parse(hbs("Old object")), hbs("Old two")]);
  const store = createStadiumStore(adapter, { codec, now: clock() });
  const records = await store.list();
  assert.deepEqual(records.map((r) => [r.id, r.name]), [[1, "Old one"], [2, "Old object"], [3, "Old two"]]);
  // Saved back as records, so it happens once.
  for (const value of adapter.data.values()) assert.ok(isRecord(value));
  assert.ok(!("id" in adapter.data.get(1)), "the key is not stored inside the value");
  assert.equal(adapter.data.get(1).hbs, hbs("Old one"));
});

test("saving the same stadium again finds it instead of adding a copy", async () => {
  const adapter = memoryAdapter();
  const store = createStadiumStore(adapter, { codec, now: clock() });
  const first = await store.saveText(hbs("Big"), { fileName: "big.hbs" });
  assert.equal(first.duplicate, false);
  assert.equal(first.record.fileName, "big.hbs");
  // Same stadium, other spacing and key order.
  const respaced = JSON.stringify({ vertexes: [], height: 200, width: 420, name: "Big" }, null, 2);
  const again = await store.saveText(respaced, { fileName: "copy.hbs" });
  assert.equal(again.duplicate, true);
  assert.equal(again.record.id, first.record.id);
  // And from a Stadium object (what /store and "Save current stadium" save).
  const fromRoom = await store.saveStadium({ toHbs: () => hbs("Big") });
  assert.equal(fromRoom.duplicate, true);
  assert.equal(adapter.data.size, 1);
  // Another stadium is added.
  assert.equal((await store.saveText(hbs("Big", { width: 600 }))).duplicate, false);
  assert.equal(adapter.data.size, 2);
  assert.equal(findDuplicate(await store.list(), first.record.hash).name, "Big");
  assert.equal(findDuplicate(await store.list(), null), null);
});

test("saveText refuses what is not a stadium, and names nameless ones after the file", async () => {
  const store = createStadiumStore(memoryAdapter(), { codec, now: clock() });
  await assert.rejects(store.saveText("not a stadium", { fileName: "notes.txt" }));
  const { record } = await store.saveText(hbs("   "), { fileName: "My Map.hbs" });
  assert.equal(record.name, "My Map");
});

test("rename changes only the name; favorites and last use are saved", async () => {
  const now = clock(100);
  const adapter = memoryAdapter();
  const store = createStadiumStore(adapter, { codec, now });
  const { record } = await store.saveText(hbs("Classic edit"));
  const renamed = await store.rename(record.id, "  My classic ");
  assert.equal(renamed.name, "My classic");
  assert.equal(renamed.hbs, record.hbs);
  assert.equal(renamed.hash, record.hash);
  assert.equal((await store.rename(record.id, "   ")).name, "My classic", "an empty name keeps the old one");
  assert.equal((await store.setFavorite(record.id, true)).favorite, true);
  assert.equal(adapter.data.get(record.id).favorite, true);
  now.tick(500);
  assert.equal((await store.markUsed(record.id)).lastUsedAt, 600);
  assert.equal((await store.setFavorite(record.id, false)).favorite, false);
  await assert.rejects(store.rename(999, "Nope"));
});

test("delete removes by key: the other stadiums keep theirs", async () => {
  const adapter = memoryAdapter();
  const store = createStadiumStore(adapter, { codec, now: clock() });
  const ids = [];
  for (const name of ["A", "B", "C"]) ids.push((await store.saveText(hbs(name))).record.id);
  await store.remove(ids[1]);
  const left = await store.list();
  assert.deepEqual(left.map((r) => [r.id, r.name]), [[ids[0], "A"], [ids[2], "C"]]);
  await store.remove(ids[2]);
  assert.deepEqual((await store.list()).map((r) => r.name), ["A"]);
});

test("search ignores case and accents and also looks at the file name", () => {
  const items = [
    { id: 1, name: "Futsal x4", fileName: "futsal4.hbs" },
    { id: 2, name: "Estádio Grande", fileName: null },
    { id: 3, name: "Real Soccer", fileName: "rs-official.hbs" },
  ];
  assert.deepEqual(searchStadiums(items, "ESTADIO").map((i) => i.id), [2]);
  assert.deepEqual(searchStadiums(items, "official").map((i) => i.id), [3]);
  assert.deepEqual(searchStadiums(items, "futsal x4").map((i) => i.id), [1]);
  assert.deepEqual(searchStadiums(items, "futsal x5"), []);
  assert.equal(searchStadiums(items, "  ").length, 3);
});

test("sorts by name, by last use and by date added", () => {
  const items = [
    { id: 1, name: "map 10", addedAt: 300, lastUsedAt: null },
    { id: 2, name: "Map 2", addedAt: 100, lastUsedAt: 50 },
    { id: 3, name: "big", addedAt: 200, lastUsedAt: 90 },
    { id: 4, name: "aim", addedAt: 250, lastUsedAt: null },
  ];
  const ids = (list) => list.map((i) => i.id);
  assert.deepEqual(ids(sortStadiums(items, "name")), [4, 3, 2, 1]);
  assert.deepEqual(ids(sortStadiums(items, "recent")), [3, 2, 4, 1]);
  assert.deepEqual(ids(sortStadiums(items, "added")), [1, 4, 3, 2]);
  assert.deepEqual(ids(items), [1, 2, 3, 4], "the list it was given is not changed");
});
