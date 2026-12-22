import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  formatCoordinate, nearestCountry, parseCoordinate, roomGeo,
} from '../src/features/rooms/create/roomLocation.js';
import {
  CREATE_ROOM_DEFAULTS, defaultRoomName, normalizeCreateRoomSettings, scriptSize,
} from '../src/features/rooms/create/createRoomSettings.js';
import {
  clampView, fromCanvas, panBy, toCanvas, zoomAt, graticuleStep, isOnWorld, WORLD_VIEW,
} from '../src/features/rooms/create/mapProjection.js';
import {
  HeadlessScriptError, SCRIPT_PLUGIN_NAME, SCRIPT_TEMPLATE, createHeadlessScript, normalizeHeadlessConfig,
} from '../src/features/rooms/create/headlessScript.js';
import worldLand from '../src/assets/data/worldLand.json' with { type: 'json' };

const require = createRequire(import.meta.url);
const API = require('node-haxball')();
const flush = async (turns = 10) => {
  for (let i = 0; i < turns; i++) await Promise.resolve();
};

// ---- Location ----

test('coordinates are parsed with their limits, also with a decimal comma', () => {
  assert.deepEqual(parseCoordinate('-34.6', 90), { value: -34.6, error: null });
  assert.deepEqual(parseCoordinate(' -58,38 ', 180), { value: -58.38, error: null });
  assert.deepEqual(parseCoordinate('+.5', 90), { value: 0.5, error: null });
  assert.equal(parseCoordinate('', 90).error, 'empty');
  assert.equal(parseCoordinate('abc', 90).error, 'invalid');
  assert.equal(parseCoordinate('1e3', 90).error, 'invalid');
  assert.equal(parseCoordinate('90.1', 90).error, 'range');
  assert.equal(parseCoordinate('-180', 180).error, null);
});

test('coordinates are shown with up to 3 decimals', () => {
  assert.equal(formatCoordinate(-34.60371), '-34.604');
  assert.equal(formatCoordinate(10), '10');
  assert.equal(formatCoordinate(null), '');
});

test('the nearest country center gives the flag of a picked spot', () => {
  const countries = [
    { abbr: 'ar', lat: -34, lon: -64 },
    { abbr: 'br', lat: -10, lon: -55 },
    { abbr: 'fj', lat: -18, lon: 178 },
  ];
  assert.equal(nearestCountry(-35, -60, countries), 'ar');
  assert.equal(nearestCountry(-5, -50, countries), 'br');
  assert.equal(nearestCountry(-17, -179, countries), 'fj'); // across the date line
  assert.equal(nearestCountry(0, 0, []), null);
});

test('the room geo is the custom one when complete, else the player one', () => {
  const player = { lat: 1, lon: 2, flag: 'ar' };
  assert.deepEqual(roomGeo('auto', { lat: 5, lon: 6, flag: 'br' }, player), player);
  assert.deepEqual(roomGeo('custom', { lat: 5, lon: 6, flag: 'br' }, player), { lat: 5, lon: 6, flag: 'br' });
  assert.deepEqual(roomGeo('custom', { lat: 5, lon: 6, flag: '' }, player), { lat: 5, lon: 6, flag: 'ar' });
  assert.deepEqual(roomGeo('custom', { lat: null, lon: 6, flag: 'br' }, player), player);
  assert.equal(roomGeo('auto', null, null), null);
});

// ---- Saved settings ----

test('create room settings are completed and repaired', () => {
  assert.deepEqual(normalizeCreateRoomSettings(undefined), {
    ...CREATE_ROOM_DEFAULTS,
    geo: { lat: null, lon: null, flag: '' },
  });
  const fixed = normalizeCreateRoomSettings({
    name: 'x'.repeat(60), maxPlayers: 99, showInRoomList: 0, geoMode: 'custom',
    geo: { lat: '91', lon: '-58.4', flag: 'AR' }, mode: 'script', script: 5,
  });
  assert.equal(fixed.name.length, 40);
  assert.equal(fixed.maxPlayers, CREATE_ROOM_DEFAULTS.maxPlayers);
  assert.equal(fixed.showInRoomList, true); // only an explicit false hides the room
  assert.deepEqual(fixed.geo, { lat: null, lon: -58.4, flag: 'ar' });
  assert.equal(fixed.mode, 'script');
  assert.equal(fixed.script, '');
  assert.equal(normalizeCreateRoomSettings({ showInRoomList: false }).showInRoomList, false);
  assert.equal(defaultRoomName('cono'), "cono's room");
  assert.equal(scriptSize('ñ'), 2);
});

// ---- Map ----

