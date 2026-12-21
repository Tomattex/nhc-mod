import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_CSS_STYLE_ID,
  MAX_CUSTOM_CSS_BYTES,
  activeCustomCss,
  countLines,
  customCssSize,
  indentSelection,
  lineAndColumn,
  normalizeCustomCss,
  previewCustomCss,
  setSavedCustomCss,
  unindentSelection,
} from '../src/themes/customCss.js';

test('saved custom CSS is normalized and only applies while enabled', () => {
  assert.deepEqual(normalizeCustomCss(undefined), { enabled: true, code: '', lineNumbers: true });
  assert.deepEqual(normalizeCustomCss({ enabled: 'no', code: 5, lineNumbers: false }), { enabled: true, code: '', lineNumbers: false });
  assert.equal(activeCustomCss({ enabled: true, code: 'body{}' }), 'body{}');
  assert.equal(activeCustomCss({ enabled: false, code: 'body{}' }), '');
  assert.equal(activeCustomCss(null), '');
});

test('size is counted in UTF-8 bytes against the limit', () => {
  assert.equal(customCssSize('abc'), 3);
  assert.equal(customCssSize('ñ'), 2);
  assert.equal(MAX_CUSTOM_CSS_BYTES, 200 * 1024);
  assert.ok(customCssSize('a'.repeat(MAX_CUSTOM_CSS_BYTES + 1)) > MAX_CUSTOM_CSS_BYTES);
});

test('lines and cursor position', () => {
  assert.equal(countLines(''), 1);
  assert.equal(countLines('a\nb\n'), 3);
  assert.deepEqual(lineAndColumn('ab\ncd', 0), { line: 1, column: 1 });
  assert.deepEqual(lineAndColumn('ab\ncd', 4), { line: 2, column: 2 });
});

test('Tab inserts two spaces, or indents every line of a selection of whole lines', () => {
  assert.deepEqual(indentSelection('a{}', 2, 2), { value: 'a{  }', start: 4, end: 4 });
  assert.deepEqual(indentSelection('abc', 1, 2), { value: 'a  c', start: 3, end: 3 });
  const text = 'a {\ncolor: red;\n}';
  assert.deepEqual(indentSelection(text, 5, 14), { value: 'a {\nc  ;\n}', start: 7, end: 7 });
  assert.deepEqual(indentSelection(text, 4, 15), { value: 'a {\n  color: red;\n}', start: 6, end: 17 });
  assert.deepEqual(indentSelection(text, 1, 6), { value: '  a {\n  color: red;\n}', start: 3, end: 10 });
});

test('Shift+Tab removes up to two leading spaces from every selected line', () => {
  assert.deepEqual(unindentSelection('    a', 4, 4), { value: '  a', start: 2, end: 2 });
  assert.deepEqual(unindentSelection(' a', 0, 0), { value: 'a', start: 0, end: 0 });
  assert.deepEqual(unindentSelection('\tb', 1, 1), { value: 'b', start: 0, end: 0 });
  assert.deepEqual(unindentSelection('  a\n  b\nc', 2, 7), { value: 'a\nb\nc', start: 0, end: 3 });
  assert.deepEqual(unindentSelection('x', 1, 1), { value: 'x', start: 1, end: 1 });
});

// Just enough of <head> for the custom style: children in order, and MutationObservers told
// about every appendChild (as childList records would).
function fakeDocument() {
  const observers = [];
  const head = {
    children: [],
    get lastElementChild() {
      return this.children[this.children.length - 1] ?? null;
    },
    appendChild(el) {
      const i = this.children.indexOf(el);
      if (i >= 0) this.children.splice(i, 1);
      this.children.push(el);
      observers.forEach((observer) => observer.active && observer.callback([]));
      return el;
    },
  };
  const document = {
    head,
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      id: '',
      textContent: '',
      remove() {
        const i = head.children.indexOf(this);
        if (i >= 0) head.children.splice(i, 1);
      },
    }),
    getElementById: (id) => head.children.find((el) => el.id === id) ?? null,
  };
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.active = false;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
  }
  return { document, MutationObserver };
}

test('the custom style stays last in <head>, shows the preview while set, and goes away when empty', () => {
  const fake = fakeDocument();
  globalThis.document = fake.document;
  globalThis.MutationObserver = fake.MutationObserver;
  try {
    const { head } = fake.document;
    head.appendChild({ id: 'app-css' });
    setSavedCustomCss('body { color: red; }');
    const style = fake.document.getElementById(CUSTOM_CSS_STYLE_ID);
    assert.equal(head.lastElementChild, style);
    assert.equal(style.textContent, 'body { color: red; }');

    // A stylesheet loaded later (e.g. a screen's CSS chunk) does not get to override it.
    head.appendChild({ id: 'later-css' });
    assert.equal(head.lastElementChild, style);
    assert.deepEqual(head.children.map((el) => el.id), ['app-css', 'later-css', CUSTOM_CSS_STYLE_ID]);

    previewCustomCss('a { color: blue; }');
    assert.equal(style.textContent, 'a { color: blue; }');
    previewCustomCss('');
    assert.equal(fake.document.getElementById(CUSTOM_CSS_STYLE_ID), null);
    previewCustomCss(null);
    assert.equal(fake.document.getElementById(CUSTOM_CSS_STYLE_ID).textContent, 'body { color: red; }');

    setSavedCustomCss('');
    assert.equal(fake.document.getElementById(CUSTOM_CSS_STYLE_ID), null);
    head.appendChild({ id: 'even-later-css' });
    assert.equal(fake.document.getElementById(CUSTOM_CSS_STYLE_ID), null);
  } finally {
    delete globalThis.document;
    delete globalThis.MutationObserver;
  }
});
