// Throw after scrambling: once the QB tucks and runs (s_qb_run, ball state 5),
// the native ball update ignores every throwing input, so a scrambled QB can
// never pass. The engine's own s_qb_revert_throw exists but is never called —
// and it returns to ball state 0, which pins the ball to the line of scrimmage.
// This patch watches for a fresh aim gesture while the QB runs (touch down or
// gamepad stick/handoff button) and re-enters ball state 1 (AIMING) with the
// drag origin seeded at the gesture. From there the native aiming flow runs
// unchanged: drag far and release to throw, release with a tiny drag to tuck
// and run again.
(() => {
  const wait = setInterval(() => {
    const native = window.gml_Script_s_update_ball;
    if (typeof native !== 'function' || typeof window.gml_Script_s_qb_run !== 'function') return;
    if (window.RBC27H2HGameplay) return; // live H2H owns its own match loop
    clearInterval(wait);
    let armWasDown = false;

    const holders = inst => {
      if (!inst || !inst.gmlholder || inst.gmlholder === -4) return [];
      return Array.isArray(inst.gmlholder) ? inst.gmlholder : [inst.gmlholder];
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

    const wrapped = function (inst, other) {
      try {
        if (inst && Number(inst.gmlstate) === 5 && scramblingQB(inst)) {
          const down = (typeof window.mouse_check_button === 'function' && window.mouse_check_button(1)) ||
            (() => {
              const p = pad();
              try {
                if (p && Number(p.gmlaxisl_force || 0) > 0.2) return true;
                if (p && typeof window.gamepad_button_check_released === 'function' &&
                    window.global?.gmlgp_handoff != null) {
                  return !!window.gamepad_button_check_released(p.gmlslot, window.global.gmlgp_handoff);
                }
              } catch (_) {}
              return false;
            })();
          if (down && !armWasDown &&
              typeof window.gml_Script_s_can_throw === 'function' &&
              window.gml_Script_s_can_throw(inst, other) &&
              typeof window.gml_Script_s_is_touch_allowed === 'function' &&
              window.gml_Script_s_is_touch_allowed(inst, other)) {
            holders(inst).forEach(h => {
              if (Number(h?.gmlposition) !== 2) return;
              h.gmlqb_rushing = false;
              h.gmlposition = 1;
              h.hspeed = 0; h.vspeed = 0;
              if (typeof window.gml_Script_s_set_anim === 'function') {
                window.gml_Script_s_set_anim(h, inst, 0);
              }
            });
            inst.gmllast_touched_by = inst.gmlholder;
            if (typeof window.device_mouse_x_to_gui === 'function' &&
                typeof window.device_mouse_y_to_gui === 'function') {
              inst.gmlxtouch = window.device_mouse_x_to_gui(0);
              inst.gmlytouch = window.device_mouse_y_to_gui(0);
            }
            inst.gmldragdist = 0;
            inst.gmlstate = 1; // BALL_AIM_DEADZONE — the native aiming flow takes over
          }
          armWasDown = down;
          return native.apply(this, arguments);
        }
        armWasDown = false;
      } catch (e) { console.warn('[scramblefix]', e); }
      return native.apply(this, arguments);
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
    window.gml_Script_s_update_ball = wrapped;
    window.ScrambleFix = 'on';
  }, 500);
})();
