// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The artifacts drawer's toolbox and its bridge.
 *
 * A page runs in a sealed frame: it can't load anything from outside, keep
 * anything, or reach the house. So the house keeps its own copies of a few
 * libraries (tools/drawer-tools.mjs stocks data/vendor/) and hands in only the
 * ones a page uses, and the page talks to the phone through `window.house`,
 * which the phone answers for that one artifact only.
 */

export interface DrawerTool {
  name: string;
  /** The file under /vendor/. */
  file: string;
  /** What the page gets. */
  global: string;
  /** A page that does this wants the tool, even without naming it. */
  detect: RegExp;
  /** Libraries this one needs loaded first. */
  needs?: string[];
  /** A line run just before it loads (its build looks for a global by another name). */
  prelude?: string;
}

export const DRAWER_TOOLS: DrawerTool[] = [
  // Its browser build looks for React as globalThis.react.
  { name: 'icons', file: 'lucide-react.min.js', global: 'LucideReact', detect: /\bLucideReact\b/, needs: ['react'], prelude: 'window.react = window.React;' },
  { name: 'charts', file: 'chart.umd.js', global: 'Chart', detect: /\bnew\s+Chart\s*\(|\bChart\.(?:register|defaults)\b/ },
  { name: 'tailwind', file: 'tailwind.browser.js', global: '(Tailwind classes)', detect: /\btailwind\b/i },
  { name: '3d', file: 'three.min.js', global: 'THREE', detect: /\bTHREE\./ },
  { name: 'd3', file: 'd3.min.js', global: 'd3', detect: /\bd3\.[a-z]/ },
  { name: 'sound', file: 'tone.js', global: 'Tone', detect: /\bTone\./ },
  { name: 'confetti', file: 'confetti.browser.js', global: 'confetti', detect: /\bconfetti\s*\(/ },
];

/** The base runtime every React artifact gets. */
export const REACT_FILES = ['react.production.min.js', 'react-dom.production.min.js', 'babel.min.js'];

const TAG = /(?:\/\/|<!--|\/\*)\s*tools\s*:\s*([^\n>*]+)/i;

/** The tools a page asks for: named in a `tools:` comment, or used by name. In toolbox order. */
export function toolsWanted(code: string): DrawerTool[] {
  const named = new Set<string>();
  const tag = code.match(TAG);
  if (tag) for (const n of tag[1].split(/[,\s]+/)) if (n.trim()) named.add(n.trim().toLowerCase());
  return DRAWER_TOOLS.filter((t) => named.has(t.name) || t.detect.test(code));
}

/** Every /vendor/ file a page needs, in load order. */
export function filesFor(code: string, isHtml: boolean): string[] {
  const tools = toolsWanted(code);
  const files: string[] = [];
  const needsReact = !isHtml || tools.some((t) => t.needs?.includes('react'));
  if (needsReact) files.push(...(isHtml ? REACT_FILES.slice(0, 2) : REACT_FILES));
  for (const t of tools) files.push(t.file);
  return files;
}

/** The line to run just before a /vendor/ file loads, or ''. */
export function preludeFor(file: string): string {
  return DRAWER_TOOLS.find((t) => t.file === file)?.prelude ?? '';
}

/** House file refs a page hands to house.file(): these stay refs, never inlined as pictures. */
export function fileRefsForBridge(code: string): Set<string> {
  const out = new Set<string>();
  const re = /house\.(?:file|sound)\(\s*['"`](\/api\/files\/[A-Za-z0-9-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) out.add(m[1]);
  return out;
}

/**
 * The page side of the bridge, inlined into every artifact before its own
 * code. Promises out, one message per call, answered by the phone.
 */
export const HOUSE_BRIDGE = `<script>
(function () {
  var waiting = {}, n = 0;
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.__houseReply !== 1 || !waiting[d.id]) return;
    var w = waiting[d.id]; delete waiting[d.id];
    if (d.ok) w.resolve(d.value); else w.reject(new Error(d.error || 'The house said no.'));
  });
  function ask(op, args) {
    return new Promise(function (resolve, reject) {
      var id = ++n;
      waiting[id] = { resolve: resolve, reject: reject };
      var msg = { __house: 1, id: id, op: op };
      for (var k in (args || {})) msg[k] = args[k];
      parent.postMessage(msg, '*');
    });
  }
  function fileUrl(ref) {
    return ask('file', { ref: ref }).then(function (r) {
      return URL.createObjectURL(new Blob([r.bytes], { type: r.type || 'application/octet-stream' }));
    });
  }
  window.house = {
    save: function (key, value) { return ask('save', { key: key, value: value }); },
    load: function (key) { return ask('load', { key: key }); },
    keys: function () { return ask('keys'); },
    remove: function (key) { return ask('remove', { key: key }); },
    send: function (text) { return ask('send', { text: String(text) }); },
    file: fileUrl,
    sound: fileUrl
  };
})();
</script>`;

export type BridgeRequest =
  | { op: 'save'; key: string; value: unknown }
  | { op: 'load'; key: string }
  | { op: 'keys' }
  | { op: 'remove'; key: string }
  | { op: 'send'; text: string }
  | { op: 'file'; ref: string };

const FILE_REF = /^\/api\/files\/[A-Za-z0-9-]+$/;
export const SEND_MAX = 4000;

/** Read a message from the frame into a request the phone will answer, or null to ignore it. */
export function parseBridgeRequest(data: unknown): { id: number; req: BridgeRequest } | { id: number; error: string } | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.__house !== 1 || typeof d.id !== 'number') return null;
  const id = d.id;
  const key = typeof d.key === 'string' ? d.key : '';
  switch (d.op) {
    case 'save': return key ? { id, req: { op: 'save', key, value: d.value } } : { id, error: 'save needs a key.' };
    case 'load': return key ? { id, req: { op: 'load', key } } : { id, error: 'load needs a key.' };
    case 'remove': return key ? { id, req: { op: 'remove', key } } : { id, error: 'remove needs a key.' };
    case 'keys': return { id, req: { op: 'keys' } };
    case 'send': {
      const text = typeof d.text === 'string' ? d.text.trim() : '';
      if (!text) return { id, error: 'send needs some text.' };
      if (text.length > SEND_MAX) return { id, error: `send can carry at most ${SEND_MAX} characters.` };
      return { id, req: { op: 'send', text } };
    }
    case 'file': {
      const ref = typeof d.ref === 'string' ? d.ref.trim() : '';
      return FILE_REF.test(ref) ? { id, req: { op: 'file', ref } } : { id, error: 'file takes a house file like /api/files/<id>.' };
    }
    default: return { id, error: `The house doesn't know "${String(d.op)}".` };
  }
}
