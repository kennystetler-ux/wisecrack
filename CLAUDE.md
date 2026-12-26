# Wisecrack! — notes for Claude

A family-friendly party game: everyone writes funny answers to prompts on their
phones, then votes head-to-head on the TV. Cloudflare Workers + one Durable Object
per room, the same room system as Reprise! (`../SIng Encore Game`).

- `shared/engine.ts`: the rules, a pure reducer `reduce(state, action, now)`.
- `worker/index.ts`: the Worker and the `Room` Durable Object (sockets, storage, alarm).
- `web/src/tv.tsx`: the TV at `/tv` (creates the room). `web/src/phone.tsx`: phones at `/`.
- Prompts live in D1 (`DB`, table `prompts`: id, text, round 1|2|final, tier all|10+, active).
  `worker/admin.ts` is the admin API; `web/src/admin.tsx` the page at `/admin`, behind the
  `ADMIN_PASSWORD` secret (`.dev.vars` locally). Games fall back to `SEED_PROMPTS` if D1 is empty.

## Commands

- `npm test`, `npm run typecheck` before every commit.
- `npm run dev` serves everything at http://127.0.0.1:8787 (`npm run build` after
  changing the screens; the Worker reloads on save).
- `npm run dev:wifi` does the same but lets phones on the same Wi-Fi join (Mac only). Open the TV
  at http://127.0.0.1:8787/tv; its QR code shows the Mac's Wi-Fi name (`JOIN` in `tv.tsx`). Don't open
  the TV at the Wi-Fi name: browsers won't keep the voice's 92 MB download on plain http.
- `npm run bots -- 8 [baseUrl] [ROOM]`: bots join once a human is in (the human hosts).
- `npm run check -- [baseUrl]`: joins, rejoin-by-name, seat tokens, removal, closed rooms.
- `npm run check:admin -- [baseUrl]`: the prompt admin API (leaves the bank as it was).
- `npm run bots -- 7 [baseUrl] --auto`: bots host and play a whole game alone.
- Schema changes are new files in `migrations/`; `npm run dev` applies them locally,
  `npm run db:migrate` to the real database.
- Don't load prompt lists copied from commercial games; the bank is for the family's own prompts.

## Deploy

- Live at https://wisecrack.kennystetler.com; `npm run deploy` (wrangler, the owner's
  personal Cloudflare account). D1 database `wisecrack`; schema changes: `npm run db:migrate`.
- `ADMIN_PASSWORD` is a Worker secret the owner set; never print or change it.
- GitHub: kennystetler-ux/wisecrack (HTTPS remote). gh's active account is a different one,
  so push with `GH_TOKEN=$(gh auth token --user kennystetler-ux)` and a credential helper.

## Prompts

- Game length is the host's: `settings.rounds` (1-3 rounds before the final, default 3) and
  `settings.laps` (the ring is dealt that many times: 2, 4 or 6 prompts each; stage shows
  3, 6 or 9 per round). The answer clock is `answerSecs` x laps (x1.5 on stage).
- Points climb: round n is worth n x (round 1 x1, 2 x2, 3 x3), and the final is one step
  more (`finalMult` = rounds + 1), sized to the game's length (`finalVotePoints`,
  `stageFinalPoints`). The owner asked for points to grow every round.
- Every round deals from one shuffled pool (a prompt's round label doesn't matter there).
  The final uses prompts marked "final" or that ask for three things (`asksForThree`), and
  then each player writes 3 answers. With none, it uses a regular prompt and each player
  writes 1 answer (never three answers to a one-answer prompt; the owner asked for that).
- Final round: every answer is its own option (`FinalRound.options`, "<player>:<line>",
  shuffled). Everyone picks 3 different options, never their own; each player scores
  `finalVotePoints` per vote their answers got (1350 with the default 3 rounds; Help me! lines half).
  Stage shows: the audience picks 3 and `stageFinalPoints` (12000 by default) is split by
  vote share. The TV pages through 15 options at a time while people
  vote, then shows the top 9 answers and the top 7 players' final-round totals.
- Codes in prompt text: `<BLANK>` (or `______`) is drawn as an underline; `<ANYPLAYER>`
  becomes a random player's name at deal time (preferring someone not answering it).
- There are no built-in prompts: an empty bank means the game can't start. `npm run db:pull`
  copies the live bank into local dev (never into the repo).

## Product rules

- First to join is the host. While the host's phone is offline, the longest-here
  online player stands in (`actingHost`), so a locked phone never stalls the game.
- Rejoin: a phone keeps its seat (pid + token) per room in localStorage. A different
  phone gets a seat back by typing the same name: in the lobby only if that seat is
  offline; after the start, always (the old phone is told and stops).
- Late joiners are audience: they vote, they don't answer, and play the next game.
- Design for up to ~30 players. No player cap besides a 100-person safety limit.
- Old phones: build targets Safari 13 / Chrome 80. Avoid `structuredClone`, `.at()`,
  `crypto.randomUUID` in client code. Big buttons, large type.
- Visual style is our own egg look (see "Look, music and announcer"). Mechanics follow the classic
  answer-and-vote party format, but never its name, logo, characters or art; a 100%
  sweep is "Clean sweep!" on a fried egg.

## Look, music and announcer (TV)

- Everything hatches: robin's-egg background, shell-white cards with a soft shaded belly
  (no outlines), yolk for what matters, tomato for the clock. `web/src/common/egg.tsx` draws the
  cast in SVG: a player's egg comes from their id and color, so the TV and their phone match.
  One background all game; the owner doesn't want full-screen color changes or helper sublines.
