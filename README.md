# Rapidiom

A live classroom quiz game for vocabulary and grammar review. The teacher's screen is projected and students answer on their phones with no login.

- `host.html`: the teacher/projector screen (setup, lobby + QR code, questions, reveal, podium, awards, breakdown, NPC test mode)
- `index.html`: the student phone screen (students arrive here via the QR code, `?g=CODE`)
- `js/theme.js` + `css/style.css`: seasonal themes (spring, summer, autumn, winter); phones follow the host's theme
- `config.js`: Firebase web settings (public by design)
- `database.rules.json`: Realtime Database security rules (paste into Firebase console → Realtime Database → Rules)

Games are created in the Rapidiom Builder (in Claude) and arrive via `host.html#game=…`; nothing about the game is uploaded until it's played, and answer keys stay on the teacher's computer.

## Last One Standing (`weakest-link/`)

A separate game on the same site and Firebase project (data under `wl/`).

- `weakest-link/host.html`: the TV screen (setup, lobby + QR, rounds with money chain and banking, secret weakest-link vote, sudden-death final, full screen, NPC test mode)
- `weakest-link/index.html`: the phone screen (`weakest-link/?g=CODE`); phones only show the numbers 1–3, never the question text
- `weakest-link/js/wl-rules.js`: rules (the class's votes decide the weakest link, ties go to the lower banked-minus-lost; sudden death pairs neighbours by banked-minus-lost, with a trio for odd numbers)
- `weakest-link/js/wl-names.js`: random player names (about 150 adjectives, 150 nouns and 20 titles)
- Question sets come from the question builder (in Claude) via `host.html#game=…`

## Typeset (`typeset/`)

A team sentence-unjumble game on the same site and Firebase project (data under `ts/`).

- `typeset/host.html`: the TV screen (setup, lobby + QR, teams of up to four, composing-stick progress trays, reveal with stamps, podium, breakdown, full screen, NPC test mode)
- `typeset/index.html`: the phone screen (`typeset/?g=CODE`); each phone holds some of the sentence's words, stacked vertically, with a shared Undo
- `typeset/js/ts-rules.js`: tiles, accepted alternative orders (same words, same first word), dealing, hints (falling behind or 25% of time left), scoring (100 + 50/30/20 for 1st/2nd/3rd)
- Sentence sets come from the Typeset Builder (in Claude) via `host.html#game=…`

## See-Saw (`seesaw/`)

A two-team 3D see-saw quiz on the same site and Firebase project (data under `ss/`).

- `seesaw/host.html`: the TV screen (setup, lobby + QR, animated team draw, questions, 3D see-saw with physics, bouts, final result, awards, breakdown, full screen, NPC test mode)
- `seesaw/index.html`: the phone screen (`seesaw/?g=CODE`); phones only show coloured, numbered buttons, never the question text
- `seesaw/js/ss-rules.js`: teams, double answers for the smaller team, piece weights (fastest third heavy, then medium, then small; golden ×3; heavy final rounds ×2), tip point, final result (an unfinished last bout goes to the lighter side; a tie on bouts goes to the team that sent more weight)
- `seesaw/js/ss-scene.js`: the 3D scene (three.js r128 + cannon.js 0.6.2) with 18 themes
- Question sets: any multiple-choice set from the Weakest Link Builder (▶ Play → See-Saw), plus Last One Standing and Rapidiom sets already saved on the same computer

## Late Answers (`late-answers/`)

A family party game: ten open questions from a bank of 50, everyone answers on their phone, then votes for the best one.

- `late-answers/host.html`: the TV screen (up to 10 players, click-to-reveal answers, random or chosen questions, skip, music and effects, late joining, rejoining, hall of fame, practice mode with pretend players)
- `late-answers/index.html`: the phone screen (`late-answers/?g=CODE`)
- `late-answers/js/la-questions.js`: the questions, one per line
- Uses the existing `games/` database rules, so there is nothing extra to publish in Firebase. Writing and voting both run as phase `question`, told apart by `stage`.
