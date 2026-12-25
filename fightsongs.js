// SEC fight songs: plays songs/<team>1.mp3 ... 5.mp3 when your team scores a TD or wins.
(() => {
  const DELAY_MS = 800; // raise or lower to line up with the fireworks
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

  let counted = false;
  const start = team => { clearTimeout(pending); pending = setTimeout(() => play(team), DELAY_MS); };
  setInterval(() => {
    let c;
    try { c = GetWithArray(YYASSET_REF(0x69))[0]; } catch (_) { return; }
    if (!c || !Array.isArray(c.gmlteam_score)) { prev = null; return; }
    const me = Number(c.gmlhuman_team);
    if (me !== 0 && me !== 1) { prev = null; return; }
    const name = c.gmlteam_name && c.gmlteam_name[me];
    const now = {name, mine: Number(c.gmlteam_score[me]), other: Number(c.gmlteam_score[1 - me]),
      final: Number(c.gmlcomm_stage) === 31, down: Number(c.gmldown), td: c.gmltd_time};
    seen = `team "${name}" -> ${match(name) || 'no SEC match'}, score ${now.mine}-${now.other}`;
    const team = match(name);
    if (prev && prev.name === name) {
      const mineUp = now.mine - prev.mine, otherUp = now.other - prev.other;
      // Live play: set the moment the ball crosses the goal line, before any replay.
      const live = now.td !== prev.td && now.td > 0 && Number(c.gmlscored_by) === me;
      const won = now.final && !prev.final && now.mine > now.other;
      if (team && live) { counted = true; start(team); }
      else if (team && mineUp === 6) { if (!counted) start(team); counted = false; }
      else if (team && won) play(team);
      // The try is over: 1 or 2 points went up, or the game left the try (down 6+, not a kickoff's 99).
      const tried = [1, 2].includes(mineUp) || [1, 2].includes(otherUp);
      const leftTry = prev.down >= 6 && prev.down < 99 && !(now.down >= 6 && now.down < 99);
      const kickoff = prev.down !== 99 && now.down === 99;
      if (!won && !now.final && (tried || leftTry || kickoff)) { clearTimeout(pending); audio.pause(); counted = false; }
    }
    prev = now;
  }, 100);

  // FIGHT SONGS option, drawn in the empty slot under KICKOFF RETURNS (page 1).
  const base = 'position:fixed;z-index:2147483647;box-sizing:border-box;margin:0;color:#fff;text-transform:uppercase;letter-spacing:.15em;';
  const toggle = document.createElement('button'), text = document.createElement('div');
  toggle.style.cssText = base + 'background:transparent;border-style:solid;border-color:#fff;padding:0;';
  text.style.cssText = base + 'text-align:right;line-height:1.35;white-space:pre;pointer-events:none;';
  text.textContent = 'FIGHT\nSONGS';
  const label = () => { toggle.textContent = on ? 'ON' : 'OFF'; };
  toggle.onclick = () => {
    on = !on; label();
    if (!on) { clearTimeout(pending); audio.pause(); }
    try { localStorage.setItem('rbuFightSongs', on ? 'on' : 'off'); } catch (_) {}
  };
  label();
  setInterval(() => {
    let here = false;
    try { here = g_pBuiltIn.get_current_room() === OPTIONS_ROOM && !window.rb_options_page; } catch (_) {}
    const canvas = here && document.querySelector('canvas');
    if (!canvas) { toggle.remove(); text.remove(); return; }
    if (!toggle.isConnected) document.body.append(text, toggle);
    const r = canvas.getBoundingClientRect(), h = r.height, px = n => n + 'px';
    const styled = document.querySelector('.rbc-ui-btn');
    const font = styled ? getComputedStyle(styled).fontFamily : 'monospace';
    Object.assign(toggle.style, {left: px(r.left + r.width * .7986), top: px(r.top + h * .632),
      width: px(r.width * .141), height: px(h * .151), borderWidth: px(h * .0094),
      borderRadius: px(h * .012), boxShadow: `${px(-h * .009)} ${px(h * .009)} #666`,
      fontSize: px(h * .045), fontFamily: font});
    Object.assign(text.style, {right: px(window.innerWidth - r.left - r.width * .786),
      top: px(r.top + h * .647), fontSize: px(h * .045), fontFamily: font});
  }, 200);
  window.FightSongs = {status: () => seen, test: t => play(t)};
})();
