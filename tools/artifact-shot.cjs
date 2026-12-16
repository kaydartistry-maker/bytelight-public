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
  const vendor = ['react.production.min.js', 'react-dom.production.min.js', 'babel.min.js']
    .map((f) => `<script>${fs.readFileSync(path.join(V, f), 'utf8').replace(/<\/script/gi, '<\\/script')}<\/script>`).join('\n');
  const enc = Buffer.from(encodeURIComponent(code)).toString('base64');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box;margin:0;padding:0}body{margin:0;background:#0a0a0f;color:#fff}</style></head><body><div id="root"></div>${vendor}<script>
var code=decodeURIComponent(atob('${enc}'));
code=code.replace(/^\\s*import\\s+.*?['"].*?['"];?\\s*$/gm,'').replace(/export\\s+default\\s+/g,'');
var r=Babel.transform(code,{presets:['react'],filename:'a.jsx'}).code;
var fn=new Function('React','ReactDOM','useState','useEffect','useRef','useCallback',r+';\\nreturn typeof App==="function"?App:null;');
var C=fn(React,ReactDOM,React.useState,React.useEffect,React.useRef,React.useCallback);
if(!C) throw new Error('No component named App');
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(C));
<\/script></body></html>`;
  const tmp = path.join(require('os').tmpdir(), `artifact-shot-${process.pid}.html`);
  // A whole HTML page renders as itself, like the phone's frame does.
  fs.writeFileSync(tmp, /^\s*</.test(code) ? code : html);
  const { chromium } = require(PW);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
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
