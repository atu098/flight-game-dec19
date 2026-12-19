// Skylark Courier — game flow, scoring and screens.
//
// You are the mail pilot for Gullwater Bay: take off from the south
// strip, thread ten glowing gates around the island before the clock
// and the fuel run out, then put the aeroplane back on the runway.
// This file owns the state machine (title / flying / paused / help /
// ended), gate detection, the clock, and every menu screen.
'use strict';

(function () {
  var canvas = document.getElementById('game');
  var ctx = SKY.Render.resize(canvas);
  SKY.Input.attach(canvas);
  window.addEventListener('resize', function () {
    ctx = SKY.Render.resize(canvas);
  });

  var params = new URLSearchParams(window.location.search);
  var seed = parseInt(params.get('seed') || '20261219', 10);
  SKY.World.reset(seed);
  var shot = params.get('shot');

  var START_TIME = 240;          // seconds on the clock at takeoff
  var GATE_TIME_BONUS = 12;      // seconds added per gate
  var TOTAL_GATES = SKY.World.ringCourse.length;

  var game = {
    mode: 'title',               // title | flying | paused | help | ended
    helpReturn: 'title',
    plane: SKY.Aircraft.create(),
    controls: { pitch: 0, roll: 0, throttleDelta: 0, brake: false },
    ringStates: [],
    nextRing: 0,
    ringsDone: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    timeLeft: START_TIME,
    fuel: 100,
    message: '',
    subMessage: '',
    messageAge: 99,
    warning: '',
    outcome: '',                 // victory | landed | crashed | ditched | time
    endTimer: 0,
    flightTime: 0,
    topSpeed: 0,
    tookOff: false,
    prevRingDist: null,
    warnCooldown: 0,
    best: loadBest()
  };

  function loadBest() {
    try { return parseInt(window.localStorage.getItem('skylark-best') || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function saveBest(v) {
    try { window.localStorage.setItem('skylark-best', String(v)); } catch (e) { /* private mode */ }
  }

  function resetRun() {
    SKY.Aircraft.placeOnRunway(game.plane);
    game.ringStates = SKY.World.ringCourse.map(function (_, i) {
      return i === 0 ? 'next' : 'future';
    });
    game.nextRing = 0;
    game.ringsDone = 0;
    game.score = 0;
    game.combo = 0;
    game.bestCombo = 0;
    game.timeLeft = START_TIME;
    game.fuel = 100;
    game.message = '';
    game.subMessage = '';
    game.messageAge = 99;
    game.warning = '';
    game.outcome = '';
    game.endTimer = 0;
    game.flightTime = 0;
    game.topSpeed = 0;
    game.tookOff = false;
    game.prevRingDist = null;
    SKY.Render.clearParticles();
  }

  function say(message, sub) {
    game.message = message;
    game.subMessage = sub || '';
    game.messageAge = 0;
  }

  function startFlight() {
    resetRun();
    game.mode = 'flying';
    SKY.Audio.unlock();
    SKY.Audio.startEngine();
    say('CLEARED FOR TAKEOFF', 'Shift for throttle — pull up at 120 km/h');
  }

  function endRun(outcome) {
    game.outcome = outcome;
    game.mode = 'ended';
    game.endTimer = 0;
    if (outcome === 'victory') {
      var timeBonus = Math.round(game.timeLeft) * 15;
      var fuelBonus = Math.round(game.fuel) * 10;
      game.score += 2500 + timeBonus + fuelBonus;
      game.bonusText = 'Landing 2,500 · Time ' + timeBonus.toLocaleString() +
        ' · Fuel ' + fuelBonus.toLocaleString();
      SKY.Audio.fanfare();
    } else if (outcome === 'landed') {
      game.score += 800;
      game.bonusText = 'Safe landing 800';
    } else {
      game.bonusText = '';
    }
    if (game.score > game.best) {
      game.best = game.score;
      saveBest(game.best);
      game.newBest = true;
    } else {
      game.newBest = false;
    }
  }

  // ---- gates ------------------------------------------------------------

  function ringSignedDistance(ring, plane) {
    var heading = SKY.rad(ring.heading);
    var nx = Math.sin(heading), nz = -Math.cos(heading);
    return (plane.x - ring.x) * nx + (plane.z - ring.z) * nz;
  }

  function checkGate(prevPos) {
    var ring = SKY.World.ringCourse[game.nextRing];
    if (!ring) return;
    var plane = game.plane;
    var dPrev = ringSignedDistance(ring, prevPos);
    var dNow = ringSignedDistance(ring, plane);
    if (dPrev === 0 || (dPrev < 0) === (dNow < 0)) return;
    // The flight path crossed the gate plane this step; find where.
    var t = dPrev / (dPrev - dNow);
    var cx = prevPos.x + (plane.x - prevPos.x) * t;
    var cy = prevPos.y + (plane.y - prevPos.y) * t;
    var cz = prevPos.z + (plane.z - prevPos.z) * t;
    var radial = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
    var forward = dNow > dPrev;
    if (forward && radial <= ring.radius) {
      game.combo += 1;
      game.bestCombo = Math.max(game.bestCombo, game.combo);
      var accuracy = 1 - radial / ring.radius;
      var points = Math.round((1000 + accuracy * 600) *
        (1 + Math.min(game.combo - 1, 9) * 0.08));
      game.score += points;
      game.ringsDone += 1;
      game.timeLeft += GATE_TIME_BONUS;
      game.ringStates[game.nextRing] = 'passed';
      game.nextRing += 1;
      if (game.nextRing < TOTAL_GATES) game.ringStates[game.nextRing] = 'next';
      burst(ring.x, ring.y, ring.z, '#ffd23e', 46, 17);
      SKY.Audio.ringChime(game.combo);
      if (game.nextRing >= TOTAL_GATES) {
        say('ALL GATES CLEAR!', 'Bring her home — land on the strip');
      } else {
        say('GATE ' + game.ringsDone + ' CLEAR  +' + points.toLocaleString(),
          accuracy > 0.82 ? 'Dead centre! +' + GATE_TIME_BONUS + 's' :
            '+' + GATE_TIME_BONUS + ' seconds');
      }
    } else if (forward && radial <= ring.radius * 2.1) {
      game.combo = 0;
      SKY.Audio.missBuzz();
      say('MISSED THE GATE', 'Circle back and thread it cleanly');
    }
  }

  function burst(x, y, z, color, count, speed) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = speed * (0.35 + Math.random() * 0.85);
      SKY.Render.spawnParticle({
        x: x, y: y, z: z,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8, vz: (Math.random() - 0.5) * v,
        life: 0.7 + Math.random() * 0.7, maxLife: 1.4,
        size: 0.55, color: color, alpha: 0.95, drag: 1.4, gravity: -3
      });
    }
  }

  // ---- per-frame simulation ------------------------------------------------

  function simulate(dt) {
    var plane = game.plane;
    var prevPos = { x: plane.x, y: plane.y, z: plane.z };
    var controls = SKY.Input.controls(dt);
    if (game.fuel <= 0) controls.throttleDelta = -2;   // engine starved
    game.controls = controls;

    var wasOnGround = plane.onGround;
    SKY.Aircraft.step(plane, controls, dt);
    game.flightTime += dt;
    game.topSpeed = Math.max(game.topSpeed, plane.speed * 3.6);
    game.messageAge += dt;

    if (wasOnGround && !plane.onGround && !game.tookOff) {
      game.tookOff = true;
      say('AIRBORNE', 'Gate 1 is straight ahead over the bay');
    }

    if (game.tookOff) {
      game.timeLeft -= dt;
      if (game.timeLeft <= 0) {
        game.timeLeft = 0;
        endRun('time');
        return;
      }
    }
    if (plane.throttle > 0.02 && game.fuel > 0) {
      game.fuel = Math.max(0, game.fuel - dt * (0.13 + plane.throttle * 0.33));
      if (game.fuel === 0) say('FUEL EXHAUSTED', 'Glide her in — the strip is your friend');
    }

    checkGate(prevPos);
    emitParticles(dt);
    updateWarning(dt);

    // Ground contact once airborne decides the ending.
    if (!plane.onGround && game.tookOff) {
      var verdict = SKY.Aircraft.touchdownVerdict(plane);
      if (verdict === 'landed') {
        plane.onGround = true;
        plane.y = SKY.World.runway.elevation + 1.6;
        plane.roll = 0;
        plane.pitch = SKY.rad(1.5);
        SKY.Audio.touchdown();
        dust(plane.x, plane.y, plane.z, 26);
        game.mode = 'rollout';
        say('TOUCHDOWN', 'Brake with B and roll to a stop');
      } else if (verdict === 'crashed' || verdict === 'ditched') {
        plane.onGround = true;
        plane.speed = 0;
        SKY.Audio.crash();
        if (verdict === 'crashed') {
          burst(plane.x, plane.y + 2, plane.z, '#ff8a3c', 60, 15);
          burst(plane.x, plane.y + 3, plane.z, '#4a4a4a', 40, 7);
        } else {
          burst(plane.x, plane.y + 1, plane.z, '#cfeaf5', 55, 12);
        }
        game.mode = 'wrecked';
        game.outcome = verdict;
        game.endTimer = 0;
      }
    }
    SKY.Audio.updateEngine(plane.throttle, plane.speed, game.fuel > 0);
  }

  function simulateRollout(dt) {
    var plane = game.plane;
    var controls = SKY.Input.controls(dt);
    controls.throttleDelta = -2;
    game.controls = controls;
    SKY.Aircraft.step(plane, controls, dt);
    game.messageAge += dt;
    if (plane.speed < 5) {
      endRun(game.ringsDone >= TOTAL_GATES ? 'victory' : 'landed');
    }
    SKY.Audio.updateEngine(0, plane.speed, false);
  }

  function emitParticles(dt) {
    var plane = game.plane;
    // Exhaust puffs trail the cowling.
    if (plane.throttle > 0.12 && Math.random() < plane.throttle * 0.85) {
      var back = 4.4;
      SKY.Render.spawnParticle({
        x: plane.x - Math.sin(plane.heading) * back + (Math.random() - 0.5),
        y: plane.y - 0.4,
        z: plane.z + Math.cos(plane.heading) * back + (Math.random() - 0.5),
        vx: -Math.sin(plane.heading) * 6, vy: 0.6, vz: Math.cos(plane.heading) * 6,
        life: 0.55, maxLife: 0.55, size: 0.5, grow: true,
        color: '#e8ecee', alpha: 0.34, drag: 0.6
      });
    }
    // Wingtip vapour in hard turns.
    if (!plane.onGround && (Math.abs(plane.roll) > SKY.rad(38) || plane.gForce > 1.7)) {
      [-6.4, 6.4].forEach(function (side) {
        var rx = Math.cos(plane.heading), rz = Math.sin(plane.heading);
        SKY.Render.spawnParticle({
          x: plane.x + rx * side, y: plane.y, z: plane.z + rz * side,
          vx: 0, vy: -0.4, vz: 0,
          life: 0.8, maxLife: 0.8, size: 0.42, grow: true,
          color: '#ffffff', alpha: 0.5, drag: 0.4
        });
      });
    }
  }

  function dust(x, y, z, count) {
    for (var i = 0; i < count; i++) {
      SKY.Render.spawnParticle({
        x: x + (Math.random() - 0.5) * 4, y: y - 1, z: z + (Math.random() - 0.5) * 4,
        vx: (Math.random() - 0.5) * 7, vy: 1 + Math.random() * 2.4,
        vz: (Math.random() - 0.5) * 7,
        life: 0.9, maxLife: 0.9, size: 0.8, grow: true,
        color: '#d8c9a8', alpha: 0.55, drag: 1.1
      });
    }
  }

  function updateWarning(dt) {
    var plane = game.plane;
    game.warnCooldown -= dt;
    var agl = SKY.Aircraft.altitudeAboveGround(plane);
    var warning = '';
    if (!plane.onGround && plane.stalled) warning = '⚠ STALL — nose down, add power';
    else if (!plane.onGround && agl < 42 && plane.verticalSpeed < -4 &&
             !SKY.World.onRunway(plane.x, plane.z, 260)) {
      warning = '⚠ TERRAIN — pull up';
    } else if (game.fuel > 0 && game.fuel < 18) warning = '⚠ LOW FUEL';
    else if (game.timeLeft < 30 && game.tookOff) warning = '⚠ TIME RUNNING OUT';
    if (warning && warning !== game.warning && game.warnCooldown <= 0) {
      SKY.Audio.warning();
      game.warnCooldown = 4;
    }
    game.warning = warning;
  }

  // ---- menu screens ---------------------------------------------------------

  var buttons = [];
  function button(x, y, w, h, text, action, primary) {
    buttons.push({ x: x, y: y, w: w, h: h, action: action });
    var hover = SKY.Input.mouse.x * SKY.Render.viewSize().w >= x &&
      SKY.Input.mouse.x * SKY.Render.viewSize().w <= x + w &&
      SKY.Input.mouse.y * SKY.Render.viewSize().h >= y &&
      SKY.Input.mouse.y * SKY.Render.viewSize().h <= y + h;
    ctx.beginPath();
    ctx.moveTo(x + 10, y);
    ctx.arcTo(x + w, y, x + w, y + h, 10);
    ctx.arcTo(x + w, y + h, x, y + h, 10);
    ctx.arcTo(x, y + h, x, y, 10);
    ctx.arcTo(x, y, x + w, y, 10);
    ctx.closePath();
    ctx.fillStyle = primary ?
      (hover ? '#e8a91c' : '#d99a16') :
      (hover ? 'rgba(24,64,88,0.92)' : 'rgba(10,38,56,0.85)');
    ctx.fill();
    ctx.strokeStyle = primary ? '#ffe9a8' : 'rgba(95,242,255,0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    SKY.Hud.label(ctx, text, x + w / 2, y + h / 2 + 1, 19,
      primary ? '#2a1d04' : '#f4fbff', 'center', 700);
  }

  function handleClick() {
    var click = SKY.Input.takeClick();
    if (!click) return;
    var size = SKY.Render.viewSize();
    var px = click.x * size.w, py = click.y * size.h;
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
        SKY.Audio.unlock();
        SKY.Audio.click();
        b.action();
        return;
      }
    }
  }

  function dimScreen(alpha) {
    var size = SKY.Render.viewSize();
    ctx.fillStyle = 'rgba(6,20,32,' + alpha + ')';
    ctx.fillRect(0, 0, size.w, size.h);
  }

  function drawTitle(time) {
    var size = SKY.Render.viewSize();
    var W = size.w, H = size.h;
    dimScreen(0.22);
    var cx = W / 2;
    SKY.Hud.label(ctx, 'SKYLARK COURIER', cx, H * 0.16, 64, '#ffffff', 'center', 700);
    SKY.Hud.label(ctx, 'R I N G   R U N   O V E R   G U L L W A T E R   B A Y',
      cx, H * 0.16 + 46, 19, '#ffd23e', 'center', 700);
    SKY.Hud.label(ctx,
      'Ten gates around the island, one tank of fuel, and a runway to come home to.',
      cx, H * 0.16 + 80, 17.5, 'rgba(240,248,255,0.92)');

    var bw = 280, bh = 54;
    button(cx - bw / 2, H * 0.52, bw, bh, '✈  TAKE OFF', startFlight, true);
    button(cx - bw / 2, H * 0.52 + bh + 16, bw, bh, 'HOW TO FLY', function () {
      game.helpReturn = 'title';
      game.mode = 'help';
    }, false);

    var lines = [
      'Arrows / WASD — pitch & roll      Shift / Ctrl — throttle      B — brake',
      'Mouse steers, wheel is throttle      P pause · H help · M mute'
    ];
    lines.forEach(function (line, i) {
      SKY.Hud.label(ctx, line, cx, H * 0.52 + bh * 2 + 58 + i * 26, 15.5,
        'rgba(220,240,252,0.9)');
    });
    if (game.best > 0) {
      SKY.Hud.label(ctx, 'Best score  ' + game.best.toLocaleString(),
        cx, H - 34, 16, '#ffd23e', 'center', 700);
    }
  }

  function drawHelp() {
    var size = SKY.Render.viewSize();
    var W = size.w, H = size.h;
    dimScreen(0.55);
    var pw = Math.min(680, W - 60), ph = Math.min(560, H - 60);
    var x = W / 2 - pw / 2, y = H / 2 - ph / 2;
    SKY.Hud.panel(ctx, x, y, pw, ph, 16);
    SKY.Hud.label(ctx, 'HOW TO FLY', W / 2, y + 42, 30, '#ffd23e', 'center', 700);
    var rows = [
      ['↑ / W  ·  ↓ / S', 'Pull up · push down'],
      ['← →  ·  A / D', 'Bank left and right (banking turns you)'],
      ['Shift / Ctrl', 'Throttle up · throttle down (R / F also work)'],
      ['Mouse + wheel', 'Move to steer, scroll for throttle'],
      ['B or Space', 'Wheel brakes and air brake'],
      ['P · H · M · R', 'Pause · help · mute · restart run'],
      ['', ''],
      ['The job', 'Thread all ten gold gates in order. Each gate'],
      ['', 'adds 12 seconds; dead-centre passes pay more.'],
      ['', 'Watch fuel and the clock, mind the stall below'],
      ['', '95 km/h, then land gently on the strip to finish.']
    ];
    rows.forEach(function (row, i) {
      var ry = y + 92 + i * 33;
      if (row[0]) SKY.Hud.label(ctx, row[0], x + 42, ry, 16.5, '#5ff2ff', 'left', 700);
      SKY.Hud.label(ctx, row[1], x + 252, ry, 16.5, '#f4fbff', 'left', 500);
    });
    button(W / 2 - 110, y + ph - 72, 220, 48, 'BACK', function () {
      game.mode = game.helpReturn;
    }, true);
  }

  function drawPaused() {
    var size = SKY.Render.viewSize();
    dimScreen(0.45);
    SKY.Hud.label(ctx, 'PAUSED', size.w / 2, size.h * 0.3, 44, '#ffffff', 'center', 700);
    var bw = 260, bh = 52, cx = size.w / 2;
    button(cx - bw / 2, size.h * 0.42, bw, bh, 'RESUME', function () {
      game.mode = 'flying';
    }, true);
    button(cx - bw / 2, size.h * 0.42 + bh + 14, bw, bh, 'RESTART RUN', startFlight, false);
    button(cx - bw / 2, size.h * 0.42 + (bh + 14) * 2, bw, bh, 'TITLE SCREEN', function () {
      game.mode = 'title';
      resetRun();
      stageTitlePlane();
    }, false);
  }

  function outcomeText() {
    switch (game.outcome) {
      case 'victory': return ['DELIVERY COMPLETE!', 'Every gate threaded and home for tea.'];
      case 'landed': return ['SAFE ON THE GROUND', 'The mail is late, but the pilot is fine.'];
      case 'crashed': return ['CRASHED', 'Gullwater Bay claims another courier.'];
      case 'ditched': return ['DITCHED IN THE BAY', 'The fishing boats will pick you up.'];
      case 'time': return ['OUT OF TIME', 'The harbour lights come on without you.'];
      default: return ['RUN OVER', ''];
    }
  }

  function drawEnded() {
    var size = SKY.Render.viewSize();
    var W = size.w, H = size.h;
    dimScreen(0.42);
    var pw = Math.min(560, W - 60), ph = 470;
    var x = W / 2 - pw / 2, y = H / 2 - ph / 2;
    SKY.Hud.panel(ctx, x, y, pw, ph, 16);
    var text = outcomeText();
    SKY.Hud.label(ctx, text[0], W / 2, y + 48, 34,
      game.outcome === 'victory' ? '#ffd23e' : '#ffffff', 'center', 700);
    SKY.Hud.label(ctx, text[1], W / 2, y + 84, 16.5, 'rgba(220,240,252,0.9)');
    SKY.Hud.label(ctx, 'FINAL SCORE', W / 2, y + 128, 13, 'rgba(160,220,240,0.8)');
    SKY.Hud.label(ctx, game.score.toLocaleString(), W / 2, y + 164, 46,
      '#ffffff', 'center', 700);
    if (game.newBest) {
      SKY.Hud.label(ctx, '★ NEW BEST ★', W / 2, y + 198, 16, '#ffd23e', 'center', 700);
    }
    var stats = [
      ['Gates cleared', game.ringsDone + ' / ' + TOTAL_GATES],
      ['Best combo', '×' + Math.max(game.bestCombo, 1)],
      ['Flight time', SKY.Hud.formatTime(game.flightTime)],
      ['Top speed', Math.round(game.topSpeed) + ' km/h'],
      ['Fuel remaining', Math.round(game.fuel) + '%']
    ];
    stats.forEach(function (row, i) {
      var ry = y + 226 + i * 29;
      SKY.Hud.label(ctx, row[0], x + 70, ry, 16, 'rgba(200,232,248,0.9)', 'left');
      SKY.Hud.label(ctx, row[1], x + pw - 70, ry, 16, '#ffffff', 'right', 700);
    });
    if (game.bonusText) {
      SKY.Hud.label(ctx, game.bonusText, W / 2, y + 226 + stats.length * 29 + 4,
        14.5, '#ffd23e');
    }
    var bw = 240, bh = 50;
    button(W / 2 - bw - 10, y + ph - bh - 24, bw, bh, 'FLY AGAIN', startFlight, true);
    button(W / 2 + 10, y + ph - bh - 24, bw, bh, 'TITLE', function () {
      game.mode = 'title';
      resetRun();
      stageTitlePlane();
    }, false);
  }

  // ---- staging for screenshots and the title backdrop ---------------------

  function stageTitlePlane() {
    // Scenic approach over the bay toward the island and town.
    SKY.Aircraft.placeInFlight(game.plane, -420, 330, 2350, 24, 56, 1, -9);
    game.ringStates = SKY.World.ringCourse.map(function () { return 'future'; });
    game.ringStates[0] = 'next';
  }

  function stageShot(name) {
    resetRun();
    game.mode = 'flying';
    if (name === 'flight') {
      // Banking toward gate 3 with the peaks and lake ahead.
      SKY.Aircraft.placeInFlight(game.plane, -826, 374, -221, 302, 58, 3, -24);
      game.ringStates = ['passed', 'passed', 'next', 'future', 'future',
        'future', 'future', 'future', 'future', 'future'];
      game.nextRing = 2; game.ringsDone = 2; game.combo = 2; game.bestCombo = 2;
      game.score = 2875; game.timeLeft = 192; game.fuel = 71;
      game.tookOff = true;
      say('GATE 2 CLEAR  +1,475', 'Dead centre! +12s');
      game.messageAge = 0.9;
    } else if (name === 'runway') {
      // Final approach: gate 10 ahead, strip and town beyond.
      SKY.Aircraft.placeInFlight(game.plane, 350, 96, 2660, 0, 45, -3, 3);
      game.plane.throttle = 0.34;
      game.ringStates = SKY.World.ringCourse.map(function (_, i) {
        return i < 9 ? 'passed' : 'next';
      });
      game.nextRing = 9; game.ringsDone = 9; game.combo = 9; game.bestCombo = 9;
      game.score = 12480; game.timeLeft = 74; game.fuel = 33;
      game.tookOff = true;
      say('FINAL GATE AHEAD', 'Then put her down on the strip');
      game.messageAge = 0.9;
    } else if (name === 'end') {
      // Victory flypast over the harbour town.
      SKY.Aircraft.placeInFlight(game.plane, 1650, 320, 1650, 318, 54, 1, -13);
      game.ringStates = SKY.World.ringCourse.map(function () { return 'passed'; });
      game.nextRing = TOTAL_GATES; game.ringsDone = TOTAL_GATES;
      game.bestCombo = 10; game.score = 16840; game.fuel = 28;
      game.flightTime = 214; game.topSpeed = 231; game.timeLeft = 96;
      game.outcome = 'victory';
      game.bonusText = 'Landing 2,500 · Time 1,440 · Fuel 280';
      game.newBest = true;
      game.mode = 'ended';
    } else if (name === 'title') {
      game.mode = 'title';
      stageTitlePlane();
    }
  }

  // ---- main loop -------------------------------------------------------------

  resetRun();
  stageTitlePlane();
  if (shot) stageShot(shot);

  var lastTime = performance.now();
  var elapsed = shot ? 12.34 : 0;    // frozen clock keeps staging identical

  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    if (!shot) elapsed += dt;

    var pressed = SKY.Input.takePressed();
    pressed.forEach(function (code) {
      if (code === 'KeyM') {
        var muted = SKY.Audio.toggleMute();
        if (game.mode === 'flying') say(muted ? 'SOUND OFF' : 'SOUND ON');
      } else if (code === 'KeyP' || code === 'Escape') {
        if (game.mode === 'flying') game.mode = 'paused';
        else if (game.mode === 'paused') game.mode = 'flying';
        else if (game.mode === 'help') game.mode = game.helpReturn;
      } else if (code === 'KeyH') {
        if (game.mode === 'flying' || game.mode === 'title') {
          game.helpReturn = game.mode === 'flying' ? 'paused' : 'title';
          game.mode = 'help';
        }
      } else if (code === 'Enter' || code === 'Space') {
        if (game.mode === 'title') startFlight();
        else if (game.mode === 'ended') startFlight();
      } else if (code === 'KeyR') {
        if (game.mode === 'flying' || game.mode === 'ended' ||
            game.mode === 'paused') startFlight();
      }
    });

    if (!shot) {
      if (game.mode === 'flying') simulate(dt);
      else if (game.mode === 'rollout') simulateRollout(dt);
      else if (game.mode === 'wrecked') {
        game.endTimer += dt;
        game.messageAge += dt;
        if (game.endTimer > 1.7) endRun(game.outcome);
        SKY.Audio.updateEngine(0, 0, false);
      } else if (game.mode === 'title') {
        // Gentle autopilot circle for the backdrop.
        var p = game.plane;
        p.heading += dt * 0.045;
        p.roll = SKY.lerp(p.roll, SKY.rad(-13), dt);
        p.x += Math.sin(p.heading) * p.speed * dt;
        p.z += -Math.cos(p.heading) * p.speed * dt;
        p.y = 330 + Math.sin(elapsed * 0.24) * 22;
        p.propAngle += dt * 38;
      }
      SKY.Render.updateParticles(dt);
    }

    buttons = [];
    SKY.Render.drawScene(ctx, {
      plane: game.plane,
      controls: game.controls,
      ringStates: game.ringStates,
      orbitAngle: null,
      hidePlane: false
    }, elapsed);

    if (game.mode === 'flying' || game.mode === 'rollout' ||
        game.mode === 'wrecked') {
      SKY.Hud.draw(ctx, game, elapsed);
    } else if (game.mode === 'paused') {
      SKY.Hud.draw(ctx, game, elapsed);
      drawPaused();
    } else if (game.mode === 'title') {
      drawTitle(elapsed);
    } else if (game.mode === 'help') {
      drawHelp();
    } else if (game.mode === 'ended') {
      drawEnded();
    }
    if (!shot) handleClick();
  }
  requestAnimationFrame(frame);
})();
