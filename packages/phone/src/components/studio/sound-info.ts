// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What each Sound tool's info sheet says: the same seven lines for every
// tool, from the Studio Sound capability audit (Dec 20, 2026). Prices are
// OpenArt's own quotes as checked that day, or our ElevenLabs estimates.

import type { SoundToolKey } from './sound';

export interface ToolInfo {
  name: string;
  provider: 'OpenArt' | 'ElevenLabs';
  does: string;
  when: string;
  give: string;
  get: string;
  settings: string[];
  pays: string;
  price: string;
}

export type InfoKey = Exclude<SoundToolKey, 'effects'> | 'effects-openart' | 'effects-elevenlabs' | 'song-elevenlabs' | 'music-elevenlabs';

/** The info sheet a pill opens: Effects shows the provider that's picked. */
export function infoKeyFor(tool: SoundToolKey, engine: 'openart' | 'elevenlabs'): InfoKey {
  if (tool === 'effects') return `effects-${engine}`;
  if ((tool === 'song' || tool === 'music') && engine === 'elevenlabs') return `${tool}-elevenlabs`;
  return tool;
}

const OPENART_QUOTE = 'Exact quote from OpenArt before you make it, shown with a Quote tag.';
const ELEVEN_ESTIMATE = 'Our estimate before you make it, shown with an Estimate tag. The real charge ElevenLabs reports shows under the take afterwards.';

