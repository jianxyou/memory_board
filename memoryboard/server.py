"""Memory Board: the small server behind the page.

Serves static/ (the board, the house, the robot's mind all run in the browser), proxies the language-model calls
so the key stays on this machine, and appends every logged interaction to logs/<session>.jsonl.

    python3 server.py            # http://127.0.0.1:8765/
Environment: MB_MODEL (OpenRouter model id, default google/gemini-3.1-flash-lite), MB_PORT,
OPENROUTER_KEY_FILE (default ../../.openrouter_key, never printed).
"""
import json
import os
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
_lock = threading.Lock()
usage = {'calls': 0, 'cost': 0.0}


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
    """{system, prompt, max_tokens?, json?} -> {text, cost}. Empty text on failure; the page has fallbacks."""
    q = request.get_json(force=True)
    body = {'model': q.get('model') or MODEL, 'temperature': q.get('temperature', 0.0),
            'max_tokens': int(q.get('max_tokens', 400)), 'reasoning': {'enabled': False}, 'usage': {'include': True},
            'messages': ([{'role': 'system', 'content': q['system']}] if q.get('system') else []) +
                        [{'role': 'user', 'content': q['prompt']}]}
    if q.get('json'):
        body['response_format'] = {'type': 'json_object'}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + _key()})
    text, err = '', None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.loads(r.read())
            text = data['choices'][0]['message'].get('content') or ''
            with _lock:
                usage['calls'] += 1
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


@app.route('/api/logs/<sess>')
def read_log(sess):
    sess = ''.join(c for c in sess if c.isalnum() or c in '-_')[:64]
    p = os.path.join(LOGS, sess + '.jsonl')
    if not os.path.exists(p):
        return jsonify([])
    return jsonify([json.loads(l) for l in open(p)])


@app.route('/api/usage')
def get_usage():
    return jsonify(usage)


if __name__ == '__main__':
    port = int(os.environ.get('MB_PORT', '8765'))
    print('Memory Board on http://127.0.0.1:%d/  model %s' % (port, MODEL))
    app.run(host='127.0.0.1', port=port, debug=False, threaded=True)
