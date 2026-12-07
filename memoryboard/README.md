# Memory Board

A home robot's memory as a whiteboard (IFT6077 project). Web prototype with a simulated house, three conditions, a study mode, simulated users, and a log of every interaction.

## Run

    python3 server.py              # then open http://127.0.0.1:8765/
    python3 server.py --lan        # also on the local network (a tablet); prints the URLs, with a random token
    ./run_tests.sh                 # all self-tests, offline, in headless Chrome (server must be running)

Two devices (12/02): `python3 server.py --lan` prints a board URL for the tablet (`?view=board&...&t=<token>`) and a
world URL for this laptop (`?view=world`). The board device runs the robot and the board and posts its state to the
server about 7 times a second; the world device draws the house and the phone from it and sends back Start/Pause, the
experimenter drawer's clicks, things moved as Sam, and the thing pointed at (brushing works across the two devices).
Every request from another machine needs the token (in the URL once, then a cookie), the model proxy included; without
`--lan` the server only listens on 127.0.0.1. Both views also work on one machine (two windows).

Needs Flask. The language model goes through OpenRouter (key in the file named by `OPENROUTER_KEY_FILE`, default `../../.openrouter_key`, never printed; model `MB_MODEL`, default `google/gemini-3.1-flash-lite`). Without network add `&offline=1`: a rule-based parser does the same jobs. `/api/usage` shows the calls and cost since the server started.

