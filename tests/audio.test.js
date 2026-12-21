import test from 'node:test';
import assert from 'node:assert/strict';
import playerDefaultValues from '../src/hooks/PlayerDataDefaultValues.js';
import {
  SOUND_NAMES, announcementSound, chatMessageSound, clampVolume, effectiveVolume, isSoundRef, mentionsPlayer,
  normalizeSoundSettings, soundGains, withMasterChange, withSoundChange,
} from '../src/features/audio/soundSettings.js';
import { MAX_SOUND_BYTES, checkSoundFile, sniffAudioType } from '../src/features/audio/soundStore.js';
import { CROWD_GOAL, CROWD_IDLE, CROWD_NEAR, crowdTarget, distanceToSegment, stepCrowd } from '../src/features/audio/crowd.js';

const REF = 'sound:' + 'ab'.repeat(32);
// The settings an older version saved, merged with today's defaults as useLocalStorageState does.
const legacy = (saved) => ({ ...structuredClone(playerDefaultValues.sound), ...saved });

test('the defaults are complete settings: every sound on, at full volume, with its default file', () => {
  const s = normalizeSoundSettings(playerDefaultValues.sound);
  assert.equal(s.main, true);
  assert.equal(s.gain, 1);
  for (const name of SOUND_NAMES) {
    assert.equal(s[name], true, name);
    assert.equal(s.volumes[name], 1, name);
    assert.equal(s.files[name], null, name);
    assert.ok(name in playerDefaultValues.sound.volumes && name in playerDefaultValues.sound.files, name);
  }
  assert.equal(playerDefaultValues.sound.version, undefined, 'a version in the defaults would hide old settings');
});

test('missing or broken settings are normalized instead of breaking the sounds', () => {
  for (const sound of [undefined, null, 'x', {}]) {
    const s = normalizeSoundSettings(sound);
    assert.equal(s.main, true);
    assert.equal(s.gain, 1);
    assert.deepEqual(Object.keys(s.volumes), SOUND_NAMES);
  }
  const s = normalizeSoundSettings({
    version: 2, main: 'yes', gain: 7, kick: 0, volumes: { goal: -1, kick: '0.25', chat: 'loud', join: null },
    files: { goal: REF, kick: 'avatar:123', chat: 'sound:xyz', crowd: 42 },
  });
  assert.equal(s.main, true);
  assert.equal(s.gain, 1);
  assert.equal(s.kick, true);
  assert.equal(s.volumes.goal, 0);
  assert.equal(s.volumes.kick, 0.25);
  assert.equal(s.volumes.chat, 1);
  assert.equal(s.volumes.join, 1);
  assert.equal(s.files.goal, REF);
  assert.equal(s.files.kick, null);
  assert.equal(s.files.chat, null);
  assert.equal(s.files.crowd, null);
});

test('settings saved by older versions keep their meaning', () => {
  const s = normalizeSoundSettings(legacy({ main: false, gain: 0.4, chat: true, highlight: false, crowd: false }));
  assert.equal(s.main, false);
  assert.equal(s.gain, 0.4);
  assert.equal(s.chat, true);
  assert.equal(s.highlight, false);
  assert.equal(s.crowd, false);
  assert.equal(s.goal, true);
  assert.equal(s.kick, true);
  assert.equal(s.leave, true);
  assert.equal(s.version, 2);
});

test('older versions played the join and highlight sounds with the chat switch, until settings are saved again', () => {
  const old = normalizeSoundSettings(legacy({ chat: false, highlight: true }));
  assert.equal(old.join, false);
  assert.equal(old.highlight, false);
  assert.equal(normalizeSoundSettings(legacy({ chat: true })).join, true);
  // Once changed in the new settings (saved with the version), each switch is its own.
  const saved = withSoundChange(legacy({ chat: false }), 'chat', { enabled: true });
  assert.equal(saved.chat, true);
  assert.equal(saved.join, false);
  const joinOn = normalizeSoundSettings(withSoundChange(saved, 'join', { enabled: true }));
  assert.equal(joinOn.join, true);
  assert.equal(normalizeSoundSettings({ ...joinOn, chat: false }).join, true);
});

