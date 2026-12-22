import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMuteList, insertMention, isMutedRow, mentionText, playerCountText, roomPlayerLimit,
} from '../src/features/game/playerChat.js';
import { getRoomSession } from '../src/features/game/roomSession.js';

test('mentions write the name as HaxBall does, at the cursor, with a space after', () => {
  assert.equal(mentionText('Lionel Messi'), '@Lionel_Messi');
  assert.deepEqual(insertMention('', 0, 0, 'Bob'), { value: '@Bob ', cursor: 5 });
  assert.deepEqual(insertMention('hi', 2, 2, 'Bob'), { value: 'hi @Bob ', cursor: 8 });
  assert.deepEqual(insertMention('hi ', 3, 3, 'Bob'), { value: 'hi @Bob ', cursor: 8 });
  // In the middle, before a space: no second space.
  assert.deepEqual(insertMention('hi there', 2, 2, 'A B'), { value: 'hi @A_B there', cursor: 7 });
  // The selection is replaced.
  assert.deepEqual(insertMention('hello world', 6, 11, 'Bob'), { value: 'hello @Bob ', cursor: 11 });
  // No cursor known: at the end.
  assert.deepEqual(insertMention('gg', null, null, 'Bob'), { value: 'gg @Bob ', cursor: 8 });
  // Never longer than the chat allows.
  assert.equal(insertMention('x'.repeat(138), 138, 138, 'Bob', 140).value.length, 140);
});

test('a muted player stays muted after rejoining, until unmuted', () => {
  const mutes = createMuteList();
  let changes = 0;
  mutes.subscribe(() => changes++);
  const before = mutes.getSnapshot();
  mutes.mute({ id: 3, name: 'Spammer' });
  assert.notEqual(mutes.getSnapshot(), before);
  assert.equal(mutes.isMuted({ id: 3, name: 'Spammer' }), true);
  assert.equal(mutes.isMuted({ id: 9, name: 'Spammer' }), true, 'rejoined with another id');
  assert.equal(mutes.isMuted({ id: 4, name: 'Other' }), false);
  mutes.mute({ id: 3, name: 'Spammer' });
  assert.equal(changes, 1, 'muting twice changes nothing');
  mutes.unmute({ id: 9, name: 'Spammer' });
  assert.equal(mutes.isMuted({ id: 3, name: 'Spammer' }), false);
  mutes.toggle({ id: 4, name: 'Other' });
  assert.equal(mutes.isMuted({ id: 4, name: 'Other' }), true);
  assert.equal(changes, 3);
});

test('chat rows carry their sender, so muted players are hidden from the chat', () => {
  const players = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }];
  const room = { players, getPlayer: (id) => players.find((p) => p.id === id) };
  const session = getRoomSession(room, {}, { showControls: false });
  room.onAfterPlayerChat(1, 'hi');
  room.onAfterPlayerChat(2, 'spam');
  session.notice('A notice');
  session.mutes.mute(players[1]);
  const visible = session.getSnapshot().filter((row) => !isMutedRow(session.mutes.getSnapshot(), row));
  assert.deepEqual(visible.map((row) => row.content), ['Alice: hi', 'A notice']);
});

test('player counts show the limit when it is known', () => {
  assert.equal(roomPlayerLimit({ isHost: true, maxPlayerCount: 12 }, { maxPlayers: 20 }), 12);
  assert.equal(roomPlayerLimit({ isHost: false, maxPlayerCount: undefined }, { maxPlayers: 20 }), 20);
  assert.equal(roomPlayerLimit({ isHost: false }, null), null);
  assert.equal(playerCountText(7, 12), '7/12');
  assert.equal(playerCountText(7, null), '7');
});
