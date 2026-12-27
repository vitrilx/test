// FBS fight songs: plays songs/<team>1.mp3 ... 5.mp3 when your team scores a TD or wins.
(() => {
  const DELAY_MS = 800; // raise or lower to line up with the fireworks
  const OPTIONS_ROOM = 18;
  let on = true, pending;
  try { on = localStorage.getItem('rbuFightSongs') !== 'off'; } catch (_) {}
  const TEAMS = ['air-force', 'akron', 'alabama', 'app-state', 'arizona', 'arizona-state', 'arkansas', 'arkansas-state', 'army', 'auburn', 'ball-state', 'baylor', 'boise-state', 'boston-college', 'bowling-green', 'buffalo', 'byu', 'california', 'central-michigan', 'charlotte', 'cincinnati', 'clemson', 'coastal-carolina', 'colorado', 'colorado-state', 'delaware', 'duke', 'east-carolina', 'eastern-michigan', 'fiu', 'florida', 'florida-atlantic', 'florida-state', 'fresno-state', 'georgia', 'georgia-southern', 'georgia-state', 'georgia-tech', 'hawaii', 'houston', 'illinois', 'indiana', 'iowa', 'iowa-state', 'jacksonville-state', 'james-madison', 'kansas', 'kansas-state', 'kennesaw-state', 'kent-state', 'kentucky', 'liberty', 'louisiana', 'louisiana-tech', 'louisville', 'lsu', 'marshall', 'maryland', 'memphis', 'miami', 'miami-oh', 'michigan', 'michigan-state', 'middle-tennessee', 'minnesota', 'mississippi-state', 'missouri', 'missouri-state', 'navy', 'nc-state', 'nebraska', 'nevada', 'new-mexico', 'new-mexico-state', 'north-carolina', 'north-dakota-state', 'north-texas', 'northern-illinois', 'northwestern', 'notre-dame', 'ohio', 'ohio-state', 'oklahoma', 'oklahoma-state', 'old-dominion', 'ole-miss', 'oregon', 'oregon-state', 'penn-state', 'pitt', 'purdue', 'rice', 'rutgers', 'sacramento-state', 'sam-houston', 'san-diego-state', 'san-jose-state', 'smu', 'south-alabama', 'south-carolina', 'south-florida', 'southern-miss', 'stanford', 'syracuse', 'tcu', 'temple', 'tennessee', 'texas', 'texas-am', 'texas-state', 'texas-tech', 'toledo', 'troy', 'tulane', 'tulsa', 'uab', 'ucf', 'ucla', 'uconn', 'ul-monroe', 'umass', 'unlv', 'usc', 'utah', 'utah-state', 'utep', 'utsa', 'vanderbilt', 'virginia', 'virginia-tech', 'wake-forest', 'washington', 'washington-state', 'west-virginia', 'western-kentucky', 'western-michigan', 'wisconsin', 'wyoming'];
  const ALIAS = {michiganst:'michigan-state', mississippi:'ole-miss', mississippist:'mississippi-state', msstate:'mississippi-state',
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

  // FIGHT SONGS on Options page 1: a real game button, so it scales, animates
  // and clicks like the others. Same helpers the game's settings page uses.
  const BUTTON_OBJ = 40, LABEL_OBJ = 73, TITLE_ID = 100290;
  let made = null; // the button and label for the current visit to Options
  const inst = id => { try { return yyInst(null, null, id) || null; } catch (_) { return null; } };
  const make = obj => yyInst({}, null, instance_create_layer(0, 0, 'Instances', YYASSET_REF(obj)));
  const flip = () => {
    on = !on;
    if (!on) { clearTimeout(pending); audio.pause(); }
    try { localStorage.setItem('rbuFightSongs', on ? 'on' : 'off'); } catch (_) {}
    if (made) made.button.gmltext = on ? 'ON' : 'OFF';
  };
  setInterval(() => {
    try {
      if (g_pBuiltIn.get_current_room() !== OPTIONS_ROOM) {
        if (made) { made.button.visible = made.label.visible = false; made.button.gmlactive = false; made = null; }
        return;
      }
      const title = inst(TITLE_ID);
      // The credits share the room but have no options title — hide there too.
      if (!title) {
        if (made) { made.button.visible = made.label.visible = false; made.button.gmlactive = false; made = null; }
        return;
      }
      if (!made || made.title !== title) {
        made = {title, button: make(BUTTON_OBJ), label: make(LABEL_OBJ)};
        // Empty slot under KICKOFF RETURNS (room pixels, 480 x 270).
        Object.assign(made.button, {x: 392, y: 128, gmltext: on ? 'ON' : 'OFF', gmlonClickAction: flip});
        Object.assign(made.label, {x: 390, y: 144, gmltext: 'FIGHT\nSONGS', gmldraw_box: false, gmlhalign: 2});
      }
      const show = !window.rb_options_page;
      made.button.visible = made.label.visible = show;
      made.button.gmlactive = show;
    } catch (_) {}
  }, 100);
  window.FightSongs = {status: () => seen, test: t => play(t), version: 'v9'};
})();
