// Extra quarter lengths. The mod's settings pack cycles [-1,0,1,3] → 1/2/3/5
// minute quarters; the game clock is literally (2 + op_matchlength) minutes,
// so longer values work mechanically — only the cycle and labels know about
// them. Extends the cycle to 1/2/3/5/10/12/15 and re-points the native
// options-screen button and its minute label.
(() => {
  const wait = setInterval(() => {
    const S = window.RBC27Settings;
    if (!S || typeof S.nextMatchLength !== 'function') return;
    clearInterval(wait);
    const LONG = Object.freeze([-1, 0, 1, 3, 8, 10, 13]); // minutes = 2 + value
    try {
      S.matchLengths = LONG;
      S.nextMatchLength = value => {
        const i = LONG.indexOf(Number(value));
        return LONG[(i + 1) % LONG.length];
      };
    } catch (e) { console.warn('[settingsplus]', e); }

    const label = minutes => minutes === 1 ? '1 MIN' : minutes + ' MINS';
    const patchButton = () => {
      const native = window.gml_Script_btn_click_OptionsMatchLength;
      if (typeof native !== 'function' || native.__longQuarters) return;
      const wrapped = function (button) {
        try {
          const m = window.RBC27?.master?.();
          if (m && !window.RBC27?.online?.()) {
            m.gmlop_matchlength = S.nextMatchLength(m.gmlop_matchlength);
            if (typeof window.gml_Script_s_update_options === 'function') {
              const out = window.gml_Script_s_update_options(m, button);
              try { // the native label only knows -1/0/1 — rewrite it for long values
                const l = window.yyInst?.(null, null, 100301);
                if (l) l.gmltext = label(2 + Number(m.gmlop_matchlength));
              } catch (_) {}
              return out;
            }
          }
        } catch (e) { console.warn('[settingsplus]', e); }
        return native.apply(this, arguments);
      };
      wrapped.__longQuarters = true;
      const scripts = window.JSON_game?.Scripts;
      if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
      window.gml_Script_btn_click_OptionsMatchLength = wrapped;
    };
    patchButton();
    patchExhButton();
    patchUpdateOptions();
    window.SettingsPlus = 'on';
    console.log('[settingsplus] quarter lengths: 1 / 2 / 3 / 5 / 10 / 12 / 15 minutes');
  }, 500);
})();

/* Exhibition options screen: the settings pack cycles THAT button from its
 * own closed-over 4-length list and only relabels 5 Mins. Wrap the native
 * handler and drive it from the extended cycle instead. */
function patchExhButton() {
  const native = window.gml_Script_btn_click_OptionsMatchLength_Exh;
  if (typeof native !== 'function' || native.__longQuarters) return;
  const wrapped = function (button) {
    try {
      const m = window.RBC27?.master?.();
      const map = m && m.gmlmap_options;
      if (m && map != null && map !== -1 && !window.RBC27?.online?.()) {
        const current = window.ds_map_find_value(map, 'exh_op_matchlength');
        window.ds_map_set(map, 'exh_op_matchlength', window.RBC27Settings.nextMatchLength(current));
        const out = window.gml_Script_s_update_options_exh?.(m, button);
        try { // the native label stops at 5 Mins — rewrite for the long values
          const v = Number(window.ds_map_find_value(map, 'exh_op_matchlength'));
          const l = window.yyInst?.(null, null, 100809);
          if (l && v > 3) l.gmltext = (2 + v) + ' Mins';
        } catch (_) {}
        return out;
      }
    } catch (e) { console.warn('[settingsplus]', e); }
    return native.apply(this, arguments);
  };
  wrapped.__longQuarters = true;
  const scripts = window.JSON_game?.Scripts;
  if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
  window.gml_Script_btn_click_OptionsMatchLength_Exh = wrapped;
}

// Every caller of s_update_options (opening the screen, closing dialogs, the
// length button) runs the NATIVE length label switch, which only maps -1/0/1
// — anything longer left the quarters label blank. Re-point the label after
// every native pass so 5/10/12/15 Mins survive any refresh.
function patchUpdateOptions() {
  ['gml_Script_s_update_options', 'gml_Script_s_update_options_if_present'].forEach(name => {
    const native = window[name];
    if (typeof native !== 'function' || native.__longQuarters) return;
    const wrapped = function () {
      const out = native.apply(this, arguments);
      try {
        const m = window.RBC27?.master?.();
        if (m && !window.RBC27?.online?.()) {
          const v = Number(m.gmlop_matchlength);
          if (v > 1) {
            const l = window.yyInst?.(null, null, 100301);
            if (l) l.gmltext = (2 + v) + ' Mins';
          }
        }
      } catch (_) {}
      return out;
    };
    wrapped.__longQuarters = true;
    const scripts = window.JSON_game?.Scripts;
    if (Array.isArray(scripts)) scripts.forEach((f, i) => { if (f === native) scripts[i] = wrapped; });
    window[name] = wrapped;
  });
}

// Bigger dating pool. The events pack rolled a date's name from a 12-name
// list; every consumer reads RBC27CareerEvents.GF_NAMES live, so swapping
// the array is enough. 27 names, men and women.
(() => {
  const wait = setInterval(() => {
    const E = window.RBC27CareerEvents;
    if (!E || !Array.isArray(E.GF_NAMES)) return;
    clearInterval(wait);
    const LONG = ['Taylor', 'Jordan', 'Alexis', 'Morgan', 'Riley', 'Sam', 'Casey', 'Avery',
      'Maya', 'Sofia', 'Kayla', 'Brooke',
      'Marcus', 'Diego', 'Tyler', 'Andre', 'Noah', 'Elijah', 'Caleb', 'Jax',
      'Zoe', 'Naomi', 'Priya', 'Leah', 'Camila', 'Nia', 'Harper'];
    try {
      E.GF_NAMES = Object.freeze(LONG.slice());
      window.SettingsPlus = 'on';
      console.log('[settingsplus] dating pool: ' + LONG.length + ' names');
    } catch (e) { console.warn('[settingsplus]', e); }
  }, 500);
})();