test('the map projection goes both ways and keeps the world on the canvas', () => {
  const w = 720, h = 360;
  assert.deepEqual(toCanvas(0, 0, WORLD_VIEW, w, h), { x: 360, y: 180 });
  assert.deepEqual(toCanvas(-180, 90, WORLD_VIEW, w, h), { x: 0, y: 0 });
  const view = { zoom: 4, lon: -58, lat: -34 };
  const point = toCanvas(-60, -30, view, w, h);
  const back = fromCanvas(point.x, point.y, view, w, h);
  assert.ok(Math.abs(back.lon + 60) < 1e-9 && Math.abs(back.lat + 30) < 1e-9);
  // At zoom 1 the world fills the canvas: it can't move.
  assert.deepEqual(clampView({ zoom: 1, lon: 50, lat: 20 }, w, h), WORLD_VIEW);
  // Zoomed in, the center can't go past the edges of the world.
  assert.deepEqual(clampView({ zoom: 2, lon: 170, lat: -80 }, w, h), { zoom: 2, lon: 90, lat: -45 });
  assert.equal(clampView({ zoom: 99, lon: 0, lat: 0 }, w, h).zoom, 12);
});

test('zooming keeps the point under the pointer, and dragging moves the map', () => {
  const w = 720, h = 360;
  const zoomed = zoomAt(WORLD_VIEW, 2, 500, 100, w, h);
  const before = fromCanvas(500, 100, WORLD_VIEW, w, h);
  const after = fromCanvas(500, 100, zoomed, w, h);
  assert.ok(Math.abs(before.lon - after.lon) < 1e-9 && Math.abs(before.lat - after.lat) < 1e-9);
  const moved = panBy({ zoom: 4, lon: 0, lat: 0 }, 80, -40, w, h);
  assert.deepEqual(moved, { zoom: 4, lon: -10, lat: -5 });
  assert.equal(graticuleStep(1), 30);
  assert.equal(graticuleStep(8), 5);
  assert.equal(isOnWorld({ lat: 91, lon: 0 }), false);
});

test('the bundled land outlines are small closed polygons', () => {
  assert.ok(worldLand.polygons.length > 50);
  for (const polygon of worldLand.polygons) {
    for (const ring of polygon) {
      assert.equal(ring.length % 2, 0);
      assert.ok(ring.length >= 6);
      for (let i = 0; i < ring.length; i += 2) assert.ok(Math.abs(ring[i]) <= 180 && Math.abs(ring[i + 1]) <= 90);
    }
  }
});

// ---- Headless script ----

test('HBInit config is read as the client uses it', () => {
  assert.deepEqual(normalizeHeadlessConfig({
    roomName: 'Futsal', playerName: ' ', password: 'pw', maxPlayers: 50, public: 0,
    geo: { code: 'AR', lat: -34.6, lon: -58.4 }, token: ' thr1.x ', noPlayer: true,
  }), {
    roomName: 'Futsal', playerName: null, password: 'pw', maxPlayers: 30, public: false,
    geo: { lat: -34.6, lon: -58.4, flag: 'ar' }, token: 'thr1.x', noPlayer: true,
  });
  const empty = normalizeHeadlessConfig({});
  assert.equal(empty.maxPlayers, null);
  assert.equal(empty.public, null);
  assert.equal(empty.geo, null);
});

test('scripts that cannot start are reported with what went wrong', () => {
  assert.throws(() => createHeadlessScript('var room = HBInit({);', API), HeadlessScriptError);
  assert.throws(() => createHeadlessScript('// nothing', API), /HBInit/);
  try {
    createHeadlessScript('var room = HBInit({});\n\nnotDefined();', API);
    assert.fail('should throw');
  } catch (error) {
    assert.ok(error instanceof HeadlessScriptError);
    assert.equal(error.line, 3);
    assert.match(error.message, /notDefined/);
  }
  assert.throws(() => createHeadlessScript('HBInit({}); HBInit({});', API), /only be called once/);
});

test('the template script starts', () => {
  const script = createHeadlessScript(SCRIPT_TEMPLATE, API);
  assert.equal(script.config.roomName, 'My room');
  assert.equal(script.config.maxPlayers, 12);
  assert.equal(script.plugin.name, SCRIPT_PLUGIN_NAME);
  assert.ok(script.plugin instanceof API.Plugin);
  script.dispose();
});

// A stand-in for node-haxball's room: records what the script did to it.
function fakeRoom() {
  const done = [];
  const players = [
    { id: 0, name: 'host', team: { id: 0 }, isAdmin: true, disc: null, auth: 'a0', conn: 'c0' },
    { id: 3, name: 'cono', team: { id: 1 }, isAdmin: false, disc: { pos: { x: 5, y: -2 } }, auth: 'a3', conn: 'c3' },
  ];
  return {
    done,
    players,
    teamsLocked: false,
    gameState: { redScore: 2, blueScore: 1, timeElapsed: 61.5, scoreLimit: 3, timeLimit: 3, physicsState: { discs: [1, 2, 3] } },
    getPlayer: (id) => players.find((p) => p.id === id) ?? null,
    setScoreLimit: (v) => done.push(['setScoreLimit', v]),
    setTeamColors: (...args) => done.push(['setTeamColors', ...args]),
    sendChat: (...args) => done.push(['sendChat', ...args]),
    sendAnnouncement: (...args) => done.push(['sendAnnouncement', ...args]),
    lockTeams: () => done.push(['lockTeams']),
    setProperties: (p) => done.push(['setProperties', p]),
    isGamePaused: () => false,
    pauseGame: () => done.push(['pauseGame']),
  };
}

