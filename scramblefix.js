// Throw after scrambling + free runner steering.
//
// Once the QB tucks and runs (s_qb_run, ball state 5), the native ball update
// ignores throwing input, so a scrambled QB can never pass. The engine's own
// s_qb_revert_throw exists but is never called — and it returns to ball state
// 0, which pins the ball to the line of scrimmage. On top of that, the native
// destination AI only lets GAMEPAD holders steer at state 5; touch players are
// forced to auto-run straight.
//
// This patch fixes both:
//   TOUCH — drag while scrambling steers the runner freely (mirrors the
//           gamepad steering branch). A quick tap plants the QB and re-enters
//           ball state 1 (AIMING); the next drag aims the throw and release
//           throws it (a short release tucks and runs again).
//   GAMEPAD — the left stick steers (native). Tapping the scramble button
//           re-enters aiming; holding it aims, releasing tucks (native flow).
(() => {
  const wait = setInterval(() => {
    const nativeBall = window.gml_Script_s_update_ball;
    if (typeof nativeBall !== 'function' || typeof window.gml_Script_s_qb_run !== 'function') return;
    clearInterval(wait);
    // The site's H2H module exists from boot — only defer to it while an
    // H2H MATCH is actually live, never just because the module is loaded.
    const h2hBusy = () => {
      try {
        const H = window.RBC27H2HGameplay;
        if (!H) return false;
        if (H.active === true || H.inMatch === true || H.matchActive === true) return true;
        const fs = H.finalScore; // getter — null/undefined while idle
        if (fs != null && typeof fs !== 'function') return true;
        return false;
      } catch (_) { return false; }
    };
    let armWasDown = false, tapReverted = false, touchDownAt = 0, aimWasDown = false;
    let runAim = false; // aiming after a scramble tap — throws carry a speed penalty
    let flightRP = false; // running_play=false ONLY while our thrown ball is airborne
    let incompleteBall = false, incompleteBallId = null; // grounded pass stays INCOMPLETE
    let downX = 0, downY = 0; // where the scramble touch started
    let aimPressAt = 0; // when the aim press started (tap-throw vs cancel)
    let lastPopZ = 0; // current bounce energy in the chain
    let runCarry = null; // run momentum captured at plant — keeps the QB moving while he aims
    const setRunningPlay = v => {
      try {
        const l = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
        const cont = l && l.length ? l[0] : null;
        if (cont) cont.gmlrunning_play = v;
      } catch (_) {}
    };
    // Convert a grounded pass from the native fumble rule (state 13) to a
    // real INCOMPLETE (state 7). The movement code re-marks ANY non-6
    // grounded ball with an offensive last-touch as 13 EVERY frame, so the
    // wrapper keeps re-asserting 7 until the play ends.
    const markIncomplete = inst => {
      try {
        inst.gmlstate = 7;
        const zNow = Number(inst.gmlzvel) || 0;
        if (incompleteBallId !== inst.id) {
          // First conversion: pop the ball up so it visibly lands and
          // bounces instead of dying mid-air.
          lastPopZ = 2 + Math.random() * 1.5;
          inst.gmlzvel = lastPopZ;
          inst.gmlvelocity = (Number(inst.gmlvelocity) || 0) * 0.35;
        } else if (zNow < -0.02 && lastPopZ >= 0.6) {
          // Impact from a fall (zvel still negative at the re-mark) — next
          // bounce in the chain: half the energy of the last one.
          lastPopZ = lastPopZ * 0.5;
          inst.gmlzvel = lastPopZ;
          inst.gmlvelocity = (Number(inst.gmlvelocity) || 0) * 0.8;
        } else if (zNow <= 0.1 && lastPopZ > 0 && lastPopZ < 0.6) {
          // Out of energy — settle where it lies.
          lastPopZ = 0;
          inst.gmlzvel = 0;
          inst.gmlvelocity = 0;
        }
        incompleteBall = true;
        incompleteBallId = inst.id;
      } catch (_) {}
    };
    // Scatter for throws while moving: speed-scaled, softened by the QB's
    // onTheRun talent (career builder, 1-99): a scrub QB sprays up to ~±7°
    // at full sprint; a maxed one ~±2.7°.
    const applyScatter = (inst, spd) => {
      try {
        if (!(spd > 0.3)) return;
        let otr = 0;
        try {
          const C = window.RBC27Career, B = window.RBC27CareerBuilder;
          if (C && B && C.inCareerSave()) {
            const s = C.state(C.master());
            otr = Number(B.effective(s, 0, 50)?.onTheRun) || 0;
          }
        } catch (_) {}
        const soft = 1 - 0.6 * Math.max(0, Math.min(1, otr / 99));
        inst.gmldirec = (Number(inst.gmldirec) || 0) +
          (1.2 + spd * 1.1) * soft * (Math.random() * 2 - 1);
      } catch (_) {}
    };

    const pt_dist = (x1, y1, x2, y2) => typeof window.point_distance === 'function' ?
      window.point_distance(x1, y1, x2, y2) : Math.hypot(x2 - x1, y2 - y1);
    const pt_dir = (x1, y1, x2, y2) => typeof window.point_direction === 'function' ?
      window.point_direction(x1, y1, x2, y2) : Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;

    const holders = inst => {
      const H = inst && inst.gmlholder;
      if (!H || H === -4) return [];
      // gmlholder is a raw instance ID (number) at runtime — resolve it.
      const resolve = e => {
        if (e == null || e === -4) return null;
        if (typeof e === 'number' || typeof e === 'bigint') {
          try { return window.yyInst?.(null, null, e) || null; } catch (_) { return null; }
        }
        return e;
      };
      const list = Array.isArray(H) ? H : [H];
      return list.map(resolve).filter(Boolean);
    };
    const ballInst = () => {
      try { return window.yyInst?.(null, null, window.global?.gmlmaster_ball) || null; } catch (_) { return null; }
    };
    const pad = () => {
      try {
        if (!window.global?.gmlgamepad || window.global.gmlgp == null) return null;
        return window.yyInst?.(null, null, window.global.gmlgp) || null;
      } catch (_) { return null; }
    };
    // Only the scrambling passer reverts: still a runner from the tuck, and
    // his player map says his real position is QB (1).
    const scramblingQB = inst => holders(inst).some(h => {
      try {
        return Number(h?.gmlposition) === 2 && h?.gmlpmap != null &&
          Number(window.ds_map_find_value(h.gmlpmap, 'position')) === 1;
      } catch (_) { return false; }
    });
    const plantQB = inst => {
      holders(inst).forEach(h => {
        if (Number(h?.gmlposition) !== 2) return;
        // capture the run vector FIRST — the throw window must never freeze him
        runCarry = { x: Number(h.hspeed) || 0, y: Number(h.vspeed) || 0 };
        h.gmlqb_rushing = false;
        h.gmlposition = 1;
        // Throw on the run: keep momentum (no hard plant, no anim reset).
        // NOTE: don't flip gmlrunning_play here — flipping it for the whole
        // rest-of-play poisons the post-play pipeline (comm_stage stall).
        runAim = true;
      });
      inst.gmllast_touched_by = inst.gmlholder;
      if (typeof window.device_mouse_x_to_gui === 'function' &&
          typeof window.device_mouse_y_to_gui === 'function') {
        inst.gmlxtouch = window.device_mouse_x_to_gui(0);
        inst.gmlytouch = window.device_mouse_y_to_gui(0);
      }
      inst.gmldragdist = 0;
      inst.gmlstate = 1; // BALL_AIM_DEADZONE — the native aiming flow takes over
    };


    // Native tuck (s_qb_run) no-ops unless the holder is in anim 11 — but our
    // run-plant keeps the run anim (2), so the tiny-drag tuck silently died
    // and left the ball frozen in state 0. Force the tuck in that context.
    const nativeQbRun = window.gml_Script_s_qb_run;
    const wrappedQbRun = function (inst, other, force) {
      try {
        if (!force && runAim && inst && Number(inst.gmlstate) === 1) force = true;
      } catch (_) {}
      return nativeQbRun.call(this, inst, other, force);
    };
    window.gml_Script_s_qb_run = wrappedQbRun;

    // ---- ball update: throwing after scramble -------------------------
    const wrappedBall = function (inst, other) {
      try {
        const st0 = inst ? Number(inst.gmlstate) : -1;
        if (incompleteBall && st0 !== 7 && st0 !== 13 && st0 !== 3) {
          incompleteBall = false; // play moved on (next snap / new result)
          incompleteBallId = null;
        }
        if (incompleteBall && st0 === 13) {
          markIncomplete(inst); // safety net: re-assert before this frame runs
        }
        if (flightRP && inst && Number(inst.gmlstate) !== 3) {
          flightRP = false;
          if (Number(inst.gmlstate) === 13) {
            // Our thrown pass hit the turf inside the field. The native rule
            // marks ANY offense-grounded ball as a fumble (state 13, live
            // recovery scrum). A real incomplete is state 7 (the OOB path —
            // message switch maps it to match_Incomplete). Convert and keep
            // running_play=false like a native pass.
            markIncomplete(inst);
          } else {
            setRunningPlay(true); // caught/carried: hand resolution back to the run pipeline
          }
        }
        if (h2hBusy()) return nativeBall.apply(this, arguments);
        const st = inst ? Number(inst.gmlstate) : -1;
        if (st !== 5 && st !== 1 && st !== 2) { armWasDown = false; tapReverted = false; aimWasDown = false; runAim = false; }
        // Throw-on-the-run movement: never freeze the QB while he's in the
        // throw window (the native aim states stop the runner — that's the
        // "have to STOP entirely to throw" bug). Joystick steers live;
        // otherwise keep the captured run momentum.
        if (runAim && (st === 1 || st === 2)) {
          try {
            const hm = holders(inst)[0];
            if (hm) {
              const JS = window.RBJoystick;
              if (JS && JS.active) {
                const rad = (Number(JS.angle) || 0) * Math.PI / 180;
                const spd = runCarry ? Math.hypot(runCarry.x, runCarry.y) : 2.5;
                hm.hspeed = Math.cos(rad) * spd * (Number(JS.force) || 1);
                hm.vspeed = Math.sin(rad) * spd * (Number(JS.force) || 1);
                runCarry = { x: hm.hspeed, y: hm.vspeed };
              } else if (runCarry) {
                hm.hspeed = runCarry.x;
                hm.vspeed = runCarry.y;
              }
            }
          } catch (_) {}
        }
        if (st === 5 && scramblingQB(inst)) {
          runAim = false;
          aimWasDown = false; // tuck path jumps 1->5 without a non-aim frame
          tapReverted = false;
          const down = typeof window.mouse_check_button === 'function' && window.mouse_check_button(1);
          const mx = (down || armWasDown) && typeof window.device_mouse_x_to_gui === 'function' ?
            window.device_mouse_x_to_gui(0) : downX;
          const my = (down || armWasDown) && typeof window.device_mouse_y_to_gui === 'function' ?
            window.device_mouse_y_to_gui(0) : downY;
          if (down && !armWasDown) { touchDownAt = Date.now(); downX = mx; downY = my; }
          if (!down && armWasDown) {
            const elapsed = Date.now() - touchDownAt;
            if (elapsed < 450) {
              // QUICK RELEASE — enter aim mode without stopping (throw on the
              // run). Don't gate on s_can_throw — during a scramble the holder
              // is position 2, so can_throw always refuses (it demands
              // position 1). Plant first; the native aiming flow takes over.
              // SKIP the native this frame — it sees aim state with the finger
              // up and instantly reverts the ball to state 0 (frozen hold).
              plantQB(inst);
              tapReverted = true;
              armWasDown = false;
              return;
            }
            // else: slow release = steering ended, keep running
          }
          armWasDown = down;
          // gamepad: tap the scramble button to re-aim
          try {
            const p = pad();
            if (p && typeof window.gamepad_button_check_pressed === 'function' &&
                (window.gamepad_button_check_pressed(p.gmlslot, 32771) ||
                 window.gamepad_button_check_pressed(p.gmlslot, 32777))) {
              plantQB(inst);
              tapReverted = false;
            }
          } catch (_) {}
          return nativeBall.apply(this, arguments);
        }
        if (st === 1 && tapReverted) {
          // A tap planted the QB mid-run. Hold the state until the NEXT touch:
          // the native aiming flow would instantly re-scramble on a released
          // finger (dragdist 0). He KEEPS RUNNING at full speed with the
          // ball glued — that's the throw-on-the-run window.
          const down = typeof window.mouse_check_button === 'function' && window.mouse_check_button(1);
          if (down && !aimWasDown) {
            if (typeof window.device_mouse_x_to_gui === 'function' &&
                typeof window.device_mouse_y_to_gui === 'function') {
              inst.gmlxtouch = window.device_mouse_x_to_gui(0);
              inst.gmlytouch = window.device_mouse_y_to_gui(0);
            }
            inst.gmldragdist = 0;
            tapReverted = false;
            aimWasDown = true;
            aimPressAt = Date.now();
          } else if (!down && aimWasDown) aimWasDown = false;
          if (tapReverted) {
            if (typeof window.gml_Script_s_update_ball_offset === 'function') {
              window.gml_Script_s_update_ball_offset(inst, other);
            }
            return; // hold — skip the native release path this frame
          }
        }
        if ((st === 1 || st === 2) && runAim && !tapReverted) {
          // Throw-on-the-run: the drag arms in state 1, the release throws in
          // state 2 — watch both for the flight flip + scatter.
          // LoS guard: once the scrambling QB is PAST the line of scrimmage
          // he can't pass (native lets it slide). Kill the throw, tuck, run.
          try {
            const h0 = holders(inst)[0];
            const cont0 = (window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null) || [])[0];
            const scrim = cont0 ? Number(cont0.gmlx_scrim) : NaN;
            const dir = cont0 ? Number(cont0.gmldrivedir) : NaN;
            if (h0 && Number.isFinite(scrim) && Number.isFinite(dir) &&
                (Number(h0.x) - scrim) * dir > 12) {
              runAim = false;
              tapReverted = false;
              try { window.gml_Script_s_qb_run(inst, other, true); } catch (_) {}
              return;
            }
          } catch (_) {}
          // Throw-on-the-run: if the native aiming flow just released the ball,
          // bend its direction by a speed-scaled error (lower accuracy while
          // moving), then clear the flag. Speed is captured BEFORE the native
          // call — s_throw_ball clears the holder.
          let spd = 0;
          try {
            const h = holders(inst)[0];
            spd = h ? Math.hypot(Number(h.hspeed) || 0, Number(h.vspeed) || 0) : 0;
          } catch (_) {}
          const r = nativeBall.apply(this, arguments);
          if (Number(inst.gmlstate) === 0) {
            // Native reverted a short/un-armed aim (state 1, dragdist < 20,
            // finger up) to the frozen hold. A QUICK second gesture is a
            // TAP-THROW at the tapped spot (smooth: tap arm, tap target);
            // a slow one cancels → clean tuck.
            const quick = aimPressAt && (Date.now() - aimPressAt) < 260;
            let r2 = null, threw = false;
            if (quick) {
              try {
                const h = holders(inst)[0];
                const tx = Number(inst.gmlxtouch), ty = Number(inst.gmlytouch);
                if (h && Number.isFinite(tx) && Number.isFinite(ty)) {
                  // Synthesize a 60px slingshot drag ending at the tap point:
                  // the native aims direc = point_direction(xtouch, ytouch,
                  // mouse) + 180 → QB→target, dragdist 60 = pass power.
                  const D = pt_dir(Number(h.x), Number(h.y), tx, ty) * Math.PI / 180;
                  inst.gmlxtouch = tx + Math.cos(D) * 60;
                  inst.gmlytouch = ty + Math.sin(D) * 60;
                  inst.gmldirec = D * 180 / Math.PI; // native only sets direc on down frames
                  inst.gmldragdist = 60;
                  inst.gmlstate = 1; // back to aim so the release throws
                  try { h.gmlposition = 1; } catch (_) {} // the revert tucked him
                  try { window.gml_Script_s_update_ball_offset(inst, other); } catch (_) {}
                  const spd2 = Math.hypot(Number(h.hspeed) || 0, Number(h.vspeed) || 0);
                  r2 = nativeBall.call(this, inst, other);
                  if (Number(inst.gmlstate) === 3) {
                    applyScatter(inst, spd2);
                    setRunningPlay(false);
                    flightRP = true;
                    threw = true;
                  }
                }
              } catch (_) {}
            }
            if (!threw) {
              try { window.gml_Script_s_qb_run(inst, other, true); } catch (_) {}
            }
            runAim = false;
            return threw ? r2 : r;
          }
          if (Number(inst.gmlstate) === 3) {
            runCarry = null;
            applyScatter(inst, spd);
            // Ball is in the air: keep "passing play" ONLY for the flight so a
            // catch counts as a completion. The moment the ball leaves state 3
            // (caught, landed, OOB), hand resolution back to the run-play
            // pipeline — flipping it for the whole play stalls comm_stage 1.
            setRunningPlay(false);
            flightRP = true;
            runAim = false;
          }
          return r;
        }
      } catch (e) { console.warn('[scramblefix]', e); }
      const r = nativeBall.apply(this, arguments);
      try {
        // Same-frame landing: the movement step can flip our airborne pass to
        // state 13 mid-call — convert before any recovery logic sees it.
        if (flightRP && inst && Number(inst.gmlstate) === 13) {
          flightRP = false;
          markIncomplete(inst);
        }
      } catch (_) {}
      return r;
    };

    // The movement step re-marks grounded offensive balls as 13 every frame
    // (its guard only excludes state 6). Re-assert the incomplete AFTER each
    // movement call so no recovery logic or pipeline ever sees the revert.
    const nativeMove = window.gml_Script_s_update_ball_movement;
    const wrappedMove = typeof nativeMove === 'function' ? function (inst, other) {
      const r = nativeMove.apply(this, arguments);
      try {
        if (incompleteBall && inst && inst.id === incompleteBallId && Number(inst.gmlstate) === 13) {
          markIncomplete(inst); // bounce chain / settle — same logic everywhere
        }
      } catch (_) {}
      return r;
    } : null;
    if (wrappedMove) window.gml_Script_s_update_ball_movement = wrappedMove;

    // ---- destination AI: touch steering while scrambling ---------------
    const nativeDest = window.gml_Script_s_get_destination;
    // BLOCK SHEDDING — an engaged D-lineman is locked to his blocker until
    // the engine releases him, which is why the pass rush never arrived.
    // Mirror the native escape recipe (tryEscape): clear BOTH sides'
    // engagement, play the shed anim, separate the pair. OP tuning: attempts
    // every 350ms, ~60% success — blocks buy a moment, not a possession.
    // Never sheds a genuine tackle on the ball-carrier.
    const shedMap = new Map();
    const shedBlock = (p, now) => {
      try {
        const eng = p.gmltackling;
        if (!eng || eng === -4) return false;
        const partners = window.GetWithArray ? window.GetWithArray(eng) : [];
        const blocker = partners && partners[0];
        if (!blocker || blocker.gmloffense !== true) return false;
        const b = ballInst();
        const H = b && holders(b)[0];
        if (H && (blocker.id === H.id || blocker === H)) return false; // that's a sack in progress
        const last = shedMap.get(p.id) || 0;
        if (now - last < 350) return false;
        shedMap.set(p.id, now);
        if (Math.random() > 0.6) return false;
        blocker.gmltackling = -4;
        p.gmltackling = -4;
        p.gmltackle_time = now;
        blocker.gmltackle_time = now;
        p.x += (Number(p.x) < Number(blocker.x) ? -7 : 7);
        try { window.gml_Script_s_set_anim(p, blocker, 2); } catch (_) {}
        try { window.gml_Script_s_set_anim(blocker, p, 2); } catch (_) {}
        return true;
      } catch (_) { return false; }
    };
    // Stable man-coverage assignments: each DB/LB keeps his receiver until
    // the receiver is gone (destroyed, carrier, or no longer offense).
    // Re-picking "nearest" every frame made DBs swap targets mid-route.
    const covMap = new Map(); // defender id -> receiver instance
    const pickCoverTarget = (inst, H, players) => {
      let t = covMap.get(inst.id);
      const live = new Set();
      for (const o of players) live.add(o.id);
      if (t && live.has(t.id) && t.gmloffense === true && t.id !== H.id) return t;
      const claimed = new Set();
      for (const v of covMap.values()) if (v !== t) claimed.add(v.id);
      let best = null, bs = 1e18;
      for (const o of players) {
        if (o.gmloffense !== true || o.id === H.id) continue;
        const d = pt_dist(inst.x, inst.y, Number(o.x), Number(o.y));
        const score = d + (claimed.has(o.id) ? 500 : 0) + ((Number(inst.id) * 7 + Number(o.id) * 13) % 29);
        if (score < bs) { bs = score; best = o; }
      }
      if (best) covMap.set(inst.id, best); else covMap.delete(inst.id);
      return best;
    };
    const contRef = () => { try { return (window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null) || [])[0] || null; } catch (_) { return null; } };
    const wrappedDest = typeof nativeDest === 'function' ? function (inst, other) {
      try {
        if (!h2hBusy() && inst) {
          const b = ballInst();
          const st = b ? Number(b.gmlstate) : -1;
          const H = b && holders(b)[0];
          if (inst.gmloffense) {
            // QB in the throw window: his movement is handled in the ball
            // wrapper (momentum / joystick) — no AI steering, no auto-run.
            if (runAim && H && (H === inst || (inst && H.id === inst.id)) &&
                (st === 1 || st === 2)) return;
            // CPU ball-carrier run AI: the native case-5 movement sets
            // jforce = clamp(balldist/40, .25, .75) — built for defenders
            // closing on a loose ball, but the CARRIER gets it too, and he
            // stands on the ball (balldist ≈ 0) → CPU QBs/RBs crawl at
            // quarter speed. Give CPU possession a real run: full force,
            // lookahead downfield, center drift, per-runner weave.
            if (b && st === 5 && H && (H === inst || H.id === inst.id)) {
              const cont0 = contRef();
              if (cont0 && Number(cont0.gmlhuman_team) !== Number(cont0.gmlpossession)) {
                const dir0 = Number(cont0.gmldrivedir) === -1 ? -1 : 1;
                const weave = ((Number(inst.id) * 41) % 60) - 30;
                const ty0 = Math.max(172, Math.min(428, Number(inst.y) * 0.9 + 236 * 0.1 + weave * 0.35));
                const tx0 = Number(inst.x) + dir0 * 140;
                inst.gmljdir = pt_dir(inst.x, inst.y, tx0, ty0);
                inst.gmljforce = 1.0;
                return;
              }
            }
            const scrambleLive = b && st === 5 && H &&
              Number(H.gmlposition) === 2 && H.gmlqb_rushing;
            if (scrambleLive) {
              if (H === inst || (inst && H.id === inst.id)) {
                // the scrambling QB: joystick steering first (on-screen stick),
                // then touch steering
                const JS = window.RBJoystick;
                if (JS && JS.active) {
                  inst.gmljdir = JS.angle;
                  inst.gmljforce = Math.min(1, Math.max(0.4, JS.force || 1));
                  return; // steering — skip the straight-line auto-run AI
                }
                if (!window.global?.gmlgamepad &&
                    typeof window.mouse_check_button === 'function' && window.mouse_check_button(1) &&
                    typeof window.g_pBuiltIn?.get_mouse_x === 'function') {
                  const mx = window.g_pBuiltIn.get_mouse_x(), my = window.g_pBuiltIn.get_mouse_y();
                  const d = pt_dist(inst.x, inst.y, mx, my);
                  if (d > 12) {
                    inst.gmljdir = pt_dir(inst.x, inst.y, mx, my);
                    inst.gmljforce = Math.min(1, Math.max(0.4, d / 40));
                    return; // steering — skip the straight-line auto-run AI
                  }
                }
              } else {
                // teammates: keep the pass-play route AI instead of converging
                // on the QB (s_received_AI_new would delete their route paths
                // and turn everyone into blockers).
                const aimAI = window.gml_Script_s_aim_AI_offense;
                if (typeof aimAI === 'function') return aimAI.call(this, inst, other);
              }
            }
          } else if (b) {
            // DEFENSE — realism fixes. Post-snap (offense holds the ball):
            // the D-LINE rushes; EVERY DB/LB runs tight man coverage on a
            // receiver (stable 1-on-1, goal-side shadow, fast close, then
            // mirror) — INCLUDING on scramble plays while a throw is still
            // live (QB behind the LoS). Only when the QB crosses the LoS
            // (throw physically impossible — the tuck guard takes over) or
            // the carrier is a runner does coverage release to pursuit.
            if (H && H.gmloffense === true && (st === 1 || st === 2 || st === 5 || st === 3)) {
              const cont = contRef();
              const dir = Number(cont ? cont.gmldrivedir : 1) || 1;
              const scrimX = cont ? Number(cont.gmlx_scrim) : NaN;
              const pastLoS = isFinite(scrimX) && (dir > 0 ? Number(H.x) > scrimX + 12 : Number(H.x) < scrimX - 12);
              const throwLive = st === 1 || st === 2 ||
                (st === 5 && H.gmlqb_rushing === true && Number(H.gmlposition) === 2);
              const pos = Number(inst.gmlposition);
              if (pos === 6) {
                // OP D-line: try to shed any block engagement first, then
                // push way past the native 1.0 force cap (1.75) so pressure
                // is constant.
                shedBlock(inst, Date.now());
                const r = nativeDest.apply(this, arguments); // native sets the beeline
                try { inst.gmljforce = 1.75; } catch (_) {}
                return r;
              }
              if (pos >= 7 && st === 3) {
                // BALL IN FLIGHT: break on the ball (lead its velocity).
                // Skip kicking plays — no flying at punts/FGs.
                const kc = contRef();
                if (!kc || !kc.gmlkicking || kc.gmlkicking === -4) {
                  const bl = ballInst();
                  if (bl) {
                    const bx = Number(bl.x) + (Number(bl.hspeed) || 0) * 6;
                    const by = Number(bl.y) + (Number(bl.vspeed) || 0) * 6;
                    inst.gmljdir = pt_dir(inst.x, inst.y, bx, by);
                    inst.gmljforce = 1.4;
                    return;
                  }
                }
              }
              if (pos >= 7 && throwLive && !pastLoS) {
                // TIGHT MAN COVERAGE — shadow 10px deep, lead the route,
                // close hard, mirror with a permanent edge.
                const players = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x0000006c) : null) || [];
                const best = pickCoverTarget(inst, H, players);
                if (best) {
                  const tx = Number(best.x) + (Number(best.hspeed) || 0) * 5 + dir * 10;
                  const ty = Number(best.y) + (Number(best.vspeed) || 0) * 5;
                  const bd = pt_dist(inst.x, inst.y, Number(best.x), Number(best.y));
                  inst.gmljdir = pt_dir(inst.x, inst.y, tx, ty);
                  inst.gmljforce = bd > 120 ? 1.5 : bd > 50 ? 1.28 : 1.10;
                  return;
                }
              }
              // PURSUIT (run play, QB past the LoS, or no cover target):
              // lead the carrier's future position (spread intercept points
              // so they surround, not conga-line).
              const dCarrier = pt_dist(inst.x, inst.y, Number(H.x), Number(H.y));
              const lead = Math.min(14, dCarrier / 12); // frames ahead
              const spreadX = ((Number(inst.id) * 37) % 61) - 30;
              const spreadY = ((Number(inst.id) * 53) % 41) - 20;
              const tx = Number(H.x) + (Number(H.hspeed) || 0) * lead + spreadX;
              const ty = Number(H.y) + (Number(H.vspeed) || 0) * lead + spreadY;
              inst.gmljdir = pt_dir(inst.x, inst.y, tx, ty);
              inst.gmljforce = Math.max(Number(inst.gmljforce) || 0, dCarrier < 150 ? 1.35 : 1.2);
              return;
            }
          }
        }
      } catch (e) { console.warn('[scramblefix] steer', e); }
      return nativeDest.apply(this, arguments);
    } : null;

    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) {
      scripts.forEach((f, i) => {
        if (f === nativeBall) scripts[i] = wrappedBall;
        if (wrappedDest && f === nativeDest) scripts[i] = wrappedDest;
        if (nativeQbRun && f === nativeQbRun) scripts[i] = wrappedQbRun;
        if (wrappedMove && f === nativeMove) scripts[i] = wrappedMove;
      });
    }
    window.gml_Script_s_update_ball = wrappedBall;
    if (wrappedDest) window.gml_Script_s_get_destination = wrappedDest;
    // DEFENSE STEERING OWNERSHIP — the RBC27 brain runs AFTER our wrapper in
    // the player Step event and CLOBBERS our coverage/pursuit decisions:
    //   1. RBDefense.pursueHumanScramblingQB sends EVERY defender within
    //      420px at the scrambling QB (force 1.08-1.22) — the actual reason
    //      "all of the defense chases me, no 1-on-1 coverage".
    //   2. RBDefenseRework.updateDestination re-calls s_aim_AI_defense in
    //      ball state 5, overwriting us again.
    // Our s_get_destination branch owns the whole state-5 defense decision
    // (cover while the throw is live, spread pursuit when it isn't), so
    // both overrides are neutralized. Other states are untouched —
    // s_get_destination's own switch handles them.
    const ownDefenseSteering = () => {
      const B = window.RBDefense;
      if (B && typeof B.pursueHumanScramblingQB === 'function' && !B.pursueHumanScramblingQB.__rbuOwned) {
        B.pursueHumanScramblingQB = function () { /* state-5 steering owned by the s_get_destination branch */ };
        B.pursueHumanScramblingQB.__rbuOwned = true;
        window.RBDefense = B;
      }
      const R = window.RBDefenseRework;
      if (R && typeof R.updateDestination === 'function' && !R.updateDestination.__rbuOwned) {
        const nativeUpdateDestination = R.updateDestination;
        R.updateDestination = function (p, other) {
          try {
            const ball = ballInst();
            if (ball && Number(ball.gmlstate) === 5) return; // our branch owns it
          } catch (_) {}
          return nativeUpdateDestination.apply(this, arguments);
        };
        R.updateDestination.__rbuOwned = true;
        window.RBDefenseRework = R;
      }
    };
    // CPU THROWAWAY DISCIPLINE — the brain fires the ball out of bounds on
    // failed reads with no regard for down. On 3rd/4th-and-crucial, an
    // incomplete = punt / turnover on downs, so the QB extends the play
    // instead unless the rush has him dead to rights.
    const waitBrain = setInterval(() => {
      ownDefenseSteering();
      const B = window.RBDefense;
      if (!B || typeof B.throwAway !== 'function' || typeof B.scrambleQB !== 'function' || B.throwAway.__discipline) return;
      clearInterval(waitBrain);
      const nativeThrowAway = B.throwAway;
      const disciplined = function (qb, ball, cont) {
        try {
          const down = Number(cont && cont.gmldown) || 0;
          if (down >= 3 && qb && !qb.gmldead) {
            const defenders = (window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x0000006d) : null) || []);
            let nearest = 1e9;
            for (const d of defenders) {
              if (!d || d.gmldead || d.gmloffense === true) continue;
              const gap = Math.hypot(Number(d.x) - Number(qb.x), Number(d.y) - Number(qb.y));
              if (Number.isFinite(gap)) nearest = Math.min(nearest, gap);
            }
            const room = down >= 4 ? 70 : 95;
            if (nearest > room) {
              return B.scrambleQB.call(B, qb, ball, cont, 'crucial down ' + down + ' — extending instead of throwing away');
            }
          }
        } catch (e) { console.warn('[scramblefix] throwaway', e); }
        return nativeThrowAway.apply(this, arguments);
      };
      disciplined.__discipline = true;
      B.throwAway = disciplined;
      window.RBDefense = B;
    }, 400);
    const waitBrain2 = setInterval(ownDefenseSteering, 1200); // catch late brain boot
    window.ScrambleFix = 'v33';
  }, 500);
})();
