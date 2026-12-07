# Memory Board

Course project for IFT6077 (human-AI interaction), Université de Montréal, fall 2026.

A home robot's memory shown as a whiteboard. Every memory is a line of marker. The ink fades when the robot has not checked in a while, and is blurry when it only got a quick look. People keep the board right with whiteboard tools: write a line by hand (a language model reads it and shows its reading beside the ink), cross a line out, rub it out, move it, put a magnet on it, circle a room on the sketch of the house, or drag a thing's magnet with a marker to show the robot an errand. The robot can stick a note on a line it is unsure about. The board also runs on a tablet (the pen writes, a finger moves things) next to a laptop that shows the house.

## Folders

- `memoryboard/`: the web prototype (simulated house and robot, three study conditions, study mode, simulated users, interaction logs, self-tests). How to run it: [memoryboard/README.md](memoryboard/README.md).
- `report/`: the project report (`memoryboard_report.tex`, ACM format, 8 pages) with its figures and bibliography, the demo script (`demo_script.md`, 5-minute demo), the 15-minute talk with its live-demo script (`talk15_1129.md`), the text of four extra slides (`slides_additions_1129.md`), rehearsal screenshots (`demo_frames/`) and before/after screenshots of the visual polish (`polish_1129/`). `backup_1128/` is the version of 11/28.
- `paper/`: a CHI 2027 Posters submission draft (`chi27_poster_draft.tex`/`.pdf`: anonymous, single-column ACM template, 4 pages plus references, revised after two internal reviews) and an outline for a UIST 2027 full paper (`uist27_outline.md`).
- `eval/`: analytic evaluation. `klm.py` (Keystroke-Level Model predictions), `sim_analysis.py` (tables and figure from the simulated-user runs), `cognitive_walkthrough.md`, `cognitive_dimensions.md`, and their results.
- `study/`: the user study, ready to run once ethics approval is in: `protocol.md`, `consent_outline.md` (and a French draft), `background_questionnaire.md`, `participant_instructions.md`, `recruitment_ad.md`, `session_plan.csv` (counterbalanced; also served as `memoryboard/static/experimenter.html`), `analyze_study.py` (statistics, `--selftest`, `--power`), `dryrun_logs/` (made-up sessions used to check the script; not data).
- `proposal/`: the project proposal and earlier drafts.
- Notes: `critique_1129.md` (self-critique against the syllabus), `venue_1129.md` (where to publish), `worklog_1129.md`, `REPORT_1129.md`, `worklog_1130.md`, `REPORT_1130.md`.
- 12/02: `course_concepts_1202.md` (each course topic: the interaction, the principle and the decision it drove, a rating), `report/demo_5min_1202.md` (the five-minute demo of December 9, with fallbacks), `report/polish_1202/` (before/after screenshots, the demo video, the two-device picture, the scripts that make them), `worklog_1202.md` (the night's log, in Chinese).

## Quick start

    cd memoryboard
    pip install flask
    python3 server.py
    # open http://127.0.0.1:8765/?cond=C&demo=1

The language model is called through OpenRouter. Put the key in a file and point `OPENROUTER_KEY_FILE` to it. Without a key, add `&offline=1` to the URL: a rule-based parser does the same jobs.

Fonts in `memoryboard/static/fonts/` (Caveat, Kalam, Patrick Hand) are under the SIL Open Font License 1.1; the license files are next to them.