test('calls made before the room exists run once it is created', async () => {
  const script = createHeadlessScript(`
    var room = HBInit({ roomName: "r" });
    room.setScoreLimit(5);
    room.setPassword("pw");
    room.setTeamsLock(true);
    room.setTeamColors(1, 60, 0xFFFFFF, [0xFF0000]);
  `, API);
  const room = fakeRoom();
  await flush();
  assert.deepEqual(room.done, []);
  script.open(room);
  await flush();
  // setPassword works right away; the others wait for the game tick, as node-haxball wants.
  assert.deepEqual(room.done, [
    ['setProperties', { password: 'pw' }],
    ['setScoreLimit', 5],
    ['lockTeams'],
    ['setTeamColors', 1, 60, 0xFFFFFF, 0xFF0000],
  ]);
  script.dispose();
});

test('room events reach the script callbacks with Headless API objects', async () => {
  const script = createHeadlessScript(`
    var room = HBInit({});
    room.onPlayerJoin = function (p) { log.push(["join", p.name, p.team, p.position]); };
    room.onPlayerLeave = function (p) { log.push(["leave", p.id]); };
    room.onPlayerKicked = function (p, reason, ban, by) { log.push(["kicked", p.id, reason, ban, by.name]); };
    room.onTeamVictory = function (s) { log.push(["victory", s.red, s.blue, s.time]); };
    room.onGamePause = function (by) { log.push(["pause", by.id]); };
    room.onStadiumChange = function (name, by) { log.push(["stadium", name, by && by.id]); };
    room.onPlayerChat = function (p, m) { log.push(["chat", p.id, m]); return m !== "secret"; };
    var log = [];
    room.getLog = function () { return log; };
  `, API);
  const room = fakeRoom();
  script.open(room);
  const { plugin } = script;
  plugin.onPlayerJoin(room.players[1]);
  plugin.onPlayerLeave(room.players[1], 'spam', true, 0);
  plugin.onPlayerLeave(room.players[1], null, false, 0);
  plugin.onGameEnd(1);
  plugin.onGamePauseChange(true, 3);
  plugin.onStadiumChange({ name: 'Big' }, 0);
  const chat = API.OperationType.SendChat;
  assert.equal(plugin.onOperationReceived(chat, { byId: 3, text: 'hi' }), true);
  assert.equal(plugin.onOperationReceived(chat, { byId: 3, text: 'secret' }), false);
  assert.equal(plugin.onOperationReceived(API.OperationType.StartGame, { byId: 3 }), true);
  assert.deepEqual(script.room.getLog(), [
    ['join', 'cono', 1, { x: 5, y: -2 }],
    ['leave', 3],
    ['kicked', 3, 'spam', true, 'host'],
    ['leave', 3],
    ['victory', 2, 1, 61.5],
    ['pause', 3],
    ['stadium', 'Big', 0],
    ['chat', 3, 'hi'],
    ['chat', 3, 'secret'],
  ]);
  assert.deepEqual(script.room.getScores(), { red: 2, blue: 1, time: 61.5, scoreLimit: 3, timeLimit: 3 });
  assert.deepEqual(script.room.getPlayerList().map((p) => p.id), [0, 3]);
  assert.equal(script.room.getDiscCount(), 3);
  script.dispose();
});

test("the script's own chat messages do not come back to onPlayerChat, the host's do", async () => {
  const script = createHeadlessScript(`
    var room = HBInit({});
    var seen = [];
    room.onPlayerChat = function (p, m) { seen.push(m); };
    room.seen = seen;
  `, API);
  const room = fakeRoom();
  script.open(room);
  script.room.sendChat('from the script');
  await flush();
  assert.deepEqual(room.done, [['sendChat', 'from the script', undefined]]);
  const chat = API.OperationType.SendChat;
  script.plugin.onOperationReceived(chat, { byId: 0, text: 'from the script' });
  script.plugin.onOperationReceived(chat, { byId: 0, text: '!help' });
  assert.deepEqual(script.room.seen, ['!help']);
  script.dispose();
});

test('callback errors are reported and the script timers stop with the room', () => {
  const errors = [];
  const pending = new Map();
  let nextId = 1;
  const timers = {
    setTimeout: (fn) => { const id = nextId++; pending.set(id, fn); return id; },
    clearTimeout: (id) => pending.delete(id),
    setInterval: (fn) => { const id = nextId++; pending.set(id, fn); return id; },
    clearInterval: (id) => pending.delete(id),
  };
  const script = createHeadlessScript(`
    var room = HBInit({});
    room.onGameTick = function () { throw new Error("boom"); };
    setInterval(function () {}, 1000);
    setTimeout(function () {}, 5000);
  `, API, { timers, onError: (name, error) => errors.push([name, error.message]) });
  script.open(fakeRoom());
  script.plugin.onGameTick();
  assert.deepEqual(errors, [['onGameTick', 'boom']]);
  assert.equal(pending.size, 2);
  script.plugin.finalize();
  assert.equal(pending.size, 0);
  assert.equal(script.disposed, true);
  script.plugin.onGameTick(); // nothing runs after the room is gone
  assert.equal(errors.length, 1);
});
