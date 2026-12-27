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
    let downX = 0, downY = 0; // where the scramble touch started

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
        h.gmlqb_rushing = false;
        h.gmlposition = 1;
        // Throw on the run: keep momentum (no hard plant, no anim reset).
        // From here it's a passing play — otherwise the landing resolves as
        // a runner fumble.
        try {
          const l = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
          const cont = l && l.length ? l[0] : null;
          if (cont) cont.gmlrunning_play = false;
        } catch (_) {}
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

    // Flick throw: stage the native aim state exactly as if the user had
    // dragged (dragdist/direc/velocity/zvel), then let the native update run
    // — it takes the normal s_throw_ball path with full bookkeeping.
    // Returns the QB's speed at release (for the accuracy penalty), or null.
    const flickThrow = (inst, other, drag, dir) => {
      try {
        const h = holders(inst)[0];
        if (!h) return null;
        const spd = Math.hypot(Number(h.hspeed) || 0, Number(h.vspeed) || 0);
        h.gmlqb_rushing = false; // passer posture
        inst.gmlstate = 1;
        inst.gmlxtouch = downX;
        inst.gmlytouch = downY;
        inst.gmldragdist = Math.min(100, drag);
        inst.gmldirec = ((-dir + 180) % 360 + 360) % 360; // native: -dragAngle+180
        // Native math: velocity = dragdist * throw_power; zvel = velocity * 0.35
        const power = Number(h.gmlmy_throw_power);
        inst.gmlvelocity = isFinite(power) && power > 0 ? inst.gmldragdist * power : inst.gmldragdist;
        inst.gmlzvel = inst.gmlvelocity * 0.35;
        // Mark the play as PASSING so the engine resolves the landing as a
        // pass (incomplete/completion + stats) instead of a runner fumble.
        try {
          const l = window.GetWithArray(window.YYASSET_REF ? window.YYASSET_REF(0x00000069) : null);
          const cont = l && l.length ? l[0] : null;
          if (cont) cont.gmlrunning_play = false;
        } catch (_) {}
        if (typeof window.gml_Script_s_throw_ball === 'function') {
          window.gml_Script_s_throw_ball(inst, other);
          return spd;
        }
        h.gmlqb_rushing = true; // couldn't throw — stay a runner
        return null;
      } catch (e) { console.warn('[scramblefix] flick', e); return null; }
    };
    const applyRunScatter = (inst, spd) => {
      try {
        if (spd > 0.3) {
          const err = Math.min(10, 2 + spd * 1.6) * (Math.random() * 2 - 1);
          inst.gmldirec = (Number(inst.gmldirec) || 0) + err;
        }
      } catch (_) {}
    };

    // ---- ball update: throwing after scramble -------------------------
    const wrappedBall = function (inst, other) {
      try {
        if (h2hBusy()) return nativeBall.apply(this, arguments);
        const st = inst ? Number(inst.gmlstate) : -1;
        if (st !== 5 && st !== 1) { armWasDown = false; tapReverted = false; aimWasDown = false; runAim = false; }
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
            const drag = pt_dist(downX, downY, mx, my);
            if (drag >= 80 && elapsed < 350) {
              // FLICK THROW — fast long drag while scrambling = throw on the
              // run, staged into the native aim path, with a speed-based
              // accuracy hit.
              const spd = flickThrow(inst, other, drag, pt_dir(downX, downY, mx, my));
              if (spd != null) {
                applyRunScatter(inst, spd);
                runAim = false;
                armWasDown = false; // early return skips the bookkeeping below
                return; // ball away — skip the native run path this frame
              }
            } else if (elapsed < 300 && drag < 80) {
              // TAP — enter aim mode without stopping (throw on the run).
              // Don't gate on s_can_throw — during a scramble the holder is
              // position 2, so can_throw always refuses (it demands position 1).
              // Plant first; the native aiming flow re-scrambles if truly invalid.
              plantQB(inst);
              tapReverted = true;
            }
            // else: slow short release = steering ended, keep running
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
          // finger (dragdist 0). He keeps running (gently slowing) with the
          // ball glued — that's the throw-on-the-run window.
          const down = typeof window.mouse_check_button === 'function' && window.mouse_check_button(1);
          if (runAim) {
            const h = holders(inst)[0];
            if (h) { h.hspeed = (Number(h.hspeed) || 0) * 0.97; h.vspeed = (Number(h.vspeed) || 0) * 0.97; }
          }
          if (down && !aimWasDown) {
            if (typeof window.device_mouse_x_to_gui === 'function' &&
                typeof window.device_mouse_y_to_gui === 'function') {
              inst.gmlxtouch = window.device_mouse_x_to_gui(0);
              inst.gmlytouch = window.device_mouse_y_to_gui(0);
            }
            inst.gmldragdist = 0;
            tapReverted = false;
            aimWasDown = true;
          } else if (!down && aimWasDown) aimWasDown = false;
          if (tapReverted) {
            if (typeof window.gml_Script_s_update_ball_offset === 'function') {
              window.gml_Script_s_update_ball_offset(inst, other);
            }
            return; // hold — skip the native release path this frame
          }
        }
        if (st === 1 && runAim && !tapReverted) {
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
          if (Number(inst.gmlstate) === 3) {
            try {
              if (spd > 0.3) {
                const err = Math.min(10, 2 + spd * 1.6) * (Math.random() * 2 - 1);
                inst.gmldirec = (Number(inst.gmldirec) || 0) + err;
              }
            } catch (_) {}
            runAim = false;
          }
          return r;
        }
      } catch (e) { console.warn('[scramblefix]', e); }
      return nativeBall.apply(this, arguments);
    };

    // ---- destination AI: touch steering while scrambling ---------------
    const nativeDest = window.gml_Script_s_get_destination;
    const wrappedDest = typeof nativeDest === 'function' ? function (inst, other) {
      try {
        if (!h2hBusy() && inst && inst.gmloffense) {
          const b = ballInst();
          const H = b && holders(b)[0];
          const scrambleLive = b && Number(b.gmlstate) === 5 && H &&
            Number(H.gmlposition) === 2 && H.gmlqb_rushing;
          if (scrambleLive) {
            if (H === inst || (inst && H.id === inst.id)) {
              // the scrambling QB: touch steering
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
        }
      } catch (e) { console.warn('[scramblefix] steer', e); }
      return nativeDest.apply(this, arguments);
    } : null;

    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) {
      scripts.forEach((f, i) => {
        if (f === nativeBall) scripts[i] = wrappedBall;
        if (wrappedDest && f === nativeDest) scripts[i] = wrappedDest;
      });
    }
    window.gml_Script_s_update_ball = wrappedBall;
    if (wrappedDest) window.gml_Script_s_get_destination = wrappedDest;
    window.ScrambleFix = 'v12';
  }, 500);
})();
