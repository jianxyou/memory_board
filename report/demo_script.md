# Memory Board: 5-minute demo (Dec 9)

Keys: H hand, B blue marker, R red marker, E eraser, M magnets, W word magnets; Space starts and pauses. The robot's notes can be dragged aside by their top line.

Setup before the slot: `python3 server.py` in `course_hci/memoryboard/`, open http://127.0.0.1:8765/?cond=C&demo=1&nobrief=1 in Chrome (demo=1 stops the clock whenever the robot sticks a note, until you answer it), full screen, zoom so the board and the house both show. Keep a second tab on `?cond=A` (chat) ready. Speed 1x. Do one dry run the same day (the model needs the network; with `&offline=1` everything still works with the rule-based parser).

## 0:00 to 0:40, the problem (board visible, clock paused at 9:45)

"This is a home robot's memory. It knows two kinds of things: what it has to do and when, and where it last saw your stuff. Both go stale while it's busy. Someone moves your keys, someone changes plans. Today you can't see any of that until the robot messes up. So we made its memory a whiteboard you can see and fix."

## 0:40 to 1:20, the metaphor (point at the board)

- "Every memory is a line of marker. Blue is what you wrote, black is what the robot saw, green is what someone else told it. There's a legend in the corner, like on a real board."
- "One thing a real whiteboard never does: our ink fades. When the robot hasn't seen your keys for a while, the line goes pale. If it only glimpsed something, the line is blurry."
- "The tools are the ones on a real board: markers, an eraser, magnets. And a little sketch of the house with magnets for your things."

## 1:20 to 3:30, live run (press Start, 1x)

1. **~9:50** Sam moves the keys (orange dot in the house, text on the phone). "The robot is in the laundry room. It didn't see that."
2. **~9:58** the robot walks into the living room. "It glimpses the mug on the shelf and rewrites that line itself, blurry, because it only saw it from across the room."
3. **10:01** Sam texts that the plants are watered. "I won't fix this one. Let's see if the robot asks." (The green line is already faded.)
4. **10:03** reminder on the phone. Pick the **blue marker**, click under the time ruler, write `keys to the front door by 10:20`, Enter. "It goes on the time ruler at 10:20."
5. The robot sticks a **note on the keys line**: "Are the keys still on the kitchen table?" with a button per room. Point at the dotted red route on the sketch first: "This is where it's about to go, the kitchen. Wrong." Tap **bedroom**. "The route flips to the bedroom."
6. **10:06** the dryer text. With the **hand**, drag the laundry line down to 10:50. "Time is height on the board, so moving the line moves the task."
7. Quick tour while it walks (pause if needed): **eraser** over a line ("the robot forgets it, a smudge stays"), a **magnet** on a line ("this one stays fresh"), swipe across a line with the marker ("crossed out = cancelled").
   If there is time: a **word magnet**. Write "ask me first" on it and stick it on the trash line: "a prompt I can stick on anything; now the robot will ask before it takes the trash out."
8. **~10:18**, right after the keys are at the door, the robot's second note, on the plants: "Sam asked at 9:30, still wanted?" Tap **skip it**.
9. Switch to 4x until 10:55. The summary shows 4 out of 4.

## 3:30 to 4:15, why this design

- Switch to the chat tab (`?cond=A`, Autopilot on, 4x) for a few seconds: "Same morning as a chat. Same fixes, but you type them, and the robot's updates scroll away."
- "We have three conditions: chat, board, board plus the robot's notes. Every click is logged."
- One sentence on the check: "With an ideal user all three get 4 out of 4, but chat takes 4 typed messages, the board 4 edits, and the board with notes 2 edits and 2 taps. If you ignore the notes, the robot walks to the wrong room and your keys come late."

## 4:15 to 5:00, study plan and close

"Next step is a within-subjects study, 12 to 18 people, three mornings, counterbalanced. We measure mistakes, interruptions, effort, and whether people check the faded lines more than the fresh ones. The idea in one line: let people see and touch the robot's memory, and let the robot ask about one line at a time."

## If something breaks

- Model slow or offline: reload with `&offline=1`; same demo, rule-based parsing.
- Lost the thread: Reset, turn on **Autopilot**, 2x, and narrate.
