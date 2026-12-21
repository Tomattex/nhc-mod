import test from "node:test";
import assert from "node:assert/strict";
import {
  countByFilter, filterCatalog, filterInstalled, findUpdates, groupVariables, isLongText, matchesInstalled, normalizeText,
  sortInstalled,
} from "../src/features/plugins/pluginManager.js";

const plugin = (name, metadata = {}, extra = {}) => ({ kind: "plugin", name, file: `${name}.js`, metadata, ...extra });
const library = (name, metadata = {}) => ({ kind: "library", name, file: `${name}.js`, metadata });

const ENTRIES = [
  plugin("autoJoin", { author: "dante", description: "Retries joining a full room.", version: "1.0" }),
  plugin("Ball3D", { author: "José", description: "Draws a ball that rolls.", version: "2.1" }),
  plugin("broken", {}, { error: "SyntaxError: Unexpected token" }),
  library("commands", { description: "Chat commands for other plugins." }),
  plugin("zoomer", { author: "cono", description: "Zoom keys." }),
];
const ENABLED = new Set(["Ball3D", "zoomer"]);
const isEnabled = (e) => ENABLED.has(e.name);
const names = (list) => list.map((e) => e.name);

test("normalizeText ignores case and accents", () => {
  assert.equal(normalizeText("José ÁRBOL"), "jose arbol");
  assert.equal(normalizeText(null), "");
});

test("search looks at the name, author, description and file, every word has to match", () => {
  assert.ok(matchesInstalled(ENTRIES[1], "jose"));
  assert.ok(matchesInstalled(ENTRIES[0], "full ROOM"));
  assert.ok(!matchesInstalled(ENTRIES[0], "full ball"));
  assert.ok(matchesInstalled(ENTRIES[2], "broken.js"));
  assert.deepEqual(names(filterInstalled(ENTRIES, { query: "  " }, isEnabled)), ["autoJoin", "Ball3D", "broken", "commands", "zoomer"]);
  assert.deepEqual(names(filterInstalled(ENTRIES, { query: "ball" }, isEnabled)), ["Ball3D"]);
});

test("filters: enabled, disabled, libraries and errors", () => {
  assert.deepEqual(names(filterInstalled(ENTRIES, { filter: "enabled" }, isEnabled)), ["Ball3D", "zoomer"]);
  assert.deepEqual(names(filterInstalled(ENTRIES, { filter: "disabled" }, isEnabled)), ["autoJoin"]);
  assert.deepEqual(names(filterInstalled(ENTRIES, { filter: "libraries" }, isEnabled)), ["commands"]);
  assert.deepEqual(names(filterInstalled(ENTRIES, { filter: "errors" }, isEnabled)), ["broken"]);
  assert.deepEqual(countByFilter(ENTRIES, isEnabled), { all: 5, enabled: 2, disabled: 1, libraries: 1, errors: 1 });
  // Search and filter combine.
  assert.deepEqual(names(filterInstalled(ENTRIES, { filter: "enabled", query: "zoom" }, isEnabled)), ["zoomer"]);
});

test("sorts by name (ignoring case) or with the enabled plugins first, without changing the list", () => {
  const copy = [...ENTRIES];
  assert.deepEqual(names(sortInstalled(ENTRIES, "name", isEnabled)), ["autoJoin", "Ball3D", "broken", "commands", "zoomer"]);
  assert.deepEqual(names(sortInstalled(ENTRIES, "enabled", isEnabled)), ["Ball3D", "zoomer", "autoJoin", "broken", "commands"]);
  assert.deepEqual(ENTRIES, copy);
});

test("the catalog is searched by name, author and description", () => {
  const catalog = [
    { name: "AvatarSync", author: "jerry", description: "Shares avatars." },
    { name: "ball3D", author: "cono", description: "A rolling ball." },
  ];
  assert.deepEqual(names(filterCatalog(catalog, "JERRY")), ["AvatarSync"]);
  assert.deepEqual(names(filterCatalog(catalog, "rolling")), ["ball3D"]);
  assert.equal(filterCatalog(catalog, "").length, 2);
});

test("findUpdates lists the installed plugins the catalog has a newer version of", () => {
  const catalog = [
    { name: "autoJoin", version: "1.0.1" },
    { name: "Ball3D", version: "2.1" },
    { name: "broken", version: "1.0" },
    { name: "notInstalled", version: "9" },
  ];
  const updates = findUpdates(ENTRIES, catalog);
  assert.deepEqual([...updates.keys()].sort(), ["autoJoin", "broken"]);
  assert.equal(updates.get("autoJoin").version, "1.0.1");
  // Version parts are compared as numbers: 1.10 is newer than 1.9.
  assert.ok(findUpdates([plugin("p", { version: "1.9" })], [{ name: "p", version: "1.10" }]).has("p"));
  assert.ok(!findUpdates([plugin("p", { version: "1.10" })], [{ name: "p", version: "1.9" }]).has("p"));
  assert.equal(findUpdates(ENTRIES, null).size, 0);
});

test("long descriptions are clamped", () => {
  assert.ok(!isLongText("Short."));
  assert.ok(isLongText("x".repeat(141)));
  assert.ok(isLongText("one\ntwo\nthree"));
});

test("variables are grouped into settings, actions and status", () => {
  const VariableType = { Void: 0, Boolean: 1, Progress: 9 };
  const groups = groupVariables(
    [{ name: "on", type: 1 }, { name: "run", type: 0 }, { name: "download", type: 9 }, { name: "speed", type: 1 }],
    VariableType
  );
  assert.deepEqual(groups.settings.map((d) => d.name), ["on", "speed"]);
  assert.deepEqual(groups.actions.map((d) => d.name), ["run"]);
  assert.deepEqual(groups.status.map((d) => d.name), ["download"]);
});
