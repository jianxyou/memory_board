"""Server checks (12/02), offline: Flask's test client, no socket is opened and the model is never called.
With --lan, a request from another machine needs the token; the model proxy and the sync are guarded like everything else.
    python3 test_server.py      (prints PASS / FAIL lines; run_tests.sh runs it)"""
import json

import server

out = []
ok = lambda name, cond, extra='': out.append(('PASS ' if cond else 'FAIL ') + name + (' (' + str(extra) + ')' if extra else ''))
c = server.app.test_client()
LAN = {'REMOTE_ADDR': '192.168.1.50'}
LOCAL = {'REMOTE_ADDR': '127.0.0.1'}

server.LAN_TOKEN = None
ok('without --lan, the page is served to this computer', c.get('/', environ_base=LOCAL).status_code == 200)
server.LAN_TOKEN = 'tok-test-123'
r = c.get('/', environ_base=LAN)
ok('with --lan, another machine without the token gets 403', r.status_code == 403, r.status_code)
r = c.post('/api/llm', data=json.dumps({'prompt': 'x'}), content_type='application/json', environ_base=LAN)
ok('with --lan, the model proxy refuses another machine without the token (no call is made)', r.status_code == 403 and server.usage['calls'] == 0, r.status_code)
r = c.post('/api/sync', data=json.dumps({'chan': 'x', 'cmd': {'type': 'play'}}), content_type='application/json', environ_base=LAN)
ok('with --lan, the sync refuses another machine without the token', r.status_code == 403, r.status_code)
r = c.get('/?t=wrong', environ_base=LAN)
ok('a wrong token gets 403', r.status_code == 403, r.status_code)
c2 = server.app.test_client()
r = c2.get('/?view=board&t=tok-test-123', environ_base=LAN)
ok('the right token in the URL opens the page and sets a cookie', r.status_code == 200 and 'mb_t=tok-test-123' in (r.headers.get('Set-Cookie') or ''), r.status_code)
r = c2.get('/static/js/main.js', environ_base=LAN)
ok('with the cookie, the page can load its scripts', r.status_code == 200, r.status_code)
r = c2.post('/api/sync', data=json.dumps({'chan': 'tok', 'state': {'t': 1}}), content_type='application/json', environ_base=LAN)
ok('with the cookie, the board can post its state', r.status_code == 200, r.status_code)
ok('this computer never needs the token', c.get('/api/usage', environ_base=LOCAL).status_code == 200)
r = c.post('/api/llm', data=json.dumps({'prompt': 'x', 'image': 'data:text/html;base64,AAAA'}), content_type='application/json', environ_base=LOCAL)
ok('the model proxy accepts only PNG images (and does not call the model otherwise)', r.get_json()['error'] == 'bad image' and server.usage['calls'] == 0, r.get_json().get('error'))
server.LAN_TOKEN = None
print('\n'.join(out))
