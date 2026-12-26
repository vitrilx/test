// Early-tap guard for field goals and extra points: taps left over from skipping
// ahead are ignored until the finger/mouse is lifted and a short pause passes.
(() => {
  const WAIT_MS = 350;
  let ball = null, state = -1, since = 0, released = false;
  const wait = setInterval(() => {
    const update = window.gml_Script_s_update_ball_fieldgoal, down = window.mouse_check_button;
    if (typeof update !== 'function' || typeof down !== 'function') return;
    clearInterval(wait);
    const wrapped = function (inst) {
      if (inst !== ball || inst.gmlstate !== state) {
        ball = inst; state = inst.gmlstate; since = Date.now(); released = false;
      }
      if (!down(1)) released = true;
      // State 0 is the power tap, state 2 the aim tap. State 1 waits for release, so leave it alone.
      const block = (state === 0 || state === 2) && (!released || Date.now() - since < WAIT_MS);
      if (!block) return update.apply(this, arguments);
      window.mouse_check_button = () => false;
      try { return update.apply(this, arguments); } finally { window.mouse_check_button = down; }
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === update) scripts[i] = wrapped; });
    window.gml_Script_s_update_ball_fieldgoal = wrapped;
    window.KickFix = 'on';
  }, 500);
})();

// Every career level (high school, college and the pros) runs the match in
// the game's QB mode. Native setup then hands each field goal and extra point
// to the computer, the career module's own kick setup never sticks and the
// career kicker ends up taking a normal snap and throwing instead of kicking.
// Turn QB mode off only while the kicker's own kick is being set up.
(() => {
  const wait = setInterval(() => {
    const native = window.gml_Script_s_set_up_fieldgoal;
    if (!window.RBC27CareerOffers || typeof native !== 'function') return;
    clearInterval(wait);
    const kickerKick = () => {
      const h = window.global?.rbCareerHS;
      if (h && h.stage === 'game') return h.position === 'K';
      const C = window.RBC27Career;
      // A real player offer is open: the game handles that off the field.
      if (!C || window.RBC27CareerOffers?.current()) return false;
      try {
        const session = window.RBC27CareerStart?.practice?.();
        const pos = session ? session.position :
          (C.coachPosition?.() || C.state?.()?.position);
        if (pos !== 'K') return false;
        const c = window.RBC27?.controller?.();
        // Never touch the opponent's kick.
        return !c || Number(c.gmlpossession) === Number(c.gmlhuman_team);
      } catch (e) { console.warn('[kickfix]', e); return false; }
    };
    const wrapped = function () {
      const m = kickerKick() ? window.RBC27Career?.master?.() : null;
      if (!m || !m.gmlqb_mode) return native.apply(this, arguments);
      const before = m.gmlqb_mode;
      m.gmlqb_mode = 0;
      try { return native.apply(this, arguments); } finally { m.gmlqb_mode = before; }
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
    window.gml_Script_s_set_up_fieldgoal = wrapped;
    window.HSKickFix = 'on';
  }, 500);
})();

// Kicker careers: your team's offensive drives are always played by the
// computer. High school needed its own guard; college and the pros set up
// the same native live snap, so skip the drive the same way at every level.
(() => {
  const wait = setInterval(() => {
    const native = window.gml_Script_s_set_up_play;
    if (!window.RBC27CareerOffers || typeof native !== 'function') return;
    clearInterval(wait);
    const kickerDrive = (c) => {
      const down = Number(c?.gmldown);
      // No gmlkicking check: s_set_up_play is never a kick formation (the
      // native script clears the flag itself), but a kick or punt just before
      // this drive can leave the flag stale on the drive's FIRST snap, and
      // bailing there is exactly what let the kicker throw that first play.
      if (down < 1 || down > 4 ||
          Number(c.gmlpossession) !== Number(c.gmlhuman_team)) return false;
      const h = window.global?.rbCareerHS;
      if (h && h.stage === 'game') return h.position === 'K';
      const C = window.RBC27Career;
      // A real player offer is open: the game handles that off the field.
      if (!C || window.RBC27CareerOffers?.current()) return false;
      try {
        // Practice reps run their own kick-drill flow (KickFix above).
        if (window.RBC27CareerStart?.practice?.()) return false;
        const pos = C.coachPosition?.() || C.state?.()?.position;
        return pos === 'K';
      } catch (e) { console.warn('[kickfix]', e); return false; }
    };
    const wrapped = function (c) {
      if (kickerDrive(c)) {
        // The game only skips a drive from these values.
        c.gmlkicking = 0;
        c.gmlstate = 1;
      }
      return native.apply(this, arguments);
    };
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
    window.gml_Script_s_set_up_play = wrapped;
    window.HSOffenseFix = 'on';
  }, 600);
})();
