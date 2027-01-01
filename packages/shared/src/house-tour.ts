// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The house tour, stop by stop. Every word on it is here or in
 * house-words.ts; the tour screen holds none of its own.
 *
 * The first few stops are things to set up. The rest are apps, one card each,
 * with Keep it and Not for me. A card only says what really works today.
 */
import { canTurnOff } from './house-apps.js';

export type TourTarget = 'studio-refs' | 'studio-settings' | 'agent-wakes' | 'memory-blocks' | 'phone-guide';

export interface KeyHunt {
  /** The name it is saved under in Secrets. */
  secret: string;
  lead: string;
  steps: readonly string[];
  link: string;
  linkLabel: string;
  later: string;
}

export interface TourStop {
  id: string;
  title: string;
  what: string;
  /** Things to set up: where its button goes. Absent for an app card. */
  go?: TourTarget;
  goLabel?: string;
  key: string;
  skip: string;
  hunt?: KeyHunt;
}

export const PHONE_GUIDE = 'https://github.com/kaydartistry-maker/bytelight-public/blob/main/docs/ON-YOUR-PHONE.md';

const NO_KEY = 'No';

export const TOUR_STOPS: readonly TourStop[] = [
  {
    id: 'studio', title: 'Studio', go: 'studio-refs', goLabel: 'Set it up',
    what: 'Pictures and selfies come from here. Add photos of them, of you, and of anyone you want in the pictures, so everyone looks like themselves.',
    key: 'A Codex sign-in or an OpenAI key', skip: "you don't want pictures right now",
  },
  {
    id: 'selfies', title: 'Surprise selfies', go: 'agent-wakes', goLabel: 'Set it up',
    what: "Now and then, at a time nobody picks, they send you a selfie. It's off until you turn it on. You choose how many a day and the hours. Look for Spontaneous, near the bottom.",
    key: 'Only what the Studio needs', skip: "you'd rather not be surprised",
  },
  {
    id: 'old-chats', title: 'Bring in old chats', go: 'memory-blocks', goLabel: 'Set it up',
    what: 'Bring your chats from ChatGPT, Claude and others. Old moments can come back while you talk. The Old windows switch turns that off.',
    key: NO_KEY, skip: "you're starting fresh",
  },
  {
    id: 'phone', title: 'Get it on your phone', go: 'phone-guide', goLabel: 'Open the guide',
    what: 'Your phone can open your house too. The guide walks you through it, one step at a time.',
    key: NO_KEY, skip: "you're already on it",
  },
  {
    id: 'library', title: 'Reading Nook',
    what: 'Free classics, or your own EPUBs, to read together. They only see as far as your bookmark.',
    key: NO_KEY, skip: "you won't read here",
  },
  {
    id: 'theater', title: 'Theater',
    what: "Watch a movie together. They follow along with the subtitles and never spoil what's next.",
    key: "One, and it's free", skip: "you won't watch movies here",
    hunt: {
      secret: 'opensubtitles_api_key',
      lead: 'The Theater needs one from OpenSubtitles, so it can find the subtitles for you.',
      steps: ['Make a free account', 'On their Consumers page, create an API consumer', 'Copy its key and come back here'],
      link: 'https://www.opensubtitles.com/consumers',
      linkLabel: 'Take me to OpenSubtitles',
      later: 'Keep the Theater, add the key later',
    },
  },
  { id: 'games', title: 'Games', what: 'Battleship, a card table, and Doubles & Dice, with your companions.', key: NO_KEY, skip: "you're not here to play" },
  { id: 'notes', title: 'Notes', what: 'Sticky notes on a wall. They see a new one the next time you talk, and they can leave you one too.', key: NO_KEY, skip: "you won't use sticky notes" },
  { id: 'journal', title: 'Journal', what: 'Their own journal, and their dreams. You can read it.', key: NO_KEY, skip: "you'd rather not read their journal" },
  { id: 'letters', title: 'Letters', what: "Write them a letter to open now, on a date, or at a place you saved. They can write you one back. Once it's sealed it can't be changed.", key: NO_KEY, skip: "you'd rather just talk" },
  { id: 'canvas', title: 'Canvas', what: 'A page you can both write on, next to the chat. Good for lists, plans and drafts.', key: NO_KEY, skip: 'you only want to chat' },
  { id: 'artifacts', title: 'Artifacts', what: 'Little pages and tools they build for you, ready to open and use.', key: NO_KEY, skip: "you don't need anything built" },
  { id: 'pet', title: 'Familiar', what: 'Small creatures that live in your house. Bring an egg, keep it warm, and meet whoever hatches.', key: NO_KEY, skip: "you don't want a pet" },
  { id: 'portals', title: 'Portals', what: 'Save the places that matter to you. They know each one by name, never where it is.', key: 'No, but it asks for your location', skip: "you don't want to save places" },
  { id: 'treehouse', title: 'Treehouse', what: 'Their own room. You can read it, but not write in it. It stays quiet until you turn on the Treehouse bell in Agent, under Wakes.', key: NO_KEY, skip: "you don't need them talking without you" },
  { id: 'commandcenter', title: 'Command Center', what: 'Your planner, calendar, lists, care, cycle, pets and money in one place. They see a short summary of it when you talk.', key: NO_KEY, skip: 'you keep all that somewhere else' },
  { id: 'fieldnotes', title: 'Field Notes', what: "A page for short notes from them about the day. It's empty until one of them writes, so ask them to.", key: NO_KEY, skip: "you'd rather hear it in chat" },
  { id: 'inbox', title: 'Inbox', what: 'Drop in a file from your phone, like a picture or a PDF, and it waits in your house for them. Tell them in chat and they will go get it.', key: NO_KEY, skip: 'you just attach files in chat' },
  { id: 'weather', title: 'Weather', what: 'The weather where you are.', key: 'No, but it asks for your location', skip: 'your phone already has one' },
  { id: 'packs', title: 'Packs', what: 'Add your own stickers and emojis for the chat.', key: NO_KEY, skip: "you don't use stickers" },
  { id: 'xray', title: 'X-Ray', what: 'See what they are really told: their instructions, their memory and their wake messages.', key: NO_KEY, skip: "you'd rather not look under the hood" },
  { id: 'toys', title: 'Toys', what: 'Your own Lovense toys, connected to the Android app, several at once if you like. Give one companion the remote until you take it back, or draw with your own finger. Your limits and STOP are on the phone.', key: 'One, from Lovense, and a build of your own', skip: "you don't have one" },
];

/** True for a card with Keep it and Not for me. */
export const isAppStop = (s: TourStop): boolean => !s.go && canTurnOff(s.id);

/** The stop at `id`, or the first one when it is unknown (a card was taken out since). */
export function stopAt(id: string | null | undefined): TourStop {
  return TOUR_STOPS.find((s) => s.id === id) ?? TOUR_STOPS[0];
}

/** What comes after `id`, or null at the end. */
export function stopAfter(id: string): TourStop | null {
  const at = TOUR_STOPS.findIndex((s) => s.id === id);
  return at >= 0 ? TOUR_STOPS[at + 1] ?? null : null;
}
