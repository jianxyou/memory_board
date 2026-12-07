"""One row per session from logs/*.jsonl: condition, how the morning went, and how much the person had to do.

    python3 analyze.py                 # all sessions that reached the end
    python3 analyze.py --all           # also sessions that stopped early
Measures (the study's dependent variables, as logged):
  tasks_ok        of the four scripted tasks (keys on time, plants left alone, trash on time, laundry after 10:50)
  robot_asks      questions the robot put to the person (sticky notes in C, chat messages in A): interruptions
  answered, answer_min   sticky notes answered, and the median sim minutes from note to answer
  edits           direct changes on the board (write, cross out, erase, move a magnet, reschedule, confirm, pin, circle)
  chat_msgs, chat_chars  what the person typed (A)
  reroutes        times the robot changed course because its memory changed under it
  search_trips    places the robot walked to while looking for something it had lost track of
  inspects, insp_doubtful  times the pointer rested on a line or magnet for 300 ms or more, and the share of those on
                  lines that were faded (confidence < 0.5) or blurred (clarity < 0.9) at the time (H2 of study/protocol.md)
  tlx, trust      raw NASA-TLX (mean of six 0-100 scales) and the 7-point trust statement, in study mode (?study=1)
"""
import json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
EDITS = ('write', 'strike', 'erase', 'move_magnet', 'reschedule', 'confirm', 'pin', 'circle')


def session(path):
    ev = [json.loads(l) for l in open(path)]
    start = next((e for e in ev if e['type'] == 'session_start'), {})
    end = next((e for e in ev if e['type'] == 'session_end'), None)
    answers = [e['after'] for e in ev if e['type'] == 'sticky_answer']
    ins = [e for e in ev if e['type'] == 'inspect']
    q = next((e['answers'] for e in ev if e['type'] == 'questionnaire'), None)
    tlx = [q[k] for k in ('mental', 'physical', 'temporal', 'performance', 'effort', 'frustration')] if q else None
    row = dict(session=os.path.basename(path)[:-6], cond=start.get('cond', '?'), morning=start.get('morning', 1), auto=bool(start.get('autopilot')), offline=bool(start.get('offline')),
               inspects=len(ins), insp_doubtful=round(sum(1 for e in ins if e.get('conf', 1) < 0.5 or (e.get('clarity') or 1) < 0.9) / len(ins), 2) if ins else None,
               finished=end is not None,
               tasks_ok=sum(1 for _, (v, ok) in end['outcomes'] if ok) if end else None,
               outcomes='; '.join('%s: %s' % (k.split(' ')[0], v) for k, (v, ok) in end['outcomes']) if end else '',
               robot_asks=sum(e['type'] == 'ask' for e in ev), answered=len(answers),
               answer_min=round(statistics.median(answers), 2) if answers else None,
               edits=sum(e['type'] in EDITS for e in ev), chat_msgs=sum(e['type'] == 'chat_send' for e in ev),
               chat_chars=sum(len(e.get('text', '')) for e in ev if e['type'] == 'chat_send'),
               reroutes=sum(e['type'] == 'robot_reroute' for e in ev), search_trips=sum(e['type'] == 'robot_search' for e in ev),
               tlx=round(sum(tlx) / 6, 1) if tlx else None, trust=q.get('trust') if q else None)
    return row


def main():
    d = os.path.join(HERE, 'logs')
    rows = [session(os.path.join(d, f)) for f in sorted(os.listdir(d)) if f.endswith('.jsonl')]
    if '--all' not in sys.argv:
        rows = [r for r in rows if r['finished']]
    cols = ['session', 'cond', 'morning', 'auto', 'tasks_ok', 'robot_asks', 'answered', 'answer_min', 'edits', 'chat_msgs', 'chat_chars', 'reroutes', 'search_trips', 'inspects', 'insp_doubtful', 'tlx', 'trust']
    print(' '.join('%-24s' % c if c == 'session' else '%10s' % c for c in cols))
    for r in rows:
        print(' '.join('%-24s' % r[c] if c == 'session' else '%10s' % r[c] for c in cols))
    print('\n%d sessions' % len(rows))


if __name__ == '__main__':
    main()
