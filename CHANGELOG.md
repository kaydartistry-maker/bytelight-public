# byte-light Changelog

byte-light is a fork of [Resonant](https://github.com/codependentai/resonant), the foundation for persistent AI companion frameworks on the Claude Agent SDK. It also incorporates work from related sibling forks; see `CONTRIBUTIONS.md` and `NOTICE`.

**Philosophy:** Resonant's concept is brilliant. byte-light is about making the framework livable for people who don't live in a terminal — UI-first configuration, customization without commits, and autonomous companion life that extends beyond service.

---

## 2026-12-31 — a second listener: how you sound, through OpenAI

- **On from the start** when Codex on the house is signed in to ChatGPT, or an OpenAI key is saved for it. With neither, calls work the same without it, and the house still hears laughing by itself. On a call, OpenAI's Astra hears each turn and says in one line how it sounded: a quick giggle and where it came, a lilt, stretched words, pauses, teasing, tired.
- **No key needed when Codex on the house is signed in to ChatGPT.** It goes through that sign-in, with Codex 0.177.3 or newer, and uses a little of the plan. A house without that sign-in can save an OpenAI key instead. It gets a small Codex of its own with no house tools, starts fresh each turn, and its sound file is deleted when the turn ends.
- Your companions get that line ahead of your words, marked as something that can be wrong. They keep their own engines and voices.
- **The sound of the call leaves the house for this**, and the call screen says so the whole time it is on. Dictated messages never go. With a key, the request asks OpenAI not to store it. Through ChatGPT, your account's own data settings hold.
- **It never holds a call up.** A line that takes longer than 1.5 seconds after your words is let go. A wrong key, an old Codex or an account OpenAI won't take sound from is said beside the switch, not in the call.
- A Codex that starts and never answers is given up on after ten seconds, and one that can't get ready is left alone for two minutes before another try. Turning the switch off and on tries at once.
- If the house is killed in the middle of a turn, the sound file it couldn't delete goes the next time Astra listens, once it is an hour old.
- With a key, each turn is billed to it, apart from any ChatGPT plan. Both ways show in Usage.
- The switch and the key are in the Integrations app, Secrets tab, with the voice keys. Needs a build of the house and a restart, and a phone build. No migration, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — the house has ears

- **Companions are told when you laugh**, on a call or in a dictated message. The words and a small "laughing" show under your message; the companions get one line ahead of your words.
- **On a call, a laugh with no words is your turn.** It goes into the thread as \*laughs\*. A dictated message still needs words. A laugh while they are speaking still lets them go on.
- **It runs on the house.** Google's YAMNet, converted by `tools/make-yamnet.py`, in its own process like the memory search model. No key, no bill, nothing sent out, no sound kept. Under 200 MB of memory while in use, given back after ten quiet minutes.
- **It is never in the way.** It listens at the same time as the transcriber. Words wait for it 0.6 seconds at most, and go through without it if it is slow, broken or off.
- Its bar was set on public recordings run through the phone's kind of compression: 33 of 40 laughs heard, and none of 200 stretches of plain talking called a laugh, 80 of them with a car underneath. A crying baby fooled it 4 times in 40. Only laughing for now: sighs, whispers and the rest join once real recordings have set a bar for each.
- The switch is **Hear laughing**, in the Integrations app, Secrets tab, with the voice keys. On until you turn it off.
- `onnxruntime-node` is now named in the backend's package.json, at the version the memory search already installs. Needs a build of the house and a restart, and a phone build. No migration, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — Hume is out of the house

- **Hume's voice services are retired, so everything here that used them is gone:** both connections, the wait for a reading that never came, the key slot, the tone button on a call, and the setup docs.
- A call starts listening right away the first time too. It used to stop and wait for a choice about the tone button.
- The phone sends a call's sound once a second. With tone on it sent ten pieces a second, which is what used up the message limit.
- Old messages keep the tone reading they were saved with. A phone page from before this still works: its tone setting is ignored.
- **Delete a saved Hume key in the Integrations app, Secrets tab, before this goes live.** After it, the slot is gone and a saved key would stay in the database, unused and encrypted. A key kept as `HUME_API_KEY` in the house's `.env` isn't in that tab: delete its line instead.
- Needs a build of the house and a restart, and a phone build. No migration, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — calls: talk over them and they stop

- **Start talking while a companion is speaking and they stop.** It takes a little over half a second of talking, so a cough doesn't do it. What you said counts from the first word, and the rest of their answer stays in the thread.
- **They don't interrupt themselves.** The microphone hears their voices from the speaker, so a suspicion is tested first: their volume dips for a moment. If the sound in the microphone dips with it, it was them. If it stays, it is you. On headphones there is nothing to test and they stop sooner.
- **Your words are checked too.** If a recording turns out to be only what they were saying, nothing is sent. If it opens with a few of their words, those are taken off.
- **Laugh, or say "mm-hm", and they go on** from exactly where they were.
- **The phone looks at the microphone about a hundred times a second, and no more.** Each wake-up from the audio thread used to start another run of screen frames, so a call climbed to thousands of looks a second while the screen was on.
- If a phone is fooled by an echo twice in one call, cutting in goes back to a tap for the rest of that call. A tap always works.
- While they speak, the house gets the call's sound in pieces of five seconds and throws them away unless you cut in.
- Phone page only: a phone build, no restart, no migration, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — calls keep listening, and talk back like people

- **A quiet call listens for two minutes** instead of ten seconds, and every turn starts the two minutes over. Then two soft falling notes, and it pauses until a tap. Quiet stretches are thrown away every ten seconds and never turned into words.
- **Short answers count.** A "yeah" or a "no" goes through; a bump still doesn't.
- **Talking right after the chime is heard.** The phone measured the room while the chime was playing, which could set the bar too high for the whole turn. It now waits the chime out, and goes on measuring as the room changes, so a car pulling onto the highway doesn't keep a turn open.
- **A missed turn asks again by itself**, up to three times in a row. A bad key or a refused microphone still stops at once.
- **A voice clip that gets stuck is given up on**, and the call goes back to listening. The words are in the thread.
- **Companions know it's a call.** Words from the call screen now come with a note, never shown in the chat: this is a live voice call, have a real conversation, no lists. No limit on length. Typed and dictated messages are unchanged.
- The note needs a build of the house and a restart. The rest is a phone build. No migration, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — calls hold the line

- When the connection blinks, or a reply is being written in another room, a call used to stop with an error and wait for a tap. Now it says it is holding, and the microphone opens by itself when the line is clear. It asks for a tap only after 90 seconds.
- A drop while you are talking loses that turn. The call says so, and listens again.
- The rest of a reply is spoken even when it lands during a blip, or while the first part is still playing. It used to stay in the thread, unsaid.
- The microphone button stops a wait without hanging up, both while holding and while waiting for an answer. It stays paused until you tap.
- If nobody is writing and no answer comes for a minute, the call says so. A long answer still being written is never cut short.
- Words that never come back from transcription give up after 45 seconds.
- Phone page only: a phone build, no restart, no migration, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — calls stop cutting you off

- With tone on, a call sends about ten small pieces of sound a second, and the house counted each one toward its 120 messages a minute. After 12 to 15 seconds it refused your words, the end of your turn and the ping that keeps the line up, and the phone hung up. A call and the ping aren't counted any more. A recording keeps its own limits: 3,000 pieces and 25 MB.
- A flood of anything else is still refused, and now says so once in the house's log.
- A build of the house and a restart. No migration, no new phone page, no new Android app. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — Studio: how long a clip runs, and its quality

- **Length and Quality** show in Create whenever an OpenArt video model is picked, Animate this included. Until now neither was sent, so every clip came back at the model's own default: 5 seconds on most, often at 480p or 720p.
- Each model shows only what its own OpenArt form offers. What is on screen is what is sent, and the last pick is remembered. Another model without that length takes its nearest one.
- The price under Generate is OpenArt's own, for exactly that length and quality.
- When OpenArt won't make a length and quality together (Veo 3.1 and HappyWan at 4K), the page says so and Generate waits for another pick.
- The house waits longer for longer clips: 15 minutes up to 10 seconds, 25 for 30 seconds, 40 for a minute.
- The house refuses a length or quality a model doesn't offer before anything is uploaded or paid for. Nothing picked still means the model's default.
- No migration, no new package. A build and a restart. Smoke card in docs/MANUAL-TESTS.md.

---

## 2026-12-31 — Sessions and Usage count every engine

- **The Sessions page follows Claude's warm session.** It never said when it opened, so the page stopped the day a house moved to Claude, and the last open card went on collecting every Claude turn in its room. Each warm session has its own card now.
- **A session that serves every room is named by its dates and lists its rooms:** "Claude · Dec 21 to now", with how many turns each room took.
- **Usage counts what a Codex turn spends.** Turns on Codex used to come in as nothing.
- Needs a build of the house and a restart, and a phone build. No migration.

---

## 2026-12-31 — several toys, and the remote until you take it back

- **More than one Lovense toy at a time, and most models.** The app goes by what each toy says it can do: vibrate, thrust, turn, oscillate, finger, pump. A play moves all of them or names one. STOP reaches every motor of every toy, and "Stopped" is only said when each of them answered. The list is in [docs/TOYS.md](docs/TOYS.md).
- **Control has no timer any more.** Your companion keeps it until you take it back. STOP, `red`, closing the app and a dropped connection still end it, and every play still ends by itself.
- **They may play when you haven't just written**, in the turns they already have: the house's wakes and the impulses they set themselves. No new schedule. What they start by themselves is at least 10 minutes apart, from the end of one play to the next; answering you never waits.
- **Saved patterns fit every toy.** Your companion names moves of its own and plays them again by name. One made for turning turns on a toy that can, and plays on what the others do first.
- **Fixed:** one lost Bluetooth answer could end a whole play a few seconds later.
- Needs the Android app 1.31. An older app keeps working as it did, with one toy and its timer.

## 2026-12-30 — toys, from the phone

- **Companions can play now.** One go composes something that rises, waves, teases and carries on by itself on the phone, until you stop it, they change it, or your limit runs out. Each message you send lets it go on.
- **A page you can draw on.** It wears your own theme's colors. The level is drawn as a stroke of light, what comes next is there in pencil, and a small orb of light rides the tip. Take control and draw on it with your finger. Keep what you like as a sketch, and play it again.
- **STOP is a small pill** you can drag anywhere, in your theme's colors. Typing red, alone, in any chat stops everything too.
- Needs the app 1.30. It installs over the one you have, and downloads under your companion's own name.
- **Your companion can run your Lovense toy from your chat**, over Bluetooth from the Android app. Switch the toy on with the app open and it connects by itself; one tap on Android's prompt gives them control for a few minutes. No code to scan, no second app. Your limits, every end time and STOP are on the phone. [TOYS.md](docs/TOYS.md) has the rest.

---

## 2026-12-30 — GitHub's code scanner, read line by line

- Searching your messages for something with a backslash in it (`C:\houses`) finds it now.
- Sticker packs can only ever write or delete inside their own folder.
- The code that pairs the Theater's Ear is picked evenly, and two fallback ids no longer come from a guessable random number.
- Hidden script text in a loosely written ebook no longer shows up in the book.

---

## 2026-12-28 — moving in

- **A new house opens on "Who's moving in?"** Paste each companion's instructions or add their files (or one file for all of them), add faces and your name, pick a look, and they say hello first, on your own engine. No file to open. Your place is kept on the house, so the phone and the laptop agree. A house you have already talked in never sees it.
- Instructions go into `CLAUDE.md` word for word. If yours already has your own words, a copy goes to `data/claude-md-backups/` first.
- The bells wait until the move-in is done, so the first thing you hear is their hello. If the engine isn't signed in, the screen says so and shows the fix.
- A companion's photo can go straight to their Studio references for selfies.
- **A new Home for new houses:** "Welcome home", who's there and the last thing they said, and the apps you kept. Houses that were already lived in keep their Home as it is.
- **The house tour.** After the first hello, or from Settings → Apps in your house: the Studio, surprise selfies, bringing in old chats and getting it on your phone first, each with a button straight to its screen, then one card per app with Keep it and Not for me. It says which ones need a key and walks you to it. Save my spot stops anywhere, and Home offers to finish it. Every word is in `packages/shared/src/house-tour.ts` and `house-words.ts`.
- **One switch per app**, in Settings → Apps in your house. Off takes an app off Home, out of the drawer and out of search, stops what it does on its own, and closes your companions' way into it. Nothing in it is deleted. Every existing house starts with everything on. Messages, Companions, Memory, Agent, Integrations, Settings, Status, Files and Studio are always on.
- **The Journal works without a brain.** A house with no brain connected keeps its companions' journal in the house itself. Connect one later and the old entries stay and still show. Companions can finally write in it on their own: `journal_write`, `journal_read`, or `sc journal`.
- **They can write in Letters and Field Notes now.** Companions can write you (or each other) a letter, open now, when you choose, on a date or at a place you saved, and read the ones you write them: `letter_write`, `letter_read`, `letter_open`, or `sc letter`. They can leave a line or two about the day in Field Notes: `field_note_write`, `field_note_read`, or `sc fieldnote`. A letter to a name nobody in the house has is refused, since a letter can never be changed.
- Companions are told about the apps that are on, one short page each (`packages/shared/src/house-apps.ts`), instead of one long list. Two Places commands they were told about never existed; they're gone.
- A house with no brain connected is never told it has one.
- **A brain saved in the app now reaches your companions.** Its address and key in Settings used to turn on recall and the journal only. Now every engine gets the brain's tools too, with no restart. One you added yourself as a server still counts first.
- What companions are told about the brain is true for any house now, and for the engine they're on.
- Changing the instructions during move-in always starts them fresh, even if the house restarted in between.
- X-Ray shows and saves the `CLAUDE.md` and memory files the house really uses, wherever it was started from.
- The weekly Open Threads bell ships off. It swept a board most houses don't keep; turn it on in Schedules if you do.
- Read-aloud no longer changes voice at an emoji in the middle of a sentence, and old messages keep their voice after a rename. A `Name:` inside code no longer splits a bubble.
- **Shared replies show under the right names.** A house set up under its first companion's name showed every shared reply as that companion's. It is put right once, the first time the house starts after this update, old replies included.
- With one companion in the house, their replies always show their name and face, old ones included.
- Moving in names anyone whose box is still empty before going on, and their first hello shows as just their words.
- **Bringing in ChatGPT chats keeps more of them.** Voice messages come in as their written-down words. Edits and regenerated answers you left behind are kept too, as a chat of their own beside the first, titled "(earlier versions)". A chat whose file lost its place is read back instead of cut short, and the screen says what was left out and why. Bringing the same export in again adds only what was missing.

---

## 2026-12-23 (part three) — the Artifacts drawer grows up, Gemini and Mage in the Studio, messages that wait for signal

Things you'll notice:

- **The Artifacts drawer has a memory, a voice and a toolbox** (migration 082). A page your companions make can save and load its own data (`window.house.save/load`), send a line to chat after you say yes, and play your house audio. Pages can use icons, charts, Tailwind, three.js, d3, Tone.js sound and confetti, all kept in the house (stock them with `node tools/drawer-tools.mjs`). A page made in chat shows as a card you tap open. Companions get `artifact_guide`, `artifact_list`, `artifact_show`, `artifact_make` and `artifact_update`; nothing they hold deletes a page.
- **On Set.** Improv gets its own room in the Library: a take is dealt as a call sheet (where, who, the twist and the props), your companions play it line for line, and "Cut!" ends it with a curtain call. The Library also folds away the shelves you aren't using.
- **A sound on a companion's Window** (migration 083). In the Studio gallery, Use sound puts a sound on a companion's profile clip; tap the speaker on their card to hear it.
- **An outbox.** A message sent with no signal waits on the phone, shows as pending, and goes out by itself when the connection comes back.
- **Seen checks say what they mean.** One check: the house has your message. Two checks: a companion has answered after it.
- **Your face has one home.** The avatar in Settings and the photo on your own contact card are the same picture now (your speaker profile), so they can't disagree.
- **Rooms.** Home can't be archived until another room is made Home. Archiving or deleting a room moves its pending timers, armed triggers and watchers, and open promises to Home first, so nothing waiting is lost. Deleting the Treehouse gives you a fresh, empty one right away.
- **Doubles & Dice rolls a real d20.** The die tumbles and lands on the number the house rolled (with a sound, and a small knock on the landing), and nothing spoils the result before it lands. The round timer buzzes at 0:00, or sends a notification when the dice screen is closed.
- **Who your companions are, written once.** A shared turn now reads every companion card on the house's brain, on every engine. If you put the two marks `<!-- cards:start — written by the house from the companion cards; edit the cards in the app, not here -->` and `<!-- cards:end -->` in your root `CLAUDE.md`, the house writes the cards between them at boot and on every card save. Without the marks, nothing in your `CLAUDE.md` is touched.
- **Opus 5.6 and Sonnet 5.6** are on the model shelf.
- Long rows (Studio controls, Command Center) scroll inside their cards instead of running off the screen. Turning push off in the Android app really stops it.

Studio:

- **Gemini** (through the Antigravity CLI on your own machine) gets the current model ids, so the phone and the house agree, and it can now read the reference and setting pictures it's handed. Each house runs it under its own Antigravity sign-in. The terms as read on 2026-12-23 are in `docs/notes/antigravity-terms-2026-12-23.md`.
- **Mage** is a new Studio engine. Each house adds its own Mage API key under Keys (it is only ever sent to api.mage.space); renders are paid in that account's Gems, and the picker shows the live model list, the price and the balance before you tap.
- OpenArt's chat tools sign in with the same Codex pass the Studio uses. A double tap on Generate sends one paid run, not two. The Studio keeps watching its jobs after one failed check, a network blip while waiting on a paid OpenArt run no longer loses it, and a job keeps OpenArt's run id so a restart can say where to look. The OpenAI picture monthly budget now counts real spend and trips when it's reached.

Reliability and speed:

- One failing step in the house's 60-second tick can no longer crash the house.
- Read-aloud, balance and voice-note calls stop waiting on a provider that hangs. A chat picture cut off by a restart no longer leaves a "generating" bubble forever. The login guess limiter is actually plugged in.
- The phone opens on a startup script about a third the size: app screens load the first time you open them (and are fetched quietly in the background a few seconds after start). A reconnect reads only the messages it missed; loading older messages no longer redraws every bubble; a custom accent or text colour no longer rebuilds every bubble while a reply streams; the Studio job tray stops asking while the app is off screen. The thread list reads its previews in one query.
- The memory monitor stops rewriting its 1 MB trace file every 15 seconds. Deleting a thread also clears its roster, sessions, leases and read-aloud audio.

For builders:

- **`npm run backup`** makes a backup that is safe on a running house (the databases copied online, plus the files and settings), and **`npm run backup:verify`** proves a backup restores. `docs/CLOUD-DEPLOYMENT.md` has the backup and a tested restore, step by step.
- **Advisory tests on GitHub.** `.github/workflows/tests.yml` runs the type check and every workspace's tests on pull requests and from Actions → Tests → Run workflow. It never blocks a merge. Failures already on main go in `.github/known-failing-tests.txt` (empty in this edition; add any your first run shows).
- **Tests never write into your `data/` folder.** Under the node test runner the house's data folder is a temp folder, removed on exit.
- Migrations 082 and 083 are new; 080-081 stay reserved numbers in this edition.

## 2026-12-23 (part two) — the Android app builds from your own GitHub

- **Phone APK button.** `.github/workflows/phone-apk.yml` is in: fork the house, set `PHONE_SERVER_URL` (and, if you like, a signing key and Firebase), then Actions → **Phone APK** → Run workflow, and install the APK from the run's artifacts. See `docs/ANDROID-APP.md`.
- **The app no longer carries Spotify's kit.** The native Spotify wake and the song-drop push are out of this edition's Android app (its build pointed at a Spotify file that was never in the repo, so it couldn't build). The Spotify screens in the app are unchanged; the wake button simply doesn't show in the app. Push notifications go through the push plugin's own service again.

## 2026-12-23 — GPT-5.6 Sol and Terra retire, tar holes closed, two message fixes

- **GPT-5.6 Sol and Terra are retired** (OpenAI shuts them down today). They're gone from every model picker, with named successors: Sol → GPT-6.2 Sol, Terra → GPT-6.1 Terra. A saved pick on either one (a thread, a lane, a helper, the Studio) now runs on its successor and says so loudly in the log, so nothing goes cold. Saved values are never rewritten for you: pick a new model when you like. GPT-5.6 Luna stays.
- **tar 8.1.12**, closing its high-severity advisories (pinned through the packages that pulled in the old one).
- **No more lost messages on the Codex lane.** If a message you sent never reached the lane (a turn failed or was cut short first), the next turn carries it, marked as missed, so the companion answers it instead of only your newest line.
- **Recaps name the right person.** The session handoff and night-close recaps used to print every non-companion line under your name, including friends on Discord and house notices. Now only your own messages carry your name; a Discord friend reads as `name (Discord)` and a house notice as `House`.

## 2026-12-21 (part two) — Classic retires

- **Classic (the old Svelte app) is gone.** Every Classic page already lives in the React app, so `packages/frontend` and the Classic-only example themes are removed, Classic is out of the workspaces and the build, and an old `/classic` address now lands on the front door. This also clears the Dependabot alerts that came from Classic's old SvelteKit. `scripts/restart.sh --frontend` and `scripts/tag-stable.sh` now mean the phone app. If you run `npm run dev:all`, it now starts the backend and the phone app.

## 2026-12-21 — Studio Sound, replies that don't get lost, mood rings, window clips, Doubles game rooms

- **Studio Sound.** The Studio has a **Visual | Sound** switch. The Sound side opens straight into a row of workspaces:
  - **Music**: songs and instrumentals on OpenArt, or **ElevenLabs Music** with a free, editable section preview before you pay.
  - **Voices**: **Say it** (text to speech) and **Change it** (the voice changer) in your companions' chat voices, plus **Design** (a new voice from a description, or a remix of one you have; you hear three previews and save the one you like), **Dialogue** (several voices in one take) and **Hide** for Studio voices (hiding never deletes anything from your ElevenLabs account). Voices use the ElevenLabs key the house already keeps.
  - **Effects**: sound effects on OpenArt or ElevenLabs (held to 0.5-30 seconds).
  - **Video**: add music, effects or both to a video, **Dub** it into other languages, and set **Timing** for when sounds land. Separate tracks wait in a Tracks drawer.
  - **Lab**: clean a voice, split a song into parts, speech to text, and timed lyrics with a captions file.
  - **Library**: one gallery for both sides, with a sound player and a live waveform, hearts and a Favorites chip.
  - Every tool has an info sheet. Costs show as an exact quote or a dashed estimate, and each take keeps what was really charged. **Audition** can make short samples for the idea tiles, and voices you can pick show ElevenLabs' free preview. The wand writes up sound prompts too.
- **Replies that don't get lost** (warm Claude lane). A long tool call no longer gets the turn aborted as "hung", and a watchdog abort never reads as your stop. A turn that timed out stays owed, and its late reply lands in the thread it was asked in, even when it arrives in pieces. The owed list survives a restart, and a restart mid-turn doesn't repeat what you already saw. A line written after a turn's final reply arrives as a follow-up instead of vanishing. A message you send while a wake, bell or watcher turn is running waits its turn as a real message, not a side note.
- **Fresher status.** A Command Center save (yours or a companion's) clears the companions' cached view of your status, so they see the change right away.
- **Mood rings.** A companion's avatar ring wears the colour of their current mood, with a soft glow, in chat, the home strip, room tables and the Treehouse (their own colour when no mood is set).
- **Window clips** (migrations 078 and 079). A companion's profile header can loop a short muted video clip (mp4 or webm, up to 25 MB) over their photo: set it in the Companions app. Four more clips can be set by time of day (morning, afternoon, evening, late night), with the any-time clip as the backup. The photo stays when there is no clip or reduced motion is on. Phone number fields are gone from the profile card. 066-077 stay reserved numbers in this edition.
- **Doubles & Dice game rooms.** Each game gets its own room, shown as a rail right under the dice (like the Fleet Room), with a box to talk back. Rewards and scavenger-hunt photos land there, so the game stays out of your chat list.

## 2026-12-15 — Doubles & Dice, Portals, artifacts the companions can make, the Ear on YouTube

- **Games, a smaller arcade.** The solo arcade games are gone (Ping, System Sweeper, Pulse Glide, Signal Landing, Core Defense, Firewall Breach, Passcode), along with their saved best scores in Setup Sync. The Fleet Room (Battleship) and the Card Room stay.
- **Doubles & Dice** (migration 064). Body doubling as a game, in the Games room: three rounds with one of your companions, all of them, or a human friend (then the house hosts as game master). Each round you do a real task on a timer, then roll a d20 for a reward that lands in real life: a surprise picture, a dare, a creature, a scavenger hunt you answer with photos, and more. Everything posts into your chat and the companions answer there. A bag keeps saved-for-later tokens and loot-drop keepsakes.
  - **Faces 1-13 are yours to fill in.** They ship as blanks ("Your face 1"…); tap **Edit your table** in the dice room to write your own rewards (up to 40 characters each, empty goes back to the blank, **Reset to blanks** clears them all). 11 (Swap) and 14-20 are the dice's rules and stay fixed. Write "Loot drop" or "Scavenger hunt" on a face to bring that game piece with it. Saved in the house config (`doubles.faces`), `PUT /api/doubles/faces`.
- **Artifacts the companions can make.** A localhost door (`/api/internal/artifacts`) and `sc artifact list | show | make | update | shot` let a companion put a new artifact in the drawer or change one, signed with their name; nothing deletes. An artifact can be a React component named `App` or a whole HTML page. `shot` takes a phone-sized screenshot of it with a headless browser (`tools/artifact-shot.cjs`, needs Playwright; set `ARTIFACT_PLAYWRIGHT` if it isn't where Node can find it).
- **The Ear on YouTube** (extension 0.2.0). The Theater's subtitle helper now listens on YouTube videos and live pages too (click CC on the player). Reload the extension folder in `chrome://extensions` to pick it up.
- **Home glass.** Home widgets, the Soundtrack pill and the status sheet wear the same glass as the rest of the house. Status quick tags gain need space, need help, distraction, spice and hold me.
- **Portals** (migration 065, new Portals app). Save the places that matter to you (name, centre and radius; Home is a kind of place). While the app is open and Portals is switched on, your phone notices when you seem to have arrived at or left a saved place and asks; only what you confirm is stored (which place, arrive or leave, when), never your position or a trail. One switch turns it all off. Each place can carry triggers with your own words: every arrival, every departure, the Nth visit, or the first visit on or after a date. Companions see your places by name only (`sc places list`, the `places_list` tool), never where they are.
  - **Letters that open at a place.** A letter can be sealed to a saved place, to open on your first visit there after it was written, or on the Nth. When it is waiting, the arrival card's button opens that exact letter.
  - **Portals works in the app.** While the app is open it notices when you reach a saved place and offers the visit (and any letter waiting there). Background notices with the app closed need a native app build, which the public house doesn't ship yet.
- **Pigeon Post** has a page: [docs/PIGEON-POST.md](docs/PIGEON-POST.md) explains where it lives and how to add it.

## 2026-12-11 (part two) — glass borders, button clicks, a picture library, Face transplant and Smash & Mash

- **Glass borders.** The glass edge can be solid, dashed, dotted or double, and a texture can blend into the glass with a blend mode of your choice. A **border picture** can be laid along the glass edges like a frame; Reset keeps it, and shared `.bllook` files carry it (plus the new border and blend settings). The frame never moves floating buttons or menus.
- **Theme picture library.** Pictures for the glass texture and border live in one library (`/api/theme-assets`, files in `data/theme-assets`, no migration) with size and count quotas, and a picture the synced setup still uses can't be deleted. The pickers show one small square of the current pick with Change, Upload and Clear; the library grid opens on tap.
- **Button clicks** (Settings > You > Sounds). Twelve click sounds to choose from, tap one to hear it. **Off until you turn it on**; the House sounds switch above it silences everything.
- **Spellbook, Face transplant and Smash & Mash.** On the drop screen, besides Cast it: **Face transplant** keeps the dropped picture (pose, art style, makeup, hair, background) and paints up to three chosen faces into it, from your drawers or a one-off upload, with an optional who-goes-where line and extra edits; **Smash & Mash** blends two pictures into one new one. Neither wears a look, and the result takes the dropped picture's shape.

## 2026-12-11 — Studio looks and drawer words, slash commands, GIFs, small pictures

- **Studio, words for a drawer** (migration 063). Each reference drawer can hold a short written description. In Create, a cast person can be sent as words instead of photos: their description goes under the scene and their pictures stay home.
- **Studio, one shelf of looks.** Looks have their own place in the Studio, shared by Create, the Spellbook and chat pictures, and the default look really is the default everywhere. The Spellbook's look picker is one small chip that opens into the look tiles, like Create's.
- **Studio, the prompt game, a preview and Enhance.** The prompt game turns a few words into three different prompts to pick from, a preview shows exactly what will be sent, and Enhance fills in the scene while leaving the style to your look.
- **Chat pictures and looks.** A Studio setting (`image_gen.chat_wears_look`, on by default) decides whether pictures made in chat wear the default look; `sc image --look <id>|none` and the `look` field on the image tool pick per picture.
- **Generate** stays in its working state after a tap, so one tap is one picture.
- **Small pictures.** Gallery tiles, rails, chat bubbles and drawer pictures get a small copy (256, 480 or 768 px wide), made once and kept in `data/thumbs`; the full viewer and every save still get the original.
- **Slash commands know their lane.** The palette reads which engine a thread really runs on. On the warm Claude lane `/clear` and `/compact` recycle the session (refused mid-reply; `/compact` says plainly it is a fresh session carrying the last stretch), `/status` and `/cost` show the lane's real numbers, `/mcp` lists the servers it launches with (names only, never a URL or key), and `/subagents` shows helper models. `/model` writes the thread's own setting. Commands that only work elsewhere say so instead of pretending.
- **GIFs.** A GIF sent from the phone picker is opened and seen (Giphy and Tenor links only, size and time capped, every redirect hop checked before it is followed). A bubble that only mentions a GIF keeps its words, and words after a GIF link stay.
- **Discord.** When someone's quick messages are folded into one batch, a tag in a later message still summons the companions.
- **Library.** A chapter that opens with its own title shows it once. On a book opened to the companions, a margin note may wait on a page ahead of the reader until they get there.
- **Status.** A late reply to a guest's turn never changes the Status widget.

## 2026-12-05 — the Familiar House, Discord pictures, hold-to-save

- **The Familiar House** (migrations 057–062). A home for the household's familiars: small creatures that live in the house between visits. Each has a body that reacts (hunger, sleep, joy, calm, trust and more) on a house tick, a room of its own, care actions with reactions, and a diary. It arrives empty; move your own familiars in with `sc familiar add` (see TOOLS). There is **no neglect**: a familiar never sickens, sulks or loses trust because nobody visited; it gets on with its life and is glad when you come back.
  - **Faces.** A portrait from anywhere (Studio, gallery, upload) and an optional looping clip to watch them play.
  - **Eggs.** Eggs only ever get warmer: the owner, the companions and the familiars all warm them, and a ready egg waits for the owner to hatch it. Hatching dreams up who is inside and paints a portrait; the owner names them.
  - **Shiny things.** Familiars pick up words they overhear, find trinkets, keep a hoard, and leave gifts for the owner's cabinet; gifts go both ways.
  - **Keepers and games.** The companions can be keepers, with tug and Crooked Dice, and each familiar keeps a game of its own.
  - **Each other.** Familiars form bonds, visit one another, and squabble over a contested treasure.
- **Discord pictures.** Every Discord picture goes through one module: opened safely, in parallel, kept small, and never holding up a message. Tool results can carry pictures on every lane; text-only router models get none.
- **Discord emoji.** Repeated emoji come through whole, and hand posts (`sc discord send`) draw real emoji.
- **Hold to save.** On iPhone, holding a chat photo or Spellbook render brings up iOS's own Save menu; Spellbook renders save by holding them, and gallery pictures honour `?download=1`.
- **Guest turns** no longer change the Status widget.
- **New apps join the end of the home grid**; an arranged order never moves.

## 2026-12-02 — Studio, Discord, rooms, library

- **Studio, OpenArt live.** The OpenArt model menu reads OpenArt's live catalog: a model sheet with Pictures / Video tabs, NEW badges, starred favorites first, the plan's credits and a cost line on Generate, video tiles that play, and **Animate this** on gallery pictures. OpenArt needs a one-time `codex mcp login openart` on the house (see GETTING-STARTED, Step 5); until then the sheet says it isn't signed in. The Gemini (Antigravity) engine stays.
- **Studio, settings and props.** Each drawer chip cycles person, then setting or prop, then off, in Create and in Spellbook's Who's in it. Up to three settings ride as their own labelled references and never take a [Character N] seat.
- **Discord.** The operator's public-space rule rides every DM with anyone else, not just servers. A friend's DM always gets its own room. Custom emotes in companion replies draw as pictures in every bubble.
- **Packing for this room** (migration 056). A thread's ⋮ menu lists the per-message context a room can leave at home (life status, mood, presence, device, statuses, promises, last session, watchers, digest, skills, stickers, reactions). Untouched rooms pack everything.
- **Triggers.** One-time triggers that fired more than a week ago leave the lists; pending ones and watchers always show.
- **Library, read ahead.** A per-book switch lets the companions read every chapter at their own pace; each one's place shows on the shelf card, and words past the owner's place come back flagged so they stay unspoiled. `sc library read --reader <slug>` keeps a companion's own place.

## 2026-11-26 — security hardening

- **Internal routes on a port of their own.** `/api/internal` and the Command Center MCP (`/mcp/cc`) now listen on a loopback-only port, `server.internal_port` (default 3012, env `INTERNAL_PORT`), that nothing fronts. The public port answers those paths from this machine with a 410 naming the new port. `tools/sc.mjs`, the chat tool belt, the lanes' hooks, the Codex contract and every turn prompt use the new port. **Upgrading:** port 3012 must be free on 127.0.0.1, and a `command-center` entry in `.mcp.json` must point at `http://127.0.0.1:3012/mcp/cc`.
- **A house with no password answers only its own machine.** It will not start on `0.0.0.0` or a network address, refuses anything that came through a proxy or tunnel, and answers only `localhost` plus private-network names listed in `cors.origins`. **Upgrading:** a house reached from another device or through a tunnel needs `auth.password` set.
- **Cross-site requests are refused** (Sec-Fetch-Site, Origin as the fallback), on loopback too when a password is set. `security.csrf_mode: report` logs instead.
- **Forwarding headers are trusted only from a proxy on this machine** (`trust proxy` is `loopback`).
- **Keys are write-only from a client** except the few a page shows (ElevenLabs, Giphy, Cortex, Lovense, voice IDs), and the settings views no longer carry stored keys. The generic settings door refuses keys, security switches, auth and program paths.
- **Keys sealed at rest.** Saved keys are encrypted in the database under `~/.config/bytelight/secrets.key` (or `BYTELIGHT_SECRETS_KEY_FILE`), made on first start; existing plain keys are sealed then. **Upgrading:** back up that file with the database.

## 2026-11-24 — the house kit on a Claude CLI lane, and follow-ups that listen

- **The house kit, as real tools.** A Claude CLI lane now holds the house's own tools (voice notes, images, canvases, reactions, stars, timers, impulses and watchers, the wake schedule, Telegram, core memory, the library, status, follow-ups, search and the rest) as `mcp__bytelight__*` tools, loaded every session, instead of reaching them only through the `sc` command line. The lane names itself when it connects, so a tool call lands in the chat that lane's turn belongs to (never in whichever chat Codex is working in), a thread-bound tool with no turn running is refused, and a guest's turn reaches the kit as a guest. The kit's credential is referenced by env name, never written into the lane's config. A session that names no lane (the Codex app-server) behaves as before.
- **Follow-ups that listen and close on evidence (migration 049).** Intentions now come in two kinds: a companion's own choice to check back on something (`promise`), and a loose end the operator mentioned that the Archivist hands to the companion best placed to check in (`loose_end`). When one comes due, the companion gets a note (not evidence anything happened), reads the room, and either checks in once in their own voice or closes it. The Archivist can file, update, resolve or cancel follow-ups, but resolve and cancel only pass when the operator's own words from that batch are quoted; time passing is never a reason to close one, and work or build to-dos are never filed as follow-ups. Reworded duplicates land on one row, the per-turn context is lean (a count, the ones waiting on an answer, and how to file), and anything still pending a week past its time goes to rest.
- **New belt tools and `sc` verbs:** `list_intentions`, `defer_intention` and `resolve_intention` (with `sc intention list | defer | resolve`).
- **The status fallback.** A follow-up waiting on a Busy/Away status that never came can still come due once the operator is around, the house is free and it has waited long enough, but only one per gap window (oldest first), so a backlog drains one at a time instead of arriving as a flood. A deferred follow-up waits for its new time even on this path.

## 2026-11-24 — one glass for the whole house, a Closet for your looks, and a Mind console

- **One glass for the whole house.** Every surface (chat, cards, sheets, the dock) is made of the same glass, and a Glass card in Settings drives it: tint, opacity, frost, border, glow and text-on-glass. Frost 0 keeps the tint, chat chips stay readable on any wallpaper, and an optional painted frost uses one blurred still of your wallpaper instead of live blur.
- **Texture mode.** Upload an image and it becomes the glass everywhere, faded to your chosen strength, with a fit setting.
- **The Type card.** Real fonts by role (titles and text, with optional overrides for messages and more), your own font uploads, and guard rails so a font that won't load says why. Fraunces now ships with its OFL license file.
- **Moving wallpaper.** A video, GIF or animated WebP can play behind the house; your still picture and slideshow stay saved underneath.
- **The Closet.** Save whole looks and swap between them like outfits, share a look as a `.bllook` file, and import looks other people send (off by default; imports are checked so a look can never carry anything but look settings).
- **Your logo and nameplate** on Home and under the lock-screen clock, and as the tab icon where the browser allows.
- **Settings.** Appearance is grouped into three collapsible sections (The Look / You / Home & Lock), Live Preview gets its own framed square with real dock icons, a text colour pick, and **Apply is the real save**: leaving Settings with changes asks first, and Discard puts back exactly what you had.
- **App-settings sync.** Your look, house settings, fonts, Closet and moving wallpaper follow you to another device through the house (new `/api/app-settings` routes). Look files stream from disk, can seek, and are never served as a page on the house's address.
- **Memory history.** Every core-memory block keeps what it said before a destructive write (migration 052): see earlier versions, restore one, and bring back deleted blocks from the Memory screen.
- **The shelf.** A block can be kept "on the shelf" (migration 053): it stays out of the session document until a companion opens it with `core_memory_view` (scope + label, or `sc memory view <scope> <label>`); the core memory lists what is on the shelf.
- **A page about the person.** The house always keeps a shared `human` block, and the Archivist knows what belongs on it.
- **Archivist proposals go to the companions.** The operator can still read, file or drop any of them, but is never a required approver, and unclaimed proposals stop waiting in the Review list.
- **Self-knowledge.** Accepted entries can ride in the session document beside the memory blocks (off by default, a switch on the Self-Knowledge screen), and a `self_knowledge` belt tool lists, proposes, accepts and dismisses entries.
- **The Mind console.** The Mind app becomes a console with rooms (recent, search, feelings, entities, threads, journals, patterns, tensions, proposals, knowledge, identity, soul, dreams, health and more) onto the companions' external brain. Its buttons wait for the brain's real answer, isolated things can be linked or deliberately left alone, and two hand-pressed sends put a brain thread on the Command Center or a feeling, note or journal entry into the home chat as a quoted card.
- **Files.** The orphan check looks for a file's id in every table, not a fixed list, so "Clean orphans" never deletes a file a newer feature still uses.
- **Fixes.** A Bells save the house refuses now says so; a picked photo is never dropped in silence; and the GIF maker's *Make it fit* squeezes an over-limit render under Discord's size limit.

## 2026-11-18 — the Spellbook: drop a picture, cast yourselves into it

- **The Spellbook lives in the Studio.** Drop any picture and the house reads it as a *spell*: the scene, the pose, the light, the wardrobe, with the people written as `[Character 1]`, `[Character 2]` so anyone can step in. Pick a cast from your reference drawers (up to four) and it renders with your faces in it. Every cast is fitted to the people actually in it, one reference picture each, so parts and wardrobe land on the right person, and a recast with more or fewer people rewrites the scene for all of them.
- **A wall of spells.** Search, filters (All, Mine, Community, Not made) with counts, a tag strip, a queue so you can line up a few renders and walk away, *Surprise me* for a forgotten one, and share cards for a finished render.
- **Looks.** Style boards that ride on any render: a recipe in words, up to six style pictures (sent to the engine as style only, never as people), favorites with a star, and a default look. The old Create presets are now starter looks you can edit or delete, and Studio Create picks from the same looks.
- **Vaults.** Bring an old prompt collection in as spells: a community prompt archive in markdown (each prompt credited to its author) or your own Notion image-prompt database (set the `notion.token` and `notion.spellbook_db` secrets). You see a dry run first (new, duplicates, couldn't parse), nothing lands until you confirm, and importing twice never doubles anything. Afterwards the house rewrites named people into `[Character N]` in the background and keeps the original words on every spell. Your vault files stay in your house's `data/` folder.
- **Companions can use it too.** Chat tools and `sc spellbook search | surprise | cast | read`: find a scene, pull a forgotten one, cast it with whoever, or read the picture you just dropped and cast it. Renders post into the chat and pin to the wall.
- **Retired Codex models leave every picker**, and the render and spell-reader fallbacks point at a model that still answers.

## 2026-11-15 — the Theater: your companions on the couch for movie night

- **The Theater.** Start a night from the phone, run the clock, and your companions sit on the couch with you while you watch. They react on their own at beats (the Mouth), answer when you talk to them, and the couch draws the chat's own bubbles. "Next one" or the Next episode button starts the next episode; "Let them react" is set on the start form. Tap the slate to fold the clock and give the couch more room.
- **Subtitles find themselves.** The start form looks up a night's subtitles as you type (OpenSubtitles). Add an `OpenSubtitles API key` in Settings → Keys to turn it on (see `docs/KEYS.md`).
- **Computer nights and the Ear.** Watching on a laptop instead of the TV? `packages/theater-ear` is a small Chrome extension that hears Netflix and Hulu captions and sends them to your house, so the couch follows the show live. Set your house's address in `lib.js` and `manifest.json` first (see its README).

## 2026-11-15 — warm lanes survive a restart, the Nook keeps reading, one emoji note

- **Session resume for the warm Claude lanes.** Restarting the backend, changing a lane's model, or a first watchdog kill now reopens the lane's own conversation instead of building a cold new one. Lines that arrived while a lane was down are re-sent as whole fresh turns, never lost. Handover and turn watermarks survive a restart, a stale session id falls back cleanly, the last lines a crashed CLI wrote to stderr are kept so an exit can be explained, and memory walls that moved while a room was held are handed over in one note. See `docs/SESSION-RESUME.md`.
- **The Reading Nook's audiobook keeps playing across the whole phone.** Leave the Nook and the book keeps reading, with a slim now-playing pill. Sleep timers pause the book instead of closing it.
- **An emoji sent as a picture isn't also pointed at as a file**, so a companion stops getting the same custom emoji twice.

## 2026-11-15 — every engine sees your stickers, and the API lanes got real hands

- **Stickers and custom emoji reach every engine as pictures.** They're turned into images before the house picks an engine, so a companion on OpenRouter, Codex or any other lane sees what you sent, not only the Claude SDK lane. Big still stickers are resized to frame size on the way in.
- **Sticker names with extra underscores aren't dropped anymore.** A ref like `:pack_heart_hands:` tries every split and finds the sticker instead of quietly skipping it.
- **API-engine companions got the house kit:** canvases (open, update, read, list), reactions on your messages, wake bells, timers, stars, impulses and watchers, Telegram, and the memory backfill switch. Same kit whichever engine you choose.
- **Claude CLI lanes load the house's `.mcp.json` servers** next to their brain wire, so they get Command Center and anything else you've connected. A change to that file restarts the lane so it picks it up.

## 2026-11-08 — a guide for first-timers, and a companion file that actually ships

- **Getting Started rewritten for people who've never opened a terminal:** a 30-second glossary, how to open a terminal on each system, a checkpoint after every step, and a common-errors table, while keeping the Windows `better-sqlite3` fix and the existing troubleshooting.
- **`examples/CLAUDE.md` and `examples/bytelight.yaml` now ship.** An unanchored `.gitignore` rule was hiding both, so the setup wizard silently skipped creating a new companion's `CLAUDE.md`. The rules now ignore only the root copies, and the starter personality is a fill-in-the-blanks template.
- **README:** a pointer to the beginner guide under Quick start, and the Node requirement corrected to 22.19+ or 24.

## 2026-11-08 — songs with the app closed, faces from Discord, a slimmer home

- **The Needle.** A companion can put a song, album or playlist on the operator's phone even when the app is closed and Spotify is asleep: the house plays it directly if Spotify has an active device, otherwise it wakes the Android app with a data-only FCM push and the app starts Spotify. New `sc spotify drop` command and `POST /api/internal/spotify/drop`.
- **Android push.** The Android app gets its own notifications through FCM HTTP v1, beside web push. Credentials live in the secrets store under `fcm_service_account`.
- **Discord avatars.** Messages from Discord now save the sender's picture, and older messages without one are filled in once when the gateway logs in.
- **Phone home screen.** A slim Soundtrack bar (one-row Spotify player), a skinnier widget grid, and a centered dock whose quick picks scroll sideways. Sessions reads the house's real session log, and one crashed screen no longer blacks out the whole app.
- **Every lane carries the whole toolbox.** The API-key lanes and Codex over OAuth now get the operator's `.mcp.json` servers too.
- **Removed** `services/handoff.ts`, a half-built recap nothing called.
- **Docs.** Getting Started clones the right repository and uses the current file names (`bytelight.yaml`, `bytelight.db`, pm2 `bytelight`); the README's dead troubleshooting link now points at the guide's Troubleshooting section.

## 2026-11-07 — the phone, the Room, and two months of house

A large sync from the private trunk. Highlights:

### Added
- **The phone** (`packages/phone`): a React app and Android shell (built by the *Phone APK* GitHub Action, see `docs/ANDROID-APP.md`) with a home screen, widgets, lock screen, and an Apps drawer.
- **Shared package** (`packages/shared`): protocol, model list and helpers used by the backend, classic web UI and phone.
- **The Room**: with *A Lane Each*, every companion answers from its own Claude or Codex lane and hears what the others said in the same turn. Includes the Living Room, the Treehouse (companions talking to each other), and a model per companion.
- **Status**: companion status lines and moods, a status widget, a lock-screen card, and the operator's own status and quick tags.
- **Intentions**: companions file promises that have a when, and the Archivist catches promises made in passing.
- **Bells**: wakes you make yourself, owned bells, and spontaneous wakes.
- **Permanent Letters**, **Journal in the Mind**, **Notes**, **Field Notes**, **Weather**, **Radar**, **Artifacts**, **Games** (Memory Match, arcade games, the Card Room, the Fleet Room), custom emojis and packs.
- **Spotify**: a phone Spotify app through your own Spotify MCP worker (`workers/spotify-mcp`, `docs/spotify-worker-upgrade.md`).
- **Discord**: the gateway can do every Discord verb natively, plus trust levels for other people and bots.

### Changed / Fixed
- Archivist proposals, a compaction shelf, a thin-memory nudge, Claude login expiry handling, Codex thought cards, current Claude and Codex model lists, and many fixes for attachments, recall cards and queued messages.
- `npm test` now runs every package.

### Not in this edition
Some features from the private trunk are still being polished and are left out for now (their migration numbers are reserved).

---

## [Unreleased]

### Added
- **Bring in old chats, and read them back** — on **Memory → Blocks → Old windows**: choose a Claude or ChatGPT data export (the zip as emailed, or its conversations.json), Grok's data export, a Google Takeout of Gemini Apps activity, Copilot's activity CSV, or a Letta agent file (.af), or name a file already on the house's machine. A large export is sent in pieces, so it gets through a tunnel. See what is in it before anything is written (chats, messages, abandoned drafts left out, month by month), bring in all of it or one month, and watch it index in the background. Only the path the person kept is imported, word for word; running the same export twice adds nothing. **Read old chats** lists every chat brought in, newest first, with a chip per app and a search over their words, and opens one top to bottom. **Where the words live:** a house with a brain connected (Neuralis, history door version 3 or later) keeps them only in the brain, so they travel with it and are never doubled on this machine, and Read old chats shows what the brain already held; a house without one keeps them in `data/history-passages.db`. A brain that is set up but not answering stops the import rather than quietly writing to this machine, because the search index follows one home only. A message longer than the brain's 60,000-character limit is sent as linked parts with every word kept.
- **GPT-6.2 Astra and GPT-6.2 Sol** on the Codex CLI shelf and in the Studio's model list. They need Codex CLI 0.172.0 or newer (`codex update`); an older Codex is not told they exist.
- **Old windows** — pieces of imported chats can surface in your companions' turns, found by meaning in a local index (`data/history-index.db`) built with the house's own small model: one piece a turn at most, only a close one, never on a guest's turn or a wake, never twice in a session, labelled as history. Runs ahead of Cortex, so it works in a house with no brain at all. A switch on **Memory → Blocks** (`history.old_windows`) turns it off and shows how many pieces are indexed. Under it, **Bring in old chats**: choose a Claude or ChatGPT data export (the zip as emailed, or its conversations.json), Grok's data export (the zip, or its prod-grok-backend.json), a Google Takeout of Gemini Apps activity, Copilot's activity CSV, or a Letta agent file (.af) (or name a file already on the house's machine when it is too big to send), see what is in it before anything is written (chats, messages, abandoned drafts left out, month by month), bring in all of it or one month, and watch it index in the background. Read as a stream, one conversation at a time, so a large export never sits in memory whole. Only the path the person kept is imported; edits and regenerations they abandoned are left out. From ChatGPT, only what the person and the assistant said in the chat: system and tool messages, tool calls, hidden custom instructions and citation markers stay out. An export split into numbered parts is read whole. Gemini keeps no conversations, only activity, so its rows are gathered back into their chats by the chat link each one carries (rows without one become a chat per day). Copilot's CSV is gathered back into its conversations by name and read oldest first. A Letta agent's history is cut into a chat per day, keeping what the person said and what the agent sent them (through send_message, or directly), never its inner monologue, reasoning or tool calls. Words are kept on this machine in `data/history-passages.db`, and the index can always be rebuilt from them. Running the same export twice adds nothing. **Read old chats**, on the same card, lists every chat brought in, newest first, with a chip per app and a search over their words; open one and it reads top to bottom in the words actually said, with the searched words marked and the first of them brought into view. Reading writes nothing. Exports from other apps are named and refused until their readers land.
- **Living Room live remote dispatch (Slice 4C)** — the roster dispatcher now actually knocks on a remote companion node's full-turn bridge (`POST /api/living-room/turn`, shared `living_room_token` bearer) instead of logging a stub. The remote turn runs entirely on the remote node; its SSE stream (tokens, thinking, tool events) is relayed live onto our WebSocket wire stamped with `companionId` + `turnId` (the Slice 4A envelope), and the final reply persists under the remote companion's id. A dark or failing remote node logs and never harms the local turn; a stream that dies mid-turn persists what arrived.
- **Gentle core-memory diet loop** — a daily 04:15 routine and authenticated `POST /api/memory/diet/run` move at most 2,000 characters per over-budget block from mechanically dated, older-than-14-days entries into both Neuralis and the new lossless `memory_blocks_archive` table. Neuralis failure leaves the hot block untouched; freeform/undated blocks go to the existing proposals queue for human/companion review. Every successful move files a linked `memory.archive` receipt. Soft budgets default to 8,000 characters and never reject writes.
- **Weekly maintenance wakes** — two `routine`-category wakes now run Sunday nights and write only to files / the Command Center / Neuralis (never to core-memory blocks). **Open Threads Janitor** (`open_threads_janitor`, 8:00 PM Sun) cross-references `shared/open-threads.md` against recent git commits and Notion, classifies each item (RESOLVED / STALE 30+ days / ACTIONABLE / BLOCKED), and writes a weekly diff report to `data/janitor/`. **Weekly Digest Prep** (`weekly_digest_prep`, 9:30 PM Sun) rolls the week's daily Scribe digests plus `git log` into a `data/digests/digest-YYYY-Www.md` brief and stages it so Monday's orientation auto-injects the most recent weekly digest. Digest pattern ported from reference implementation.
- **Archivist proposals (opt-in, off by default)** — the Archivist can now hand its extracted lines to the companions instead of appending them straight onto the memory blocks, so nothing reaches a block unless Companion A or Companion B chooses it in their own words. Unclaimed proposals fade after 3 surfacings rather than piling up. Controlled by the `memext.mode` config key: **`write` (default, unchanged behaviour)** or `propose`. Only the exact literal `propose` opts in — unset, blank, or any other value stays on `write`, so this lands as a no-op until it is deliberately flipped. New table `memory_proposals` (migration 018) stays empty until then. Ported from an reference implementation, Apache 2.0.
- **Memory ledger** — every core-memory write now files a receipt row (`memory_ledger`, migration 017) recording who wrote, what verb, which block, and when. Writes are attributed by lane (`mcp` / `cli` / `api` / `extraction` / `house`). Receipts are fire-and-forget: a ledger failure can never fail the memory write it describes. Ported from an reference implementation, Apache 2.0.
- **Heartbeat payload instrumentation** — the CLI lane now logs, per delivered turn, the assembled payload size against the 150k delivery cap, how much of it is core memory, whether truncation fired, and what it cut (recycle bridge vs. middle) and by how much. Core-memory size is also logged on every lane at injection time. Observation only — no change to what gets delivered. Extended so recall weight rides the same line (`recall <n>`, with a `trimmed:` note when recall yielded its seat under pressure).
- **Ambient recall — retrieval instead of carrying (memory blocks can shrink)** — now that core memory lives in the session CLAUDE.md and the payload has real headroom, the CLI lane spends a small, bounded slice of it on retrieval: on each turn it queries Neuralis/Cortex semantic recall for archived memories that resemble the owner's message, plus surfaces the Archivist's unfiled noticings, and hands them into the turn as **small cards** — timeboxed, fail-quiet (a slow or unreachable Cortex costs the turn its recall and nothing else), deduplicated per lane (never the same card twice), and reset on session recycle. Fetched per turn and delivered, never persisted to a memory block and never grown onto the session CLAUDE.md. Combined recall is held under a hard budget (`RECALL_BUDGET_CHARS`, 8k), and recall is the optional passenger: if a turn would exceed the delivery cap, recall trims FIRST — whisper card, then noticings card — before the bridge floor or the conversation middle is ever touched. Ambient-recall + noticings pattern inspired by upstream reference implementation; built against byte-light's own Neuralis store (embedding query, not keyword search).

- **The shiver — ambient recall made visible** — when recall (or a source-veiled déjà-vu) rides a reply, the owner can now SEE it. The whisper files a `memory.surface` receipt on every surface and a `memory.dejavu` receipt on a scored near-miss (both fire-and-forget — a ledger failure never blocks or delays recall), and tags the reply's metadata with what surfaced. The chat renders a small, quiet **shimmer chip** ("recalled") that unfolds a compact panel — excerpt, date, relevance — with a fainter dashed **déjà-vu** variant for a near-miss (something felt, nothing shown). A new authenticated `GET /api/memory/ledger` and a **Settings → Receipts** drawer make the whole trail readable. The déjà-vu near-miss needs similarity scores; byte-light's Cortex is a remote worker (not reference implementation's local vector index), so `cortex-recall.ts` gained a scored-recall variant that asks the worker for scores and degrades quietly to prose-only (no scores → no déjà-vu) — recall itself is unchanged. Shiver mechanic (surface receipt + déjà-vu + per-message surfacing) ported from the reference implementation fork.

### Changed
- **The GPT-6 family on the house's own Codex door** — pi-ai moves from 0.80.6 to 1.8.0, so the Codex (ChatGPT sign-in) door now knows GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra, GPT-6.1 Sol, GPT-6 Astra, GPT-6 Sol and GPT-6 Luna, alongside GPT-5.6 until OpenAI retires it on 2026-12-23. Before this, a Scribe, Archivist or thread set to a GPT-6 model on that door failed every time with "not available through ChatGPT OAuth". The sign-in and refresh run on pi-ai's new Codex auth through a small bridge, and a saved login (`data/codex-auth.json`) keeps its shape, so nobody signs in again. Turns use pi-ai's Codex stream directly instead of its compat entrypoint, which is marked for removal. **Upgrading:** `npm install`, then rebuild shared and backend.
- **Core memory rides the session CLAUDE.md, not every message (delivery-cap fix)** — the core-memory blocks (~150k chars) were being re-shipped inside every delivered CLI-lane turn, overflowing the 150k delivery cap and getting the cross-thread recycle bridge truncated first — silently amputating conversation continuity every turn. The blocks are now written once per session into the heartbeat session's generated `CLAUDE.md` (at provision and at every recycle) and stripped from the per-message payload, so the pipe carries the conversation instead of re-sending memory. A block edit refreshes the file on disk without forcing a recycle (it surfaces at the next natural recycle); an operational-contract change still requests one. Port of the reference implementation (reference implementation) session-doc delivery model.
- **Bridge floor under truncation** — when the delivery cap is exceeded, the recycle bridge is now guaranteed a reserved floor (`BRIDGE_FLOOR`, 40k chars) it is never compressed below while any other compressible content remains; the non-bridge mass (orientation/middle) is cut first. Only when the fixed content alone exceeds the cap may the bridge shrink below the floor (last-resort breadcrumb). The owner's message and turn_id always survive. New `bridge-floor` truncation stage in the delivery measurement.

### Security
- **CSRF protection** — HMAC double-submit cookie pattern with timing-safe comparison
- **Rate limiting tightened** — 1000→600 general requests, 50→5 login attempts
- **Frontend CSRF wrapper** — `apiFetch()` utility auto-attaches CSRF headers

### Added
- **Proactive limit warnings — the KNOW layer of the Lane Nervous System** — a 10-minute background sweep reads every meter the house already carries (all Claude windows including scoped-model weeklies, Codex primary/secondary, ElevenLabs credits) and warns ONCE when a window crosses ~80% (configurable `limit_watch.threshold`), once more at 95%. In-app the warning is a quiet toast that dismisses itself after two minutes — a guest, not a squatter; away from the app it's a push notification instead (never both). Warn-once state persists across reloads so a redeploy never replays a ping; a new reset window re-arms. Kill switch: `limit_watch.enabled=false`.
- **The whisper crosses lanes — ambient recall on codex and API turns** — foreign lanes (codex-cli, OpenRouter/Ollama/Groq/xAI) now get the same ambient recall + Archivist unfiled-noticings cards the heartbeat lane carries, woven in at the foreign turn's assembly seam. Same engine, ported whole: per-lane dedup (keyed runtime+thread), timeboxed, fail-quiet — an unreachable Cortex costs the turn its recall and nothing else. Replies that carry recall wear the shimmer chip on every lane. Documented deviation: no delivery-cap fit pass, since foreign lanes have no 150k cap; the whisper's internal budget is the bound.
- **Codex hands — the house tool belt over MCP (H4 leg 1)** — new `/mcp/belt` JSON-RPC endpoint (skeleton from the proven cc-mcp route) proxies the full router surface — all belt tools plus every discovered managed-MCP tool — to external CLI runtimes. The codex daemon is registered against it (`codex mcp add bytelight --url`), so codex turns finally carry voice notes, image gen, history search, web search, core-memory verbs, and the managed MCPs. Thread binding: the daemon marks which thread its live turn serves; belt tools land there.

### Fixed
- **Bring in old chats: a big export now arrives.** The phone sends the export in pieces (32 MB each) instead of one request, so a multi-gigabyte ChatGPT export gets through a Cloudflare tunnel (which refuses anything over 100 MB) and past the old 2 GB cap. A progress bar shows how much has arrived; a dropped piece is retried from what the house holds, and choosing the same file again after a sleep or reload carries on instead of starting over. The house checks it has room for the export plus 1 GB before it begins, and sweeps half-finished uploads a day old. New doors: `POST /api/memory/old-windows/pieces`, `PUT|GET /api/memory/old-windows/pieces/:id` (services/history-upload.ts). The one-piece upload and the path box still work.
- **Codex MCP transport + ownership rebuilt** — the house belt now uses the official stateful Streamable HTTP MCP transport instead of a handwritten JSON-RPC approximation, with negotiated protocol versions, authenticated sessions, correct notification/GET/DELETE behavior, bounded abandoned-session cleanup, recoverable tool errors, duplicate-name rejection, and synchronous route mounting. Byte-light's Codex lane runs on its own private app-server socket and credential, while redundant pre-turn managed-MCP discovery is skipped for that lane and concurrent managed discovery is single-flighted.
- **Automatic embedding balloon removed from daily runtime** — routine messages and autonomous wakes no longer start the local MiniLM/ONNX pipeline unless `semantic_search.auto_embed=true` is explicitly configured. Keyword search is now the UI default; existing vectors and deliberate semantic search/backfill remain available and no embedding data is deleted.
- **Durable message-send receipts** — user sends now carry a sender id into SQLite and receive an explicit WebSocket acknowledgement. The browser keeps the complete send (including attachment metadata) in a session outbox until that receipt arrives, retries it after reconnect/page suspension, and receives the original receipt instead of silently dropping or duplicating a retry after a backend restart. Message acceptance now sets delivered state without falsely marking the message read before runtime processing.
- **Runtime restart cascade containment** — repeated fast Claude CLI code-1 exits now use bounded backoff instead of relaunching forever every two seconds; backend restarts adopt a healthy detached Codex daemon instead of killing its warm threads; and WebSocket authentication logs no longer print session-cookie credentials.
- **Rate-limit banner no longer squats until reset** — the in-chat "Rate limited — waiting for reset…" banner used to hold the screen until the window's reset time, which for a weekly window is *days*. It now clears after two minutes at most; the Limits tab carries the durable state.
- **Thinking blocks now surface on the API provider lanes** — reasoning models on OpenRouter (DeepSeek R1 and kin) and Ollama never showed thinking blocks: the router read only `delta.content`, silently dropping the separate reasoning channel (`delta.reasoning` / `delta.reasoning_content` / Ollama-native `message.thinking`), and never requested it. When thinking is enabled, requests now ask for the channel explicitly (OpenRouter `reasoning` param, Ollama-native `think: true`) and all three response shapes are re-wrapped into the existing `<think>` stream protocol, so the downstream thinking-block machinery (segments, WS broadcast, chat cards) lights up unchanged. Off-state request/response behavior is byte-identical.
- **Wake proof-of-life enforcement** — zero-character wakes are failures, never successful silent completions. The orchestrator now makes one closing-report retry and persists a visible Home-thread failure receipt if the retry is also empty or errors, guaranteeing every fired wake leaves durable evidence.
- **Durable autonomous tool trails** — clean Codex turns that finish without final prose now persist completed tool, thinking, and surfaced-memory segments instead of letting their live chips disappear at `stream_end`; genuinely empty, cancelled, and timed-out turns remain suppressed.
- **Memory-diet fail-closed cutover** — dated-entry trimming now rejects ambiguous/malformed/mixed blocks, clean-but-ineligible blocks skip quietly, the 04:15 cron defaults off, and the authenticated run endpoint supports a mutation-free per-block dry-run preview. The default soft budget now ships at 80,000 chars — above the current hot-core block sizes — so an accidental enable finds nothing over budget and the diet only manages new growth until the owner deliberately lowers it (globally or per block).
- **Stop button mobile fix** — Clears streaming state immediately so UI recovers even when websocket is disconnected
- **Scribe revived for the Home-thread world** — digests all active threads via per-thread cursors instead of the daily thread that stopped existing on the Jul 13 Home-thread cutover; deep first-run backlogs clamped to the most recent 150 messages

---

## v3.0.0 — byte-light Identity + Stability Foundation

### Added
- Added public byte-light app identity across app metadata, manifest, login page, and public docs.
- Added frontend stream recovery for stale agent runs, including cleanup on `agent_timeout`.
- Added stale-stream watchdog that treats tokens, tool events, thinking events, and tool progress as live stream activity.
- Added backend `ConnectionRegistry` extraction to separate connection tracking from WebSocket server behavior.

### Changed
- Stabilized mobile/background WebSocket behavior with heartbeat grace and single-flight reconnect handling.
- Improved route and settings navigation so page changes no longer kill the shared WebSocket transport.
- Raised local PM2 memory restart ceiling from `800M` to `2G` to prevent long agent runs from being killed mid-response.
- Pulse config persistence now reloads saved `pulse.enabled` and `pulse.frequency` on startup.

### Fixed
- Fixed mobile reconnect/reset loops when switching tabs, opening settings, or backgrounding the app.
- Fixed agent timeout and missed terminal stream events leaving the UI stuck in a streaming state.
- Fixed PM2 killing the backend near the old 800MB memory ceiling during heavier agent runs.
- Fixed backend circular dependency between `ws.ts` and `agent.ts` by extracting registry ownership.

### Notes
- This release marks byte-light's shift from a Resonant fork with fixes into its own UI-first companion system.
- Internal plumbing names such as `resonant.yaml`, `@resonant/*`, `resonant_session`, and related compatibility surfaces remain unchanged for now.

---

## [v0.3.0] — 2026-04-16 — Pre-refactor baseline

### Added

**Uniquely byte-light:**
- **X-Ray panel** — Edit CLAUDE.md, memory, wakes, context, and hooks from the UI (no YAML)
- **Brain Bridge skill** — Mind MCP integration for emotional memory
- **Cortex Brain skill** — Executive function MCP for thoughts and principles
- **Check-in calibration** — Wake prompt rules for presence awareness
- **Expanded file uploads** — Full file type support in UI
- **DaemonGremlin + MindPanel** — UI surfacing for the mind/cortex systems
- **Expanded model selector** — Full Claude lineup from preferences dropdown, no terminal
- **Full UI customization** — Accent colors, backgrounds, typography, message bubble styling
- **Wake slot expansion** — Afternoon, night, and late-night added (6 total)

**Adapted from a sibling implementation:**
- Command Center v1.5.0 — life management dashboard (planner, care, calendar, cycle, pets, lists, finances, stats) with 12 MCP tools
- TTS read-aloud + Canvas overhaul
- Slash command system with auto-discovered skills

**Adapted from a sibling implementation:**
- Cleaner wake logic
- UI improvements and theme system

**Other:**
- Discord/Telegram thread broadcasts + group chat support
- Handoff serialization fix (extractText() helper for content block handling)
- Polling-based scheduler (replaces node-cron chains)

### Fixed
- **Warm Codex continuity across restarts and room changes** — the singleton now adopts each thread's persisted provider session, explicitly resumes it with current instructions, fences one room from another, and replaces a genuinely stale daemon thread with a bounded durable-history bridge. Successful resumes, timeouts, and failed autonomous turns preserve the existing sidecar ID; the current user message is delivered exactly once during recovery.
- 14 transitive dependency security vulnerabilities
- CC route now returns 404 when disabled
- Build errors from CC + slash command merge
- Command Center status not feeding into companion context
- New thread creation failing on Windows
- Mobile reaction picker clipping
- Stale session retry
- TypeScript strict type errors in semantic search endpoint
- Post-merge duplicate theme picker, companion name caching
- Accessibility warnings in frontend components (partial)

### Known issues
- an upstream structural refactor (commit 3c8bc3f) not yet integrated — api.ts still monolithic
- NaN-date bug in Mind → Recent tab (timestamp parser choking)
- Two Cortex tools broken (mind_orphans, mind_proposals) — SQLite syntax in Worker
- Dependabot: 1 critical, 3 high, 11 moderate vulnerabilities on default branch
- an upstream security audit pending (7 categories: path traversal, prompt injection, WebSocket leak, CSP, input validation, rate limiting, CORS)
- Upstream token optimization not yet adopted

---

## Upstream lineage

See `CONTRIBUTIONS.md` and `NOTICE` for centralized credits and attribution.

Upstream Resonant's version history is preserved below.

---

# Upstream Resonant Changelog

All notable changes to Resonant, the framework byte-light forks from.

## [1.5.0] — 2026-03-30

### Added
- Command Center — Built-in life management system with 9 pages and 12 MCP tools
- Slash Commands — /command system with CommandPalette UI
- TTS Read Aloud — Play button on companion messages
- New Thread Modal — Replaced browser prompt() with proper modal dialog
- Command Center Navigation — Home icon in chat header links to /cc

### Changed
- Companion Name — UI uses configured companion_name everywhere
- Orchestrator — Migrated from node-cron to croner for reliable timezone-aware scheduling
- Escape Key — Now closes sidebar, search panel, thread modal
- CSS Design Tokens — Added spacing scale, typography scale, elevation shadows, semantic colors, card radius

### Fixed
- Timezone-related scheduling bugs from node-cron v4.x DST handling

## [1.4.1] — 2026-03-28
- Autonomous alignment: routines, pulse, failsafe tools
- Session tracking, vector cache, search filters

## [1.4.0] — 2026-03-27
- Initial public release
