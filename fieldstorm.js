/* ============================================================
 * fieldstorm.js v10 — post-game cutscene: fans storm the field
 * ------------------------------------------------------------
 * PURE RENDER OVERLAY — "like a video", nothing actually happens:
 *  - NO instances are spawned (no dummy collisions, no knockdowns,
 *    no lag from the engine's per-instance processing)
 *  - the winning team's PLAYER DRAWS are shifted to a midfield
 *    huddle (the real instances never move)
 *  - the fans are 200 sprite draws anchored to the field draw
 *    (they ride on the same per-frame field render), tinted with
 *    the winner's jersey color, sprinting in from both sidelines
 * Hook: s_end_match + a draw_sprite_ext overlay (spr_field anchor).
 * Stamp: window.FieldStorm = 'v13'
 * ============================================================ */
(() => {
  'use strict';
  window.FieldStorm = 'v14';

  const THRESHOLD = 6; // opponent-strength edge needed for an "upset"
  const STORM_MS = 16000;
  const FAN_COUNT = 200;
  // A real field rush: a mixed crowd in everyday clothes — coaches, the
  // band (trumpet/sax/flute/drum), cheerleaders. Natural sprite colors,
  // no tint.
  const REF_FAN_SPRITES = [0x01000020, 0x010000d3, 0x010000d4, 0x010000d5, 0x010000d6, 0x010000ec, 0x010000f5, 0x01000124, 0x01000154, 0x01000031];
  const MID = { x: 1300, y: 300 }; // middle of the field (x 100–2500, y 132–468)

  let active = false; // cutscene live
  let forceNext = false; // FieldStormTest: next end_match plays the cutscene no matter what
  let suppressHook = false; // the test's own delayed end must not re-trigger
  let fans = []; // { x, y, tx, ty, spr } — pure data, no instances
  let winners = new Map(); // player id -> { tx, ty } — draw-shift targets
  let losers = new Set(); // player ids — skipped in draws (cleared the field)
  let cleanupTimer = null;
  let steerTimer = null;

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

  const stopSteering = () => {
    if (steerTimer) { clearInterval(steerTimer); steerTimer = null; }
    if (cleanupTimer) { clearInterval(cleanupTimer); cleanupTimer = null; }
  };
  const endCutscene = () => {
    stopSteering();
    active = false;
    fans = [];
    winners = new Map();
  };
  window.FieldStormCleanup = endCutscene;

  const startCutscene = cont => {
    // winners: assign midfield huddle spots (draw-shift targets — the real
    // players stay wherever they are). Fallbacks: if the possession-based
    // filter matches nobody (possession flips during the end sequence), use
    // the offense players; then all players.
    let n = 0;
    try {
      const list = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x0000006c) : null) || [];
      const alive = list.filter(p => p && p.id != null);
      const humanIsOffense = Number(cont.gmlpossession) === Number(cont.gmlhuman_team);
      let pool = alive.filter(p => !!p.gmloffense === humanIsOffense);
      if (!pool.length) pool = alive.filter(p => !!p.gmloffense);
      if (!pool.length) pool = alive;
      for (const p of pool) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 15 + Math.random() * 90;
        winners.set(String(p.id), {
          tx: MID.x + Math.cos(ang) * rad,
          ty: MID.y + Math.sin(ang) * rad * 0.7
        });
        n++;
      }
      for (const p of alive) {
        if (!winners.has(String(p.id))) losers.add(String(p.id)); // clear the field
      }
    } catch (_) {}
    // fans: spawn on the sidelines (pure data), sprint to a ring around the
    // huddle — wide enough to stay outside the players
    for (let i = 0; i < FAN_COUNT; i++) {
      const x = 200 + Math.random() * 2200;
      const y = (i % 2 === 0) ? 100 + Math.random() * 40 : 470 + Math.random() * 40;
      const ang = Math.random() * Math.PI * 2;
      const rad = 180 + Math.random() * 110;
      fans.push({
        x, y,
        spr: FANS.length ? FANS[Math.floor(Math.random() * FANS.length)] : null,
        tx: MID.x + Math.cos(ang) * rad,
        ty: MID.y + Math.sin(ang) * rad * 0.6
      });
    }
    active = true;
    console.log('[fieldstorm] cutscene live: ' + n + ' winners drawn at midfield, ' + FAN_COUNT + ' fans (mixed crowd, no tint), losers cleared');
    if (steerTimer) clearInterval(steerTimer);
    steerTimer = setInterval(() => {
      for (const f of fans) {
        const dx = f.tx - f.x, dy = f.ty - f.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 8) {
          const s = Math.min(dist, 3.2 + Math.random() * 2.2);
          f.x += (dx / dist) * s;
          f.y += (dy / dist) * s;
        } else {
          f.x += (Math.random() * 2 - 1) * 1.2; // mill around
          f.y += (Math.random() * 2 - 1) * 0.9;
        }
      }
      // separation: grid buckets, push overlapping fans apart (no phasing)
      const grid = new Map();
      for (const f of fans) {
        const key = (f.x >> 4) + ',' + (f.y >> 4);
        let a = grid.get(key);
        if (!a) grid.set(key, (a = []));
        a.push(f);
      }
      for (const f of fans) {
        const cx = f.x >> 4, cy = f.y >> 4;
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const a = grid.get(gx + ',' + gy);
          if (!a) continue;
          for (const o of a) {
            if (o === f) continue;
            const ddx = f.x - o.x, ddy = f.y - o.y;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < 144 && d2 > 0.01) { // min ~12px apart
              const d = Math.sqrt(d2), push = (12 - d) * 0.25;
              const px = (ddx / d) * push, py = (ddy / d) * push;
              f.x += px; f.y += py; o.x -= px; o.y -= py;
            }
          }
        }
      }
    }, 70);
    const started = Date.now();
    let roomGone = false;
    cleanupTimer = setInterval(() => {
      try {
        roomGone = !window.yyInst(null, null, cont && cont.id);
      } catch (_) { roomGone = true; }
      if (Date.now() - started > STORM_MS || roomGone) endCutscene();
    }, 500);
  };
  window.FieldStormTest = () => {
    try {
      const cont = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
      const master = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000062) : null);
      if (!cont || !master) { console.log('[fieldstorm] no match room open'); return; }
      endCutscene();
      startCutscene(cont); // cutscene plays on the field NOW
      // when it finishes: settle the ball, then end the game (results screen)
      setTimeout(() => {
        try {
          forceNext = false;
          suppressHook = true; // no second cutscene — just end it
          try {
            const ball = first(window.GetWithArray(window.global ? window.global.gmlmaster_ball : null));
            if (ball) {
              ball.gmlholder = -4;
              ball.gmlstate = 7;
              ball.gmlvelocity = 0;
              ball.gmlzvel = 0;
            }
          } catch (_) {}
          window.gml_Script_s_end_match(cont, null, 1);
          suppressHook = false;
        } catch (e) { console.warn('[fieldstorm]', e); }
      }, STORM_MS);
    } catch (e) { console.warn('[fieldstorm]', e); }
  };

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
        active,
        winnersTracked: winners.size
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
      console.log('[fieldstorm] probe:', JSON.stringify(out));
      return out;
    } catch (e) { console.warn('[fieldstorm]', e); }
  };

  // ---- the render overlay -------------------------------------------
  // draw_sprite_ext is resolved live via window, so wrapping it catches
  // every draw. Two jobs:
  //   1. on the field-sprite draw (every frame), paint the fan crowd after it
  //   2. shift the winning players' draws to their midfield huddle spots
  let overlayReady = false;
  let FANS = []; // resolved fan-figure sprite handles
  const patchOverlay = () => {
    try {
      if (typeof window.draw_sprite_ext !== 'function' || window.draw_sprite_ext.__fanPatched) return;
      const native = window.draw_sprite_ext;
      // resolve the runtime handles once (raw refs are not what draws get)
      if (typeof window.YYASSET_REF === 'function') {
        FANS = REF_FAN_SPRITES.map(r => window.YYASSET_REF(r));
      }
      const H_FIELD = typeof window.YYASSET_REF === 'function' ? window.YYASSET_REF(0x01000001) : 0x01000001;
      const coField = typeof window.YYASSET_REF === 'function' ? window.YYASSET_REF(0x01000148) : 0x01000148;
      const wrapped = function (inst, spr) {
        try {
          if (active && inst) {
            const sid = String(inst.id);
            if (losers.has(sid)) return; // losing team has cleared the field
            const w = winners.get(sid);
            if (w) {
              // shift winner players' draws to the huddle
              const dx = w.tx - Number(inst.x), dy = w.ty - Number(inst.y);
              arguments[3] = Number(arguments[3]) + dx;
              arguments[4] = Number(arguments[4]) + dy;
            } else {
              const isField = spr === H_FIELD || spr === coField;
              if (isField) {
                // field anchor → paint the crowd right after the field
                const r = native.apply(this, arguments);
                for (const f of fans) {
                  if (f.spr != null) native.call(this, inst, f.spr, 0, f.x, f.y, 2, 2, 0, 16777215, 1);
                }
                return r;
              }
            }
          }
        } catch (_) {}
        return native.apply(this, arguments);
      };
      wrapped.__fanPatched = true;
      window.draw_sprite_ext = wrapped;
      overlayReady = true;
    } catch (e) { console.warn('[fieldstorm] overlay patch failed', e); }
  };

  const wait = setInterval(() => {
    const nativeEnd = window.gml_Script_s_end_match;
    if (typeof nativeEnd !== 'function') return;
    if (window.RBC27H2HGameplay && window.RBC27H2HGameplay.active === true) return; // H2H owns matches
    clearInterval(wait);
    patchOverlay();

    window.gml_Script_s_end_match = function (inst, other, result) {
      try {
        if (suppressHook) return nativeEnd.apply(this, arguments);
        const cont = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
        const master = first(window.YYASSET_REF ? window.YYASSET_REF(0x00000062) : null);
        if (cont && master && Number(result) === 1) {
          const ht = Number(cont.gmlhuman_team);
          const ts = cont.gmlteam_score;
          const humanScore = ts ? Number(ts[ht]) : -1;
          const oppScore = ts ? Number(ts[ht ? 0 : 1]) : -1;
          const myId = Number(master.gmlmyteam_id);
          const fix = fixtureFor(master, inst, other, myId);
          if ((forceNext || (humanScore > oppScore && fix)) && cont && master) {
            let oppId = -1, myStr = 0, oppStr = 0, gap = 0;
            if (fix) {
              const home = Number(window.ds_map_find_value(fix, 'home_team'));
              const away = Number(window.ds_map_find_value(fix, 'away_team'));
              oppId = home === myId ? away : home;
              myStr = strength(cont, other, myId);
              oppStr = strength(cont, other, oppId);
              gap = oppStr - myStr;
            }
            if (forceNext || gap >= THRESHOLD) {
              forceNext = false;
              endCutscene();
              startCutscene(cont);
              console.log('[fieldstorm] ' + (fix ? ('my ' + myStr.toFixed(1) + ' vs opp ' + oppStr.toFixed(1) + ' (gap ' + gap.toFixed(1) + (gap >= THRESHOLD ? ' >= ' + THRESHOLD : ' < ' + THRESHOLD) + ')') : 'forced') + ' — cutscene rolling');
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
