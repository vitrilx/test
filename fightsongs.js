// SEC fight songs: plays songs/<team>1.mp3 ... 5.mp3 when your team scores a TD or wins.
(() => {
  const TEAMS = ['alabama','arkansas','auburn','florida','georgia','kentucky','lsu','mississippi-state',
    'missouri','oklahoma','ole-miss','south-carolina','tennessee','texas','texas-am','vanderbilt'];
  const ALIAS = {mississippi:'ole-miss', mississippist:'mississippi-state', msstate:'mississippi-state',
    olemiss:'ole-miss', mizzou:'missouri', bama:'alabama', vandy:'vanderbilt', tamu:'texas-am',
    louisianastate:'lsu', scarolina:'south-carolina'};
  const SILENT = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
  const audio = new Audio(), last = {};
  const plain = n => String(n || '').toLowerCase().replace(/[^a-z]/g, '');
  const match = n => TEAMS.find(t => plain(t) === plain(n)) || ALIAS[plain(n)];
  let prev = null, unlocked = false, on = true, stopTimer, seen = 'no game yet';

  const unlock = () => {
    if (unlocked) return;
    audio.src = SILENT;
    audio.play().then(() => { unlocked = true; }).catch(() => {});
  };
  addEventListener('touchend', unlock, true);
  addEventListener('mouseup', unlock, true);
  addEventListener('keydown', unlock, true);

  function play(team, i = (last[team] || 0) % 5 + 1) {
    if (!on) return;
    clearTimeout(stopTimer);
    audio.onerror = () => { if (i > 1) play(team, 1); };
    audio.onplaying = () => { last[team] = i; };
    audio.src = `songs/${team}${i}.mp3`;
    audio.play().catch(() => {});
    stopTimer = setTimeout(() => audio.pause(), 15000);
  }

  setInterval(() => {
    let c;
    try { c = GetWithArray(YYASSET_REF(0x69))[0]; } catch (_) { return; }
    if (!c || !Array.isArray(c.gmlteam_score)) { prev = null; return; }
    const me = Number(c.gmlhuman_team);
    if (me !== 0 && me !== 1) { prev = null; return; }
    const name = c.gmlteam_name && c.gmlteam_name[me];
    const now = {name, mine: Number(c.gmlteam_score[me]), other: Number(c.gmlteam_score[1 - me]),
      final: Number(c.gmlcomm_stage) === 31};
    seen = `team "${name}" -> ${match(name) || 'no SEC match'}, score ${now.mine}-${now.other}`;
    const team = match(name);
    if (team && prev && prev.name === name) {
      const td = now.mine - prev.mine === 6;
      const won = now.final && !prev.final && now.mine > now.other;
      if (td || won) play(team);
    }
    prev = now;
  }, 300);

  const button = document.createElement('button');
  button.textContent = '♪ on';
  button.style.cssText = 'position:fixed;left:4px;top:4px;z-index:2147483647;opacity:.6;padding:6px';
  button.onclick = () => {
    on = !on; button.textContent = on ? '♪ on' : '♪ off';
    if (!on) audio.pause();
  };
  const info = document.createElement('div');
  info.style.cssText = 'position:fixed;left:52px;top:10px;z-index:2147483647;font:11px monospace;color:#fff;background:#000a;padding:2px 4px;pointer-events:none';
  setInterval(() => { info.textContent = 'TEST: ' + seen + (audio.error ? ' | song file not found' : ''); }, 500);
  const add = () => document.body ? document.body.append(button, info) : setTimeout(add, 200);
  add();
  window.FightSongs = {status: () => seen, test: t => play(t)};
})();
