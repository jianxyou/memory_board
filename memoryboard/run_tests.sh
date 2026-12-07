#!/bin/bash
# Runs every self-test of the prototype in headless Chrome (offline: no language model, no credit used; handwriting is
# read by a stub) and the server's checks, and prints a summary.
#   ./run_tests.sh            (the server must be running on 127.0.0.1:8765)
# Each page writes its results into <pre id="selftest">; this script prints them and counts PASS / FAIL.
CH="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROF=$(mktemp -d)
run() {   # $1 name, $2 query, $3 virtual-time budget (ms)
  out=$("$CH" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PROF/$1" --window-size="${5:-1600,1000}" \
        --virtual-time-budget="$3" --dump-dom "http://127.0.0.1:8765/?$2" 2>/dev/null | python3 -c "
import sys, re, html
d = sys.stdin.read()
m = re.search(r'<pre id=\"selftest\">(.*?)</pre>', d, re.S)
print(html.unescape(m.group(1)) if m else 'FAIL no result')")
  if [ "$4" = "score" ]; then echo "== $1: $(echo "$out" | head -1)"; return; fi   # accuracy tests: a score, not pass/fail
  echo "== $1"; echo "$out"
  ALL="$ALL"$'\n'"$out"
}
ALL=""
run gestures     "selftest=1&offline=1&cond=C&nobrief=1" 60000
run features     "features=1&offline=1&cond=C&nobrief=1" 60000
run wait         "features=wait&wait=3&cond=C&start=1&speed=20&offline=1&nobrief=1" 300000
run late-notes   "features=late&cond=C&start=1&speed=20&offline=1&nobrief=1" 300000
run chat-query   "features=chat&cond=A&offline=1&nobrief=1" 60000
run demo-mode    "features=demo&cond=C&demo=1&start=1&speed=20&offline=1&nobrief=1" 300000
run questionnaire "features=questionnaire&cond=B&study=1&start=1&speed=30&offline=1&nobrief=1" 300000
run keyboard     "features=keys&cond=C&offline=1&nobrief=1" 60000
run play-sam     "features=wizard&cond=C&offline=1&nobrief=1" 60000
run plan         "features=plan&cond=B&offline=1&nobrief=1" 60000
run look         "features=look&cond=C&offline=1&nobrief=1" 60000
run gestures-classic "selftest=1&offline=1&cond=C&nobrief=1&look=classic" 60000
run gestures-ink0 "selftest=1&offline=1&cond=C&nobrief=1&ink=0" 60000
run ink          "features=ink&cond=C&offline=1&nobrief=1" 120000
run show         "features=show&cond=C&offline=1&nobrief=1" 60000
run touch        "features=touch&cond=C&offline=1&nobrief=1&touch=1" 60000
run sync         "features=sync&view=board&chan=selftest&cond=C&offline=1&nobrief=1" 60000
run deepen       "features=deepen&cond=C&offline=1&nobrief=1" 120000
run deepen2      "features=deepen2&cond=C&offline=1&nobrief=1" 120000
run deepen2-B    "features=deepen2&cond=B&offline=1&nobrief=1" 120000
run whiteboard   "features=whiteboard&cond=C&offline=1&nobrief=1" 120000      # 12/06 Part A (S1): tick, strips, note boxes, loop, help sheet, free play
run whiteboard-B "features=whiteboard&cond=B&offline=1&nobrief=1" 120000
run whiteboard-study "features=whiteboard&cond=C&morning=0&study=1&phone=1&offline=1&nobrief=1" 60000
run notes-1440   "features=notes&cond=C&offline=1&nobrief=1&noanim=1" 120000 "" 1440,987
run notes-1280   "features=notes&cond=C&offline=1&nobrief=1&noanim=1" 120000 "" 1280,887
run situations   "situations=1&cond=C&start=1&speed=20&offline=1&nobrief=1" 300000
run word-magnets "situations=words&cond=B&start=1&speed=20&offline=1&nobrief=1" 300000
run magnets      "features=magnets&cond=C&offline=1&nobrief=1" 300000      # 12/06 Part B engine (S2a): the clock is moved by the test, not started
run magnets-B    "features=magnets&cond=B&offline=1&nobrief=1" 300000
run instruments  "features=instruments&cond=B&morning=0&offline=1&nobrief=1" 300000      # 12/06 Part B interface (S2b), checked the 12/07 way (sentencetest.js): the tray, loading by touch, the pickers, Sam's note, D2b, D1c, M5
run instruments-C "features=instruments&cond=C&morning=0&offline=1&nobrief=1" 300000
run instruments-1280 "features=instruments&cond=C&morning=0&offline=1&nobrief=1" 300000 "" 1280,887     # the same at 1280 wide (the to-do strips stay in their column there too)
run sentences    "features=sentences&cond=B&morning=0&offline=1&nobrief=1" 300000 "" 1440,987      # 12/07 Part M (stage 2, sentencetest.js): drag from the tray, preview, refusals, pickers, tray, attribution, keys, layout
run sentences-C  "features=sentences&cond=C&morning=0&offline=1&nobrief=1" 300000
run sentences-1280 "features=sentences&cond=C&morning=0&offline=1&nobrief=1" 300000 "" 1280,887
run sentences-study "features=sentences&cond=C&morning=0&study=1&offline=1&nobrief=1" 300000
run sentences-classic "features=sentences&cond=C&morning=0&offline=1&nobrief=1&look=classic" 300000
run views        "features=views&cond=C&morning=0&offline=1&nobrief=1" 300000      # 12/06 Part D (S3): the linked views (viewstest.js; deepen_1206/views_matrix.md names each check)
run views-B      "features=views&cond=B&morning=0&offline=1&nobrief=1" 300000
run views-scripted "features=views&cond=C&morning=1&offline=1&nobrief=1" 60000     # the flags of D3 are read when the page loads: one page each
run views-god    "features=views&cond=C&morning=1&god=1&offline=1&nobrief=1" 60000
run views-god0   "features=views&cond=C&morning=0&god=0&offline=1&nobrief=1" 60000
run views-study  "features=views&cond=C&morning=0&study=1&god=1&offline=1&nobrief=1" 60000
run views-sync   "features=views&view=board&chan=viewstest&cond=C&morning=0&offline=1&nobrief=1" 60000
run now-B        "livetest=now&cond=B&morning=0&offline=1&nobrief=1&noanim=1" 120000      # 12/07 stage 1 (livetest.js): the L2 schedule, U1 caption, U2 "Robot now" line and pointing at the robot
run now-C        "livetest=now&cond=C&morning=0&offline=1&nobrief=1&noanim=1" 120000
run now-1280     "livetest=now&cond=C&morning=0&offline=1&nobrief=1&noanim=1" 120000 "" 1280,887
run now-A        "livetest=now&cond=A&morning=0&offline=1&nobrief=1&noanim=1" 60000
run now-study    "livetest=now&cond=C&morning=0&study=1&offline=1&nobrief=1&noanim=1" 60000
run malleable    "features=malleable&cond=C&morning=0&offline=1&nobrief=1&noanim=1" 300000 "" 1440,987      # 12/07 stage 3 (malleabletest.js): U3 tray sizes, T1 paper slip, T2 offers S1/S2, T3 nothing moves by itself
run malleable-B  "features=malleable&cond=B&morning=0&offline=1&nobrief=1&noanim=1" 300000
run malleable-1280 "features=malleable&cond=C&morning=0&offline=1&nobrief=1&noanim=1" 300000 "" 1280,887
run malleable-study "features=malleable&cond=C&morning=0&study=1&offline=1&nobrief=1&noanim=1" 60000      # offers off in a study, cond A, the old look, suggest=0
run malleable-A  "features=malleable&cond=A&morning=0&offline=1&nobrief=1&noanim=1" 60000
run malleable-classic "features=malleable&cond=C&morning=0&offline=1&nobrief=1&noanim=1&look=classic" 60000
run malleable-suggest0 "features=malleable&cond=C&morning=0&offline=1&nobrief=1&noanim=1&suggest=0" 60000
run tray         "features=tray&cond=C&morning=0&offline=1&nobrief=1&noanim=1" 120000 "" 1440,900      # 12/07 Stage E (malleabletest.js featuresTray): two starters; "ask Sam" joins the tray by the offer, the picker, the paper slip; no two alike
run tray-B       "features=tray&cond=B&morning=0&offline=1&nobrief=1&noanim=1" 120000
run tray-1280    "features=tray&cond=C&morning=0&offline=1&nobrief=1&noanim=1" 120000 "" 1280,800
run tray-3       "features=tray&cond=B&morning=0&offline=1&nobrief=1&noanim=1&starters=3" 120000 "" 1440,900      # ?starters=3: the old tray
run tray-study   "features=tray&cond=C&morning=0&study=1&offline=1&nobrief=1&noanim=1" 120000
run tray-classic "features=tray&cond=C&morning=0&offline=1&nobrief=1&noanim=1&look=classic" 120000
run tray-A       "features=tray&cond=A&morning=0&offline=1&nobrief=1&noanim=1" 60000
run parse-rules  "parsetest=1&offline=1&nobrief=1" 60000 score
run parse-heldout-rules "parsetest=heldout&offline=1&nobrief=1" 60000 score
run notes-heldout-rules "stickytest=1&offline=1&nobrief=1" 60000 score
run ideal-user   "batch=ideal&cond=C" 300000
run fuzz-B       "fuzz=1&cond=B&morning=1&start=1&speed=8&offline=1&nobrief=1" 900000
run fuzz-C       "fuzz=1&cond=C&morning=2&start=1&speed=8&offline=1&nobrief=1" 900000
rm -rf "$PROF"
# the server's token checks for --lan (Flask test client: no socket, no model call)
out=$(cd "$(dirname "$0")" && python3 test_server.py 2>&1); echo "== server"; echo "$out"; ALL="$ALL"$'\n'"$out"
P=$(echo "$ALL" | grep -c '^PASS'); F=$(echo "$ALL" | grep -c '^FAIL')
echo; echo "TOTAL: $P PASS, $F FAIL (the parse tests are accuracy scores, not counted here)"
