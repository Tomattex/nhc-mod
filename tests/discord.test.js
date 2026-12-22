import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { OP, createFrameDecoder, encodeFrame, ipcPaths } from '../src/features/discord/ipc.js';
import {
  buildActivity, describeRoom, fillPlaceholders, isValidClientId, normalizeDiscordSettings, presenceScreen, roomIdFromLink,
} from '../src/features/discord/activity.js';
import { MIN_UPDATE_MS, createDiscordClient } from '../src/features/discord/discordClient.js';

test('frames: little endian opcode and length, then the JSON body', () => {
  const frame = encodeFrame(OP.HANDSHAKE, { v: 1, client_id: '123' });
  const view = new DataView(frame.buffer);
  const body = '{"v":1,"client_id":"123"}';
  assert.equal(view.getInt32(0, true), 0);
  assert.equal(view.getInt32(4, true), body.length);
  assert.equal(new TextDecoder().decode(frame.subarray(8)), body);
});

test('the decoder joins split chunks and splits joined frames', () => {
  const frames = [];
  const push = createFrameDecoder((frame) => frames.push(frame));
  const a = encodeFrame(OP.FRAME, { evt: 'READY', text: 'ñandú' });
  const b = encodeFrame(OP.PING, { n: 1 });
  const all = new Uint8Array(a.length + b.length);
  all.set(a, 0);
  all.set(b, a.length);
  push(all.subarray(0, 5));
  assert.equal(frames.length, 0);
  push(all.subarray(5, a.length + 3));
  assert.deepEqual(frames, [{ op: OP.FRAME, data: { evt: 'READY', text: 'ñandú' } }]);
  push(all.subarray(a.length + 3));
  assert.deepEqual(frames[1], { op: OP.PING, data: { n: 1 } });
});

test('IPC paths: named pipes on Windows, runtime/Flatpak/Snap sockets elsewhere', () => {
  const windows = ipcPaths('win32', {});
  assert.equal(windows.length, 10);
  assert.equal(windows[0], '\\\\?\\pipe\\discord-ipc-0');
  const linux = ipcPaths('linux', { XDG_RUNTIME_DIR: '/run/user/1000/' });
  assert.equal(linux[0], '/run/user/1000/discord-ipc-0');
  assert.ok(linux.includes('/run/user/1000/app/com.discordapp.Discord/discord-ipc-0'));
  assert.ok(linux.includes('/run/user/1000/snap.discord/discord-ipc-9'));
  assert.ok(linux.includes('/tmp/discord-ipc-0'));
  assert.equal(ipcPaths('darwin', {})[0], '/tmp/discord-ipc-0');
});

test('screens, links and settings', () => {
  assert.equal(presenceScreen('/RoomList', false), 'menu');
  assert.equal(presenceScreen('/JoinRoom/abc', false), 'joining');
  assert.equal(presenceScreen('/JoinRoom/abc', true), 'room');
  assert.equal(presenceScreen('/CreateRoom', false), 'creating');
  assert.equal(presenceScreen('/Replay', false), 'replay');
  assert.equal(roomIdFromLink('https://www.haxball.com/play?c=Ab_3x&p=1'), 'Ab_3x');
  assert.equal(roomIdFromLink(null), null);
  assert.equal(isValidClientId('1234567890123456789'), true);
  assert.equal(isValidClientId('haxball'), false);
  assert.equal(fillPlaceholders('{room} ({players}/{max}) {x}', { room: 'R', players: 3, max: 8 }), 'R (3/8) {x}');
  const settings = normalizeDiscordSettings({ clientId: ' 1 ', showScore: 'yes' });
  assert.equal(settings.clientId, '1');
  assert.equal(settings.showScore, true, 'a broken value gets the default');
  assert.equal(settings.enabled, false);
});

const room = {
  name: 'Futsal 3v3', players: 5, max: 12, isHost: false, team: 2,
  score: { red: 1, blue: 3 }, id: 'XyZ', password: false, joinedAt: 1700000000000,
};

