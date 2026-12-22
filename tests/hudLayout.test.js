import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_ELEMENTS,
  MAX_OFFSET,
  MAX_SCALE,
  MIN_OPACITY,
  MIN_SCALE,
  anchorForBox,
  defaultHudLayout,
  hudAnchorPoint,
  hudBarPlacement,
  hudToggles,
  hudViewSize,
  normalizeHudElement,
  placeHudBox,
  resetHudLayout,
  resolveHudLayout,
  savedHudLayout,
  snapHudBox,
  updateSavedHudElement,
} from '../src/features/game/hudLayout.js';

// The renderer places its texts at stage-local (point - view/2): what it did before the HUD layout.
const stagePosition = (item, width, height) => {
  const point = hudAnchorPoint(item, width, height);
  return { x: point.x - width / 2, y: point.y - height / 2 };
};

test('the default layout puts the HUD texts where the renderer always had them', () => {
  const layout = defaultHudLayout();
  for (const [width, height] of [[1920, 1080], [1280, 720], [800, 600]]) {
    assert.deepEqual(stagePosition(layout.fps, width, height), { x: -width / 2 + 20, y: -height / 2 + 20 });
    assert.deepEqual(stagePosition(layout.inputLag, width, height), { x: -width / 2 + 20, y: -height / 2 + 40 });
    assert.deepEqual(stagePosition(layout.netGraph, width, height), { x: -width / 2 + 20, y: -height / 2 + 60 });
    assert.deepEqual(stagePosition(layout.packetLoss, width, height), { x: -width / 2 + 20, y: -height / 2 + 124 });
  }
  for (const id of ['fps', 'inputLag', 'netGraph', 'packetLoss']) {
    assert.equal(layout[id].scale, 1);
    assert.equal(layout[id].opacity, 1);
    assert.equal(layout[id].anchor, 'top-left');
  }
  assert.equal(layout.fps.color, '#00ff00');
  assert.equal(layout.inputLag.color, '#ffff00');
  assert.equal(layout.netGraph.color, null); // colored by ping, as before
  assert.equal(layout.packetLoss.visible, false); // the renderer never showed it
});

test('the default scoreboard and timer stay in the classic bar without any style', () => {
  const layout = defaultHudLayout();
  assert.equal(layout.scoreboard.inBar, true);
  assert.equal(layout.timer.inBar, true);
  const placement = hudBarPlacement(layout);
  assert.equal(placement.free, false);
  assert.equal(placement.empty, false);
  assert.equal(placement.tall, false);
  assert.deepEqual(placement.scoreboard, { free: false, style: {} });
  assert.deepEqual(placement.timer, { free: false, style: {} });
});

test('players from before the HUD layout keep their toggles (migration)', () => {
  const layout = resolveHudLayout(undefined, { showFPS: false, showInputLag: true, showNetGraph: false });
  assert.equal(layout.fps.visible, false);
  assert.equal(layout.inputLag.visible, true);
  assert.equal(layout.netGraph.visible, false);
  assert.equal(layout.scoreboard.visible, true);
  // The toggles win over a visibility saved in the layout itself.
  const saved = { elements: { fps: { visible: true, x: 50 } } };
  assert.equal(resolveHudLayout(saved, { showFPS: false }).fps.visible, false);
  assert.equal(resolveHudLayout(saved, { showFPS: false }).fps.x, 50);
  // Without toggles the defaults apply.
  assert.deepEqual(resolveHudLayout(null, null), defaultHudLayout());
  assert.deepEqual(resolveHudLayout({}, {}), defaultHudLayout());
});

