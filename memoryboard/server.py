"""Memory Board: the small server behind the page.

Serves static/ (the board, the house, the robot's mind all run in the browser), proxies the language-model calls
so the key stays on this machine, and appends every logged interaction to logs/<session>.jsonl.

    python3 server.py            # http://127.0.0.1:8765/ (this computer only)
    python3 server.py --lan      # also on the local network, for a tablet: every request from another machine must
                                 # carry a random token (printed with the URLs to open); the model proxy included
Environment: MB_MODEL (OpenRouter model id, default google/gemini-3.1-flash-lite), MB_PORT,
OPENROUTER_KEY_FILE (default ../../.openrouter_key, never printed).

Two devices (12/02): the board on a tablet (?view=board) runs the robot and the board; the laptop (?view=world) shows the
house and the phone. They meet in /api/sync: the board posts its state there and picks up the laptop's commands.
"""
import hmac
import json
import os
import secrets
import socket
import sys
import threading
import time
import urllib.error
import urllib.request

from flask import Flask, jsonify, request, send_from_directory

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, 'static')
LOGS = os.path.join(HERE, 'logs')
KEY_FILE = os.environ.get('OPENROUTER_KEY_FILE', os.path.join(HERE, '..', '..', '.openrouter_key'))
MODEL = os.environ.get('MB_MODEL', 'google/gemini-3.1-flash-lite')
URL = 'https://openrouter.ai/api/v1/chat/completions'

app = Flask(__name__, static_folder=None)
app.config['MAX_CONTENT_LENGTH'] = 2 * 1024 * 1024        # a handwriting image is a few tens of kB
_lock = threading.Lock()
usage = {'calls': 0, 'cost': 0.0, 'image_calls': 0, 'ms': []}     # ms: how long the last model calls took (the R of the KLM)
LAN_TOKEN = None                                         # set by --lan; None: only this computer can connect anyway
LOCAL = ('127.0.0.1', '::1')


@app.before_request
def guard():
    """With --lan, a request from another machine needs the token (in the URL once, then a cookie), or it gets 403."""
    if not LAN_TOKEN or request.remote_addr in LOCAL:
        return None
    t = request.args.get('t') or request.cookies.get('mb_t') or request.headers.get('X-MB-Token') or ''
    if not hmac.compare_digest(t.encode(), LAN_TOKEN.encode()):
        return ('Forbidden: open the URL with the token that server.py printed.', 403)
    return None


@app.after_request
def token_cookie(resp):
    if LAN_TOKEN and request.args.get('t') == LAN_TOKEN:
        resp.set_cookie('mb_t', LAN_TOKEN, httponly=True, samesite='Strict')
    return resp


def _key():
    with open(os.path.expanduser(KEY_FILE)) as f:
        return f.read().strip()


@app.route('/')
def index():
    return send_from_directory(STATIC, 'index.html')


@app.route('/static/<path:path>')
def static_file(path):
    return send_from_directory(STATIC, path)


@app.route('/api/llm', methods=['POST'])
def llm():
    """{system, prompt, max_tokens?, json?, image?} -> {text, cost}. Empty text on failure; the page has fallbacks.
    image: a PNG data URL (handwriting from the board), sent to the model with the prompt."""
    q = request.get_json(force=True)
    content = q['prompt']
    img = q.get('image')
    if img:
        if not (isinstance(img, str) and img.startswith('data:image/png;base64,') and len(img) < 600000):
            return jsonify({'text': '', 'error': 'bad image', 'calls': usage['calls'], 'cost': round(usage['cost'], 5)})
        content = [{'type': 'text', 'text': q['prompt']}, {'type': 'image_url', 'image_url': {'url': img}}]
    body = {'model': q.get('model') or MODEL, 'temperature': q.get('temperature', 0.0),
            'max_tokens': int(q.get('max_tokens', 400)), 'reasoning': {'enabled': False}, 'usage': {'include': True},
            'messages': ([{'role': 'system', 'content': q['system']}] if q.get('system') else []) +
                        [{'role': 'user', 'content': content}]}
    if q.get('json'):
        body['response_format'] = {'type': 'json_object'}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + _key()})
    text, err = '', None
    for attempt in range(3):
        try:
            t0 = time.time()
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.loads(r.read())
            text = data['choices'][0]['message'].get('content') or ''
            with _lock:
                usage['calls'] += 1
                usage['image_calls'] += 1 if img else 0
                usage['ms'] = (usage['ms'] + [{'image': bool(img), 'ms': round(1000 * (time.time() - t0))}])[-40:]
                usage['cost'] += (data.get('usage') or {}).get('cost') or 0.0
            break
        except urllib.error.HTTPError as e:
            err = 'HTTP %s %s' % (e.code, e.read()[:200].decode('utf-8', 'replace'))
            print('[llm]', err, file=sys.stderr)
            if e.code in (400, 401, 402, 404):
                break
        except Exception as e:
            err = repr(e)
            print('[llm]', err, file=sys.stderr)
        time.sleep(1 + attempt)
    return jsonify({'text': text, 'error': None if text else err, 'calls': usage['calls'], 'cost': round(usage['cost'], 5)})