test('changing a sound or the master keeps everything else', () => {
  const base = withSoundChange(null, 'kick', { volume: 0.3 });
  const s = withSoundChange(base, 'goal', { enabled: false, file: REF });
  assert.equal(s.goal, false);
  assert.equal(s.files.goal, REF);
  assert.equal(s.volumes.kick, 0.3);
  assert.equal(withSoundChange(s, 'goal', { file: null }).files.goal, null);
  assert.equal(withSoundChange(s, 'goal', { volume: 2 }).volumes.goal, 1);
  assert.equal(withSoundChange(s, 'nope', { volume: 0 }).volumes.kick, 0.3);
  const m = withMasterChange(s, { gain: 0.5 });
  assert.equal(m.gain, 0.5);
  assert.equal(m.main, true);
  assert.equal(m.files.goal, REF);
  assert.equal(withMasterChange(m, { main: false }).gain, 0.5);
  // The input is not changed.
  assert.equal(base.goal, true);
});

test('a sound is heard at master switch × master volume × its switch × its volume', () => {
  let s = withMasterChange(null, { gain: 0.5 });
  s = withSoundChange(s, 'kick', { volume: 0.4 });
  assert.equal(effectiveVolume(s, 'kick'), 0.2);
  assert.equal(effectiveVolume(s, 'goal'), 0.5);
  assert.equal(effectiveVolume(withSoundChange(s, 'kick', { enabled: false }), 'kick'), 0);
  assert.equal(effectiveVolume(withMasterChange(s, { main: false }), 'goal'), 0);
  assert.equal(effectiveVolume(s, 'unknown'), 0);
  const gains = soundGains(withSoundChange(s, 'chat', { enabled: false }));
  assert.equal(gains.master, 0.5);
  assert.equal(gains.sounds.chat, 0);
  assert.equal(gains.sounds.kick, 0.4);
  assert.equal(soundGains(withMasterChange(s, { main: false })).master, 0);
});

test('volumes are clamped to 0-1', () => {
  assert.equal(clampVolume(0.7), 0.7);
  assert.equal(clampVolume(-3), 0);
  assert.equal(clampVolume(3), 1);
  assert.equal(clampVolume('0.5'), 0.5);
  assert.equal(clampVolume('', 0.8), 0.8);
  assert.equal(clampVolume(NaN, 0.8), 0.8);
  assert.equal(clampVolume(undefined, 0.8), 0.8);
});

test('sound file references are sha256 hashes', () => {
  assert.equal(isSoundRef(REF), true);
  assert.equal(isSoundRef('sound:abc'), false);
  assert.equal(isSoundRef('avatar:' + 'ab'.repeat(32)), false);
  assert.equal(isSoundRef(null), false);
});

const bytes = (...head) => Uint8Array.from([...head, ...new Array(16).fill(0)]);
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));

