// Safety guard: never run the coach job move on a player career save.
(() => {
  const NAMES = ['gml_Script_btn_response_confirm_new_team_loading', 'gml_Script_btn_response_confirm_new_team'];
  const note = text => {
    const d = document.createElement('div');
    d.textContent = text;
    d.style.cssText = 'position:fixed;left:10%;right:10%;top:12px;z-index:2147483647;background:#000d;color:#fff;border:2px solid #fff;padding:10px;font:14px sans-serif;text-align:center';
    document.body.append(d);
    setTimeout(() => d.remove(), 8000);
  };
  const unsafe = () => {
    const C = window.RBC27Career;
    // A real player offer is open: the game handles that as a player transfer.
    return !!(C && C.inCareerSave() && !window.RBC27CareerOffers?.current());
  };
  const guard = name => {
    const native = window[name];
    if (typeof native !== 'function') return false;
    const wrapped = function (inst, other) {
      let block = false;
      try { block = unsafe(); } catch (e) { console.warn('[careerfix]', e); }
      if (!block) return native.apply(this, arguments);
      try {
        const m = window.RBC27Career.master();
        if (m) m.gmlnewteam = -4;
        window.gml_Script_s_msg_clear(m, m);
      } catch (_) {}
      note('Move blocked: it would have replaced your career player with a coach. Please report which screen you were on.');
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
    window[name] = wrapped;
    return true;
  };
  const wait = setInterval(() => {
    // Install after the game's own career hooks are in place.
    if (!window.RBC27CareerOffers || !NAMES.every(n => typeof window[n] === 'function')) return;
    NAMES.forEach(guard);
    // Second route: the season-end coaching job board. The game skips it only for
    // saves it recognises as a player career, so say so for every career save.
    window.RBC27.modifiers('coaches.playerCareer').add('rbu/careerfix',
      value => value || !!window.RBC27Career.inCareerSave());
    // Non-QB careers slip past the game's "no coaching offers for players" check.
    const interested = window.gml_Script_s_team_interested;
    window.gml_Script_s_team_interested = function () {
      try {
        if (window.RBC27Career.coachPosition?.() && !window.RBC27CareerOffers.current()) return false;
      } catch (e) { console.warn('[careerfix]', e); }
      return interested.apply(this, arguments);
    };
    window.CareerFix = 'v5';
    clearInterval(wait);
  }, 500);
})();

// Duplicate roster clones: the coach's recruiting class leaves gmlplayer_profile
// pointing at the last signed recruit (career-offseason.js coachSignsClass),
// and native "sign the player" responses push that same map onto the roster
// again — the QB room fills with identical copies of one recruit. Two guards:
//   1. after the native pick-player response, drop duplicate references of any
//      roster map (one must survive; the map itself is never destroyed);
//   2. between matches, dedupe the roster so an affected save heals itself.
(() => {
  const dedupe = m => {
    const list = m.gmlroster;
    if (!(list >= 0) || !window.ds_exists(list, 2)) return false;
    const seen = new Set();
    let removed = 0;
    for (let i = window.ds_list_size(list) - 1; i >= 0; i--) {
      const q = window.ds_list_find_value(list, i);
      if (q && typeof q === 'object') {
        if (seen.has(q)) { window.ds_list_delete(list, i); removed++; }
        else seen.add(q);
      }
    }
    return removed > 0;
  };
  // 1. The native sign-the-player response re-adds gmlplayer_profile even
  //    when it is already on the roster. Trim the copies it just made.
  const wait = setInterval(() => {
    const native = window.gml_Script_btn_response_pick_player_yes;
    const C = window.RBC27Career;
    if (typeof native !== 'function' || !C || !window.RBC27CareerOffers) return;
    clearInterval(wait);
    const wrapped = function () {
      const result = native.apply(this, arguments);
      try {
        const m = C.master();
        if (m && C.inCareerSave() && !window.RBC27CareerOffers?.current()) dedupe(m);
      } catch (e) { console.warn('[careerfix] pick player', e); }
      return result;
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
    window.gml_Script_btn_response_pick_player_yes = wrapped;
  }, 500);
  // 2. Heal saves that already carry duplicates (menus only — never mid-match).
  setInterval(() => {
    try {
      const C = window.RBC27Career;
      const m = C && C.master();
      if (!m || !C.inCareerSave() || window.RBC27?.controller?.() ||
          window.RBC27CareerOffers?.current()) return;
      dedupe(m);
    } catch (e) { console.warn('[careerfix] roster repair', e); }
  }, 3000);
})();

// Transfer portal: a move that stays inside the same division never rebuilt
// the human fixture list, so the hub showed the new school but the next game
// still came from the old school's schedule (career-offseason.js only
// rebuilds fixtures for D3 moves). Rebuild them for every completed move and
// keep the career state's school id in step with it.
(() => {
  const wait = setInterval(() => {
    const P = window.RBC27CareerPortal, make = window.gml_Script_s_create_my_fixture_list;
    const nativeOpen = P && P.open;
    if (typeof nativeOpen !== 'function' || typeof make !== 'function') return;
    clearInterval(wait);
    P.open = function (opts) {
      const m = opts && opts.m, before = m ? Number(m.gmlmyteam_id) : null;
      const commit = opts && opts.commit;
      if (commit) opts.commit = function () {
        const result = commit.apply(this, arguments);
        try {
          if (m && Number(m.gmlmyteam_id) !== before) {
            const old = m.gmlfixturelist;
            m.gmlfixturelist = make(m, m);
            if (old != null && old !== m.gmlfixturelist && window.ds_exists(old, 2)) window.ds_list_destroy(old);
            const s = window.RBC27Career.state(m);
            if (s) { s.school = Number(m.gmlmyteam_id); window.RBC27Career.save(s, m); }
          }
        } catch (e) { console.warn('[careerfix] transfer fixtures', e); }
        return result;
      };
      return nativeOpen.apply(this, arguments);
    };
  }, 500);
})();
