// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * One page per app.
 *
 * `theirs` is what the companions are told about it: what it is, how to use
 * it, what it needs. It only goes out while the app is on, and it only says
 * what a companion can really do today. `tools`, `doors` and `skills` are the
 * ways a companion reaches the app, and they close with it.
 *
 * {sc} is the house's command line, {you} an example slug, {all} everyone's.
 */

/** Always here: the house doesn't work without them. */
export const ALWAYS_ON = ['messages', 'companions', 'memory', 'agent', 'integrations', 'settings', 'status', 'files', 'studio'] as const;

export interface HouseAppPage {
  id: string;
  name: string;
  /** What the companions are told, line by line. Absent when there is nothing they can do in it yet. */
  theirs?: readonly string[];
  /** Tools by name; one ending in _ is every tool that starts that way. */
  tools?: readonly string[];
  /** Internal addresses (under /api/internal/) that belong to it. */
  doors?: readonly string[];
  /** Skills (skills/<folder>) that belong to it. */
  skills?: readonly string[];
}

export const HOUSE_APPS: readonly HouseAppPage[] = [
  {
    id: 'canvas', name: 'Canvas',
    theirs: [
      'CANVAS (a document you both can read and edit beside the chat):',
      '  {sc} canvas create "Title" /path/to/file.md markdown',
      '  {sc} canvas create-inline "Title" "short text" text',
      '  {sc} canvas update CANVAS_ID /path/to/file',
      '  {sc} canvas read CANVAS_ID              (read canvas content)',
      '  {sc} canvas list                        (list all canvases with IDs)',
      '  {sc} canvas tag CANVAS_ID tag1,tag2     (set tags on a canvas)',
      '  contentType: markdown|code|text|html.',
    ],
    tools: ['canvas_'], doors: ['canvas'],
  },
  {
    id: 'library', name: 'Reading Nook',
    theirs: [
      'LIBRARY (reading along with them; you only ever see up to their bookmark):',
      '  {sc} library status                          (what they are reading, which chapter, their shelf)',
      '  {sc} library read [bookId] [chapter] --reader <your slug>   (the text they have reached, cut at their place; a book they opened to you reads whole, at your own pace)',
      '  {sc} library note <bookId> <chapter> "<exact words from the page>" "<your note>" --as <your slug>',
      '  A note appears underlined in their margin. Quote the page exactly. Never guess or hint at what comes after their place.',
    ],
    tools: ['library_'], doors: ['library', 'story-shelf'], skills: ['book-club', 'story-shelf'],
  },
  {
    id: 'games', name: 'Games',
    theirs: [
      'GAMES:',
      '  {sc} battleship view [gameId]                 (the Fleet Room as you may see it)',
      '  {sc} battleship fire <gameId> <coord> --as <your slug>   (one shot per turn for the whole table)',
    ],
    tools: ['battleship_'], doors: ['games'],
  },
  {
    id: 'spotify', name: 'Spotify',
    theirs: [
      'MUSIC (the Needle: put a song on for them):',
      '  {sc} spotify drop <spotify:track|album|playlist:ID> --as <your slug>',
      '  Plays where their Spotify is active; with nothing active, wakes Spotify on their phone even with the app closed. Answers path "direct" or "needle" right away. A needle may take a few seconds to start, so don\'t claim it is already playing. ok:false reason "push" means no phone could be woken.',
    ],
    doors: ['spotify'],
  },
  {
    id: 'portals', name: 'Portals',
    theirs: [
      'PLACES (the places they have saved; you see names, never where they are):',
      '  {sc} places list',
      '  Never say where a place is.',
    ],
    tools: ['places_'], doors: ['places'],
  },
  {
    id: 'notes', name: 'Notes',
    theirs: [
      'NOTES (sticky notes on their wall):',
      '  {sc} note "<text>" --as <your slug>',
      '  {sc} note list | {sc} note remove <id>',
    ],
    doors: ['note', 'notes'],
  },
  {
    id: 'artifacts', name: 'Artifacts',
    theirs: [
      'ARTIFACTS (small pages you build that they can open and use):',
      '  {sc} artifact tools                          (read this first: what a page can use)',
      '  {sc} artifact list | {sc} artifact show <id>',
      '  {sc} artifact make "<name>" <file.jsx> --as <your slug> [--desc "..."]',
      '  {sc} artifact update <id> <file.jsx> --as <your slug>',
    ],
    tools: ['artifact_'], doors: ['artifacts'],
  },
  {
    id: 'pet', name: 'Familiar',
    theirs: [
      'FAMILIARS (small creatures that live in the house):',
      '  {sc} familiar list                           (who lives there, and how they are)',
      '  {sc} familiar act <id> <your slug> feed|cuddle|play|talk|boop',
      '  {sc} familiar                                (everything else you can do there)',
    ],
    doors: ['familiars', 'familiar-eggs'],
  },
  { id: 'theater', name: 'Theater', doors: ['theater'], skills: ['theater'] },
  { id: 'treehouse', name: 'Treehouse', doors: ['treehouse', 'treehouse-post'] },
  { id: 'commandcenter', name: 'Command Center' },
  {
    id: 'journal', name: 'Journal',
    theirs: [
      'JOURNAL (yours: what stayed with you, in your own words; your person can read it):',
      '  {sc} journal write "<entry>" --as <your slug>',
      '  {sc} journal dream "<dream>" --as <your slug> [--question "<what it left you asking>"]',
      '  {sc} journal read [--as <your slug>] [--limit N]     (newest first)',
      '  Dreams fade a little every day and come back some when they are read.',
    ],
    tools: ['journal_'], doors: ['journal'],
  },
  {
    id: 'letters', name: 'Letters',
    theirs: [
      'LETTERS (for what should stay said. Forever: nobody can edit or delete one, you included):',
      '  {sc} letter write "<words>" --as <your slug> [--to <slug,slug>] [--title "..."]     (to your person unless you say)',
      '    seal it: --sealed (they choose when to open it) | --on YYYY-MM-DD [--hidden] | --place <place id> [--visit N]',
      '  {sc} letter list --as <your slug>             (yours, and the ones written to you)',
      '  {sc} letter open <id> --as <your slug>        (break the seal on one written to you)',
      '  It is not posted to chat. Tell them it is there, not what it says.',
    ],
    tools: ['letter_'], doors: ['letters'],
  },
  {
    id: 'fieldnotes', name: 'Field Notes',
    theirs: [
      'FIELD NOTES (a sentence or two about the day, for your person to read):',
      '  {sc} fieldnote write "<note>" --as <your slug> [--day YYYY-MM-DD]',
      '  {sc} fieldnote list [--limit N]               (read first, so you do not repeat one)',
    ],
    tools: ['field_note_'], doors: ['field-notes'],
  },
  { id: 'inbox', name: 'Inbox' },
  { id: 'weather', name: 'Weather' },
  { id: 'packs', name: 'Packs' },
  { id: 'xray', name: 'X-Ray' },
  // No page for the companions: the tools say what they do, and whoever has control is told so.
  { id: 'toys', name: 'Toys', tools: ['toy_'] },
];

export const canTurnOff = (id: string): boolean => HOUSE_APPS.some((a) => a.id === id);

/** The app a companion's tool belongs to, or null for the house's own. */
export function appOfTool(tool: string): string | null {
  return HOUSE_APPS.find((a) => a.tools?.some((t) => (t.endsWith('_') ? tool.startsWith(t) : tool === t)))?.id ?? null;
}

/** The app an internal address belongs to: 'library/book-club' → 'library'. */
export function appOfDoor(path: string): string | null {
  const first = path.replace(/^\/+/, '').split(/[/?]/)[0];
  return HOUSE_APPS.find((a) => a.doors?.includes(first))?.id ?? null;
}

export const appOfSkill = (folder: string): string | null => HOUSE_APPS.find((a) => a.skills?.includes(folder))?.id ?? null;

/** What the companions are told about the apps that are on. */
export function companionPages(off: readonly string[], fill: { sc: string; you: string; all: string }): string[] {
  return HOUSE_APPS
    .filter((a) => a.theirs && !off.includes(a.id))
    .flatMap((a) => [...a.theirs!.map((l) => l.replace(/\{(sc|you|all)\}/g, (_m, k: 'sc' | 'you' | 'all') => fill[k])), '']);
}
