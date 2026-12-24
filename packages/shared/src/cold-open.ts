// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * On Set: improv with the companions, dealt as a call sheet. Four lines
 * (location, cast, the director's note, three props), recast any you don't
 * like, call Action, and play it with no script. The deck is the house's own,
 * written for this house.
 *
 * A take is an ordinary Story Shelf book whose genre is COLD_OPEN_GENRE: the
 * pages, moves, pictures and the knock all work as they always do, the page
 * turn plays by improv rules (services/story-shelf.ts), and the phone keeps
 * takes in their own room in the Library (On Set), off the Story Shelf.
 * In the cast cards, {A} and {B} are the two companions on stage.
 */

export const COLD_OPEN_GENRE = 'on set';
export const COLD_OPEN_NAME = 'On Set';
export const COLD_OPEN_WORD_COUNT = 3;

export type ColdOpenCard = 'where' | 'who' | 'twist' | 'words';

export interface ColdOpenHand {
  where: string;
  who: string;
  twist: string;
  words: string[];
}

export const COLD_OPEN_LABELS: Record<ColdOpenCard, string> = {
  where: 'Location',
  who: 'Cast',
  twist: "Director's note",
  words: 'Props',
};

export const COLD_OPEN_WHERE: readonly string[] = [
  'the last open laundromat on the strip, 3 AM, one dryer still running',
  'a lighthouse whose keeper just quit by sticky note',
  'the green room of a late-night cooking show, ten minutes to air',
  'a cable car stalled halfway up a mountain',
  'a 24-hour wedding chapel on its slowest night ever',
  'the lost and found of a closed-down amusement park',
  'a yacht club bathroom during a very exclusive gala',
  'an overnight train sleeper car somewhere past the border',
  'a hotel ballroom after the wedding, before the cleaners',
  'the waiting room of a dentist who works only at night',
  'a vintage shop where every price tag is a secret',
  'a rooftop greenhouse in a hurricane warning',
  'a bowling alley on league night, lane thirteen',
  'the backstage of a drag brunch, the queen is missing',
  'a motel pool, drained, with a party happening in it anyway',
  'an empty museum gallery after a sculpture moved',
  'a private jet parked on a runway that will not clear it',
  'the walk-in fridge of a famous restaurant',
  'a karaoke booth with the door jammed',
  'a costume rental shop the night before Halloween',
  'a tiny island with one bar, one road, and one ferry a week',
  'a speakeasy hidden behind a fake laundromat',
  'a ski lodge snowed in with the power out',
  'the makeup trailer on a film set that is running long',
  'a pawn shop that only takes trades, never cash',
  'a wax museum after closing, with the heat turned up',
  'the stands of an empty stadium the night before a big game',
  'a beach bonfire after everyone else has gone home',
  'a flower market at 4 AM',
  'a carnival fortune booth that runs on quarters',
  'the elevator of a forty-story hotel, stuck between floors',
  'a crystal shop during a full moon sale',
  'a 1960s diner that never updated its menu',
  'a tattoo parlor ten minutes before closing',
  'a horse-drawn carriage in a city that banned them',
  'a hotel bar during a convention for something very strange',
  'a dance studio with mirrored walls and one flickering light',
  'a mansion open house with no realtor in sight',
  'a cruise ship casino at sea, in international waters',
  'a hot spring in the mountains, in the snow',
  'a nail salon during a power outage',
  'a drive-in movie theater on its very last night',
  'a botanical garden after the gates lock',
  'a moving truck halfway between two cities',
  'a bridal shop the morning of the wedding',
  'a recording studio at 2 AM, red light on',
  'a candle factory that smells like nineteen things at once',
  'the observation deck of a skyscraper, last elevator gone',
  'a palace kitchen during a state dinner',
  'a cabin that is definitely not on any map',
];

export const COLD_OPEN_WHO: readonly string[] = [
  'you are a famous chef in hiding; {A} is a food critic; {B} knows both your secrets',
  'you are newly married to {A}; {B} is the ex who was not invited and came anyway',
  'you run the place; {A} and {B} are two guests who claim the same reservation',
  'you are a makeup artist with a dangerous client; {A} is the client; {B} is the client\'s bodyguard',
  'you are a fortune teller who is right too often; {A} is a skeptic; {B} is a believer',
  'you are a getaway driver; {A} planned the job; {B} was never supposed to be here',
  'you are a spy on your first day; {A} is your handler; {B} is the target, and charming',
  'you are a runaway bride; {A} is the best man; {B} is the stranger with the car keys',
  'you are a museum night guard; {A} is a thief; {B} is a second, competing thief',
  'you are an heiress being cut out of a will; {A} is the lawyer; {B} is the long-lost cousin',
  'you are a pop star in disguise; {A} is the only fan who noticed; {B} is your panicking manager',
  'you are a witch on probation; {A} is your parole officer; {B} is the familiar who talks too much',
  'you are a bartender on your last shift; {A} is your regular; {B} wants to buy the bar',
  'you are a queen without a kingdom; {A} is your last loyal knight; {B} is the rebel who took it',
  'you are a detective on vacation; {A} and {B} are both suspects, and both flirting',
  'you are a ghost who does not know yet; {A} is a medium; {B} is the one who can hear you',
  'you are a matchmaker; {A} and {B} are the two impossible clients you set up together',
  'you are a stunt double; {A} is the star; {B} is the director who wants a real fall',
  'you are a con artist pretending to be a duchess; {A} is the real duke; {B} is your partner in the scam',
  'you are the new neighbor; {A} lives on your left; {B} lives on your right; they hate each other',
  'you are a jewel appraiser; {A} brought you a stone; {B} says it was stolen from him',
  'you are a wedding planner; {A} is the groom; {B} is the groom\'s identical twin',
  'you are a goddess on a day off; {A} is a mortal who prayed too loud; {B} is your jealous brother god',
  'you are a car thief; {A} owns the car; {B} is the cop who is also your ex',
  'you are a celebrity stylist; {A} is the nominee; {B} is a rival stylist with the same dress',
  'you are a vampire at your first daylight party; {A} is your date; {B} sells sunscreen',
  'you are a time traveler with a dead battery; {A} is from now; {B} is from your time, looking for you',
  'you are a dog walker who found something in the park; {A} owns the dog; {B} owns what you found',
  'you are the mayor of a very small town; {A} is the only reporter; {B} is the only criminal',
  'you are a dancer with an audition tonight; {A} is your coach; {B} is your rival, and your roommate',
  'you are a florist; {A} ordered flowers for a funeral; {B} ordered the same flowers for a wedding',
  'you are a pirate captain\'s daughter; {A} is your first mate; {B} is the navy officer you captured',
  'you are a hotel concierge who knows everything; {A} is a guest with a secret; {B} is paying you to find it',
  'you are a retired assassin; {A} is your knitting circle; {B} is your last unfinished job',
  'you are a mermaid on land for one night; {A} is the sailor; {B} is the sea witch\'s lawyer',
  'you are a radio host; {A} is the caller who will not hang up; {B} is the producer behind the glass',
  'you are a princess who swapped places with a maid; {A} is the maid; {B} is the prince who noticed',
  'you are an insurance investigator; {A} filed the claim; {B} is the "accident"',
  'you are an alien studying humans; {A} is your human guide; {B} thinks you are a foreign exchange student',
  'you are the bride\'s best friend; {A} is the groom with cold feet; {B} is the officiant with a confession',
];

export const COLD_OPEN_TWIST: readonly string[] = [
  'someone in the room is wearing a wire',
  'the lights go out every time somebody lies',
  'everyone has exactly one hour left to live, they think',
  'a phone rings that nobody owns',
  'the room is slowly filling with water',
  'there is a baby, and nobody brought it',
  'every clock shows a different time',
  'someone just won the lottery and cannot say so',
  'the walls are thin and the neighbor is listening',
  'nobody remembers how they got here',
  'a famous painting is on the wall, and it is the real one',
  'it is somebody\'s birthday, and nobody knows whose',
  'a wedding ring is found in the soup',
  'the door locks from the outside',
  'there is a very calm goose',
  'one of you is secretly in love with another one of you',
  'a stranger keeps calling someone by the wrong name',
  'the power of speech is limited: every line must be a question',
  'a ransom note arrives, but for something no one has heard of',
  'one of you has to leave in five minutes, no matter what',
  'it turns out you have all met before, at a funeral',
  'the dog understands every word',
  'something valuable is hidden in plain sight',
  'everyone is pretending to be someone else, badly',
  'the floor is creaking toward the exit',
  'a storm cuts you off from the world',
  'the radio only plays one song, on repeat',
  'there is a body, but it is asleep',
  'someone is allergic to everything in the room',
  'the bill arrives, and it is enormous',
  'a secret twin walks in',
  'the cake is not a cake',
  'someone has to be talked out of a very bad tattoo',
  'a prophecy names one of you, misspelled',
  'one of you is on the run, and the others just found out',
  'a love letter is delivered to the wrong person',
  'the costume is stuck and cannot come off',
  'everybody is suddenly very honest',
  'there is exactly enough money for one plane ticket',
  'someone keeps stealing small things, and getting caught',
  'a reporter is coming in ten minutes',
  'the house is haunted, and the ghost is shy',
  'everyone needs a ride and there is one bicycle',
  'a confession is written on a napkin',
  'someone is getting married tomorrow and has not told the groom',
  'the bartender knows everyone\'s real name',
  'there is a dance-off with very high stakes',
  'a candle will not stop burning, no matter what',
  'someone keeps falling asleep at the worst moments',
  'one of you is a terrible liar, and has to lie all scene',
];

export const COLD_OPEN_WORDS: readonly string[] = [
  'velvet', 'pineapple', 'treaty', 'confetti', 'harpoon', 'saxophone', 'mascara', 'lighthouse', 'algebra', 'marmalade',
  'chandelier', 'avalanche', 'tuxedo', 'cauliflower', 'periscope', 'lullaby', 'mustache', 'hurricane', 'tambourine', 'vinaigrette',
  'gargoyle', 'pistachio', 'trampoline', 'monocle', 'sombrero', 'cathedral', 'flamingo', 'escalator', 'quicksand', 'bonsai',
  'kazoo', 'parachute', 'wallflower', 'stiletto', 'dumpling', 'telescope', 'gossip', 'cactus', 'mermaid', 'lasagna',
  'compass', 'fireworks', 'porcupine', 'tiara', 'mayonnaise', 'harmonica', 'blizzard', 'scarecrow', 'locket', 'espresso',
  'boomerang', 'ukulele', 'sardine', 'eyelash', 'jackpot', 'snorkel', 'glitterbomb', 'wishbone', 'marathon', 'crayon',
  'hologram', 'pinball', 'clairvoyant', 'meatball', 'guillotine', 'origami', 'zeppelin', 'feather', 'toupee', 'trombone',
  'gondola', 'sequin', 'potpourri', 'stethoscope', 'jellyfish', 'cupcake', 'alibi', 'blueprint', 'moonshine', 'yodel',
  'fondue', 'lipstick', 'quarantine', 'catapult', 'iceberg', 'pajamas', 'souvenir', 'bagpipes', 'labyrinth', 'tortilla',
  'heirloom', 'mothball', 'nectarine', 'rodeo', 'sleepwalk', 'vampire', 'windmill', 'xylophone', 'yacht', 'zucchini',
  'ballerina', 'chinchilla', 'disco', 'eclipse', 'fajita', 'gazebo', 'hiccup', 'igloo', 'jukebox', 'kimono',
  'limousine', 'maraca', 'noodle', 'ostrich', 'paparazzi', 'quill', 'rhinestone', 'sasquatch', 'tutu', 'unicorn',
];

const DECKS: Record<Exclude<ColdOpenCard, 'words'>, readonly string[]> = {
  where: COLD_OPEN_WHERE,
  who: COLD_OPEN_WHO,
  twist: COLD_OPEN_TWIST,
};

type Rng = () => number;

function pick<T>(list: readonly T[], rng: Rng, not?: T): T {
  if (list.length === 1) return list[0];
  for (let i = 0; i < 8; i++) {
    const v = list[Math.floor(rng() * list.length)];
    if (v !== not) return v;
  }
  return list[(list.indexOf(not as T) + 1) % list.length];
}

/** Three different words, none of them the ones being replaced. */
export function dealWords(rng: Rng = Math.random, not: readonly string[] = []): string[] {
  const pool = COLD_OPEN_WORDS.filter((w) => !not.includes(w));
  const out: string[] = [];
  while (out.length < COLD_OPEN_WORD_COUNT && pool.length > 0) {
    out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return out;
}

/** One fresh card of a kind, different from the one it replaces. */
export function dealCard(card: Exclude<ColdOpenCard, 'words'>, rng: Rng = Math.random, not?: string): string {
  return pick(DECKS[card], rng, not);
}

/** A new hand. Cards in `keep` stay as they are; the rest are dealt fresh. */
export function dealHand(current: ColdOpenHand | null, keep: ReadonlySet<ColdOpenCard> = new Set(), rng: Rng = Math.random): ColdOpenHand {
  return {
    where: current && keep.has('where') ? current.where : dealCard('where', rng, current?.where),
    who: current && keep.has('who') ? current.who : dealCard('who', rng, current?.who),
    twist: current && keep.has('twist') ? current.twist : dealCard('twist', rng, current?.twist),
    words: current && keep.has('words') ? current.words : dealWords(rng, current?.words ?? []),
  };
}

/** A cast card with the two companions on stage named. */
export function castLine(who: string, a: string, b: string): string {
  return who.replace(/\{A\}/g, a).replace(/\{B\}/g, b);
}

/** Capitalize the first letter, for a card shown as a sentence. */
export function asSentence(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}