URL options:
- `cond=A|B|C`, `morning=1|2|3` (three mornings with the same structure, `static/js/scenarios.js`), `morning=0` (free play: the house with nothing scripted and no phone; drag a thing in the house to move it, as Sam would, and the robot is not told; with `study=1` it is the study's practice morning, where the house cannot be changed)
- `phone=0|1` (12/06): hide or show the phone in any morning; by default it is hidden in morning 0 only (the study's practice link has `phone=1`)
- `speed=1` (one simulated minute per 3 s at 1x; the study uses `speed=0.4`), `start=1`, `until=<minute of the day>` (pause there), `offline=1`, `noanim=1` (for screenshots), `nobrief=1` (no briefing)
- `autopilot=1` (an ideal participant's moves), `noanswer=1` (autopilot ignores the robot's notes), `demo=1` (the clock stops when the robot sticks a note and goes on once it is answered or its line is fixed)
- `study=1` (hides the experimenter controls; after each morning NASA-TLX and three 7-point statements, logged; no score shown), `pid=P01` (participant id, logged)
- `ask=0.5` (the robot's doubt threshold), `wait=3` and `waiton=all|order` (minutes the robot waits for an answer after asking; default 0, see the simulation)
- 12/02: `ink=0` turns off handwriting, the pen/finger roles and showing an errand (the board of 11/30: click and type); `inkidle=<ms>` (pause before the robot reads handwriting; default 2000 with a mouse, 1400 with a pen or finger; writing again next to a note that is being read, or was left unread in the last 15 s, carries on with that note); `touch=1` (touch mode from the start: 44 px targets; it also turns on by itself at the first finger or pen); `view=board` / `view=world` and `chan=<name>` (two devices, above); `figure=ink` (`inkstage=writing|reading|done|fix|unread`, `sample=`, `inkscale=`) and `figure=show` (`showstage=drag|done`) for screenshots; `inkstub=<text>` reads all handwriting as that text (layout work only); `inktrial=1` and `inktiming=1` call the hosted model (16 and 6 calls) to check and time the handwriting reader; 12/03: `inkstress=1&level=mid|hard[&names=...][&scale=0.75][&dry=1]` writes the synthetic Hershey stress notes (`static/js/inkstress.js`, made by `../report/polish_1202/scripts/make_hershey_ink.py`; not a person's writing) on the real board and reads each with the hosted model (one call per note; `dry=1` reads the true text with no call); run it with `../report/polish_1202/scripts/run_ink_stress.sh` and score with `ink_stress.py` (results in `../report/ink_stress_1202.md`)
- tests: `selftest=1` (gestures), `features=deepen` and `features=deepen2` (12/03: the eraser forgets, undo of note answers, "?" marks, dark magnets, word-magnet signs; the note's pulse and room preview, magnets that answer every tool, tray chips, going back to an old value, late to-dos, colour dots), `figure=deepen&shot=marks|done|words|note|late` (sets the board up for those screenshots or a demo), `features=whiteboard` (12/06: the tick, the to-do strips, the boxes on notes, the loop round a where line or magnet, going over a smudge, the help sheet, free play; with `study=1&morning=0&phone=1` the practice morning), `figure=whiteboard&shot=tick|strips|note|loop` (screenshots of those), `features=ink|show|touch|sync` (12/02), `features=1|wait|late|chat|demo` (the 11/29 features), `situations=1` / `situations=words`, `parsetest=1` / `parsetest=heldout`, `stickytest=1` (the robot's notes for 16 held-out doubts), `wordtest=1`, `fuzz=1` (random gestures all morning; checks for script errors)
- `batch=main|threshold|wait|ideal|smoke|dryrun`: simulated users (below)
- look (11/30): default is the current look; `look=classic` is the 11/29 version (for before/after pictures); `look=photo` and `look=sketch` are the two visual studies that were not chosen (comparison only, not maintained). `drawer=1` opens the experimenter drawer at start; `hover=keys` lights up one thing on the board and in the house, as when pointing at it (for figures); `rects=1` writes where the board and panels are into `<html data-rects>` (for cropping figures); `perf=1` shows the frame rate and drawing time in a corner; `figure=teaser`, `figure=write` and `figure=chatmem` (condition A) set up the teaser figure, the marker's write box and the chat's "what do you remember?" reply (with `until=`)

## Conditions

- **A chat**: the memory as a message stream; you type to change it; the robot asks in the chat; "what do you remember?" lists its current memory and "where are my keys?" answers from it, with doubted entries marked.
- **B board**: the whiteboard with fading ink, blur and the instruments; the robot never asks (unless a word magnet tells it to).
- **C board + notes**: B, and the robot sticks a note on a doubtful line before acting on it.

## On the board

| Tool | Gesture | Effect |
|---|---|---|
| hand | drag a to-do strip up/down | new time (5-minute steps). Each to-do sits on a magnetic strip (12/06); the strip lifts while dragged (a bigger shadow), and a new to-do slides in on its strip. Where lines are ink: they cannot be dragged. While dragging, the line says when the robot would set off; afterwards the old time stays struck through for a while; a new time also answers the robot's "still on?" note on that line; a crossed-out to-do dragged to a time is back on, at that time |
| hand | tap a line | "still true"; on a crossed-out to-do: put it back on; on a done to-do: says "Already done."; on "keys — ?" (place unknown): says how to tell the robot where they are (drag the magnet or write it), and the robot's note stays up |
| hand | drag a magnet on the sketch | where the thing is; while dragging, a ring names the place it will snap to and the robot's route is drawn as if dropped there; afterwards the old place stays struck through. While the robot's note asks where a thing is, its magnet pulses slowly; pointing at (or tabbing to) a room button on the note shows the same ring and route, on the place the robot would look first |
| hand | tap a thing's magnet on the sketch (no drag) | "still there", as a tap on its where line (12/03: the eraser, the magnets and the word magnets also work on a thing's magnet as on its line; the hover text says the same) |
| hand | tap the struck-through old time or place | back to it (a fix of its own, undoable; the value it replaces is struck through in turn) |
| hand | tap a smudge | the rubbed-out line is written back |
| marker | go over a smudge (12/06) | the same: the line is written back (one undo step), as you would bring back half-rubbed writing on a real board. Most of the stroke must lie on the smudge; a tick, a swipe across a live line, or a stroke followed at once by more ink (handwriting) does not count |
| blue / red marker | write by hand, pause | new to-do or place, in your handwriting; the robot's reading appears small beside it ("read: 10:20 · keys → front door"); tap the reading for other readings (one tap corrects) or to type it; if the robot cannot read writing (offline, or the model fails), a line to type on opens under the ink |
| blue / red marker | click, type, Enter | the same, typed (red: urgent, does not fade; when several to-dos are due, the robot does the red ones first); a click followed by writing within 2 s is the first dot of handwriting |
| blue / red marker | drag a thing's magnet on the sketch | showing an errand (demonstration): the robot will bring that thing there, now, from wherever it is; the magnet stays (the fact is unchanged), a marker arrow stays from the thing to its goal while the errand is open; the line says "shown: now · keys → front door", and tapping it offers "no: the keys are on the front door now" (the fact, not a task) or nearby places |
| pen / finger (tablet) | the pen writes, a finger is the hand | once a pen has been used, the pen is the marker (blue if the hand is picked) and a finger drags and taps as the hand; the eraser and magnets stay as picked; pen pressure sets the stroke width |
| marker | swipe across a line | cross out: cancel / not there any more (a second swipe changes nothing) |
| marker | tick a where line, or a thing's magnet (12/06) | "still there", as the hand tap; it answers the robot's note on that line. Your tick stays on the line (or the magnet) until the robot writes the line again or doubts it again. On "keys — ?" (no place) it is refused with the tap's words. A tick in a line's row waits 0.4 s: more ink close by makes it the start of handwriting |
| marker | tick a to-do (12/06) | done already, by you: the robot will not do it ("you, 10:05" after your tick); it answers the "still on?" note; Ctrl+Z brings the to-do back. On a done or crossed-out to-do it only says so |
| marker | loop round a where line, or round one thing's magnet (12/06) | the robot goes and checks that thing: a new to-do "check the keys", now (a loop round a whole room still means "look in this room") |
| hand or marker | a box on the robot's note (12/06) | tap the box, or tick it with the marker: a tick goes in the box, then the note comes off with that answer (the boxes are real buttons: Tab and Enter work) |
| marker | loop round a room on the sketch | the robot goes to look |
| marker | any other stroke | stays as a drawing; the hint says the robot ignores it |
| eraser | rub a line | the robot forgets it; a smudge stays. A rubbed-out where line is forgotten for real: when a to-do needs that thing, the robot searches for it (and in C asks where it is), and writes the line again once it sees it (`knownSpot` in `agent.js`). One rub over several lines is one undo step |
| eraser | rub a smudge | wiped for good |
| magnets | click a line | a dark round magnet holds it; it stops fading |
| word magnets | click a line, write a few words (ask me first, wait for me, keep fresh), then click other lines to reuse it | the robot asks on that line (also in B), waits for a tap, or stops doubting it; click the tool again for a new magnet. The word magnets you made stay in the tray next to the tool (up to four, no two alike, newest first): click one to pick it up again (the one in hand is outlined). A small sign on the magnet shows how the robot read the words (speech bubble: ask me; two bars: wait for my tap; small magnet: keep fresh), and its hover text says it in words; words it did not understand make a grey dashed magnet that does nothing. "wait for me" on a where line is refused with a reason (there is nothing to wait for) |
| undo | Ctrl+Z / Cmd+Z or the tray button | takes back the last edit, unless the robot has rewritten that line since; undoing an answer to a robot's note puts the note back (and the robot may ask again), unless the robot has already acted on the answer |
| any | drag the now magnet (dark, round, on the time ruler) down | the board as it will have faded by then (if nobody fixes anything), and the lines the robot will doubt get their "?"; springs back on release |

Ink (12/03): blue = you wrote it, black = the robot saw it, teal = someone told the robot, red = you marked it urgent (red means nothing else: the magnets and the now mark are dark). Faded ink = the robot is less sure as time passes. A hand-written "?" after a line = the robot doubts it now (its confidence is below the doubt threshold `ask=`, the same one that makes it ask); not on done, crossed-out or magnet-held lines. On the sketch, a doubted thing's magnet hangs crooked. Blurry = only glimpsed by the robot (never for what you told it). Done and crossed-out to-dos keep full ink. Each to-do sits on a magnetic strip (12/06): the ink on it fades, the strip does not. A room given as the answer to a note ("bedroom") is written as "keys — somewhere in the bedroom", from you; the robot looks at the room's first place first. Each where line starts with a dot in the thing's colour, the same as its magnet on the sketch. Teal ink is #0a716c (fresh teal ink 4.7:1 on the board, measured as in `deepen_1203/4_input_visualization.md`; it was #0b7a75, 4.3:1). Every to-do stays on the board: one after 11:00 waits at the bottom of the ruler with an arrow and its time ("↓ 11:40"), and a to-do pushed down by another at the same time keeps a short pencil tick to its real time. When the robot sees a thing again where a worn line says, it goes over the line (the line is written on again; not with `noanim=1`).

Keys: H hand, B blue marker, R red marker, E eraser, M magnets, W word magnets, Space start/pause, ? (or the ? button in the tray) the help sheet, held on the board by a magnet: what each tool does (`&help=1` opens it at start), ` (backquote) the experimenter drawer (condition, morning, speed, reset, autopilot; hidden in study mode). Lines can also be edited from the keyboard: Tab to a line, then X cross out, Delete rub out, Enter still true, P magnet, C the robot's other readings of a handwritten or shown line, arrow up/down move a to-do by 5 minutes; each line carries a spoken label (its text, who wrote it, whether the robot doubts it). The robot's notes can be dragged aside by their top line; they are placed where they cover the least ink, and peel off by themselves (with the reason in the hint strip) when the robot settles the question itself. Hovering a line says what the tool in hand would do to it and when the line will fade below the robot's doubt threshold.

The two pictures of the house are drawn differently on purpose: the board's sketch is the robot's belief (marker, a box per room), the right panel is the real house (a measured floor plan, only you see all of it). In the plan, the warm circle around the robot is what it sees clearly, the hatched rest of its room what it only glimpses (from the hall, the room behind a nearby door). Pointing at a line or magnet on the board rings the real thing in the house and draws where the board puts it as a dashed ghost; pointing at a thing in the house lights up its line and magnet on the board.

The dotted dark route on the sketch is the robot's next errand, drawn from its memory. Deadline to-dos say when the robot plans to finish them ("plan ~10:18"), and a to-do the plan will miss is marked late; the plan comes from running the robot forward on a copy of its memory in a house arranged as it believes (`forecast` in `agent.js`), and it is recomputed with the edit while you drag a magnet or a to-do.

Playing Sam (not in study mode): drag a thing in the real house (right panel) to another place. It moves silently, as in the scripted mornings; the robot only finds out by seeing it or from the board. Useful for live demos and for improvised mornings.

## Simulated users (`static/js/simuser.js`)

`?batch=main` (18,000 mornings), `threshold`, `wait`, `ideal` (regression: everything noticed at once, all conditions should reach 4/4), `dryrun` (six made-up participants with logging on, to check `../study/analyze_study.py`; add `&study=1` for placeholder questionnaires). Runs the real board and robot headless with rule-based people; results go to `sim/<name>.json`; `../eval/sim_analysis.py` makes the tables and the figure. These are not user data.

## Files

- `server.py`: static files, the model proxy, `/api/log` (writes `logs/<session>.jsonl`), `/api/sim` (writes `sim/<name>.json`), `/api/usage`
- `static/js/world.js` house, objects, perception (clear up close, glimpses farther away or through doors)
- `static/js/memory.js` lines, confidence decay, doubt threshold, change traces, what the robot's sightings change
- `static/js/agent.js` the robot: schedule, fetch, search, when to ask, optional waiting, departure-time estimate
- `static/js/board.js` the whiteboard and its instruments, feedforward previews, smudges, marker ink (perfect-freehand strokes; the SVG ink and wear filters are in `index.html`); `chat.js` condition A; `house.js` the real house (floor plan, what the robot can see, brushing)
- `static/style.css` the current look; `style-classic.css` the 11/29 look; `studies/` the two rejected visual studies; `vendor/` perfect-freehand and rough.js (MIT, with their licences), so that it runs offline
- `static/js/llm.js` the model calls with their rule-based fallbacks, and the log; `readHandwriting` reads a PNG of the ink and interprets it in one call
- `static/js/ink.js` (12/02) the handwriting helpers: the PNG the model reads, the ink a line keeps, the robot's short reading
- `static/js/inkstress.js` (12/03) synthetic mouse-like handwriting from the Hershey single-stroke fonts (public domain; data and licence note in `../report/polish_1202/hershey_font/`), 30 notes at two distortion levels, for the stress test only
- `static/js/inksamples.js` synthetic handwriting (a system font, thinned and wobbled; not a person's writing) for the tests, figures and video; made by `../report/polish_1202/scripts/make_ink_samples.py`
- `test_server.py` (12/02) the server's token checks for `--lan`, with Flask's test client (run by `run_tests.sh`)
- `static/js/scenarios.js` the mornings (0 practice, 1 to 3 measured)
- `static/js/main.js` the clock, the script of the chosen morning, conditions, notes, undo, autopilot, study questionnaire, end-of-morning summary
- `static/js/selftest.js`, `wordtest.js` the self-tests; `simuser.js` the simulated users
- `static/ongoing.html` the ongoing task for the study (sums on a second screen, logged as `ongoing-<pid>`)
- `static/perception.html` a five-minute reading check of the notation (pictures of the board, nine questions, logged as `perception-<pid>`; `?auto=1` answers for testing); analysis in `../study/analyze_perception.py`
- `static/experimenter.html` for running the study: per participant id, the practice and measured links in the counterbalanced order, and a log check (`/api/sessions?pid=`)
- `analyze.py` one row per session from `logs/` (quick look); the study analysis is `../study/analyze_study.py`
- `run_tests.sh` runs every self-test offline and prints a PASS/FAIL summary
- `logs_dev/` sessions from development runs
