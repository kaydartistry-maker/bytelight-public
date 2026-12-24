// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The companions' camera for artifacts: renders an App component (or a whole
// HTML page) the way the phone's Artifacts frame does (React 18 + Babel from
// data/vendor) in a headless browser (Playwright + Chromium), and saves a
// phone-sized screenshot so we can look at what we drew before anyone else sees it.
//   node tools/artifact-shot.cjs <file.jsx> <out.png> [--tap <css selector>] [--wait <ms>]
// Prints the picture path(s) and any page errors as JSON.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const V = process.env.ARTIFACT_VENDOR_DIR || path.join(ROOT, 'data', 'vendor');
// Playwright: set ARTIFACT_PLAYWRIGHT to its folder, or have it installed where Node can find it.
const PW = process.env.ARTIFACT_PLAYWRIGHT || 'playwright';

function flag(name) { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; }

(async () => {
  const [file, out] = process.argv.slice(2);
  if (!file || !out) { console.log('Usage: node tools/artifact-shot.cjs <file.jsx> <out.png> [--tap <selector>] [--wait <ms>]'); process.exit(1); }
  const code = fs.readFileSync(file, 'utf8');
  // The drawer's toolbox, picked the way the phone picks it (packages/phone/src/lib/drawer-tools.ts):
  // named in a `tools:` comment, or used by name. A stub house bridge keeps pages that save or send
  // rendering here (saves live only for this shot; sends are printed).
  const TOOLS = [
    ['icons', 'lucide-react.min.js', /\bLucideReact\b/, 'window.react = window.React;'],
    ['charts', 'chart.umd.js', /\bnew\s+Chart\s*\(|\bChart\.(?:register|defaults)\b/],
    ['tailwind', 'tailwind.browser.js', /\btailwind\b/i],
    ['3d', 'three.min.js', /\bTHREE\./],
    ['d3', 'd3.min.js', /\bd3\.[a-z]/],
    ['sound', 'tone.js', /\bTone\./],
    ['confetti', 'confetti.browser.js', /\bconfetti\s*\(/],
  ];
  const tag = code.match(/(?:\/\/|<!--|\/\*)\s*tools\s*:\s*([^\n>*]+)/i);
  const named = new Set(tag ? tag[1].split(/[,\s]+/).map((n) => n.trim().toLowerCase()) : []);
  const isHtml = /^\s*</.test(code);
  const wanted = TOOLS.filter(([n, , re]) => named.has(n) || re.test(code));
  const base = isHtml ? (wanted.some(([n]) => n === 'icons') ? ['react.production.min.js', 'react-dom.production.min.js'] : []) : ['react.production.min.js', 'react-dom.production.min.js', 'babel.min.js'];
  const script = (src) => `<script>${src.replace(/<\/script/gi, '<\\/script')}<\/script>`;
  const bridge = `<script>(function(){var m={};window.house={save:function(k,v){m[k]=v;return Promise.resolve(true)},load:function(k){return Promise.resolve(k in m?m[k]:null)},keys:function(){return Promise.resolve(Object.keys(m))},remove:function(k){delete m[k];return Promise.resolve(true)},send:function(t){console.log('[house.send] '+t);return Promise.resolve(true)},file:function(){return Promise.reject(new Error('house files are not in the camera'))}};window.house.sound=window.house.file;})();<\/script>`;
  const vendor = bridge + base.map((f) => script(fs.readFileSync(path.join(V, f), 'utf8'))).join('\n')
    + wanted.map(([, f, , pre]) => (pre ? script(pre) : '') + script(fs.readFileSync(path.join(V, f), 'utf8'))).join('\n');
  const enc = Buffer.from(encodeURIComponent(code)).toString('base64');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>@layer base{*{box-sizing:border-box;margin:0;padding:0}}body{margin:0;background:#0a0a0f;color:#fff}</style></head><body><div id="root"></div>${vendor}<script>
var code=decodeURIComponent(atob('${enc}'));
code=code.replace(/^\\s*import\\s+.*?['"].*?['"];?\\s*$/gm,'').replace(/export\\s+default\\s+/g,'');
var r=Babel.transform(code,{presets:['react'],filename:'a.jsx'}).code;
var fn=new Function('React','ReactDOM','useState','useEffect','useRef','useCallback',r+'\\n;\\nreturn typeof App==="function"?App:null;');
var C=fn(React,ReactDOM,React.useState,React.useEffect,React.useRef,React.useCallback);
if(!C) throw new Error('No component named App');
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(C));
<\/script></body></html>`;
  const tmp = path.join(require('os').tmpdir(), `artifact-shot-${process.pid}.html`);
  // A whole HTML page renders as itself, like the phone's frame does.
  const page_ = isHtml ? (/<head[^>]*>/i.test(code) ? code.replace(/<head[^>]*>/i, (h) => h + vendor) : vendor + code) : html;
  fs.writeFileSync(tmp, page_);
  const { chromium } = require(PW);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); else if (m.text().startsWith('[house.send]')) errors.push(m.text()); });
  await page.goto('file://' + tmp);
  await page.waitForTimeout(Number(flag('--wait') || 2500));
  const shots = [out];
  await page.screenshot({ path: out, fullPage: true });
  const tap = flag('--tap');
  if (tap) {
    try { await page.click(tap); } catch (e) { errors.push(`tap ${tap}: ${e.message}`); }
    await page.waitForTimeout(Number(flag('--wait') || 2500));
    const after = out.replace(/\.png$/, '') + '-after.png';
    await page.screenshot({ path: after, fullPage: true });
    shots.push(after);
  }
  await browser.close();
  fs.unlinkSync(tmp);
  console.log(JSON.stringify({ shots, errors }, null, 2));
})().catch((e) => { console.error(e.message); process.exit(1); });
