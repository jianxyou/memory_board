# Memory Board

Course project for IFT6077 (human-AI interaction), Université de Montréal, fall 2026.

A home robot's memory shown as a whiteboard. Every memory is a line of marker. The ink fades when the robot has not checked in a while, and is blurry when it only got a quick look. People keep the board right with whiteboard tools: cross a line out, rub it out, move it, put a magnet on it, circle a room on the sketch of the house. The robot can stick a note on a line it is unsure about.

## Folders

- `memoryboard/`: the web prototype (simulated house and robot, three study conditions, interaction logs). How to run it: [memoryboard/README.md](memoryboard/README.md).
- `report/`: the project report (`memoryboard_report.tex`, ACM format) with its figures, and the script for the five-minute demo.
- `proposal/`: the project proposal and earlier drafts.

## Quick start

    cd memoryboard
    pip install flask
    python3 server.py
    # open http://127.0.0.1:8765/?cond=C&demo=1

The language model is called through OpenRouter. Put the key in a file and point `OPENROUTER_KEY_FILE` to it. Without a key, add `&offline=1` to the URL: a rule-based parser does the same jobs.

Fonts in `memoryboard/static/fonts/` (Caveat, Kalam, Patrick Hand) are under the SIL Open Font License 1.1; the license files are next to them.
