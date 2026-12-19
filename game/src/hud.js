// Skylark Courier — the instrument panel.
//
// A glass-cockpit HUD drawn over the chase view: compass tape across
// the top, airspeed and altitude tapes at the sides, an attitude
// indicator, fuel and throttle gauges, a moving map, and a marker
// that always points at the next gate. Cyan and amber on smoked
// glass, readable against sky, sea and snow alike.
'use strict';

var SKY = window.SKY;

SKY.Hud = (function () {
  var CYAN = '#5ff2ff';
  var AMBER = '#ffd23e';
  var WHITE = '#f4fbff';
  var DIM = 'rgba(160,220,240,0.75)';
  var PANEL = 'rgba(8,26,38,0.58)';
  var PANEL_EDGE = 'rgba(95,242,255,0.4)';

  function panel(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = PANEL;
    ctx.fill();
    ctx.strokeStyle = PANEL_EDGE;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function label(ctx, text, x, y, size, color, align, weight) {
    ctx.fillStyle = color || WHITE;
    ctx.font = (weight || 600) + ' ' + size + 'px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function pad3(n) {
    n = Math.round(n) % 360;
    if (n < 0) n += 360;
    return ('00' + n).slice(-3);
  }

  // Compass tape: cardinals and 30-degree ticks slide past a fixed bug.
  function drawCompass(ctx, plane, W) {
    var w = Math.min(460, W * 0.42), h = 40;
    var x = W / 2 - w / 2, y = 14;
    panel(ctx, x, y, w, h, 9);
    var headingDeg = SKY.deg(plane.heading);
    var pxPerDeg = w / 110;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 3, y + 3, w - 6, h - 6);
    ctx.clip();
    for (var d = -70; d <= 70; d += 5) {
      var deg = Math.round((headingDeg + d) / 5) * 5;
      var sx = W / 2 + (deg - headingDeg) * pxPerDeg;
      if (sx < x + 6 || sx > x + w - 6) continue;
      var norm = ((deg % 360) + 360) % 360;
      var major = norm % 30 === 0;
      ctx.strokeStyle = major ? CYAN : DIM;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(sx, y + h - 8);
      ctx.lineTo(sx, y + h - (major ? 19 : 13));
      ctx.stroke();
      if (major) {
        var names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
        label(ctx, names[norm] || String(norm / 10), sx, y + 12,
          names[norm] ? 17 : 13, names[norm] ? AMBER : WHITE);
      }
    }
    ctx.restore();
    // Fixed lubber line and digital readout.
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 8, y + 2); ctx.lineTo(W / 2 + 8, y + 2);
    ctx.lineTo(W / 2, y + 12); ctx.closePath(); ctx.fill();
    label(ctx, pad3(headingDeg) + '°', W / 2, y + h + 15, 19, AMBER, 'center', 700);
  }

  // Vertical tape for airspeed (left) or altitude (right).
  function drawTape(ctx, x, y, w, h, value, step, unit, title, accent) {
    panel(ctx, x, y, w, h, 9);
    label(ctx, title, x + w / 2, y + 15, 11.5, DIM);
    var cy = y + h / 2 + 8;
    var pxPerUnit = (h - 70) / (step * 6);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 3, y + 26, w - 6, h - 52);
    ctx.clip();
    var first = Math.floor((value - step * 3.4) / step) * step;
    for (var v = first; v <= value + step * 3.4; v += step) {
      if (v < 0) continue;
      var sy = cy - (v - value) * pxPerUnit;
      ctx.strokeStyle = DIM;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + w - 16, sy); ctx.lineTo(x + w - 7, sy);
      ctx.stroke();
      label(ctx, String(Math.round(v)), x + w / 2 - 6, sy, 14, WHITE, 'center', 600);
    }
    ctx.restore();
    // Current-value window with a pointer.
    ctx.fillStyle = 'rgba(6,40,54,0.92)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    var bw = w - 10, bh = 32;
    ctx.beginPath();
    ctx.moveTo(x + 5, cy - bh / 2);
    ctx.lineTo(x + 5 + bw, cy - bh / 2);
    ctx.lineTo(x + 5 + bw + 7, cy);
    ctx.lineTo(x + 5 + bw, cy + bh / 2);
    ctx.lineTo(x + 5, cy + bh / 2);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    label(ctx, String(Math.round(value)), x + w / 2 - 2, cy, 21, accent, 'center', 700);
    label(ctx, unit, x + w / 2, y + h - 13, 11.5, DIM);
  }

  // Artificial horizon with pitch ladder and bank pointer.
  function drawAttitude(ctx, plane, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    var pitchPx = SKY.deg(plane.pitch) * (r / 34);
    var sky = ctx.createLinearGradient(0, -r * 1.6, 0, pitchPx);
    sky.addColorStop(0, '#2b6ea8'); sky.addColorStop(1, '#7db8dd');
    ctx.fillStyle = sky;
    ctx.fillRect(-r * 1.7, -r * 1.7, r * 3.4, r * 1.7 + pitchPx);
    var gnd = ctx.createLinearGradient(0, pitchPx, 0, r * 1.7);
    gnd.addColorStop(0, '#8a6b46'); gnd.addColorStop(1, '#5d4630');
    ctx.fillStyle = gnd;
    ctx.fillRect(-r * 1.7, pitchPx, r * 3.4, r * 1.7);
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 1.7, pitchPx); ctx.lineTo(r * 1.7, pitchPx);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244,251,255,0.75)';
    ctx.lineWidth = 1.4;
    [-20, -10, 10, 20].forEach(function (deg) {
      var ly = pitchPx - deg * (r / 34);
      var half = deg % 20 === 0 ? r * 0.34 : r * 0.2;
      ctx.beginPath();
      ctx.moveTo(-half, ly); ctx.lineTo(half, ly);
      ctx.stroke();
    });
    ctx.restore();
    // Fixed aircraft symbol and bank scale.
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy);
    ctx.lineTo(cx - r * 0.2, cy + r * 0.13);
    ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy);
    ctx.lineTo(cx + r * 0.2, cy + r * 0.13);
    ctx.stroke();
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = PANEL_EDGE;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    [-60, -30, 0, 30, 60].forEach(function (deg) {
      var a = SKY.rad(deg - 90);
      ctx.strokeStyle = deg === 0 ? AMBER : DIM;
      ctx.lineWidth = deg === 0 ? 2.6 : 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.lineTo(cx + Math.cos(a) * (r - (deg === 0 ? 13 : 9)),
                 cy + Math.sin(a) * (r - (deg === 0 ? 13 : 9)));
      ctx.stroke();
    });
    // Bank pointer rides the scale.
    var ba = -Math.PI / 2 - plane.roll;
    ctx.fillStyle = CYAN;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ba) * (r - 15), cy + Math.sin(ba) * (r - 15));
    ctx.lineTo(cx + Math.cos(ba + 0.09) * (r - 3), cy + Math.sin(ba + 0.09) * (r - 3));
    ctx.lineTo(cx + Math.cos(ba - 0.09) * (r - 3), cy + Math.sin(ba - 0.09) * (r - 3));
    ctx.closePath(); ctx.fill();
  }

  function gauge(ctx, x, y, w, frac, color, title, valueText) {
    label(ctx, title, x, y - 11, 11.5, DIM, 'left');
    label(ctx, valueText, x + w, y - 11, 13, WHITE, 'right', 700);
    ctx.fillStyle = 'rgba(10,34,48,0.85)';
    ctx.fillRect(x, y, w, 13);
    ctx.fillStyle = color;
    ctx.fillRect(x + 1.5, y + 1.5, Math.max(0, (w - 3) * SKY.clamp(frac, 0, 1)), 10);
    ctx.strokeStyle = PANEL_EDGE;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(x, y, w, 13);
  }

  // Moving map: island blob, runway, gates and the aeroplane.
  function drawMap(ctx, game, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(16,58,88,0.82)';
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    var scale = r / 3300;
    function mx(x) { return cx + x * scale; }
    function my(z) { return cy + z * scale; }
    // Island silhouette from the real heightfield, sampled coarsely.
    ctx.fillStyle = 'rgba(84,150,92,0.95)';
    var step = 260;
    for (var gx = -3000; gx <= 3000; gx += step) {
      for (var gz = -3200; gz <= 3200; gz += step) {
        if (SKY.World.heightAt(gx, gz) > 2) {
          ctx.fillRect(mx(gx - step / 2), my(gz - step / 2),
            step * scale + 1, step * scale + 1);
        }
      }
    }
    // Runway tick.
    var rw = SKY.World.runway;
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mx(rw.cx), my(rw.cz - rw.length / 2));
    ctx.lineTo(mx(rw.cx), my(rw.cz + rw.length / 2));
    ctx.stroke();
    // Gates.
    SKY.World.ringCourse.forEach(function (ring, i) {
      var st = game.ringStates[i];
      ctx.fillStyle = st === 'next' ? AMBER :
        (st === 'passed' ? '#6ee696' : 'rgba(120,220,255,0.85)');
      ctx.beginPath();
      ctx.arc(mx(ring.x), my(ring.z), st === 'next' ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fill();
    });
    // Aeroplane arrow.
    var plane = game.plane;
    ctx.save();
    ctx.translate(mx(plane.x), my(plane.z));
    ctx.rotate(plane.heading);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(8,26,38,0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.6); ctx.lineTo(-6, 7);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
    ctx.strokeStyle = PANEL_EDGE;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    label(ctx, 'N', cx, cy - r - 11, 13, AMBER, 'center', 700);
  }

  // Diamond marker + distance for the next gate, clamped to the screen
  // with an edge arrow when the gate is off-frame or behind.
  function drawGateMarker(ctx, game, W, H, time) {
    var ring = SKY.World.ringCourse[game.nextRing];
    if (!ring) return;
    var plane = game.plane;
    var dist = Math.hypot(ring.x - plane.x, ring.y - plane.y, ring.z - plane.z);
    var s = SKY.Render.project(ring.x, ring.y, ring.z);
    var margin = 74;
    var onScreen = s && s.x > margin && s.x < W - margin &&
                   s.y > margin && s.y < H - margin;
    var mx, my;
    if (s) {
      mx = SKY.clamp(s.x, margin, W - margin);
      my = SKY.clamp(s.y, margin, H - margin);
    } else {
      // Behind: point the way to turn.
      var bearing = Math.atan2(ring.x - plane.x, -(ring.z - plane.z));
      var rel = SKY.angleDelta(plane.heading, bearing);
      mx = W / 2 + Math.sin(rel) * (W / 2 - margin);
      my = H - margin;
    }
    var pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
    var size = onScreen ? 15 + pulse * 3 : 17;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 3;
    ctx.strokeRect(-size / 1.6, -size / 1.6, size * 1.25, size * 1.25);
    ctx.restore();
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.arc(mx, my, 3.2, 0, Math.PI * 2); ctx.fill();
    label(ctx, 'GATE ' + (game.nextRing + 1) + ' · ' +
      (dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'),
      mx, my + size + 17, 15, AMBER, 'center', 700);
    if (!onScreen) {
      var ang = Math.atan2(my - H / 2, mx - W / 2);
      ctx.fillStyle = AMBER;
      ctx.save();
      ctx.translate(mx + Math.cos(ang) * 30, my + Math.sin(ang) * 30);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(11, 0); ctx.lineTo(-7, -7); ctx.lineTo(-7, 7);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function formatTime(seconds) {
    seconds = Math.max(0, Math.ceil(seconds));
    var m = Math.floor(seconds / 60), s = seconds % 60;
    return m + ':' + ('0' + s).slice(-2);
  }

  // game: { plane, score, ringsDone, nextRing, ringStates, timeLeft,
  //         fuel, message, messageAge, warning, combo }
  function draw(ctx, game, time) {
    var size = SKY.Render.viewSize();
    var W = size.w, H = size.h;
    var plane = game.plane;

    drawCompass(ctx, plane, W);

    var tapeH = Math.min(330, H * 0.44);
    var tapeY = H / 2 - tapeH / 2 + 34;
    drawTape(ctx, 18, tapeY, 92, tapeH, plane.speed * 3.6, 20,
      'km/h', 'AIRSPEED', CYAN);
    drawTape(ctx, W - 110, tapeY, 92, tapeH, plane.y, 50,
      'metres', 'ALTITUDE', CYAN);
    // Vertical speed readout under the altitude tape.
    panel(ctx, W - 110, tapeY + tapeH + 8, 92, 52, 9);
    var vs = plane.verticalSpeed;
    label(ctx, (vs >= 0 ? '▲ ' : '▼ ') + Math.abs(vs).toFixed(1) + ' m/s',
      W - 64, tapeY + tapeH + 20, 15,
      Math.abs(vs) > 9 ? '#ff8a5c' : DIM, 'center', 700);
    var agl = SKY.Aircraft.altitudeAboveGround(plane);
    label(ctx, 'AGL ' + Math.max(0, Math.round(agl)) + ' m',
      W - 64, tapeY + tapeH + 42, 13.5, DIM);

    // Score block, top left.
    panel(ctx, 18, 14, 218, 96, 10);
    label(ctx, 'SCORE', 34, 34, 12, DIM, 'left');
    label(ctx, String(game.score), 34, 62, 31, WHITE, 'left', 700);
    label(ctx, 'GATES ' + game.ringsDone + ' / ' + SKY.World.ringCourse.length,
      34, 92, 15, CYAN, 'left', 700);
    if (game.combo > 1) {
      label(ctx, 'COMBO ×' + game.combo, 220, 92, 14, AMBER, 'right', 700);
    }

    // Clock, top right of the compass.
    var lowTime = game.timeLeft < 30;
    panel(ctx, W - 176, 14, 158, 56, 10);
    label(ctx, 'TIME LEFT', W - 97, 30, 11.5, DIM);
    label(ctx, formatTime(game.timeLeft), W - 97, 54, 25,
      lowTime && Math.sin(time * 6) > 0 ? '#ff6b57' : WHITE, 'center', 700);

    drawMap(ctx, game, W - 98, 152, 62);

    // Attitude bottom-left, gauges bottom-right.
    drawAttitude(ctx, plane, 112, H - 108, 76);
    label(ctx, 'ATTITUDE', 112, H - 16, 11.5, DIM);

    var gx = W - 252, gw = 218;
    panel(ctx, gx - 14, H - 128, gw + 28, 112, 10);
    gauge(ctx, gx, H - 92, gw, game.fuel / 100,
      game.fuel < 22 ? '#ff6b57' : '#57d977', 'FUEL',
      Math.round(game.fuel) + '%');
    gauge(ctx, gx, H - 52, gw, plane.throttle, AMBER, 'THROTTLE',
      Math.round(plane.throttle * 100) + '%');
    label(ctx, plane.onGround ? 'ON GROUND' :
      (plane.stalled ? 'STALL' : 'AIRBORNE'),
      gx + gw / 2, H - 24, 13,
      plane.stalled ? '#ff6b57' : CYAN, 'center', 700);

    drawGateMarker(ctx, game, W, H, time);

    // Flight-path marker at screen centre.
    ctx.strokeStyle = 'rgba(95,242,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 9, 0, Math.PI * 2);
    ctx.moveTo(W / 2 - 22, H / 2); ctx.lineTo(W / 2 - 12, H / 2);
    ctx.moveTo(W / 2 + 12, H / 2); ctx.lineTo(W / 2 + 22, H / 2);
    ctx.moveTo(W / 2, H / 2 - 12); ctx.lineTo(W / 2, H / 2 - 22);
    ctx.stroke();

    // Transient centre message (gate cleared, warnings...).
    if (game.message && game.messageAge < 2.6) {
      var alpha = game.messageAge < 0.25 ? game.messageAge / 0.25 :
        (game.messageAge > 2.1 ? (2.6 - game.messageAge) / 0.5 : 1);
      ctx.globalAlpha = alpha;
      label(ctx, game.message, W / 2, H * 0.24, 34, AMBER, 'center', 700);
      if (game.subMessage) {
        label(ctx, game.subMessage, W / 2, H * 0.24 + 34, 18, WHITE, 'center', 600);
      }
      ctx.globalAlpha = 1;
    }
    if (game.warning && Math.sin(time * 7) > -0.2) {
      label(ctx, game.warning, W / 2, H * 0.66, 26, '#ff6b57', 'center', 700);
    }
  }

  return { draw: draw, panel: panel, label: label, formatTime: formatTime };
})();