test('saved data is normalized: bad values fall back to defaults, numbers are clamped', () => {
  const defaults = defaultHudLayout();
  const fps = normalizeHudElement('fps', { anchor: 'middle', x: 'a', y: 1e9, scale: 99, opacity: -1, color: 'green', visible: 1 });
  assert.deepEqual(fps, { ...defaults.fps, y: MAX_OFFSET, scale: MAX_SCALE, opacity: MIN_OPACITY });
  assert.equal(normalizeHudElement('fps', { scale: 0.01 }).scale, MIN_SCALE);
  assert.equal(normalizeHudElement('fps', { x: NaN }).x, defaults.fps.x);
  assert.equal(normalizeHudElement('fps', { color: '#ABC' }).color, '#aabbcc');
  assert.equal(normalizeHudElement('fps', { color: null }).color, '#00ff00'); // only quality texts can be automatic
  assert.equal(normalizeHudElement('netGraph', { color: null }).color, null);
  assert.equal(normalizeHudElement('netGraph', { color: '#123456' }).color, '#123456');
  assert.equal(normalizeHudElement('scoreboard', { inBar: 'yes' }).inBar, true);
  assert.equal('color' in normalizeHudElement('scoreboard', { color: '#fff' }), false);
  assert.equal('inBar' in normalizeHudElement('fps', { inBar: true }), false);
  assert.deepEqual(normalizeHudElement('timer', 'nonsense'), defaults.timer);
  const layout = resolveHudLayout({ elements: [1, 2] }, {});
  assert.deepEqual(layout, defaults);
  assert.deepEqual(Object.keys(resolveHudLayout({ elements: { foo: {} } }, {})), HUD_ELEMENTS);
});

test('anchors place elements from their corner, side or center on any canvas size', () => {
  const item = (anchor, x = 0, y = 0) => ({ anchor, x, y });
  for (const [width, height] of [[1920, 1080], [1280, 720], [360, 640]]) {
    assert.deepEqual(hudAnchorPoint(item('top-left', 20, 20), width, height), { x: 20, y: 20, ax: 0, ay: 0 });
    assert.deepEqual(hudAnchorPoint(item('top-right', -20, 20), width, height), { x: width - 20, y: 20, ax: 1, ay: 0 });
    assert.deepEqual(hudAnchorPoint(item('bottom', 0, -10), width, height), { x: width / 2, y: height - 10, ax: 0.5, ay: 1 });
    assert.deepEqual(hudAnchorPoint(item('center', 5, -5), width, height), { x: width / 2 + 5, y: height / 2 - 5, ax: 0.5, ay: 0.5 });
    assert.deepEqual(hudAnchorPoint(item('right'), width, height), { x: width, y: height / 2, ax: 1, ay: 0.5 });
  }
  // A layout made on a bigger screen stays on a smaller one.
  assert.deepEqual(hudAnchorPoint(item('top-left', 1500, -30), 1280, 720), { x: 1280, y: 0, ax: 0, ay: 0 });
});

test('placing a dragged box picks the anchor of its third of the view and keeps it in place', () => {
  const box = { left: 1800, top: 1000, width: 100, height: 40 };
  assert.equal(anchorForBox(box, 1920, 1080), 'bottom-right');
  assert.equal(anchorForBox({ left: 900, top: 10, width: 120, height: 30 }, 1920, 1080), 'top');
  const placed = placeHudBox(defaultHudLayout().fps, box, 1920, 1080);
  assert.equal(placed.anchor, 'bottom-right');
  assert.deepEqual([placed.x, placed.y], [-20, -40]);
  // Its anchor point is the box's bottom-right corner.
  const point = hudAnchorPoint(placed, 1920, 1080);
  assert.deepEqual([point.x, point.y], [box.left + box.width, box.top + box.height]);
  // On another screen size it keeps the same distance to that corner.
  assert.deepEqual([hudAnchorPoint(placed, 1280, 720).x, hudAnchorPoint(placed, 1280, 720).y], [1260, 680]);
  // A forced anchor still keeps the box where it is; a bar element leaves the bar.
  const centered = placeHudBox(defaultHudLayout().scoreboard, { left: 100, top: 50, width: 200, height: 35 }, 1000, 600, 'center');
  assert.deepEqual([centered.anchor, centered.x, centered.y, centered.inBar], ['center', -300, -232.5, false]);
});