test('activity in a room: name, status, score, party size, time and join button', () => {
  const activity = buildActivity({ screen: 'room', since: 5, room }, { showJoinButton: true, largeImage: 'logo', largeText: 'HaxBall' });
  assert.deepEqual(activity, {
    instance: false,
    details: 'Futsal 3v3',
    state: 'Playing · Red 1 - 3 Blue',
    party: { id: 'haxball-XyZ', size: [5, 12] },
    buttons: [{ label: 'Join Room', url: 'https://www.haxball.com/play?c=XyZ' }],
    timestamps: { start: 1700000000000 },
    assets: { large_image: 'logo', large_text: 'HaxBall' },
  });
});

test('activity respects what the player hides and their own texts', () => {
  const hidden = buildActivity({ screen: 'room', room }, {
    showRoomName: false, showPlayers: false, showElapsed: false, showScore: false, showJoinButton: true,
  });
  assert.deepEqual(hidden, { instance: false, details: 'In a room', state: 'Playing', buttons: hidden.buttons });
  // No join button for rooms with a password, or whose password is unknown.
  assert.equal(buildActivity({ screen: 'room', room: { ...room, password: true } }, { showJoinButton: true }).buttons, undefined);
  assert.equal(buildActivity({ screen: 'room', room: { ...room, password: null } }, { showJoinButton: true }).buttons, undefined);
  const custom = buildActivity({ screen: 'room', room }, { details: 'In {room}', state: '{status} {score} · {players}/{max}', showElapsed: false });
  assert.equal(custom.details, 'In Futsal 3v3');
  assert.equal(custom.state, 'Playing 1 - 3 · 5/12');
  // A custom text that ends up too short falls back to the client's.
  assert.equal(buildActivity({ screen: 'room', room }, { details: 'x' }).details, 'Futsal 3v3');
  // Unknown limit: the count goes in the text.
  assert.equal(buildActivity({ screen: 'room', room: { ...room, max: null, score: null } }, {}).state, 'Playing · 5 players');
  assert.equal(buildActivity({ screen: 'room', room: { ...room, isHost: true } }, { showScore: false }).state, 'Hosting');
  assert.equal(buildActivity({ screen: 'room', room: { ...room, team: 0 } }, { showScore: false }).state, 'Spectating');
  assert.equal(buildActivity({ screen: 'room', room: { ...room, name: 'x'.repeat(200) } }, {}).details.length, 128);
});

test('activity outside rooms', () => {
  assert.deepEqual(buildActivity({ screen: 'menu', since: 1000 }, {}), { instance: false, details: 'In the menus', timestamps: { start: 1000 } });
  assert.equal(buildActivity({ screen: 'replay', since: 1000 }, {}).details, 'Watching a replay');
  assert.equal(buildActivity({ screen: 'joining' }, {}).details, 'Joining a room');
});

test('describeRoom: what the host knows, or what the room list said', () => {
  const host = describeRoom({
    name: 'Mine', isHost: true, maxPlayerCount: 10, password: null, link: 'https://www.haxball.com/play?c=abc',
    players: [{}, {}], currentPlayer: { team: { id: 1 } }, gameState: { redScore: 2, blueScore: 0 },
  }, null, 42);
  assert.deepEqual(host, { name: 'Mine', players: 2, max: 10, isHost: true, team: 1, score: { red: 2, blue: 0 }, id: 'abc', password: false, joinedAt: 42 });
  const joined = describeRoom({ name: 'R', isHost: false, players: [{}], currentPlayer: { team: { id: 0 } } }, { id: 'q', maxPlayers: 8 }, 1);
  assert.equal(joined.max, 8);
  assert.equal(joined.id, 'q');
  assert.equal(joined.password, null);
  assert.equal(joined.score, null);
});

// A fake Discord: only `listening` accepts connections.
function fakeNet(listening) {
  const sockets = [];
  return {
    sockets,
    createConnection(path) {
      const socket = new EventEmitter();
      socket.path = path;
      socket.written = [];
      socket.write = (bytes) => createFrameDecoder((frame) => socket.written.push(frame))(bytes);
      socket.destroy = () => { socket.destroyed = true; };
      sockets.push(socket);
      queueMicrotask(() => (path === listening ? socket.emit('connect') : socket.emit('error', new Error('ENOENT'))));
      return socket;
    },
  };
}