- Sizes on the TV are in `--u` (1% of a 16:9 frame). Eggs, prompts and answers step down in size
  as people or words are added (`sizeFor`, `LONG_PROMPT`, `LONG_ANSWER` in `tv.tsx`).
- Animate transform and opacity only. `prefers-reduced-motion` swaps it all for fades (end of
  `style.css`), so a new looping or bouncing animation needs a line there.
- Music: one track per game, chosen by the owner (this one: "Buant Boardgame Swing"; Reprise! has
  "Boardgame Bounce"). `scripts/make-loops.py` finds loop points and bakes the crossfade; the
  points live in `TRACK` in `common/sound.ts`. Effects are synthesized; which one plays when is
  `common/cues.ts` (pure, tested).
- Announcer (`common/voice.ts`): a chicken with running jokes (it won't say why it crossed the road, it's
  paid in corn, nobody talks about cousin Nugget), in the owner's ElevenLabs voice "Grampa Werthers"
  (`MKlLqCItoCkvdhrxgtLv`, model `eleven_v4`, one acting cue in front such as `[brightly]`). It reads each prompt
  when voting starts, and the final's prompt as it appears. Clips play at their recorded speed and are all
  leveled to -22 LUFS, mono, 64 kbit/s (a test reads their length from their size).
- The prompts' clips are in `web/public/prompts`, NOT in git: this repo is public and the bank isn't. A clip is
  named by its words (`promptClip`), and the server sends the name to the TV (`clip`). A player's name can't be
  recorded, so it's said as "you-know-who". A prompt with no clip is read by the browser's own voice.
  `npm run prompts` (first step of `npm run deploy`) reads the live bank, removes clips for prompts that are gone
  or off, and records any that are missing in a stand-in voice (Kokoro "santa", `common/voices.ts`; about 1 s
  each, silent, needs ffmpeg). So a clean checkout has to get the real clips from the owner before deploying.
  Don't bring back making the voice in the browser: it took 1 GB and crashed Samsung TVs.
- TV browsers get a lighter screen (`common/light.ts`, `.light` in `style.css`): eggs rock as one
  piece, fewer effects, music at 32 kHz. `?light=1` or `?light=0` on `/tv` forces it. A new endless
  animation needs a line there too.
- The set lines are in `common/lines.ts` and their clips in `web/src/voice`; `common/talk.ts` (pure, tested) decides
  when: `talkFor` as a screen comes up (before or after its prompt), `asideFor` while people join, write or wait.
  Each moment uses all its lines before repeating. `next`, `vote` and `reveal` only turn up sometimes, so a
  long round doesn't get chatty. Lines about points must match the real multipliers, a line that's only
  sometimes true needs an entry in `ONLY_IF`, and a test checks each fits its screen (`ANSWERS_IN_MS`, `REVEAL_MS`...).
  A changed line needs a new recording named by `clipName`; `npm run lines` fills gaps in the stand-in voice.
  On screens without the chick, it peeks in from the corner while it talks (`Cameo`).
- Move the mouse on the TV for Music, Voice and Volume; M toggles the music.

## Stage show (`settings.mode === "stage"`)

- 2-4 contestants, any size audience. Once a host exists, phones join with no name
  (`anon`). Would-be players sign up at the private link `/stageplayers?code=XXXX` (the host
  shares it; the audience never sees it): that join carries `player: true`, which marks them
  `volunteer`, and the host `pick`s 2-4. Audience phones have no "I want to play" button. Contestants answer
  the same 3 (x laps) prompts per round (`stage` state, phases `stageAnswer`/`stageVote`/`stageReveal`);
  the audience picks one answer per prompt (share x 1000 x round multiplier, landslide
  bonus at 90%). Final: audience picks 3; `stageFinalPoints` split by share.
- Crowd cost: `visiblePlayers` sends audience phones only contestants, host and self; votes,
  audience joins and connects update the acting phone at once and batch the save and
  broadcast (`CROWD_FLUSH_MS`) in `worker/index.ts`. Tested with 150 bots
  (`npm run bots -- 150 [baseUrl] --stage`).
- The TV keeps a QR join panel in the corner all game (`JoinCorner`).

## Family-safe features

- `shared/wordfilter.ts`: blocked words for answers and names (edit the lists there;
  silly bathroom words are allowed on purpose). Refused before anything is stored.
- Answer approval (host setting, on by default): answers carry `ok`; the host's own and
  "Help me!" answers start approved. When answering ends, the `approving` phase waits
  until the host has approved or replaced everything the TV will show. `approve` takes the
  keys the host actually saw, so answers arriving mid-tap aren't approved unseen.
- "Help me!" (`shared/safety.ts`) fills in a pre-written answer worth half points.
- Host can move people between playing and watching in the lobby (`setAudience`).

## Realtime and cost rules (free plan)

Read `REALTIME-GUIDE.md` before touching `worker/index.ts` or `web/src/common/net.ts`.
Daily caps reset 00:00 UTC: 100k DO requests, 100k DO rows written, 13,000 GB-s,
100k Worker requests; incoming WebSocket messages count 20:1, outgoing are free.
One hibernatable socket per screen; `ping` answered by auto-response; timers run on
the screens from server deadlines; one alarm, never in the past; one row per real
change. Living rooms over `BIG_ROOM` people batch votes and answers (`BIG_ROOM_FLUSH_MS`);
smaller ones update at once. When the server is done with a screen it sends `closed` and the screen
closes its own end (a server-started close leaves sockets half-closed).

## Hosting passcode

Opening a room needs the host pass from the lobby at play.kennystetler.com (`worker/lobby.ts` asks it).
Joining is open to anyone. `npm run dev` leaves hosting open (`OPEN_HOSTING`); never set that on the live site.