test('snapping lines a box up with the view and the other boxes', () => {
  const box = { left: 4, top: 293, width: 100, height: 20 };
  assert.deepEqual(snapHudBox(box, 1000, 600), { left: 0, top: 290, guideX: 0, guideY: 300 });
  const centered = snapHudBox({ left: 447, top: 100, width: 100, height: 20 }, 1000, 600);
  assert.deepEqual([centered.left, centered.guideX], [450, 500]);
  const other = { left: 200, top: 50, width: 80, height: 20 };
  const aligned = snapHudBox({ left: 203, top: 180, width: 60, height: 20 }, 1000, 600, [other]);
  assert.deepEqual([aligned.left, aligned.guideX, aligned.guideY], [200, 200, null]);
  assert.deepEqual(snapHudBox({ left: 120, top: 120, width: 10, height: 10 }, 1000, 600), { left: 120, top: 120, guideX: null, guideY: null });
});

test('moved scoreboard and timer get anchored styles over the game area', () => {
  const layout = defaultHudLayout();
  layout.timer = { ...layout.timer, inBar: false, anchor: 'bottom-right', x: -10, y: -20, scale: 1.5, opacity: 0.5 };
  const placement = hudBarPlacement(layout);
  assert.equal(placement.free, true);
  assert.equal(placement.empty, false);
  assert.deepEqual(placement.timer, {
    free: true,
    style: {
      left: 'clamp(0px, calc(100% + -10px), 100%)',
      top: 'clamp(0px, calc(100% + -20px), 100%)',
      transform: 'translate(-100%, -100%) scale(1.5)',
      transformOrigin: '100% 100%',
      opacity: 0.5,
    },
  });
  // Alone in the bar, the scoreboard drops its gap to the timer.
  assert.deepEqual(placement.scoreboard.style, { marginRight: 0 });

  layout.scoreboard = { ...layout.scoreboard, visible: false };
  const empty = hudBarPlacement(layout);
  assert.equal(empty.empty, true);
  assert.deepEqual(empty.scoreboard.style, { display: 'none' });

  const zoomed = hudBarPlacement({ ...defaultHudLayout(), scoreboard: { ...defaultHudLayout().scoreboard, scale: 2 } });
  assert.equal(zoomed.tall, true);
  assert.deepEqual(zoomed.scoreboard.style, { zoom: 2 });
});

test('the saved HUD leaves the visibility of the toggled texts to the renderer settings', () => {
  const layout = resolveHudLayout(undefined, { showFPS: true, showInputLag: false, showNetGraph: true });
  layout.packetLoss = { ...layout.packetLoss, visible: true };
  const saved = savedHudLayout(layout);
  assert.equal('visible' in saved.elements.fps, false);
  assert.equal('visible' in saved.elements.netGraph, false);
  assert.equal(saved.elements.packetLoss.visible, true);
  assert.deepEqual(hudToggles(layout), { showFPS: true, showInputLag: false, showNetGraph: true });
  assert.deepEqual(resolveHudLayout(saved, hudToggles(layout)), layout);

  const updated = updateSavedHudElement(saved, 'timer', { visible: false });
  assert.equal(updated.elements.timer.visible, false);
  assert.equal(updated.elements.timer.anchor, saved.elements.timer.anchor);
  assert.deepEqual(updateSavedHudElement(undefined, 'scoreboard', { visible: false }), { elements: { scoreboard: { visible: false } } });
});

test('reset all restores the classic layout but keeps what is shown', () => {
  const layout = defaultHudLayout();
  layout.fps = { ...layout.fps, visible: false, anchor: 'center', scale: 2 };
  layout.timer = { ...layout.timer, inBar: false };
  const reset = resetHudLayout(layout);
  assert.deepEqual(reset, { ...defaultHudLayout(), fps: { ...defaultHudLayout().fps, visible: false } });
});

test('the renderer view is the stretched resolution, or the game area', () => {
  assert.deepEqual(hudViewSize({ resolution: 'native' }, 1920, 1080), { width: 1920, height: 1080 });
  // The renderer resolution is stretched in a window and in fullscreen alike.
  assert.deepEqual(hudViewSize({ resolution: '1280x720', displayMode: 'windowed' }, 1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(hudViewSize({ resolution: '1280x720', displayMode: 'fullscreen' }, 1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(hudViewSize({ resolution: '800x600' }, 1000, 500), { width: 800, height: 600 });
  assert.deepEqual(hudViewSize({ resolution: 'bad' }, 1000, 500), { width: 1000, height: 500 });
});
