/* ============================================================================
 * joystick.js — on-screen virtual joystick for TFM's Retro Bowl Ultimate
 * ---------------------------------------------------------------------------
 * A DOM overlay stick (bottom-left). While held, scramblefix's steering
 * wrapper reads window.RBJoystick.{active, angle, force} and drives the ball
 * carrier exactly like a touch-drag would — same gmljdir/gmljforce path,
 * zero instances, zero engine surgery.
 *
 * Stamp: window.RBJoystick.version = 'v3'
 * Toggle: press **J**, the IN-GAME OPTIONS button (below FIGHT SONGS), or
 * window.RBJoystick.toggle(). The choice persists in localStorage.
 * ============================================================================
 */
(() => {
  'use strict';
  if (window.RBJoystick) return;

  const BASE = 120, KNOB = 48, DEAD = 6;
  const KEY = 'rbJoystickEnabled';
  let stick = null, knob = null, pid = null, cx = 0, cy = 0;
  let enabled = true;
  try { enabled = localStorage.getItem(KEY) !== '0'; } catch (_) {}

  const api = { version: 'v3', active: false, angle: 0, force: 1, toggle };
  window.RBJoystick = api;

  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem(KEY, enabled ? '1' : '0'); } catch (_) {}
    if (stick) stick.style.display = enabled ? 'block' : 'none';
    if (!enabled) { pid = null; api.active = false; }
    console.log('[joystick] ' + (enabled ? 'ON — press J to hide' : 'OFF — press J to show'));
    return enabled;
  }

  window.addEventListener('keydown', e => {
    try {
      if ((e.key === 'j' || e.key === 'J') &&
          !e.ctrlKey && !e.altKey && !e.metaKey &&
          !(e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || ''))) {
        toggle();
      }
    } catch (_) {}
  });

  const make = () => {
    try {
      stick = document.createElement('div');
      stick.id = 'rb-joystick';
      Object.assign(stick.style, {
        position: 'fixed', left: '26px', bottom: '26px', zIndex: 9999,
        width: BASE + 'px', height: BASE + 'px', borderRadius: '50%',
        background: 'rgba(255,255,255,0.10)', border: '2px solid rgba(255,255,255,0.25)',
        touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none',
        cursor: 'grab', opacity: '0.55', transition: 'opacity 0.2s'
      });
      knob = document.createElement('div');
      Object.assign(knob.style, {
        position: 'absolute', left: '50%', top: '50%',
        width: KNOB + 'px', height: KNOB + 'px', borderRadius: '50%',
        background: 'rgba(255,255,255,0.45)', border: '2px solid rgba(255,255,255,0.6)',
        transform: 'translate(-50%,-50%)', pointerEvents: 'none'
      });
      stick.appendChild(knob);
      if (!enabled) stick.style.display = 'none';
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
      const max = BASE / 2 - KNOB / 4;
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
      if (window.g_pBuiltIn.get_current_room() !== OPTIONS_ROOM) { made = null; return; }
      const title = inst(TITLE_ID);
      if (!title) return;
      if (!made || made.title !== title) {
        made = { title, button: makeBtn(BUTTON_OBJ), label: makeBtn(LABEL_OBJ) };
        // Under the FIGHT SONGS slot (right column, next row down).
        Object.assign(made.button, { x: 392, y: 160, gmltext: enabled ? 'ON' : 'OFF', gmlonClickAction: () => toggle() });
        Object.assign(made.label, { x: 390, y: 176, gmltext: 'JOYSTICK', gmldraw_box: false, gmlhalign: 2 });
      }
      const show = !window.rb_options_page;
      made.button.visible = made.label.visible = show;
      made.button.gmlactive = show;
    } catch (_) {}
  }, 100);
})();
