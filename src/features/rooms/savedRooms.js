// Rooms the player keeps a note of: favorites and the last rooms visited. They are kept outside
// the profiles (every profile sees the same ones), each list in its own localStorage key.
// An entry is { id, name, flag, password, maxPlayers } plus addedAt (favorites) or at (visits).
import { useSyncExternalStore } from "react";
import { t } from "../../i18n/index.js";
import { roomFlag } from "./roomListView.js";

export const FAVORITES_KEY = "favoriteRooms";
export const RECENT_KEY = "recentRooms";
export const MAX_RECENT = 20;

// The saved part of a room of the list (RoomData) or of a roomInfo ({ id, name, ... }).
export function roomEntry(room) {
  const data = room?.data ?? room ?? {};
  return {
    id: String(room?.id ?? ""),
    name: String(data.name ?? ""),
    flag: data.flag != null ? roomFlag(data) : "",
    password: !!data.password,
    maxPlayers: Number(data.maxPlayers) || null,
  };
}

// room: a room of the list (RoomData) or another entry.
const nameOf = (room) => room.data?.name ?? room.name;
const sameName = (entry, room) => !!entry.name && nameOf(room) === entry.name;

// The room of the list a saved entry stands for: the same id or, since HaxBall rooms get a new id
// each time they are opened again, the same name (one of the same country first).
export function matchSavedRoom(entry, rooms) {
  return rooms.find((room) => room.id === entry.id)
    ?? rooms.find((room) => sameName(entry, room) && roomFlag(room.data) === entry.flag)
    ?? rooms.find((room) => sameName(entry, room))
    ?? null;
}

export const isSameRoom = (entry, room) => entry.id === room.id || sameName(entry, room);

function isEntry(value) {
  return !!value && typeof value === "object" && typeof value.id === "string" && typeof value.name === "string";
}

// A list of entries in storage (localStorage, or any object with getItem/setItem) under `key`.
// Never throws: unreadable data counts as an empty list, and a failed save is only logged.
export function createSavedRoomsStore(storage, key) {
  let cache = null;
  const listeners = new Set();
  const read = () => {
    if (cache) return cache;
    try {
      const parsed = JSON.parse(storage?.getItem(key) ?? "[]");
      cache = Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    } catch {
      cache = [];
    }
    return cache;
  };
  const write = (list) => {
    cache = list;
    try {
      storage?.setItem(key, JSON.stringify(list));
    } catch (e) {
      console.error(`Could not save "${key}"`, e);
    }
    listeners.forEach((listener) => listener());
  };
  return {
    get: read,
    set: write,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// ---- Favorites ----

export function isFavorite(favorites, room) {
  return favorites.some((entry) => isSameRoom(entry, room));
}

// Adds the room, or removes every favorite that stands for it.
export function toggleFavorite(favorites, room, now = Date.now()) {
  if (isFavorite(favorites, room)) return favorites.filter((entry) => !isSameRoom(entry, room));
  return [...favorites, { ...roomEntry(room), addedAt: now }];
}

// Follows favorites that came back with another id (matched by name): returns the list with their
// new id and data, or the same list when nothing changed.
export function updateFavoriteIds(favorites, rooms) {
  const online = new Set(rooms.map((room) => room.id));
  let changed = false;
  const next = favorites.map((entry) => {
    if (online.has(entry.id)) return entry;
    const room = matchSavedRoom(entry, rooms);
    if (!room) return entry;
    changed = true;
    return { ...entry, ...roomEntry(room) };
  });
  return changed ? next : favorites;
}

// ---- Last visited rooms ----

// The room goes first (once: an older visit to it, by id or name, is dropped); at most `max` kept.
export function addVisit(visits, info, now = Date.now(), max = MAX_RECENT) {
  const entry = { ...roomEntry(info), at: now };
  if (!entry.id) return visits;
  const others = visits.filter((visit) => visit.id !== entry.id && !(entry.name && visit.name === entry.name));
  return [entry, ...others].slice(0, max);
}

// "just now", "5 min ago", "3 h ago", "yesterday" or the date.
export function formatVisitTime(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{n} min ago", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("{n} h ago", { n: hours });
  if (hours < 48) return t("yesterday");
  return new Date(at).toLocaleDateString();
}

// ---- The app's stores ----

const browserStorage = () => (typeof localStorage !== "undefined" ? localStorage : null);
let favoritesStore = null;
let recentStore = null;
export const getFavoritesStore = () => (favoritesStore ??= createSavedRoomsStore(browserStorage(), FAVORITES_KEY));
export const getRecentStore = () => (recentStore ??= createSavedRoomsStore(browserStorage(), RECENT_KEY));

export function useSavedRooms(store) {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

// A room was joined: it becomes the first of the last visited rooms.
export function recordVisit(info) {
  const store = getRecentStore();
  store.set(addVisit(store.get(), info));
}
