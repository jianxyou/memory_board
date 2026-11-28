# Memory Board

A home robot's memory as a whiteboard (IFT6077 project). Web prototype with a simulated house, three conditions, and a log of every interaction.

## Run

    python3 server.py              # then open http://127.0.0.1:8765/

Needs Flask. The language model goes through OpenRouter (key in the file named by `OPENROUTER_KEY_FILE`, default `../../.openrouter_key`, never printed; model `MB_MODEL`, default `google/gemini-3.1-flash-lite`). Without network add `&offline=1`: a rule-based parser does the same jobs.

URL options: `cond=A|B|C`, `morning=1|2|3` (three mornings with the same structure, `static/js/scenarios.js`), `speed=1` (one simulated minute per 3 s at 1x), `autopilot=1` (an ideal participant's moves), `start=1`, `until=<minute of the day>` (pause there), `offline=1`, `noanim=1` (for screenshots), `noanswer=1` (autopilot ignores the robot's notes), `selftest=1` (drives every gesture with synthetic pointer events and prints PASS/FAIL), `situations=1` / `situations=words` (cancel while carrying, urgent tasks, word magnets), `parsetest=1` / `parsetest=heldout` and `wordtest=1` (how notes, chat messages and magnet words are read), `demo=1` (the clock stops when the robot sticks a note, and goes on once it is answered), `study=1` (after each morning: NASA-TLX and three 7-point statements, logged; no score shown), `nobrief=1` (no briefing card).

## Conditions

- **A chat**: the memory as a message stream; you type to change it; the robot asks in the chat.
- **B board**: the whiteboard with fading ink, blur and the instruments; the robot never asks.
- **C board + notes**: B, and the robot sticks a note on a doubtful line before acting on it.

## On the board

| Tool | Gesture | Effect |
|---|---|---|
| hand | drag a to-do up/down | new time (5-minute steps) |
| hand | tap a line | "still true" |
| hand | drag a magnet on the sketch | where the thing is |
| blue / red marker | click, write, Enter | new to-do or place (red: urgent, does not fade) |
| marker | swipe across a line | cross out: cancel / not there any more |
| marker | loop round a room on the sketch | the robot goes to look |
| eraser | rub a line | the robot forgets it |
| magnets | click a line | it stops fading |
| word magnets | click a line, write a few words (ask me first, wait for me, keep fresh), then click other lines to reuse it | the robot asks on that line (also in B), waits for a tap, or stops doubting it; click the tool again for a new magnet |

Keys: H hand, B blue marker, R red marker, E eraser, M magnets, W word magnets, Space start/pause. The robot's notes can be dragged aside by their top line.

The dotted red route on the sketch is the robot's next errand, drawn from its memory.

## Files

- `server.py`: static files, the model proxy, `/api/log` (writes `logs/<session>.jsonl`)
- `static/js/world.js` house, objects, perception (clear up close, glimpses farther away or through doors)
- `static/js/memory.js` lines, confidence decay, what the robot's sightings change
- `static/js/agent.js` the robot: schedule, fetch, search, when to ask
- `static/js/board.js` the whiteboard and its instruments; `chat.js` condition A; `house.js` the real house
- `static/js/llm.js` the three model calls with their rule-based fallbacks, and the log
- `static/js/scenarios.js` the three mornings: what Sam moves and texts, the deadline, the rescheduled task, how each is scored
- `static/js/main.js` the clock, the script of the chosen morning, conditions, notes, autopilot, the end-of-morning summary
- `analyze.py` one row per session from `logs/` (outcomes, interruptions, edits, typing, reroutes)
- `logs_dev/` sessions from development runs
