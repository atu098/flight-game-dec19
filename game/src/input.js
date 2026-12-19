// Skylark Courier — keyboard and mouse controls.
//
// Keys: arrows or WASD pitch and roll, Shift/Ctrl (or R/F) throttle,
// B brake, P pause, H help, M mute, Enter start, Esc back.
// Mouse: move to steer (offset from centre is the stick), wheel is
// the throttle, click presses the on-screen buttons. Whichever device
// moved last owns the stick, so they never fight.
'use strict';

var SKY = window.SKY;

SKY.Input = (function () {
  var keys = {};
  var mouse = { x: 0.5, y: 0.5, active: false, down: false, clicked: false };
  var wheelDelta = 0;
  var pressedQueue = [];
  var lastDevice = 'keys';

  function attach(canvas) {
    window.addEventListener('keydown', function (e) {
      var code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']
          .indexOf(code) >= 0) e.preventDefault();
      if (!keys[code]) pressedQueue.push(code);
      keys[code] = true;
      lastDevice = 'keys';
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
    window.addEventListener('blur', function () { keys = {}; });

    canvas.addEventListener('mousemove', function (e) {
      var r = canvas.getBoundingClientRect();
      mouse.x = (e.clientX - r.left) / r.width;
      mouse.y = (e.clientY - r.top) / r.height;
      mouse.active = true;
      lastDevice = 'mouse';
    });
    canvas.addEventListener('mousedown', function () {
      mouse.down = true;
      mouse.clicked = true;
    });
    window.addEventListener('mouseup', function () { mouse.down = false; });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      wheelDelta += e.deltaY < 0 ? 0.09 : -0.09;
    }, { passive: false });
    canvas.addEventListener('touchstart', function (e) {
      var t = e.touches[0];
      var r = canvas.getBoundingClientRect();
      mouse.x = (t.clientX - r.left) / r.width;
      mouse.y = (t.clientY - r.top) / r.height;
      mouse.active = true; mouse.clicked = true; lastDevice = 'mouse';
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      var r = canvas.getBoundingClientRect();
      mouse.x = (t.clientX - r.left) / r.width;
      mouse.y = (t.clientY - r.top) / r.height;
      lastDevice = 'mouse';
      e.preventDefault();
    }, { passive: false });
  }

  function down() {
    for (var i = 0; i < arguments.length; i++) {
      if (keys[arguments[i]]) return true;
    }
    return false;
  }

  // One-shot key presses since the last call (for menus and toggles).
  function takePressed() {
    var out = pressedQueue;
    pressedQueue = [];
    return out;
  }

  function takeClick() {
    var c = mouse.clicked;
    mouse.clicked = false;
    return c ? { x: mouse.x, y: mouse.y } : null;
  }

  // Current stick + throttle intent, merged from both devices.
  function controls(dt) {
    var pitch = 0, roll = 0;
    if (down('ArrowUp', 'KeyW')) pitch += 1;      // pull up
    if (down('ArrowDown', 'KeyS')) pitch -= 1;    // push down
    if (down('ArrowLeft', 'KeyA')) roll -= 1;
    if (down('ArrowRight', 'KeyD')) roll += 1;

    if (lastDevice === 'mouse' && mouse.active && pitch === 0 && roll === 0) {
      // Dead zone in the middle, full deflection at the edges.
      var mx = (mouse.x - 0.5) * 2;
      var my = (0.52 - mouse.y) * 2;
      roll = Math.abs(mx) < 0.09 ? 0 : SKY.clamp(mx * 1.25, -1, 1);
      pitch = Math.abs(my) < 0.09 ? 0 : SKY.clamp(my * 1.15, -1, 1);
    }

    var throttleDelta = 0;
    if (down('ShiftLeft', 'ShiftRight', 'KeyR', 'Equal')) throttleDelta += 0.62;
    if (down('ControlLeft', 'ControlRight', 'KeyF', 'Minus')) throttleDelta -= 0.62;
    if (wheelDelta !== 0) {
      throttleDelta += wheelDelta / Math.max(dt, 0.001);
      wheelDelta = 0;
    }

    return {
      pitch: pitch,
      roll: roll,
      throttleDelta: throttleDelta,
      brake: down('KeyB', 'Space')
    };
  }

  return {
    attach: attach,
    controls: controls,
    takePressed: takePressed,
    takeClick: takeClick,
    mouse: mouse,
    isDown: down
  };
})();
