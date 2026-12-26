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
    window.CareerFix = 'v3';
    clearInterval(wait);
  }, 500);
})();
