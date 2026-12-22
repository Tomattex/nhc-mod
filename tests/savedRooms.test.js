import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RECENT, addVisit, createSavedRoomsStore, formatVisitTime, isFavorite, matchSavedRoom, roomEntry, toggleFavorite,
  updateFavoriteIds,
} from '../src/features/rooms/savedRooms.js';
import { setLanguage } from '../src/i18n/index.js';

const room = (id, name, flag = 'ar', extra = {}) => ({ id, data: { name, flag, players: 3, maxPlayers: 10, password: false, ...extra }, dist: 0 });

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
  };
}

test('a saved entry keeps what is needed to find and join the room again', () => {
  assert.deepEqual(roomEntry(room('abc', 'Futsal', 'BR', { password: true, maxPlayers: 12 })), {
    id: 'abc', name: 'Futsal', flag: 'br', password: true, maxPlayers: 12,
  });
  assert.deepEqual(roomEntry({ id: 'x', name: 'Link room', maxPlayers: null, password: null, flag: null }), {
    id: 'x', name: 'Link room', flag: '', password: false, maxPlayers: null,
  });
});

test('a saved room is found by id, or by its name once it came back with another id', () => {
  const rooms = [room('1', 'Real Haxball', 'tr'), room('2', 'Real Haxball', 'ar'), room('3', 'Other')];
  assert.equal(matchSavedRoom({ id: '3', name: 'Renamed' }, rooms).id, '3');
  assert.equal(matchSavedRoom({ id: 'old', name: 'Real Haxball', flag: 'ar' }, rooms).id, '2');
  assert.equal(matchSavedRoom({ id: 'old', name: 'Real Haxball', flag: 'de' }, rooms).id, '1');
  assert.equal(matchSavedRoom({ id: 'old', name: 'Gone' }, rooms), null);
});

test('favorites toggle on and off, by id or name, and follow a new id', () => {
  let favorites = toggleFavorite([], room('1', 'Futsal'), 100);
  assert.equal(favorites.length, 1);
  assert.equal(favorites[0].addedAt, 100);
  assert.equal(isFavorite(favorites, room('9', 'Futsal')), true);
  assert.equal(isFavorite(favorites, room('2', 'Other')), false);
  const moved = updateFavoriteIds(favorites, [room('7', 'Futsal')]);
  assert.equal(moved[0].id, '7');
  assert.equal(updateFavoriteIds(moved, [room('7', 'Futsal')]), moved, 'same list when nothing changed');
  favorites = toggleFavorite(moved, room('7', 'Futsal'));
  assert.deepEqual(favorites, []);
  // An offline favorite (an entry, not a listed room) is removed the same way.
  favorites = toggleFavorite(toggleFavorite([], room('1', 'A')), { id: '1', name: 'A' });
  assert.deepEqual(favorites, []);
});

test('visits: newest first, once per room, at most MAX_RECENT', () => {
  let visits = [];
  for (let i = 0; i < MAX_RECENT + 5; i++) visits = addVisit(visits, { id: `r${i}`, name: `Room ${i}` }, i);
  assert.equal(visits.length, MAX_RECENT);
  assert.equal(visits[0].id, `r${MAX_RECENT + 4}`);
  visits = addVisit(visits, { id: 'new-id', name: 'Room 10' }, 1000);
  assert.equal(visits[0].id, 'new-id');
  assert.equal(visits.filter((v) => v.name === 'Room 10').length, 1);
  assert.equal(addVisit(visits, { id: '', name: 'x' }), visits);
});

test('the store reads, saves and notifies, and survives broken data', () => {
  const storage = memoryStorage({ favoriteRooms: '{broken' });
  const store = createSavedRoomsStore(storage, 'favoriteRooms');
  assert.deepEqual(store.get(), []);
  let calls = 0;
  const unsubscribe = store.subscribe(() => calls++);
  store.set([{ id: 'a', name: 'A' }]);
  assert.equal(calls, 1);
  assert.deepEqual(JSON.parse(storage.data.favoriteRooms), [{ id: 'a', name: 'A' }]);
  unsubscribe();
  store.set([]);
  assert.equal(calls, 1);
  const other = createSavedRoomsStore(memoryStorage({ k: JSON.stringify([{ id: 1 }, { id: 'b', name: 'B' }]) }), 'k');
  assert.deepEqual(other.get(), [{ id: 'b', name: 'B' }]);
  const failing = createSavedRoomsStore({ getItem: () => null, setItem: () => { throw new Error('full'); } }, 'k');
  const error = console.error;
  console.error = () => {};
  try {
    failing.set([{ id: 'c', name: 'C' }]);
  } finally {
    console.error = error;
  }
  assert.deepEqual(failing.get(), [{ id: 'c', name: 'C' }]);
});

test('visit times read naturally', () => {
  setLanguage('english');
  const now = 10 * 24 * 3600 * 1000;
  assert.equal(formatVisitTime(now - 10 * 1000, now), 'just now');
  assert.equal(formatVisitTime(now - 5 * 60 * 1000, now), '5 min ago');
  assert.equal(formatVisitTime(now - 3 * 3600 * 1000, now), '3 h ago');
  assert.equal(formatVisitTime(now - 30 * 3600 * 1000, now), 'yesterday');
  setLanguage('spanish');
  assert.equal(formatVisitTime(now - 5 * 60 * 1000, now), 'hace 5 min');
  setLanguage('english');
});
