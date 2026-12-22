// Chat helpers of the player menu (right click on a player in the room view): mentioning a
// player and muting one.

// How HaxBall writes a mention of a player: "@" and the name with its spaces as "_".
export function mentionText(name) {
  return "@" + String(name ?? "").replaceAll(" ", "_");
}

// Puts a mention of `name` into the chat text `value` where the cursor is (start..end is the
// selection, replaced), followed by a space, and with a space before it when it would stick to
// the previous word. Never longer than maxLength. Returns { value, cursor }.
export function insertMention(value, start, end, name, maxLength = Infinity) {
  const text = String(value ?? "");
  const from = Math.max(0, Math.min(text.length, Number.isFinite(start) ? start : text.length));
  const to = Math.max(from, Math.min(text.length, Number.isFinite(end) ? end : from));
  const before = text.slice(0, from);
  const after = text.slice(to);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const mention = `${lead}${mentionText(name)}${/^\s/.test(after) ? "" : " "}`;
  const next = (before + mention + after).slice(0, maxLength);
  return { value: next, cursor: Math.min(next.length, before.length + mention.length) };
}

// Whether `player` ({ id, name }) is in the muted snapshot. Matched by id and by name, so a
// muted player who leaves and joins again (with another id) stays muted.
export function isMutedIn(snapshot, player) {
  if (!snapshot || !player) return false;
  return snapshot.ids.has(player.id) || (player.name != null && snapshot.names.has(player.name));
}

// Whether a chat row was written by a muted player (only player messages carry their sender).
export function isMutedRow(snapshot, row) {
  return row?.playerId != null && isMutedIn(snapshot, { id: row.playerId, name: row.playerName });
}

const EMPTY = { ids: new Set(), names: new Set(), size: 0 };

// The players whose chat messages are hidden, for as long as the room lasts. getSnapshot()
// returns a new object after every change, so React components can subscribe to it.
export function createMuteList() {
  const ids = new Map(); // muted id -> its name
  const names = new Set();
  let snapshot = EMPTY;
  const listeners = new Set();
  const changed = () => {
    snapshot = { ids: new Set(ids.keys()), names: new Set(names), size: ids.size };
    listeners.forEach((listener) => listener());
  };
  const list = {
    isMuted: (player) => isMutedIn(snapshot, player),
    mute(player) {
      if (!player || list.isMuted(player)) return;
      ids.set(player.id, player.name);
      if (player.name != null) names.add(player.name);
      changed();
    },
    // Also under the ids the same name had before rejoining.
    unmute(player) {
      if (!player || !list.isMuted(player)) return;
      const name = ids.get(player.id) ?? player.name;
      ids.delete(player.id);
      for (const [id, idName] of ids) if (idName === name) ids.delete(id);
      names.delete(name);
      changed();
    },
    toggle(player) {
      if (list.isMuted(player)) list.unmute(player);
      else list.mute(player);
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return list;
}

// The player limit of a room: the host knows it; a joined player only knows what the room list
// said about the room (roomInfo.maxPlayers). null when unknown.
export function roomPlayerLimit(room, roomInfo) {
  const limit = room?.isHost ? room.maxPlayerCount : roomInfo?.maxPlayers;
  return Number.isFinite(limit) && limit > 0 ? limit : null;
}

// "7/12", or just "7" when the limit is unknown.
export function playerCountText(count, limit) {
  return limit ? `${count}/${limit}` : String(count);
}
