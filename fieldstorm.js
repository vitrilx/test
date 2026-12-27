/* ============================================================
 * fieldstorm.js v4 — fans storm the field after a big upset win
 * ------------------------------------------------------------
 * Hooks s_end_match. Win detection reads the live score array
 * (cont.gmlteam_score[gmlhuman_team]). On an upset win the human
 * team's players jog to midfield, then 26 fans rush in from both
 * sidelines and swarm them for ~14s.
 * Field dims (from the engine's OOB checks): x 100–2500, y 132–468.
 *
 * Console helpers (run during a match):
 *   window.FieldStormTest()    — run the whole sequence right now
 *   window.FieldStormProbe()   — dump geometry + dummy render fields
 *   window.FieldStormCleanup() — despawn all storm fans
 * Stamp: window.FieldStorm = 'v6'
 * ============================================================ */
(() => {
  'use strict';
  window.FieldStorm = 'v6';

  const THRESHOLD = 6; // opponent-strength edge needed for an "upset"
  const STORM_MS = 16000;
  const FAN_COUNT = 120;

  let fans = []; // { id, tx, ty } — destroyed on cleanup
  let movers = []; // { ref, tx, ty } — players steered to midfield (not destroyed)
  let cleanupTimer = null;
  let steerTimer = null;
  let spawnBatchTimer = null;

  const first = asset => {
    try {
      const l = window.GetWithArray(asset);
      return l && l.length ? l[0] : null;
    } catch (_) { return null; }
  };

  const MID = { x: 1300, y: 300 }; // middle of the field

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

  // The human team's players (gmloffense is relative to possession).
  const humanPlayers = cont => {
    try {
      const humanIsOffense = Number(cont.gmlpossession) === Number(cont.gmlhuman_team);
      const list = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x0000006c) : null) || [];
      return list.filter(p => p && p.x != null && !!p.gmloffense === humanIsOffense);
    } catch (_) { return []; }
  };

  const step = (d, tx, ty, spd) => {
    const dx = tx - Number(d.x), dy = ty - Number(d.y);
    const dist = Math.hypot(dx, dy);
    if (dist > 8) {
      const s = Math.min(dist, spd + Math.random() * spd * 0.6);
      d.x = Number(d.x) + (dx / dist) * s;
      d.y = Number(d.y) + (dy / dist) * s;
      return false;
    }
    // arrived: mill around the spot
    d.x = Number(d.x) + (Math.random() * 2 - 1) * 1.6;
    d.y = Number(d.y) + (Math.random() * 2 - 1) * 1.2;
    return true;
  };

  // ---- fan textures ------------------------------------------------
  // obj_dummy's Draw hardcodes one sprite (the yellow pillar) and ignores
  // sprite_index, and its DrawBegin paints the practice range-boxes. Patch
  // both in the object registry so each fan renders a real player body.
  const fanIds = new Set();
  const fanSprites = new Map(); // id -> body sprite
  let fanTexReady = false;
  const patchDummyDraw = () => {
    try {
      const def = (window.JSON_game?.GMObjects || []).find(o => o && o.pName === 'obj_dummy');
      if (!def || typeof def.DrawEvent !== 'function') return;
      const nativeDraw = def.DrawEvent;
      def.DrawEvent = function (inst, other) {
        try {
          if (inst && fanIds.has(String(inst.id))) {
            const spr = fanSprites.get(String(inst.id));
            if (spr != null && typeof window.draw_sprite_ext === 'function') {
              window.draw_sprite_ext(inst, spr, 1, inst.x, inst.y, 2, 2, 0, 16777215, 1);
              return;
            }
          }
        } catch (_) {}
        return nativeDraw.apply(this, arguments);
      };
      if (typeof def.DrawEventBegin === 'function') {
        const nativeBegin = def.DrawEventBegin;
        def.DrawEventBegin = function (inst, other) {
          try { if (inst && fanIds.has(String(inst.id))) return; } catch (_) {}
          return nativeBegin.apply(this, arguments);
        };
      }
      fanTexReady = true;
    } catch (e) { console.warn('[fieldstorm] draw patch failed', e); }
  };

  const steerAll = () => {
    for (const m of movers) {
      try {
        if (m.ref) step(m.ref, m.tx, m.ty, 2.6); // players jog
      } catch (_) {}
    }
    for (const f of fans) {
      try {
        const d = window.yyInst(null, null, f.id);
        if (d) step(d, f.tx, f.ty, 3.4); // fans sprint
      } catch (_) {}
    }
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
      return added ? added.id : null;
    } catch (_) { return null; }
  };

  const cleanup = () => {
    if (cleanupTimer) { clearInterval(cleanupTimer); cleanupTimer = null; }
    if (steerTimer) { clearInterval(steerTimer); steerTimer = null; }
    if (spawnBatchTimer) { clearTimeout(spawnBatchTimer); spawnBatchTimer = null; }
    for (const f of fans) {
      try {
        const id = f && f.id != null ? f.id : f;
        fanIds.delete(String(id));
        fanSprites.delete(String(id));
        const d = window.yyInst(null, null, id);
        if (d && typeof window.instance_destroy === 'function') window.instance_destroy(d);
      } catch (_) {}
    }
    fans = [];
    movers = []; // players are NOT destroyed — just stop steering them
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
    if (!fanTexReady) patchDummyDraw();
    // 1) CUTSCENE: both teams gather at midfield — winners huddle inside,
    //    losers form the handshake ring around them
    const humanIsOffense = Number(cont.gmlpossession) === Number(cont.gmlhuman_team);
    let winners = [], losers = [];
    try {
      const list = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x0000006c) : null) || [];
      for (const p of list) {
        if (!p || p.x == null) continue;
        const isHuman = !!p.gmloffense === humanIsOffense;
        const ang = Math.random() * Math.PI * 2;
        if (isHuman) {
          const rad = 15 + Math.random() * 90;
          movers.push({ ref: p, tx: MID.x + Math.cos(ang) * rad, ty: MID.y + Math.sin(ang) * rad * 0.7 });
          winners.push(p);
        } else {
          const rad = 115 + Math.random() * 55;
          movers.push({ ref: p, tx: MID.x + Math.cos(ang) * rad, ty: MID.y + Math.sin(ang) * rad * 0.7 });
          losers.push(p);
        }
      }
    } catch (_) {}
    // 2) fans spawn on both sidelines in small batches (no spawn hitch) and
    //    rush the huddle in a wide multi-ring swarm outside the players
    let spawnedCount = 0;
    const spawnBatch = () => {
      try {
        for (let b = 0; b < 16 && spawnedCount < FAN_COUNT; b++, spawnedCount++) {
          const i = spawnedCount;
          const x = 200 + Math.random() * 2200; // 200–2400
          const top = i % 2 === 0;
          const y = top ? 100 + Math.random() * 40 : 470 + Math.random() * 40;
          const ang = Math.random() * Math.PI * 2;
          const rad = 180 + Math.random() * 110; // outside the player rings
          const id = trackedSpawn(cont, other, x, y, sprites);
          if (id != null) {
            fans.push({ id, tx: MID.x + Math.cos(ang) * rad, ty: MID.y + Math.sin(ang) * rad * 0.6 });
            const sid = String(id);
            fanIds.add(sid);
            if (sprites.length) fanSprites.set(sid, sprites[Math.floor(Math.random() * sprites.length)]);
          }
        }
      } catch (e) { console.warn('[fieldstorm]', e); }
      if (spawnedCount < FAN_COUNT) spawnBatchTimer = setTimeout(spawnBatch, 40);
    };
    spawnBatch();
    try { if (typeof window.gml_Script_s_sound_audience_fg === 'function') window.gml_Script_s_sound_audience_fg(cont, other); } catch (_) {}
    console.log('[fieldstorm] cutscene: ' + winners.length + ' winners + ' + losers.length + ' losers at midfield, fans incoming (' + (fanTexReady ? 'textured' : 'dummies') + ')');
    if (steerTimer) clearInterval(steerTimer);
    steerTimer = setInterval(steerAll, 60);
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
        scrimmageX: cont.gmlx_scrim,
        humanPlayersOnField: humanPlayers(cont).length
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
      // one test dummy: dump every render-related field so we can find the
      // variable that drives its body texture
      const testId = trackedSpawn(cont, null, 1300, 300, []);
      if (testId != null) {
        const d = window.yyInst(null, null, testId);
        out.testDummy = { id: testId, x: d && d.x, y: d && d.y };
        if (d) {
          for (const k of Object.keys(d)) {
            if (/spr|body|anim|index|depth|image/i.test(k)) out.testDummy[k] = d[k];
          }
        }
        try { window.instance_destroy(d); } catch (_) {}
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
