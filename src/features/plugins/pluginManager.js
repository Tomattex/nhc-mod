// What Settings → Plugins shows: searching, filtering and sorting the installed addons and the
// catalog, and which installed plugins have a newer version in the catalog. Pure, so it is
// tested in plain node; the addons themselves come from addonStore.js and pluginCatalog.js.
import { catalogStatus } from "./pluginCatalog.js";

export const FILTERS = ["all", "enabled", "disabled", "libraries", "errors"];
export const SORTS = ["name", "enabled"];

// Lower case and without accents, so "jose" finds "José".
export function normalizeText(text) {
  return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function searchTerms(query) {
  return normalizeText(query).split(/\s+/).filter(Boolean);
}

// Every term has to be somewhere in the name, author or description.
function matchesTerms(fields, terms) {
  if (!terms.length) return true;
  const text = normalizeText(fields.filter((f) => f != null).join("\n"));
  return terms.every((term) => text.includes(term));
}

// An installed addon (addonStore.js): { kind, name, file, metadata, error }.
export function matchesInstalled(entry, query) {
  const { author, description } = entry.metadata ?? {};
  return matchesTerms([entry.name, author, description, entry.file], searchTerms(query));
}

// A catalog plugin (pluginCatalog.js): { name, author, description }.
export function matchesCatalog(entry, query) {
  return matchesTerms([entry.name, entry.author, entry.description], searchTerms(query));
}

// isEnabled(entry) tells whether a plugin is on (saved, or live in the current room).
export function matchesFilter(entry, filter, isEnabled) {
  switch (filter) {
    case "enabled":
      return entry.kind === "plugin" && !entry.error && isEnabled(entry);
    case "disabled":
      return entry.kind === "plugin" && !entry.error && !isEnabled(entry);
    case "libraries":
      return entry.kind === "library";
    case "errors":
      return !!entry.error;
    default:
      return true;
  }
}

export function countByFilter(entries, isEnabled) {
  return Object.fromEntries(FILTERS.map((filter) => [filter, entries.filter((e) => matchesFilter(e, filter, isEnabled)).length]));
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }) || a.file.localeCompare(b.file);

// "name": A to Z. "enabled": enabled plugins first, then the others, then libraries; each A to Z.
export function sortInstalled(entries, sort, isEnabled) {
  const rank = (e) => (e.kind === "library" ? 2 : e.error ? 1 : isEnabled(e) ? 0 : 1);
  const sorted = [...entries];
  if (sort === "enabled") sorted.sort((a, b) => rank(a) - rank(b) || byName(a, b));
  else sorted.sort(byName);
  return sorted;
}

export function filterInstalled(entries, { query = "", filter = "all", sort = "name" } = {}, isEnabled = () => false) {
  return sortInstalled(
    entries.filter((e) => matchesFilter(e, filter, isEnabled) && matchesInstalled(e, query)),
    sort,
    isEnabled
  );
}

export function filterCatalog(plugins, query = "") {
  return plugins.filter((p) => matchesCatalog(p, query));
}

// Installed plugins the catalog has a newer version of (or a working one, when the installed file
// fails to load): name -> catalog entry.
export function findUpdates(installed, catalogPlugins) {
  const updates = new Map();
  for (const entry of catalogPlugins ?? []) {
    if (catalogStatus(entry, installed).status === "update") updates.set(entry.name, entry);
  }
  return updates;
}

// Descriptions longer than this are clamped on the cards, with a button to read them whole.
export const LONG_TEXT = 140;

export function isLongText(text, max = LONG_TEXT) {
  const s = String(text ?? "").trim();
  return s.length > max || s.split("\n").length > 2;
}

// Variables of a plugin as the cards group them: values to edit, buttons that run something
// (VariableType.Void) and read-only states set by the plugin (VariableType.Progress).
export function groupVariables(defs, VariableType) {
  const groups = { settings: [], actions: [], status: [] };
  for (const def of defs ?? []) {
    if (VariableType && def.type === VariableType.Void) groups.actions.push(def);
    else if (VariableType && def.type === VariableType.Progress) groups.status.push(def);
    else groups.settings.push(def);
  }
  return groups;
}
