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
    window.CareerFix = 'v13';
    clearInterval(wait);
  }, 500);
})();

// Duplicate roster clones: the coach's recruiting class leaves gmlplayer_profile
// pointing at the last signed recruit (career-offseason.js coachSignsClass),
// and native "sign the player" responses push that same map onto the roster
// again — the QB room fills with identical copies of one recruit. Worse, every
// save/load serialises the duplicated entries into SEPARATE maps with copied
// content, so a bugged save keeps its clones even after the reference dedupe.
// Two guards:
//   1. after the native pick-player response, drop roster clones (see below);
//   2. between matches, dedupe the roster so an affected save heals itself.
// A clone is a roster entry whose fingerprint (name, position, every stat and
// face value) exactly matches an earlier entry. One copy always survives, and
// the map carrying rb_career always wins — the career player is never dropped
// in favour of a clone of him. Maps themselves are never destroyed.
(() => {
  const FIELDS = ['fname', 'lname', 'position', 'rb_depth_pos', 'age', 'skill',
    'strength', 'speed', 'stamina', 'potential', 'xp_level', 'signed_year',
    'face_x', 'face_y', 'skin', 'randnum'];
  const fingerprint = q => {
    const parts = [];
    for (const f of FIELDS) {
      let v = window.ds_map_find_value(q, f);
      if (typeof v === 'number') v = Math.round(v * 100) / 100;
      parts.push(v == null ? '' : String(v));
    }
    return parts.join('|');
  };
  const dedupe = m => {
    const list = m.gmlroster;
    if (!(list >= 0) || !window.ds_exists(list, 2)) return false;
    const size = window.ds_list_size(list);
    const value = i => window.ds_list_find_value(list, i);
    const kept = new Map();
    const kill = [];
    for (let i = 0; i < size; i++) {
      const q = value(i);
      // Roster entries are NUMERIC ds_map ids at runtime (not JS objects).
      if (q == null || q === -4) continue;
      if (typeof q === 'number' && !window.ds_exists(q, 1)) continue;
      const key = fingerprint(q);
      const prev = kept.get(key);
      if (prev === undefined) { kept.set(key, i); continue; }
      const prevMap = value(prev), qCareer = !!window.ds_map_find_value(q, 'rb_career');
      const prevCareer = !!window.ds_map_find_value(prevMap, 'rb_career');
      if (qCareer && !prevCareer) { kill.push(prev); kept.set(key, i); }
      else kill.push(i);
    }
    for (let k = kill.length - 1; k >= 0; k--) window.ds_list_delete(list, kill[k]);
    if (kill.length) {
      try {
        const d = document.createElement('div');
        d.textContent = 'careerfix v10: removed ' + kill.length + ' duplicate player cards. Your roster is repaired.';
        d.style.cssText = 'position:fixed;left:10%;right:10%;top:12px;z-index:2147483647;background:#000d;color:#fff;border:2px solid #fff;padding:10px;font:14px sans-serif;text-align:center';
        document.body.append(d);
        setTimeout(() => d.remove(), 8000);
      } catch (_) {}
    }
    return kill.length > 0;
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

// Franchise roster screen: the cards render in the club array's raw order, and
// the NFL draft and free agency simply append, so a WR can end up behind the
// kicker and punter instead of grouped with the receivers. The franchise
// core's ceiling(s) runs on every roster-screen render, so use it to keep the
// user's club sorted by position (stable; strongest first within a group).
// In-place and idempotent — the saved state inherits the order too.
(() => {
  const ORDER = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'OLB', 'MLB', 'DB', 'S', 'K', 'P'];
  const wait = setInterval(() => {
    const api = window.RBC27FranchiseCore;
    if (!api || typeof api.ceiling !== 'function') return;
    clearInterval(wait);
    const nativeCeiling = api.ceiling;
    const slot = p => {
      const i = ORDER.indexOf(p && p.pos);
      return i < 0 ? ORDER.length : i; // unknown/garbage positions render last
    };
    api.ceiling = function (s) {
      try {
        const club = s && Number.isInteger(s.user) && Array.isArray(s.teams) ? s.teams[s.user] : null;
        if (Array.isArray(club)) {
          club.sort((a, b) => (slot(a) - slot(b)) ||
            (Number(b && b.ovr) || 0) - (Number(a && a.ovr) || 0));
        }
      } catch (e) { console.warn('[careerfix] franchise roster order', e); }
      return nativeCeiling.apply(this, arguments);
    };
  }, 500);
})();

// Transfer heal: saves that moved schools before the fixture-list fix (v4)
// still carry the old school's fixture list, and the hub's next game is read
// from it. v4 only repairs transfers made while it was loaded. This repair
// checks the list itself: if no fixture involves the player's current team,
// the list belongs to the old school — rebuild it from the league schedule
// (team-agnostic) and bring the career state's school id in step. Runs once
// per team/year so an empty schedule can't cause repeat rebuilds.
(() => {
  const wait = setInterval(() => {
    const C = window.RBC27Career, make = window.gml_Script_s_create_my_fixture_list;
    if (!C || typeof make !== 'function' || typeof window.RBC27CareerOffers === 'undefined') return;
    clearInterval(wait);
    let healed = null;
    setInterval(() => {
      try {
        const m = C.master();
        if (!m || !C.inCareerSave() || window.RBC27?.controller?.() ||
            window.RBC27CareerOffers?.current()) return;
        const list = m.gmlfixturelist;
        if (!(list >= 0) || !window.ds_exists(list, 2)) return;
        const size = window.ds_list_size(list);
        let mine = false;
        for (let i = 0; i < size; i++) {
          const fix = window.ds_list_find_value(list, i);
          if (fix == null || fix === -4) continue;
          const away = window.ds_map_find_value(fix, 'away_team');
          const home = window.ds_map_find_value(fix, 'home_team');
          if (Number(away) === Number(m.gmlmyteam_id) || Number(home) === Number(m.gmlmyteam_id)) { mine = true; break; }
        }
        if (mine) return;
        const stamp = Number(m.gmlmyteam_id) + '/' + Number(m.gmlyear);
        if (healed === stamp) return;
        healed = stamp;
        const old = list;
        m.gmlfixturelist = make(m, m);
        if (window.ds_exists(old, 2)) window.ds_list_destroy(old);
        const s = C.state(m);
        if (s && Number(s.school) !== Number(m.gmlmyteam_id)) { s.school = Number(m.gmlmyteam_id); C.save(s, m); }
        console.log('[careerfix] fixture list belonged to the old school — rebuilt from the schedule');
        try {
          const d = document.createElement('div');
          d.textContent = 'careerfix v11: repaired your save — the schedule now follows your new school. Check the ROSTER screen.';
          d.style.cssText = 'position:fixed;left:10%;right:10%;top:12px;z-index:2147483647;background:#000d;color:#fff;border:2px solid #fff;padding:10px;font:14px sans-serif;text-align:center';
          document.body.append(d);
          setTimeout(() => d.remove(), 8000);
        } catch (_) {}
      } catch (e) { console.warn('[careerfix] transfer heal', e); }
    }, 3000);
  }, 500);
})();

/* ---- Transfer portal every year (community request) ----------------
 * Native rule: the portal only opens when a coach leaves, the coach sours,
 * you ride the bench or you outgrow the school — and career transfers are
 * capped. Now: after any season, the portal is always open. Native reasons
 * keep their story text; otherwise a generic 'outgrown' card runs. Final
 * year of eligibility still goes to the draft (the draft flow owns it).
 * ------------------------------------------------------------------- */
(function () {
  'use strict';
  function arm(L) {
    if (!L || typeof L.portalReason !== 'function' || L.__portalEveryYear) return false;
    const native = L.portalReason;
    L.portalReason = function (s, k, ctx) {
      try {
        const reason = native.call(this, s, k, ctx);
        if (reason) return reason;
        if (ctx && Number(ctx.eligibility) <= 1) return null;
        return 'open';
      } catch (_) { return native.call(this, s, k, ctx); }
    };
    L.__portalEveryYear = true;
    console.log('[careerfix] transfer portal: open after every season');
    return true;
  }
  if (arm(window.RBC27CareerLife)) return;
  let tries = 0;
  const wait = setInterval(() => {
    if (tries++ > 100) { clearInterval(wait); return; }
    if (arm(window.RBC27CareerLife)) clearInterval(wait);
  }, 200);
})();

/* ---- Player card + stat reports show the career HUD's real GPA ------
 * The profile card converts the legacy native percent_grade (0-100 school
 * grade) into GPA, but the career mod tracks its own s.gpa (library nights,
 * dean's list, suspension checks). The two never sync, so the card said
 * 2.7 while the HUD said 3.5+. Every GPA display funnels through two
 * functions — s_gpa_from_percent_grade (the profile card, pmap via the
 * screen instance) and s_gpa_string ($gpa templates in reports/texts,
 * pmap as argument2). Override both, ONLY for the career player's own map
 * (identity check against the roster's state-keyed map), so teammates and
 * CPU players keep native grades.
 * ------------------------------------------------------------------- */
(() => {
  const wait = setInterval(() => {
    const C = window.RBC27Career;
    if (!C || typeof C.qb !== 'function' || typeof C.state !== 'function') return;
    const nativeConv = window.gml_Script_s_gpa_from_percent_grade;
    const nativeStr = window.gml_Script_s_gpa_string;
    if (typeof nativeConv !== 'function' || typeof nativeStr !== 'function') return;
    clearInterval(wait);
    const careerGpa = pmap => {
      try {
        const m = C.master?.();
        if (!m || pmap == null) return null;
        const qb = C.qb(m);
        // Identity normally works, but the card's map can be a content clone
        // of the roster map — so also accept any map carrying the career
        // player marker.
        let marked = false;
        try { marked = !!(window.ds_map_find_value && window.ds_map_find_value(pmap, 'rb_player_career') != null); } catch (_) {}
        if (!marked && (!qb || pmap !== qb)) return null;
        const s = C.state(m);
        return s && typeof s.gpa === 'number' ? Math.round(s.gpa * 10) / 10 : null;
      } catch (_) { return null; }
    };
    const fmt = g => (typeof window.string_format === 'function' ?
      window.string_format(g, 1, 1) : g.toFixed(1));
    const conv = function (_inst, _other, grade) {
      try {
        const g = careerGpa(_inst && _inst.gmlpmap);
        if (g != null) return g;
      } catch (e) { console.warn('[careerfix] gpa card', e); }
      return nativeConv.apply(this, arguments);
    };
    const str = function (_inst, _other, pmap) {
      try {
        const g = careerGpa(pmap);
        if (g != null) return fmt(g);
      } catch (e) { console.warn('[careerfix] gpa string', e); }
      return nativeStr.apply(this, arguments);
    };
    const patch = (native, wrapped) => {
      const scripts = window.JSON_game?.Scripts;
      if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
      return wrapped;
    };
    window.gml_Script_s_gpa_from_percent_grade = patch(nativeConv, conv);
    window.gml_Script_s_gpa_string = patch(nativeStr, str);
  }, 500);
})();
