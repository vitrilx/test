/* ============================================================================
 * joystick.js — on-screen virtual joystick for TFM's Retro Bowl Ultimate
 * ---------------------------------------------------------------------------
 * A DOM overlay stick (bottom-left). While held, scramblefix's steering
 * wrapper reads window.RBJoystick.{active, angle, force} and drives the ball
 * carrier exactly like a touch-drag would — same gmljdir/gmljforce path,
 * zero instances, zero engine surgery.
 *
 * Size cycles SMALL -> MEDIUM -> LARGE -> OFF. Toggle via:
 *   - the JOYSTICK button on the in-game OPTIONS screen (below FIGHT SONGS)
 *   - the J key
 *   - window.RBJoystick.cycle()
 * The choice persists in localStorage.
 *
 * Stamp: window.RBJoystick.version = 'v8'
 * ============================================================================
 */
(() => {
  'use strict';
  if (window.RBJoystick) return;

  const MODES = ['s', 'm', 'l', 'off'];            // small, medium, large, off
  const SIZES = { s: [90, 36], m: [120, 48], l: [160, 64] };
  const KEY = 'rbJoystickSize';
  let mode = 'm';
  try { const s = localStorage.getItem(KEY); if (MODES.includes(s)) mode = s; } catch (_) {}

  let stick = null, knob = null, pid = null, cx = 0, cy = 0;
  const BASE = () => SIZES[mode] ? SIZES[mode][0] : 120;
  const KNOB = () => SIZES[mode] ? SIZES[mode][1] : 48;
  const DEAD = 6;

  const api = { version: 'v8', active: false, angle: 0, force: 1, cycle: cycleMode };
  window.RBJoystick = api;

  function label() {
    return mode === 's' ? 'SMALL' : mode === 'm' ? 'MEDIUM' : mode === 'l' ? 'LARGE' : 'OFF';
  }

  function cycleMode() {
    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
    try { localStorage.setItem(KEY, mode); } catch (_) {}
    if (stick) {
      stick.style.display = mode === 'off' ? 'none' : 'block';
      stick.style.width = BASE() + 'px';
      stick.style.height = BASE() + 'px';
      if (knob) {
        knob.style.width = KNOB() + 'px';
        knob.style.height = KNOB() + 'px';
        knob.style.transform = 'translate(-50%,-50%)';
      }
    }
    if (mode === 'off') { pid = null; api.active = false; }
    if (made) made.button.gmltext = label();
    console.log('[joystick] ' + label() + ' — J or the OPTIONS button cycles it');
    return mode;
  }

  window.addEventListener('keydown', e => {
    try {
      if ((e.key === 'j' || e.key === 'J') &&
          !e.ctrlKey && !e.altKey && !e.metaKey &&
          !(e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || ''))) {
        cycleMode();
      }
    } catch (_) {}
  });

  const make = () => {
    try {
      stick = document.createElement('div');
      stick.id = 'rb-joystick';
      Object.assign(stick.style, {
        position: 'fixed', left: '26px', bottom: '26px', zIndex: 9999,
        width: BASE() + 'px', height: BASE() + 'px', borderRadius: '50%',
        background: 'rgba(255,255,255,0.10)', border: '2px solid rgba(255,255,255,0.25)',
        touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none',
        cursor: 'grab', opacity: '0.55', transition: 'opacity 0.2s'
      });
      knob = document.createElement('div');
      Object.assign(knob.style, {
        position: 'absolute', left: '50%', top: '50%',
        width: KNOB() + 'px', height: KNOB() + 'px', borderRadius: '50%',
        background: 'rgba(255,255,255,0.45)', border: '2px solid rgba(255,255,255,0.6)',
        transform: 'translate(-50%,-50%)', pointerEvents: 'none'
      });
      stick.appendChild(knob);
      if (mode === 'off') stick.style.display = 'none';
      document.body.appendChild(stick);

      stick.addEventListener('pointerdown', e => {
        try {
          e.preventDefault(); e.stopPropagation();
          if (pid !== null) return;
          pid = e.pointerId;
          try { stick.setPointerCapture(pid); } catch (_) {}
          const r = stick.getBoundingClientRect();
          cx = r.left + r.width / 2; cy = r.top + r.height / 2;
          api.active = true;
          stick.style.opacity = '0.9'; stick.style.cursor = 'grabbing';
          move(e);
        } catch (_) {}
      });
      const up = e => {
        try {
          if (pid !== null && e.pointerId !== pid) return;
          pid = null; api.active = false;
          knob.style.transform = 'translate(-50%,-50%)';
          stick.style.opacity = '0.55'; stick.style.cursor = 'grab';
        } catch (_) {}
      };
      stick.addEventListener('pointermove', move);
      stick.addEventListener('pointerup', up);
      stick.addEventListener('pointercancel', up);
      window.addEventListener('pointerup', up);
    } catch (e) { console.warn('[joystick] init failed', e); }
  };

  const move = e => {
    try {
      if (pid === null || e.pointerId !== pid) return;
      e.preventDefault(); e.stopPropagation();
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < DEAD) { api.active = false; return; } // inside deadzone: no steer
      api.active = true;
      const max = BASE() / 2 - KNOB() / 4;
      const cl = Math.min(dist, max);
      const kx = (dx / dist) * cl, ky = (dy / dist) * cl;
      knob.style.transform = 'translate(-50%,-50%) translate(' + kx + 'px,' + ky + 'px)';
      api.angle = Math.atan2(dy, dx) * 180 / Math.PI;
      api.force = Math.min(1, Math.max(0.4, cl / max));
    } catch (_) {}
  };

  if (document.body) make();
  else document.addEventListener('DOMContentLoaded', make);

  // ---- IN-GAME OPTIONS BUTTON — same pattern as the fight-songs button ----
  const OPTIONS_ROOM = 18, BUTTON_OBJ = 40, LABEL_OBJ = 73, TITLE_ID = 100290;
  let made = null;
  const inst = id => { try { return window.yyInst(null, null, id) || null; } catch (_) { return null; } };
  const makeBtn = obj => window.yyInst({}, null, window.instance_create_layer(0, 0, 'Instances', window.YYASSET_REF(obj)));
  setInterval(() => {
    try {
      if (typeof window.g_pBuiltIn?.get_current_room !== 'function') return;
      // The RBC27 credits are an HTML overlay on top of this room — hide the
      // button whenever they're open (title/instances all stay live).
      if (window.RBC27Credits && window.RBC27Credits.visible) {
        if (made) {
          made.button.visible = made.label.visible = false;
          made.button.gmlactive = false;
          made = null;
          console.log('[joystick] credits overlay open — OPTIONS button hidden');
        }
        return;
      }
      const title = inst(TITLE_ID);
      // A credits-room variant without the options title — hide there too.
      if (window.g_pBuiltIn.get_current_room() !== OPTIONS_ROOM || !title) {
        if (made) {
          made.button.visible = made.label.visible = false;
          made.button.gmlactive = false;
          made = null;
        }
        return;
      }
      if (!made || made.title !== title) {
        made = { title, button: makeBtn(BUTTON_OBJ), label: makeBtn(LABEL_OBJ) };
        // Two rows below the FIGHT SONGS slot (clear of its button box).
        Object.assign(made.button, { x: 392, y: 196, gmltext: label(), gmlonClickAction: () => cycleMode() });
        Object.assign(made.label, { x: 390, y: 212, gmltext: 'JOYSTICK', gmldraw_box: false, gmlhalign: 2 });
      }
      const show = !window.rb_options_page;
      made.button.visible = made.label.visible = show;
      made.button.gmlactive = show;
    } catch (_) {}
  }, 100);
})();