@app.route('/api/log', methods=['POST'])
def log():
    """A list of events; each gets the wall-clock time and goes to logs/<session>.jsonl."""
    q = request.get_json(force=True)
    sess = ''.join(c for c in str(q.get('session', 'anon')) if c.isalnum() or c in '-_')[:64] or 'anon'
    os.makedirs(LOGS, exist_ok=True)
    with _lock, open(os.path.join(LOGS, sess + '.jsonl'), 'a') as f:
        for ev in q.get('events', []):
            ev['wall'] = time.time()
            f.write(json.dumps(ev) + '\n')
    return jsonify({'ok': True})


@app.route('/api/sim', methods=['POST'])
def sim():
    """Results of a simulated-user batch (static/js/simuser.js) -> sim/<name>.json."""
    q = request.get_json(force=True)
    name = ''.join(c for c in str(q.get('name', 'batch')) if c.isalnum() or c in '-_')[:40] or 'batch'
    d = os.path.join(HERE, 'sim')
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, name + '.json')
    with open(path, 'w') as f:
        json.dump(q.get('runs', []), f)
    return jsonify({'ok': True, 'path': os.path.relpath(path, HERE)})


@app.route('/api/logs/<sess>')
def read_log(sess):
    sess = ''.join(c for c in sess if c.isalnum() or c in '-_')[:64]
    p = os.path.join(LOGS, sess + '.jsonl')
    if not os.path.exists(p):
        return jsonify([])
    return jsonify([json.loads(l) for l in open(p)])


@app.route('/api/sessions')
def sessions():
    """For the experimenter page: the logged sessions of one participant (?pid=P07), with condition, morning and whether
    the morning reached its end and the questionnaire was filled in."""
    pid = request.args.get('pid', '')
    out = []
    if os.path.isdir(LOGS):
        for f in sorted(os.listdir(LOGS)):
            if not f.endswith('.jsonl') or f.startswith('ongoing'):
                continue
            try:
                with open(os.path.join(LOGS, f)) as fh:
                    first = json.loads(fh.readline() or '{}')
                    if first.get('type') != 'session_start' or first.get('pid') != pid:
                        continue
                    rest = fh.read()
                out.append({'session': f[:-6], 'cond': first.get('cond'), 'morning': first.get('morning'),
                            'ended': '"session_end"' in rest, 'questionnaire': '"type": "questionnaire"' in rest})
            except (OSError, ValueError):
                continue
    return jsonify(out)


@app.route('/api/usage')
def get_usage():
    return jsonify(usage)


# ------------------------------------------------------------------ two devices: the board (tablet) and the world (laptop)
_sync = {}


def _chan(name):
    name = ''.join(c for c in str(name or 'live') if c.isalnum() or c in '-_')[:32] or 'live'
    return _sync.setdefault(name, {'state': None, 'ver': 0, 'cmds': [], 't': 0.0})


@app.route('/api/sync', methods=['GET', 'POST'])
def sync():
    """GET ?chan=: the board's last state (for the world view). POST {chan, state}: the board publishes its state and
    gets the commands queued for it. POST {chan, cmd}: the world view queues a command (play, move a thing, hover, a click)."""
    if request.method == 'GET':
        with _lock:
            c = _chan(request.args.get('chan'))
            return jsonify({'ver': c['ver'], 'age': round(time.time() - c['t'], 2) if c['t'] else None, 'state': c['state']})
    q = request.get_json(force=True)
    with _lock:
        c = _chan(q.get('chan'))
        if 'cmd' in q:
            c['cmds'] = (c['cmds'] + [q['cmd']])[-50:]
            return jsonify({'ok': True, 'queued': len(c['cmds'])})
        c['state'] = q.get('state')
        c['ver'] += 1
        c['t'] = time.time()
        cmds, c['cmds'] = c['cmds'], []
        return jsonify({'ok': True, 'ver': c['ver'], 'cmds': cmds})


def _lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))                  # no packet is sent; this only picks the outgoing interface
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


if __name__ == '__main__':
    port = int(os.environ.get('MB_PORT', '8765'))
    if '--lan' in sys.argv[1:]:
        LAN_TOKEN = secrets.token_urlsafe(16)
        ip = _lan_ip()
        print('Memory Board on the local network (model %s). Every other device needs the token below.' % MODEL)
        print('  tablet (the board):  http://%s:%d/?view=board&cond=C&demo=1&nobrief=1&t=%s' % (ip, port, LAN_TOKEN))
        print('  this laptop (house): http://127.0.0.1:%d/?view=world' % port)
        print('  one screen, as before: http://127.0.0.1:%d/' % port)
        app.run(host='0.0.0.0', port=port, debug=False, threaded=True)
    else:
        print('Memory Board on http://127.0.0.1:%d/  model %s  (this computer only; --lan for a tablet)' % (port, MODEL))
        app.run(host='127.0.0.1', port=port, debug=False, threaded=True)
