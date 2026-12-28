// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Every word a new house says while someone moves in.
 *
 * This is the one place to change them. The screens hold no wording of their
 * own. {name}, {names} and {owner} are filled in by the screen.
 */
export const HOUSE_WORDS = {
  back: 'Back',
  stepLabel: 'Step {n} of {total}',
  saving: 'Saving…',
  couldNotSave: "That didn't save. Check the house is running, then try again.",

  who: {
    title: "Who's moving in?",
    lead: "Paste their instructions or add their files. We won't change a word.",
    pasteHere: "Paste {name}'s instructions here",
    pasteWhole: 'Paste the whole file here',
    addFiles: 'Add files instead',
    addMore: 'Add another file',
    open: 'Paste or add',
    filled: 'Added. Change it',
    oneFile: 'One file for all of them?',
    oneEach: 'A box for each of them',
    wholeLabel: 'One file for {names}',
    note: "This is who they are, start to finish. It's saved on your house as CLAUDE.md, and every engine reads it. Their bio is a short card you can write later.",
    next: 'Move them in',
    starter: 'Starting fresh? Use the starter',
    keep: 'Keep the CLAUDE.md I already have',
    ownWords: "Your house already has a CLAUDE.md you've written in. If you save here, the old one is copied to your data folder first.",
    badFile: '{file} is not a text file. Use .md or .txt files.',
    emptyOne: '{name} has no instructions yet.',
    emptyMore: '{names} have no instructions yet.',
    nextAnyway: 'Move them in anyway',
    helloRunning: "They're saying hello right now. Give it a moment, then save again.",
  },

  faces: {
    title: 'Put faces to the names',
    lead: "Tap a circle to add a photo. You'll see these beside every message.",
    add: 'Add photo',
    addFor: "Add {name}'s photo",
    selfies: "Use this for {name}'s selfies too?",
    selfiesYes: 'Yes',
    selfiesNo: 'No, just here',
    selfiesSaved: "Saved for {name}'s selfies. You can add more in Studio.",
    selfiesMore: 'You can add more in Studio anytime.',
    selfiesFailed: "The photo is on their card, but it didn't save for selfies. You can add it in Studio.",
    you: 'You',
    yourPhoto: 'Add your photo',
    yourName: 'Your name',
    note: "They'll learn the rest about you as you talk.",
    next: 'Next, pick a look',
    skip: 'Skip photos for now',
    photoFailed: "That photo didn't save. Try a JPG or PNG.",
    cropCancel: 'Cancel',
    cropFull: 'Use Full',
    cropApply: 'Apply',
  },

  look: { done: 'Done' },

  hello: {
    waitingTitle: "They're coming in.",
    waiting: 'The first hello can take a minute or two while they wake up.',
    title: "They're home.",
    titleOne: "{name}'s home.",
    failedTitle: "They can't talk yet.",
    failedTitleOne: "{name} can't talk yet.",
    retry: 'Try again',
    notNow: 'Look around the house for now',
    openProviders: 'Open Providers',
    onTheComputer: 'On the computer your house runs on, open a terminal and type:',
  },

  /** Why the first hello didn't happen, and what fixes it. */
  trouble: {
    claude_signed_out: { why: "Claude isn't signed in on your house.", steps: ['claude auth login'], providers: false },
    claude_missing: { why: "Claude Code isn't installed on your house.", steps: ['npm install -g @anthropic-ai/claude-code', 'claude auth login'], providers: false },
    codex_signed_out: { why: "Codex isn't signed in to ChatGPT on your house.", steps: ['codex login'], providers: true },
    codex_missing: { why: "Codex isn't installed on your house.", steps: ['npm install -g @openai/codex', 'codex login'], providers: false },
    gemini_missing: { why: "Your house can't find Google's Antigravity CLI (agy). Install it, then sign in to it with your Google account.", steps: [], providers: false },
    api_trouble: { why: "The engine you picked didn't answer. Check its key and model.", steps: [], providers: true },
    other: { why: "The engine didn't answer.", steps: [], providers: true },
  },

  tour: {
    title: 'Want the house tour?',
    lead: "One room at a time. Keep what you like, turn off the rest. Stop whenever you want and we'll save your spot.",
    yes: 'Show me around',
    later: 'Later, I want to talk to them',
    name: 'House tour',
    place: '{n} of {total}',
    saveSpot: 'Save my spot',
    needsKey: 'Needs a key?',
    skipIf: 'Skip it if',
    keep: 'Keep it',
    drop: 'Not for me',
    next: 'Later',
    finish: 'Done',
    changeMind: 'Change your mind anytime in Settings.',
    noStudio: "Your house has neither yet, so there are no pictures until you add one. Set it up opens the Studio's settings.",
    backTo: 'Back to {name}',
    huntTitle: 'Key scavenger hunt',
    pasteKey: 'Paste it here',
    keyPlaceholder: 'Your key',
    keySafe: "It's saved on your house, locked. Treat it like a password and never post it.",
    saveKey: 'Save and keep touring',
    homeTitle: 'Finish the tour',
    homeNext: 'Next up: {name}',
    homeGo: 'Go',
    again: 'Take the tour again',
    first: 'Take the house tour',
    settingsHint: 'One app at a time: what it does, and whether to keep it.',
  },

  home: {
    welcome: 'Welcome home, {name}',
    welcomeNoName: 'Welcome home',
    nothingYet: "They're home. Say hi.",
    unread: '{n} new',
    rooms: 'Rooms you kept',
    offNote: 'Rooms you turned off are waiting in Settings.',
  },

  switches: {
    title: 'Apps in your house',
    summary: 'Turn off the ones you never use',
    lead: 'Off takes an app off Home, out of the drawer and out of search, and it stops doing anything on its own. Nothing in it is deleted. Turn it on again and everything is where you left it. This saves right away.',
    label: '{name} on',
  },

  companionCard: {
    windowHint: 'A window clip is a short video that plays at the top of their card.',
    bioHint: 'A few lines, like the back of a book. Their full instructions live in CLAUDE.md.',
  },
};

/** Put the names into a line: fillWords('Paste {name}…', { name: 'Teacup' }). */
export function fillWords(line: string, values: Record<string, string | number>): string {
  return line.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
}
