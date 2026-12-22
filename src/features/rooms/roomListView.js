// Search, filters and sorting of the room list.

// Distance filter choices in km; 0 means no limit.
export const DISTANCE_LIMITS = [0, 100, 200, 500, 1000, 2000, 5000];

export const SORT_COLUMNS = ["name", "players", "distance"];

// The password, full and empty filters: "all" shows every room, "only" just the rooms that have
// it (a password, no free slot, nobody in), "hide" just the ones that don't.
export const TRI_FILTERS = ["all", "only", "hide"];

// Direction a column sorts in when first chosen: the busiest rooms first, everything else ascending.
export const defaultDescending = (column) => column === "players";

// The column the list is sorted by: one saved before a column was removed (the old "pass") sorts by distance.
export const sortColumn = (sortBy) => (SORT_COLUMNS.includes(sortBy) ? sortBy : "distance");

export const isFullRoom = (data) => data.maxPlayers > 0 && data.players >= data.maxPlayers;
export const isEmptyRoom = (data) => !(data.players > 0);
export const roomFlag = (data) => String(data.flag ?? "").toLowerCase();

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

const COMPARE = {
  name: (a, b) => nameCollator.compare(a.data.name, b.data.name),
  players: (a, b) => a.data.players - b.data.players,
  distance: (a, b) => a.dist - b.dist,
};

const passes = (filter, value) => (filter === "only" ? value : filter === "hide" ? !value : true);

export function filterAndSortRooms(rooms, {
  search = "", maxDistance = 0, sortBy = "distance", descending = false,
  password = "all", full = "all", empty = "all", flags = [],
} = {}) {
  const term = search.trim().toLowerCase();
  const compare = COMPARE[sortColumn(sortBy)];
  const direction = descending ? -1 : 1;
  const countries = new Set((Array.isArray(flags) ? flags : []).map((flag) => String(flag).toLowerCase()));
  return rooms
    .filter((room) => (!term || room.data.name.toLowerCase().includes(term))
      && (!(maxDistance > 0) || room.dist <= maxDistance)
      && passes(password, !!room.data.password)
      && passes(full, isFullRoom(room.data))
      && passes(empty, isEmptyRoom(room.data))
      && (countries.size === 0 || countries.has(roomFlag(room.data))))
    // Rooms that tie stay ordered by distance, nearest first.
    .sort((a, b) => direction * compare(a, b) || a.dist - b.dist);
}

// The countries of the rooms in the list, the ones with most rooms first: [{ code, count }].
export function flagCounts(rooms) {
  const counts = new Map();
  for (const room of rooms) {
    const code = roomFlag(room.data);
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts].map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

// Players and rooms in the whole list.
export function roomListTotals(rooms) {
  return { rooms: rooms.length, players: rooms.reduce((sum, room) => sum + (Number(room.data.players) || 0), 0) };
}

// Whether any filter (other than the search) hides rooms.
export function hasActiveFilters(view = {}) {
  return (view.maxDistance > 0) || [view.password, view.full, view.empty].some((value) => value && value !== "all")
    || (Array.isArray(view.flags) && view.flags.length > 0);
}

// What the room view and Discord get to know about a room of the list (Game's roomInfo prop).
export function roomInfoOf(room) {
  if (!room) return null;
  const data = room.data ?? {};
  return {
    id: room.id,
    name: data.name ?? null,
    maxPlayers: data.maxPlayers ?? null,
    players: data.players ?? null,
    password: data.password != null ? !!data.password : null,
    flag: data.flag != null ? roomFlag(data) : null,
  };
}