export const TOOL_INFO: Record<InfoKey, ToolInfo> = {
  song: {
    name: 'Song', provider: 'OpenArt',
    does: 'Writes a full song with sung vocals from your description. It sings your lyrics, or writes its own.',
    when: 'You want vocals. For music without singing, use Instrumental.',
    give: 'A description of up to 1,800 characters: genre, mood, the voice, the instruments. Lyrics are optional; description and lyrics together take up to 2,000.',
    get: 'One WAV per take, landing near the length you set.',
    settings: ['Length: 10 seconds to 6 minutes, a target rather than exact.', 'Takes: 1 to 3 different versions, each charged in full.', 'Lyrics: tags like [Verse] and [Chorus] help.'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} About 80 credits per started minute, per take.`,
  },
  music: {
    name: 'Instrumental', provider: 'OpenArt',
    does: 'Composes music with no vocals from your description.',
    when: 'A bed for a reel, a loop, a score. For singing, use Song.',
    give: 'A description of up to 1,800 characters: genre, mood, tempo, instruments.',
    get: 'One track per take, as mp3, wav or m4a.',
    settings: ['Length: 5 seconds to 6 minutes.', 'Takes: 1 to 3, each charged in full.', 'File type: mp3, wav or m4a.'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} About 80 credits per started minute, per take.`,
  },
  'song-elevenlabs': {
    name: 'Song on ElevenLabs', provider: 'ElevenLabs',
    does: 'Writes a song with vocals on ElevenLabs Music v2.5, from your description or from a section plan you previewed.',
    when: 'Longer songs, up to 10 minutes, or when you want to set each section before paying.',
    give: 'A description of up to 4,100 characters. Preview sections is free and shows each section, its length, its style words and its lines, which you can rewrite.',
    get: 'One mp3, following the preview when you made one.',
    settings: ['Length: 3 seconds to 10 minutes, or the preview\'s sections added up.', 'Preview sections: free; Make then follows it until you clear it.'],
    pays: 'ElevenLabs credits, from the house key. Your Starter plan includes music.',
    price: `${ELEVEN_ESTIMATE} About 1,900 credits a minute, a rough guess until the first real charge shows.`,
  },
  'music-elevenlabs': {
    name: 'Instrumental on ElevenLabs', provider: 'ElevenLabs',
    does: 'Composes music with no vocals on ElevenLabs Music v2.5, from your description or a section plan you previewed.',
    when: 'Longer pieces, up to 10 minutes, or when you want to set each section before paying.',
    give: 'A description of up to 4,100 characters. Preview sections is free and shows each section, its length and its style words, which you can rewrite.',
    get: 'One mp3, with no vocals.',
    settings: ['Length: 3 seconds to 10 minutes, or the preview\'s sections added up.', 'Preview sections: free; Make then follows it until you clear it.'],
    pays: 'ElevenLabs credits, from the house key. Your Starter plan includes music.',
    price: `${ELEVEN_ESTIMATE} About 1,900 credits a minute, a rough guess until the first real charge shows.`,
  },
  'effects-openart': {
    name: 'Sound effect on OpenArt', provider: 'OpenArt',
    does: 'Makes a sound effect or ambience from your description.',
    when: 'Longer ambience, up to 3 minutes, or when you want several takes to pick from.',
    give: 'A description of up to 1,800 characters, in your own words.',
    get: 'One clip per take, as mp3, wav or m4a.',
    settings: ['Length: half a second to 3 minutes. A clip under 3 seconds is charged as 3.', 'Takes: 1 to 3, each charged in full.', 'File type: mp3, wav or m4a.'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} For example 9 credits for 8 seconds, 33 for 30 seconds.`,
  },
  'effects-elevenlabs': {
    name: 'Sound effect on ElevenLabs', provider: 'ElevenLabs',
    does: 'Makes a short sound effect, or a seamless loop, from your description, on ElevenLabs\' v3 effects model.',
    when: 'Short effects up to 30 seconds, and anything that should loop without a seam.',
    give: 'A description of the sound.',
    get: 'One mp3 clip.',
    settings: ['Length: half a second to 30 seconds, or let ElevenLabs pick.', 'Loop: makes the end flow back into the start.', 'Follow my words: from 0 to 1. Higher sticks closer to your description; 0.3 is ElevenLabs\' default.'],
    pays: 'ElevenLabs credits, from the house key.',
    price: `${ELEVEN_ESTIMATE} About 40 credits a second.`,
  },
  say: {
    name: 'Say it', provider: 'ElevenLabs',
    does: 'Speaks your line in one of the chat voices, on Eleven v4.',
    when: 'A voice note, an intro, a line for a video.',
    give: 'Up to 5,000 characters, and a voice. A voice needs its chat voice ID set up first.',
    get: 'One mp3.',
    settings: ['Voice: the chat voices, one for each companion with an ElevenLabs voice.'],
    pays: 'ElevenLabs credits, from the house key.',
    price: `${ELEVEN_ESTIMATE} About 1 credit per character.`,
  },
  change: {
    name: 'Change it', provider: 'ElevenLabs',
    does: 'Turns your recording into the same performance in another voice, on Voice Changer v2.',
    when: 'You said or sang it yourself and want it in one of their voices.',
    give: 'A recording of up to 5 minutes (mp3, wav, m4a and more), and a voice.',
    get: 'One mp3 in the chosen voice.',
    settings: ['Speech or Singing: Singing keeps your melody.', 'Pitch: up or down, up to 24 semitones.', 'Remove background noise: cleans the recording first.'],
    pays: 'ElevenLabs credits, from the house key.',
    price: `${ELEVEN_ESTIMATE} About 1,000 credits per minute of recording.`,
  },
  'video-sound': {
    name: 'Music + effects', provider: 'OpenArt',
    does: 'Scores one of your Studio videos with music and with effects timed to what happens on screen.',
    when: 'A video that needs a full soundtrack.',
    give: 'A Studio video up to 8 minutes and 300 MB. Music words and effects words are optional; left empty, it scores from what it sees.',
    get: 'The finished video and its combined sound in Library, with the music, effects and speech tracks in the take\'s Tracks drawer.',
    settings: ['Keep speech: keeps the video\'s own talking, with the music around it.', 'Takes: 1 to 3, each charged in full.', 'File type of the sound: mp3, wav or m4a.', 'Timing: rows place effects at set moments; the music stays one piece (use Music for music that changes).'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} OpenArt prices it against your actual video.`,
  },
  'video-music': {
    name: 'Music for a video', provider: 'OpenArt',
    does: 'Composes music for one of your Studio videos, scored to the picture. No effects.',
    when: 'The video has its own sounds and needs only music.',
    give: 'A Studio video up to 6 minutes and 300 MB. Music words are optional.',
    get: 'The finished video and its sound in Library, with the separate tracks in the take\'s Tracks drawer.',
    settings: ['Keep speech: keeps the video\'s own talking.', 'Takes: 1 to 3, each charged in full.', 'File type of the sound: mp3, wav or m4a.', 'Timing: rows change the music from set moments, 5 seconds apart or more, with a section name.'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} OpenArt prices it against your actual video.`,
  },
  'video-sfx': {
    name: 'Effects for a video', provider: 'OpenArt',
    does: 'Adds effects timed to the action, like footsteps and impacts, mixed onto the video\'s own sound. No music.',
    when: 'The video already has music or talking and needs effects.',
    give: 'A Studio video up to 8 minutes and 300 MB. Effects words are optional.',
    get: 'The finished video and its sound in Library, with the effects track in the take\'s Tracks drawer.',
    settings: ['Takes: 1 to 3, each charged in full.', 'File type of the sound: mp3, wav or m4a.', 'Timing: rows place effects at set moments, back to back from the start.'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} OpenArt prices it against your actual video.`,
  },
  'video-dub': {
    name: 'Dub', provider: 'OpenArt',
    does: 'Translates the speech in one of your Studio videos into the languages you pick, replacing the voice, with lip sync.',
    when: 'The same video for another audience, in Portuguese, Spanish or any of 24 languages. Captions and on-screen text stay as they are.',
    give: 'A Studio video up to 3 minutes with speech you can hear, and the languages. None is picked for you.',
    get: 'One finished video per language, in the same folder as the original, named with its language.',
    settings: ['Languages: tick each one; the price covers all of them.', 'Lip sync: on, or off.'],
    pays: 'OpenArt credits.',
    price: `${OPENART_QUOTE} OpenArt prices it against your actual video and every language you ticked.`,
  },
  clean: {
    name: 'Clean a voice', provider: 'ElevenLabs',
    does: 'Pulls the voice out of a recording and leaves the room behind: traffic, hum, music in the background.',
    when: 'A voice memo, an interview or a video where the talking is hard to hear. It is for speech, not for taking vocals out of a song; use Split a song for that.',
    give: 'A sound or video from Library, or an upload, up to 1 hour and 500 MB.',
    get: 'A new take with the voice alone, filed in the same folder as the one you gave.',
    settings: ['None.'],
    pays: 'ElevenLabs credits, from the house key. Your Starter plan includes 50 minutes.',
    price: `${ELEVEN_ESTIMATE} About 1,000 credits a minute.`,
  },
  split: {
    name: 'Split a song', provider: 'ElevenLabs',
    does: 'Splits a song into its parts, so you can use the vocals or the backing alone.',
    when: 'You want an a cappella, a karaoke backing, or just the drums.',
    give: 'A song from Library, or an upload. Sounds only, not videos.',
    get: 'Every part in the take\'s Tracks drawer, each with its own player and download.',
    settings: ['Parts: 2 (vocals and backing) or 6 (vocals, drums, bass and more).'],
    pays: 'ElevenLabs credits, from the house key.',
    price: `${ELEVEN_ESTIMATE} ElevenLabs publishes no rate for this yet, so the estimate is a guess until the first run.`,
  },
  transcribe: {
    name: 'Speech to text', provider: 'ElevenLabs',
    does: 'Writes out what is said, with who said it, on ElevenLabs Scribe v3.',
    when: 'Notes from a voice memo, words for a caption, or a record of a conversation. The chat\'s own transcription stays as it is.',
    give: 'A sound or video from Library, or an MP3, WAV, M4A or MP4 upload.',
    get: 'The words, kept with the file and shown on its take with a Copy button. An upload is kept in Library so its words have a home.',
    settings: ['Speakers are labelled Speaker 1, Speaker 2 and so on.'],
    pays: 'ElevenLabs credits, from the house key. Your Starter plan includes 30 hours.',
    price: `${ELEVEN_ESTIMATE}`,
  },
  align: {
    name: 'Time lyrics', provider: 'ElevenLabs',
    does: 'Finds when each word of your lyrics is sung in the song.',
    when: 'Captions for a music video or a reel, timed to the singing.',
    give: 'A song from Library, or an upload, and its exact words, one line per caption. Sounds only, not videos.',
    get: 'The timing, kept with the song, and a caption file (SRT) to download for a video editor.',
    settings: ['None. Lines in [brackets], like [Chorus], are left out of the captions.'],
    pays: 'ElevenLabs credits, from the house key.',
    price: `${ELEVEN_ESTIMATE} ElevenLabs publishes no rate for this yet, so the estimate is a guess until the first run.`,
  },
  design: {
    name: 'Design', provider: 'ElevenLabs',
    does: 'Makes a new voice from your description, or remixes one you already have, your companions\' voices included. You hear three previews and save the one you like.',
    when: 'A character, a narrator, or a twist on a voice you love. A remix is always saved as a new voice; the one it started from never changes.',
    give: 'A description of 20 to 1,000 characters for a new voice, or a voice and the change you want for a remix.',
    get: 'Three short previews to play. Save keeps one, under the name you give it, in your Studio voices group.',
    settings: ['New voice or Remix.', 'Hide takes a Studio voice off the list here; it stays in your ElevenLabs account and Show brings it back.'],
    pays: 'ElevenLabs credits, from the house key, for making the previews. Playing them is free. Your Starter plan holds 10 voices.',
    price: 'ElevenLabs gives no price before the previews are made. When it reports what they cost, it shows under them.',
  },
  dialogue: {
    name: 'Dialogue', provider: 'ElevenLabs',
    does: 'Several voices talking in one take, each line in its own voice, on Eleven v4.',
    when: 'A skit, a back and forth, an intro with two voices.',
    give: 'One row per line: a voice and its words. Tags like [laughs] or [whispers] go in the words. Up to 10 voices and about 2,000 characters a take.',
    get: 'One take with every line in order.',
    settings: ['Add line, and pick each line\'s voice from the chat voices or your Studio voices.'],
    pays: 'ElevenLabs credits, from the house key.',
    price: `${ELEVEN_ESTIMATE} About one credit a character.`,
  },
};

/** The seven lines of a sheet, labelled, in order. */
export function infoLines(info: ToolInfo): Array<[string, string]> {
  return [
    ['What it does', info.does],
    ['When to use it', info.when],
    ['What you give it', info.give],
    ['What you get back', info.get],
    ['Settings', info.settings.join(' ')],
    ['Which account pays', info.pays],
    ['How the price works', info.price],
  ];
}