test('sound files are recognized by their first bytes', () => {
  assert.equal(sniffAudioType(bytes(...ascii('OggS'))), 'audio/ogg');
  assert.equal(sniffAudioType(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE'))), 'audio/wav');
  assert.equal(sniffAudioType(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('AVI '))), '');
  assert.equal(sniffAudioType(bytes(...ascii('ID3'), 4)), 'audio/mpeg');
  assert.equal(sniffAudioType(bytes(0xff, 0xfb, 0x90)), 'audio/mpeg');
  assert.equal(sniffAudioType(bytes(0xff, 0xf1, 0x50)), '', 'AAC is not supported');
  assert.equal(sniffAudioType(bytes(0x1a, 0x45, 0xdf, 0xa3)), 'audio/webm');
  assert.equal(sniffAudioType(bytes(0x89, 0x50, 0x4e, 0x47)), '', 'a PNG');
  assert.equal(sniffAudioType(Uint8Array.from(ascii('OggS'))), '', 'too short');
  assert.equal(sniffAudioType(null), '');
});

test('picked files are checked for size and type before decoding them', () => {
  const ogg = bytes(...ascii('OggS'));
  assert.equal(checkSoundFile(5000, ogg), null);
  assert.equal(checkSoundFile(MAX_SOUND_BYTES, ogg), null);
  assert.equal(checkSoundFile(MAX_SOUND_BYTES + 1, ogg), 'tooBig');
  assert.equal(checkSoundFile(0, ogg), 'notSound');
  assert.equal(checkSoundFile(5000, bytes(1, 2, 3)), 'notSound');
  assert.equal(MAX_SOUND_BYTES, 2 * 1024 * 1024);
});

test('a chat message mentioning the player plays the nick highlight sound', () => {
  assert.equal(mentionsPlayer('hi @Big_Boss!', 'Big Boss'), true);
  assert.equal(mentionsPlayer('@big_boss', 'Big Boss'), true);
  assert.equal(mentionsPlayer('hi @Big_Bossy', 'Big Boss'), false);
  assert.equal(mentionsPlayer('hi Big Boss', 'Big Boss'), false);
  assert.equal(mentionsPlayer('@x @Al pass', 'Al'), true);
  assert.equal(mentionsPlayer('@Alex', 'Al'), false);
  assert.equal(mentionsPlayer('hi', ''), false);
  assert.equal(chatMessageSound('@Al pass', 'Al'), 'highlight');
  assert.equal(chatMessageSound('@Al pass', 'Al', true), 'chat', 'not for your own messages');
  assert.equal(chatMessageSound('gg', 'Al'), 'chat');
  assert.equal(chatMessageSound(undefined, undefined), 'chat');
});

test('room announcements ask for the chat or the highlight sound', () => {
  assert.equal(announcementSound(0), null);
  assert.equal(announcementSound(1), 'chat');
  assert.equal(announcementSound(2), 'highlight');
  assert.equal(announcementSound(undefined), null);
});

const classic = {
  width: 420,
  goals: [
    { p0: { x: -370, y: 64 }, p1: { x: -370, y: -64 }, team: 1 },
    { p0: { x: 370, y: 64 }, p1: { x: 370, y: -64 }, team: 2 },
  ],
};
const game = (ball, extra = {}) => ({
  goalTickCounter: 0, pauseGameTickCounter: 0, stadium: classic,
  physicsState: { discs: [{ pos: ball }] }, ...extra,
});

test('distance from a point to a goal line', () => {
  const a = { x: 0, y: -10 };
  const b = { x: 0, y: 10 };
  assert.equal(distanceToSegment({ x: 5, y: 0 }, a, b), 5);
  assert.equal(distanceToSegment({ x: 0, y: 13 }, a, b), 3);
  assert.equal(distanceToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 }), 5);
});

test('the crowd murmurs during a game, swells near a goal and cheers a goal', () => {
  assert.equal(crowdTarget(null), 0);
  assert.equal(crowdTarget(game({ x: 0, y: 0 })), CROWD_IDLE);
  const near = crowdTarget(game({ x: 300, y: 0 }));
  const nearer = crowdTarget(game({ x: 360, y: 0 }));
  assert.ok(near > CROWD_IDLE && nearer > near && nearer <= CROWD_NEAR, `${near} ${nearer}`);
  assert.equal(crowdTarget(game({ x: -370, y: 0 })), CROWD_NEAR);
  assert.equal(crowdTarget(game({ x: 300, y: 0 }, { goalTickCounter: 120 })), CROWD_GOAL);
  assert.equal(crowdTarget(game({ x: 360, y: 0 }, { pauseGameTickCounter: 120 })), CROWD_IDLE);
  assert.equal(crowdTarget(game(null)), CROWD_IDLE, 'no ball');
  assert.equal(crowdTarget(game({ x: 360, y: 0 }, { stadium: { width: 420, goals: [] } })), CROWD_IDLE, 'no goals');
});

test('the crowd level moves smoothly to its target, rising faster than it calms down', () => {
  assert.equal(stepCrowd(0.5, 0.5, 1), 0.5);
  const up = stepCrowd(0, 1, 0.1);
  const down = 1 - stepCrowd(1, 0, 0.1);
  assert.ok(up > 0 && up < 1 && down > 0 && up > down, `${up} ${down}`);
  assert.ok(Math.abs(stepCrowd(0, 1, 60) - 1) < 1e-9);
  assert.equal(stepCrowd(0.3, 1, -5), 0.3, 'no time passed');
});
