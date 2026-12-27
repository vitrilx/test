/* ============================================================
 * fieldstorm.js v2 — fans storm the field after a big upset win
 * ------------------------------------------------------------
 * Hooks s_end_match. Win detection reads the live score array
 * (cont.gmlteam_score[gmlhuman_team]) — the fixture's human_win
 * flag is still "unplayed" while the match room is open, so the
 * v1 hook could never fire. Field dims (from the engine's OOB
 * checks): x 100–2500, sidelines at y 132/468. Fans spawn just
 * outside the sidelines and wander onto the field.
 *
 * Console helpers (run during a match):
 *   window.FieldStormTest()    — spawn the storm right now
 *   window.FieldStormProbe()   — dump geometry + diagnosis
 *   window.FieldStormCleanup() — despawn all storm fans
 * Stamp: window.FieldStorm = 'v3'
 * ============================================================ */
(() => {
  'use strict';
  window.FieldStorm = 'v3';

  const THRESHOLD = 6; // opponent-strength edge needed for an "upset"
  const STORM_MS = 14000;

  let spawned = [];
  let cleanupTimer = null;
  let steerTimer = null;

  // each fan: { id, tx, ty } — the ring spot it runs to around the winner
  const steerFans = () => {
    for (const f of spawned) {
      try {
        const d = window.yyInst(null, null, f.id);
        if (!d) continue;
        const dx = f.tx - Number(d.x), dy = f.ty - Number(d.y);
        const dist = Math.hypot(dx, dy);
        if (dist > 8) {
          const step = Math.min(dist, 3.2 + Math.random() * 2.2);
          d.x = Number(d.x) + (dx / dist) * step;
          d.y = Number(d.y) + (dy / dist) * step;
        } else {
          // arrived: mill around the spot
          d.x = Number(d.x) + (Math.random() * 2 - 1) * 1.6;
          d.y = Number(d.y) + (Math.random() * 2 - 1) * 1.2;
        }
      } catch (_) {}
    }
  };

  // Where the winning team stands: centroid of the offense players when the
  // human team has possession; midfield otherwise.
  const winnerSpot = cont => {
    try {
      const players = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x0000006c) : null);
      const humanWon = Number(cont.gmlpossession) === Number(cont.gmlhuman_team);
      let sx = 0, sy = 0, n = 0;
      for (const p of players || []) {
        if (!p || p.x == null) continue;
        if (humanWon && !p.gmloffense) continue;
        sx += Number(p.x); sy += Number(p.y); n++;
      }
      if (n > 0) {
        const x = Math.min(2400, Math.max(200, sx / n));
        const y = Math.min(460, Math.max(140, sy / n));
        return { x, y };
      }
    } catch (_) {}
    return { x: 1300, y: 300 };
  };

  const first = asset => {
    try {
      const l = window.GetWithArray(asset);
      return l && l.length ? l[0] : null;
    } catch (_) { return null; }
  };

  const strength = (cont, other, teamId) => {
    try {
      const off = Number(window.gml_Script_s_get_team_offense(cont, other, teamId)) || 0;
      const def = Number(window.gml_Script_s_get_team_defense(cont, other, teamId)) || 0;
      return (off + def) / 2;
    } catch (_) { return 0; }
  };

  const fixtureFor = (master, inst, other, teamId) => {
    try {
      const list = master.gmlfixturelist;
      if (list == null || list === -4 || !window.ds_exists(list, 2)) return null;
      const size = window.ds_list_size(list);
      let found = null;
      for (let i = 0; i < size; i++) {
        const fix = window.ds_list_find_value(list, i);
        if (fix == null || fix === -4) continue;
        const away = Number(window.ds_map_find_value(fix, 'away_team'));
        const home = Number(window.ds_map_find_value(fix, 'home_team'));
        if (away === teamId || home === teamId) found = fix;
      }
      return found;
    } catch (_) { return null; }
  };

  // s_create_dummy doesn't return the id — find the new dummy by diffing
  // the dummy instance pool before/after the call.
  const trackedSpawn = (cont, other, x, y, sprites) => {
    try {
      const asset = window.YYASSET_REF ? window.YYASSET_REF(0x0000006e) : null;
      const before = new Set();
      try { for (const d of window.GetWithArray(asset)) before.add(String(d.id)); } catch (_) {}
      window.gml_Script_s_create_dummy(cont, other, x, y, 1 + Math.random() * 1.4, 50, 50);
      let added = null;
      try {
        for (const d of window.GetWithArray(asset)) {
          if (!before.has(String(d.id))) { added = d; break; }
        }
      } catch (_) {}
      if (!added) return null;
      if (sprites.length) {
        try { added.sprite_index = sprites[Math.floor(Math.random() * sprites.length)]; } catch (_) {}
      }
      return added.id; // caller tracks it (with a steering target)
    } catch (_) { return null; }
  };

  const cleanup = () => {
    if (cleanupTimer) { clearInterval(cleanupTimer); cleanupTimer = null; }
    if (steerTimer) { clearInterval(steerTimer); steerTimer = null; }
    for (const f of spawned) {
      try {
        const d = window.yyInst(null, null, f && f.id != null ? f.id : f);
        if (d && typeof window.instance_destroy === 'function') window.instance_destroy(d);
      } catch (_) {}
    }
    spawned = [];
  };
  window.FieldStormCleanup = cleanup;

  const storm = (cont, other) => {
    // a few player body sprites for variety
    const sprites = [];
    try {
      for (const spr of [0x01000040, 0x01000043, 0x01000032]) {
        const bt = Math.floor(Math.random() * 5);
        const s = window.gml_Script_s_spr_from_bt ? window.gml_Script_s_spr_from_bt(cont, other, spr, bt) : null;
        if (s != null && s !== -4) sprites.push(s);
      }
    } catch (_) {}
    // Field: x 100–2500, sidelines at y 132/468. Spawn just outside each
    // sideline, then steer everyone to a ring around the winning team.
    const spot = winnerSpot(cont);
    const n = 26;
    for (let i = 0; i < n; i++) {
      const x = 200 + Math.random() * 2200; // 200–2400
      const top = i % 2 === 0;
      const y = top ? 100 + Math.random() * 40 : 470 + Math.random() * 40; // 100–140 / 470–510
      const ang = Math.random() * Math.PI * 2;
      const rad = 60 + Math.random() * 120; // ring around the winner
      const id = trackedSpawn(cont, other, x, y, sprites);
      if (id != null) spawned.push({ id, tx: spot.x + Math.cos(ang) * rad, ty: spot.y + Math.sin(ang) * rad * 0.6 });
    }
    try { if (typeof window.gml_Script_s_sound_audience_fg === 'function') window.gml_Script_s_sound_audience_fg(cont, other); } catch (_) {}
    console.log('[fieldstorm] ' + spawned.length + '/26 fans on the field, converging on ' + Math.round(spot.x) + ',' + Math.round(spot.y));
    if (steerTimer) clearInterval(steerTimer);
    steerTimer = setInterval(steerFans, 60);
    const started = Date.now();
    cleanupTimer = setInterval(() => {
      const tooLong = Date.now() - started > STORM_MS;
      let roomDead = false;
      try { roomDead = !window.yyInst(null, null, cont && cont.id); } catch (_) { roomDead = true; }
      if (tooLong || roomDead) cleanup();
    }, 500);
  };
  window.FieldStormTest = () => {
    try {
      const cont = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
      if (!cont) { console.log('[fieldstorm] no match room open'); return; }
      cleanup();
      storm(cont, null);
    } catch (e) { console.warn('[fieldstorm]', e); }
  };

  // Calibration dump — run during a match, paste the output back.
  window.FieldStormProbe = () => {
    try {
      const cont = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
      const master = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000062) : null);
      if (!cont || !master) { console.log('[fieldstorm] open a match first'); return; }
      const ht = Number(cont.gmlhuman_team);
      const ts = cont.gmlteam_score || [];
      const myId = Number(master.gmlmyteam_id);
      const fix = fixtureFor(master, cont, null, myId);
      const out = {
        scores: 'human ' + ts[ht] + ' vs ' + ts[ht ? 0 : 1],
        myTeamId: myId,
        fixtureFound: !!fix,
        fixtureWin: fix ? String(window.ds_map_find_value(fix, 'human_win')) : '(none)',
        scrimmageX: cont.gmlx_scrim
      };
      if (fix) {
        const home = Number(window.ds_map_find_value(fix, 'home_team'));
        const away = Number(window.ds_map_find_value(fix, 'away_team'));
        const oppId = home === myId ? away : home;
        out.oppId = oppId;
        out.myStrength = strength(cont, null, myId).toFixed(1);
        out.oppStrength = strength(cont, null, oppId).toFixed(1);
        out.strengthGap = (strength(cont, null, oppId) - strength(cont, null, myId)).toFixed(1);
        out.threshold = THRESHOLD;
      }
      // one test dummy to verify sprite/position rendering
      const testId = trackedSpawn(cont, null, 1300, 300, []);
      if (testId != null) {
        const d = window.yyInst(null, null, testId);
        out.testDummy = { id: testId, x: d && d.x, y: d && d.y, sprite: d && d.sprite_index };
        try { window.instance_destroy(d); spawned = spawned.filter(i => i !== testId); } catch (_) {}
      } else out.testDummy = 'SPAWN FAILED';
      console.log('[fieldstorm] probe:', JSON.stringify(out));
      return out;
    } catch (e) { console.warn('[fieldstorm]', e); }
  };

  const wait = setInterval(() => {
    const nativeEnd = window.gml_Script_s_end_match;
    if (typeof nativeEnd !== 'function') return;
    if (window.RBC27H2HGameplay && window.RBC27H2HGameplay.active === true) return; // H2H owns matches
    clearInterval(wait);

    window.gml_Script_s_end_match = function (inst, other, result) {
      try {
        const cont = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
        const master = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000062) : null);
        if (cont && master && Number(result) === 1) {
          // live score check — the engine's own win test (comm case 3)
          const ht = Number(cont.gmlhuman_team);
          const ts = cont.gmlteam_score;
          const humanScore = ts ? Number(ts[ht]) : -1;
          const oppScore = ts ? Number(ts[ht ? 0 : 1]) : -1;
          const myId = Number(master.gmlmyteam_id);
          const fix = fixtureFor(master, inst, other, myId);
          if (humanScore > oppScore && fix) {
            const home = Number(window.ds_map_find_value(fix, 'home_team'));
            const away = Number(window.ds_map_find_value(fix, 'away_team'));
            const oppId = home === myId ? away : home;
            const myStr = strength(cont, other, myId);
            const oppStr = strength(cont, other, oppId);
            if (oppStr - myStr >= THRESHOLD) {
              cleanup();
              storm(cont, other);
              console.log('[fieldstorm] upset! my ' + myStr.toFixed(1) + ' vs opp ' + oppStr.toFixed(1) + ' (gap ' + (oppStr - myStr).toFixed(1) + ' >= ' + THRESHOLD + ') — fans storming');
            }
          }
        }
      } catch (e) { console.warn('[fieldstorm]', e); }
      return nativeEnd.apply(this, arguments);
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) {
      scripts.forEach((f, i) => { if (f === nativeEnd) scripts[i] = window.gml_Script_s_end_match; });
    }
  }, 500);
})();
