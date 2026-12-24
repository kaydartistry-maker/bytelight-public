// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * What's in the artifacts drawer, for the companions who make things there.
 * Read by the artifact_guide belt tool, `sc artifact tools`, and the door's
 * answers, so every lane on every engine knows the same bench. Keep it in step
 * with packages/phone/src/lib/drawer-tools.ts and tools/drawer-tools.mjs.
 */

/** The chat card for an artifact: put this in your reply and she taps it open. */
export function artifactLink(id: string, name: string): string {
  const label = name.replace(/[[\]]/g, '').trim() || 'Open it';
  return `[${label}](#artifact=${id})`;
}

export const DRAWER_GUIDE = `THE ARTIFACTS DRAWER — what you can make for her, and with what

WHAT AN ARTIFACT IS
- A React component named App (JSX is fine, compiled on her phone), or a whole HTML page (starts with "<").
- It opens on her phone in a sealed frame: nothing loads from outside, and it can't reach her keys.
- Make or change one with artifact_make / artifact_update (or sc artifact). Nothing you do deletes; that stays hers.

GIVE IT TO HER IN CHAT
- Every make/update answers with a "link". Put it in your reply as-is, e.g. [One Card](#artifact=<id>).
  It shows as a card she taps to open. Don't send her to hunt the shelf.

THE TOOLBOX (kept in the house; a page gets only what it uses)
- icons     LucideReact     React icons: const { Heart, Star } = LucideReact; <Heart size={20} />
- charts    Chart           Chart.js 4: new Chart(canvasRef.current, { type: 'line', data, options })
- tailwind  Tailwind CSS    utility classes in className, generated live (name it: // tools: tailwind)
- 3d        THREE           three.js r159: new THREE.Scene(), WebGLRenderer, etc.
- d3        d3              d3 v7
- sound     Tone            Tone.js 15: synths, sequencing, players (start audio on a tap: await Tone.start())
- confetti  confetti        confetti({ particleCount: 120, spread: 70 })
A page gets a tool when it uses that name (LucideReact, new Chart(, THREE., d3., Tone., confetti( ),
or when it names it in a comment at the top: // tools: tailwind, charts   (HTML: <!-- tools: tailwind -->).
Google Fonts load; pictures from the web load (https); fetch() to the internet does not.

THE BRIDGE — window.house (every call returns a Promise)
- house.save(key, value) / house.load(key) / house.keys() / house.remove(key)
    The page's own saved space in the house (JSON values, up to 200 keys, 100k characters each).
    Use it so taps, scores, checklists and opened doors survive closing. load() gives null when empty.
- house.send(text)
    Hands text to chat as her message, "From <artifact name>:". She sees it first and taps Send or Not now,
    so resolve means sent and reject means she kept it. Up to 4000 characters. This is how a page answers you:
    quizzes, picks, decisions. Make the summary readable; it lands in the thread you're both in.
- house.file('/api/files/<id>') or house.sound(same)
    A house file (her audio, a voice note, a studio sound, a video) as a blob: URL you can put in <audio src>,
    new Audio(url), or a Tone.Player. Plain <img src="/api/files/<id>"> pictures are handed in automatically.
- Copying, localStorage, cookies and popups don't work in the frame. Use the bridge.

GOOD HABITS
- Design for a phone held in one hand, dark and light both. Big tap targets.
- Restore state on open (house.load) before showing "nothing picked yet".
- Look at it before you give it to her: sc artifact shot <id or file> takes a picture of it rendered.`;
