// SEC fight songs: plays songs/<team>1.mp3 ... 5.mp3 when your team scores a TD or wins.
(() => {
  const DELAY_MS = 1800; // raise or lower to line up with the fireworks
  const OPTIONS_ROOM = 18;
  let on = true, pending;
  try { on = localStorage.getItem('rbuFightSongs') !== 'off'; } catch (_) {}
  const TEAMS = ['alabama','arkansas','auburn','florida','georgia','kentucky','lsu','mississippi-state',
    'missouri','oklahoma','ole-miss','south-carolina','tennessee','texas','texas-am','vanderbilt'];
  const ALIAS = {mississippi:'ole-miss', mississippist:'mississippi-state', msstate:'mississippi-state',
    olemiss:'ole-miss', mizzou:'missouri', bama:'alabama', vandy:'vanderbilt', tamu:'texas-am',
    louisianastate:'lsu', scarolina:'south-carolina'};
  const SILENT = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
  const audio = new Audio(), last = {};
  const plain = n => String(n || '').toLowerCase().replace(/[^a-z]/g, '');
  const match = n => TEAMS.find(t => plain(t) === plain(n)) || ALIAS[plain(n)];
  let prev = null, unlocked = false, stopTimer, seen = 'no game yet';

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
    stopTimer = setTimeout(() => audio.pause(), 60000); // safety limit
  }

  setInterval(() => {
    let c;
    try { c = GetWithArray(YYASSET_REF(0x69))[0]; } catch (_) { return; }
    if (!c || !Array.isArray(c.gmlteam_score)) { prev = null; return; }
    const me = Number(c.gmlhuman_team);
    if (me !== 0 && me !== 1) { prev = null; return; }
    const name = c.gmlteam_name && c.gmlteam_name[me];
    const now = {name, mine: Number(c.gmlteam_score[me]), other: Number(c.gmlteam_score[1 - me]),
      final: Number(c.gmlcomm_stage) === 31, kickoff: Number(c.gmldown) === 99};
    seen = `team "${name}" -> ${match(name) || 'no SEC match'}, score ${now.mine}-${now.other}`;
    const team = match(name);
    if (team && prev && prev.name === name) {
      const td = now.mine - prev.mine === 6;
      const won = now.final && !prev.final && now.mine > now.other;
      // Wait for the fireworks noise to finish before the song starts.
      if (td) pending = setTimeout(() => play(team), DELAY_MS);
      else if (won) play(team);
    }
    // The next kickoff means the 1 or 2 point conversion is over.
    if (prev && !prev.kickoff && now.kickoff && !now.final) { clearTimeout(pending); audio.pause(); }
    prev = now;
  }, 300);

  // On/off button in the game's Options screen.
  const toggle = document.createElement('button');
  toggle.style.cssText = 'position:fixed;right:8px;top:8px;z-index:2147483647;display:none;padding:8px 14px;background:#3a2651;color:#fff;border:3px solid #fff;border-radius:6px;box-shadow:-3px 3px 0 #666;font-size:12px;letter-spacing:2px';
  const label = () => { toggle.textContent = 'FIGHT SONGS: ' + (on ? 'ON' : 'OFF'); };
  toggle.onclick = () => {
    on = !on; label();
    if (!on) { clearTimeout(pending); audio.pause(); }
    try { localStorage.setItem('rbuFightSongs', on ? 'on' : 'off'); } catch (_) {}
  };
  label();
  setInterval(() => {
    let here = false;
    try { here = g_pBuiltIn.get_current_room() === OPTIONS_ROOM; } catch (_) {}
    if (here && !toggle.isConnected) {
      document.body.append(toggle);
      const styled = document.querySelector('.rbc-ui-btn');
      toggle.style.fontFamily = styled ? getComputedStyle(styled).fontFamily : 'monospace';
    }
    toggle.style.display = here ? 'block' : 'none';
  }, 300);
  window.FightSongs = {status: () => seen, test: t => play(t)};
})();
