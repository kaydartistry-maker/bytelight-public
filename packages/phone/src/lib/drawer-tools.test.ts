// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The drawer's toolbox: a page gets only what it uses, and the bridge answers only what it should.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAWER_TOOLS, REACT_FILES, fileRefsForBridge, filesFor, parseBridgeRequest, toolsWanted } from './drawer-tools.ts';

test('a plain page gets no tools; using one by name brings it', () => {
  assert.deepEqual(toolsWanted('function App() { return <div>hi</div>; }'), []);
  const names = (code: string) => toolsWanted(code).map((t) => t.name);
  assert.deepEqual(names('const { Heart } = LucideReact;'), ['icons']);
  assert.deepEqual(names('new Chart(ref.current, {})'), ['charts']);
  assert.deepEqual(names('const s = new THREE.Scene(); d3.select("x"); await Tone.start(); confetti({})'), ['3d', 'd3', 'sound', 'confetti']);
});

test('a tools: comment names what a page wants, in toolbox order', () => {
  assert.deepEqual(toolsWanted('// tools: confetti, tailwind\nfunction App(){}').map((t) => t.name), ['tailwind', 'confetti']);
  assert.deepEqual(toolsWanted('<!-- tools: charts --><html></html>').map((t) => t.name), ['charts']);
});

test('React pages get the runtime first; HTML pages get React only for icons', () => {
  assert.deepEqual(filesFor('function App(){}', false), REACT_FILES);
  assert.deepEqual(filesFor('new Chart(x)', false), [...REACT_FILES, 'chart.umd.js']);
  assert.deepEqual(filesFor('<html>new Chart(x)</html>', true), ['chart.umd.js']);
  assert.deepEqual(filesFor('<html>LucideReact</html>', true), ['react.production.min.js', 'react-dom.production.min.js', 'lucide-react.min.js']);
  assert.equal(new Set(DRAWER_TOOLS.map((t) => t.file)).size, DRAWER_TOOLS.length);
});

test('files a page hands to house.file stay refs', () => {
  const refs = fileRefsForBridge(`house.sound('/api/files/abc-1'); <img src="/api/files/pic-2">; house.file("/api/files/vid-3")`);
  assert.deepEqual([...refs].sort(), ['/api/files/abc-1', '/api/files/vid-3']);
});

test('the bridge answers its own calls and refuses the rest', () => {
  assert.equal(parseBridgeRequest({ hello: 1 }), null);
  assert.equal(parseBridgeRequest({ __house: 1, op: 'save' }), null, 'no id, not ours');
  assert.deepEqual(parseBridgeRequest({ __house: 1, id: 1, op: 'save', key: 'k', value: { a: 1 } }), { id: 1, req: { op: 'save', key: 'k', value: { a: 1 } } });
  assert.deepEqual(parseBridgeRequest({ __house: 1, id: 2, op: 'keys' }), { id: 2, req: { op: 'keys' } });
  assert.ok('error' in parseBridgeRequest({ __house: 1, id: 3, op: 'load' })!);
  assert.ok('error' in parseBridgeRequest({ __house: 1, id: 4, op: 'send', text: '   ' })!);
  assert.ok('error' in parseBridgeRequest({ __house: 1, id: 5, op: 'send', text: 'x'.repeat(4001) })!);
  assert.ok('error' in parseBridgeRequest({ __house: 1, id: 6, op: 'file', ref: '/api/secrets/x' })!, 'only house files');
  assert.ok('error' in parseBridgeRequest({ __house: 1, id: 7, op: 'file', ref: 'https://evil.example/a.mp3' })!);
  assert.deepEqual(parseBridgeRequest({ __house: 1, id: 8, op: 'file', ref: '/api/files/abc' }), { id: 8, req: { op: 'file', ref: '/api/files/abc' } });
  assert.ok('error' in parseBridgeRequest({ __house: 1, id: 9, op: 'secrets' })!);
});
