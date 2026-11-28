// ?wordtest=1: how the model reads the words on a magnet (each phrasing with the effect we mean)
export async function wordtest() {
  const L = await import('./llm.js');
  const cases = [['ask me first', 'ask'], ['check with me', 'ask'], ['wait for me', 'hold'], ["don't start till I'm back", 'hold'],
                 ['keep fresh', 'fresh'], ['this is right', 'fresh'], ['trust this one', 'fresh'], ['ask before doing', 'ask'],
                 ['not yet', 'hold'], ['call me', 'ask']];
  const out = [];
  let m = 0, r = 0;
  for (const [text, want] of cases) {
    const got = await L.wordEffect(text, false), rule = L.wordRules(text);
    m += got.effect === want; r += rule === want;
    out.push(`${got.effect === want ? 'PASS' : 'FAIL'} model ${got.effect} (${got.by}) | ${rule === want ? 'PASS' : 'FAIL'} rules ${rule} | "${text}" -> ${want}`);
  }
  out.unshift(`model ${m}/${cases.length}, rules ${r}/${cases.length}`);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}