function fakeTimers() {
  let clock = 0;
  let id = 0;
  const pending = new Map();
  return {
    now: () => clock,
    setTimeout: (fn, ms) => { pending.set(++id, { fn, at: clock + ms }); return id; },
    clearTimeout: (timer) => pending.delete(timer),
    advance(ms) {
      clock += ms;
      for (const [timer, { fn, at }] of [...pending]) if (at <= clock) { pending.delete(timer); fn(); }
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('client: finds Discord, handshakes and sends the activity within the rate limit', async () => {
  const net = fakeNet('/run/discord-ipc-1');
  const timers = fakeTimers();
  const client = createDiscordClient({ net, platform: 'linux', env: { XDG_RUNTIME_DIR: '/run' }, pid: 77, timers, now: timers.now });
  client.setActivity({ details: 'first' });
  client.configure({ enabled: true, clientId: '1234567890123456789' });
  assert.equal(client.getStatus().code, 'connecting');
  await tick();
  const socket = net.sockets.find((s) => s.path === '/run/discord-ipc-1');
  assert.ok(socket);
  assert.deepEqual(socket.written[0], { op: OP.HANDSHAKE, data: { v: 1, client_id: '1234567890123456789' } });
  socket.emit('data', encodeFrame(OP.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: { user: { username: 'pibe' } } }));
  assert.deepEqual(client.getStatus(), { code: 'connected', user: 'pibe' });
  assert.equal(socket.written[1].data.cmd, 'SET_ACTIVITY');
  assert.deepEqual(socket.written[1].data.args, { pid: 77, activity: { details: 'first' } });
  // Too soon after the last one: it waits, and only the newest is sent.
  client.setActivity({ details: 'second' });
  client.setActivity({ details: 'third' });
  assert.equal(socket.written.length, 2);
  timers.advance(MIN_UPDATE_MS);
  assert.deepEqual(socket.written[2].data.args.activity, { details: 'third' });
  client.setActivity({ details: 'third' });
  timers.advance(MIN_UPDATE_MS);
  assert.equal(socket.written.length, 3, 'the same activity is not sent again');
  // Ping/pong.
  socket.emit('data', encodeFrame(OP.PING, { x: 1 }));
  assert.deepEqual(socket.written[3], { op: OP.PONG, data: { x: 1 } });
  // Turning it off closes the connection (Discord then removes the presence).
  client.configure({ enabled: false, clientId: '1234567890123456789' });
  assert.equal(socket.destroyed, true);
  assert.equal(client.getStatus().code, 'off');
});

test('client: Discord not running, an unknown application, and a missing ID', async () => {
  const timers = fakeTimers();
  const net = fakeNet(null);
  const client = createDiscordClient({ net, platform: 'win32', env: {}, timers, now: timers.now });
  client.configure({ enabled: true, clientId: '1234567890123456789' });
  for (let i = 0; i < 12; i++) await tick();
  assert.equal(client.getStatus().code, 'not-found');
  assert.equal(net.sockets.length, 10);
  timers.advance(5000); // tries again later
  for (let i = 0; i < 12; i++) await tick();
  assert.equal(net.sockets.length, 20);

  const net2 = fakeNet('\\\\?\\pipe\\discord-ipc-0');
  const client2 = createDiscordClient({ net: net2, platform: 'win32', env: {}, timers, now: timers.now });
  client2.configure({ enabled: true, clientId: '1234567890123456789' });
  await tick();
  net2.sockets[0].emit('data', encodeFrame(OP.CLOSE, { code: 4000, message: 'Invalid Client ID' }));
  net2.sockets[0].emit('close');
  assert.equal(client2.getStatus().code, 'invalid-id');
  timers.advance(120000);
  assert.equal(net2.sockets.length, 1, 'no retries with an application Discord refused');

  client2.configure({ enabled: true, clientId: '' });
  assert.equal(client2.getStatus().code, 'no-id');
  client2.configure({ enabled: true, clientId: 'not a number' });
  assert.equal(client2.getStatus().code, 'invalid-id');
});
