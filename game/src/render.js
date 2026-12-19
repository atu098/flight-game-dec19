// Skylark Courier — renderer.
//
// A small software 3D pipeline on Canvas 2D: the island heightfield
// becomes a flat-shaded low-poly mesh, scenery and gates join the same
// painter-sorted draw list, and the aeroplane is a hand-drawn sprite
// in chase view. No images, no fonts, no libraries — every pixel is
// computed from the world model each frame.
'use strict';

var SKY = window.SKY;

SKY.Render = (function () {
  var W = 1280, H = 800, focal = 700;
  var cam = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1,
              rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, roll: 0, pitch: 0 };
  var SUN = normalize(-0.52, 0.78, -0.34);   // late-morning sun, north-west
  var colorCache = {};

  function normalize(x, y, z) {
    var l = Math.hypot(x, y, z) || 1;
    return { x: x / l, y: y / l, z: z / l };
  }

  function resize(canvas) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    focal = (H / 2) / Math.tan(SKY.rad(31));   // 62 degree vertical fov
    return ctx;
  }

  // Position the chase camera behind and above the aeroplane. The
  // camera takes only part of the bank and pitch, so the aeroplane
  // visibly rolls and climbs inside the frame.
  function placeCamera(plane, orbitAngle) {
    var heading = plane.heading;
    var pitch = plane.pitch * 0.7;
    var roll = plane.roll * 0.55;
    var dist = 31, lift = 8.5;
    if (orbitAngle !== null && orbitAngle !== undefined) {
      heading = orbitAngle;
      pitch = SKY.rad(-4);
      roll = 0;
      dist = 120; lift = 26;
    }
    var cp = Math.cos(pitch);
    var fx = Math.sin(heading) * cp, fy = Math.sin(pitch),
        fz = -Math.cos(heading) * cp;
    var r0x = Math.cos(heading), r0z = Math.sin(heading);
    // u0 = r0 x f
    var u0x = -r0z * fy, u0y = r0z * fx - r0x * fz, u0z = r0x * fy;
    var cr = Math.cos(roll), sr = Math.sin(roll);
    cam.fx = fx; cam.fy = fy; cam.fz = fz;
    cam.rx = r0x * cr - u0x * sr; cam.ry = -u0y * sr; cam.rz = r0z * cr - u0z * sr;
    cam.ux = r0x * sr + u0x * cr; cam.uy = u0y * cr; cam.uz = r0z * sr + u0z * cr;
    cam.x = plane.x - fx * dist + u0x * lift;
    cam.y = plane.y - fy * dist + u0y * lift;
    cam.z = plane.z - fz * dist + u0z * lift;
    var ground = Math.max(SKY.World.heightAt(cam.x, cam.z), 0);
    if (cam.y < ground + 3.2) cam.y = ground + 3.2;
    cam.roll = roll;
    cam.pitch = pitch;
    cam.heading = heading;
  }

  // World point -> camera space {x right, y up, z forward}.
  function toCam(x, y, z) {
    var dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    return {
      x: dx * cam.rx + dy * cam.ry + dz * cam.rz,
      y: dx * cam.ux + dy * cam.uy + dz * cam.uz,
      z: dx * cam.fx + dy * cam.fy + dz * cam.fz
    };
  }

  function project(x, y, z) {
    var c = toCam(x, y, z);
    if (c.z < 0.5) return null;
    return {
      x: W / 2 + c.x / c.z * focal,
      y: H / 2 - c.y / c.z * focal,
      depth: c.z
    };
  }

  // Clip a camera-space polygon against the near plane, then project.
  function projectPoly(points) {
    var clipped = [];
    var n = points.length;
    for (var i = 0; i < n; i++) {
      var a = points[i], b = points[(i + 1) % n];
      var aIn = a.z >= 2.5, bIn = b.z >= 2.5;
      if (aIn) clipped.push(a);
      if (aIn !== bIn) {
        var t = (2.5 - a.z) / (b.z - a.z);
        clipped.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: 2.5
        });
      }
    }
    if (clipped.length < 3) return null;
    var out = [];
    var depth = 0;
    for (var j = 0; j < clipped.length; j++) {
      var c = clipped[j];
      out.push(W / 2 + c.x / c.z * focal, H / 2 - c.y / c.z * focal);
      depth += c.z;
    }
    return { pts: out, depth: depth / clipped.length };
  }

  function pathFrom(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath();
  }

  // ---- colour ---------------------------------------------------------

  function rgb(r, g, b) {
    r = Math.max(0, Math.min(255, Math.round(r)));
    g = Math.max(0, Math.min(255, Math.round(g)));
    b = Math.max(0, Math.min(255, Math.round(b)));
    var key = (r << 16) | (g << 8) | b;
    var hit = colorCache[key];
    if (!hit) hit = colorCache[key] = 'rgb(' + r + ',' + g + ',' + b + ')';
    return hit;
  }

  function mixColor(c1, c2, t) {
    return [c1[0] + (c2[0] - c1[0]) * t,
            c1[1] + (c2[1] - c1[1]) * t,
            c1[2] + (c2[2] - c1[2]) * t];
  }

  // Height-band palette for the island, before sun shading.
  function terrainColor(h, slope, jitter, fieldHash) {
    var c;
    if (h < -16) c = [23, 84, 128];
    else if (h < -6) c = mixColor([23, 84, 128], [38, 128, 160], (h + 16) / 10);
    else if (h < -1.2) c = mixColor([38, 128, 160], [86, 178, 182], (h + 6) / 4.8);
    else if (h < 1.6) c = [214, 196, 152];                       // wet sand
    else if (h < 7) c = [226, 208, 158];                         // dry sand
    else if (h < 130) {
      // Patchwork fields and meadows on the gentle lowland.
      if (slope < 0.16 && fieldHash > 0.55) {
        c = fieldHash > 0.8 ? [196, 178, 96] : [132, 172, 92];
      } else {
        c = mixColor([104, 168, 88], [76, 142, 78], (h - 7) / 123);
      }
    }
    else if (h < 290) c = mixColor([66, 128, 74], [46, 102, 66], (h - 130) / 160);
    else if (h < 400) c = mixColor([88, 104, 84], [122, 116, 108], (h - 290) / 110);
    else c = mixColor([150, 148, 146], [240, 244, 248], Math.min(1, (h - 400) / 90));

    if (slope > 0.42 && h > 4) {                                 // bare rock
      var rock = mixColor([128, 112, 96], [104, 98, 94], jitter);
      c = mixColor(c, rock, Math.min(1, (slope - 0.42) * 1.9));
    }
    // Water stays glassy-smooth; land gets the low-poly facet jitter.
    var j = h < 0.5 ? 0.988 + jitter * 0.024 : 0.94 + jitter * 0.12;
    return [c[0] * j, c[1] * j, c[2] * j];
  }

  function shade(color, nx, ny, nz, depth) {
    var diff = Math.max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z);
    var light = 0.52 + diff * 0.62;
    // Aerial perspective: distant land melts into blue haze.
    var haze = SKY.clamp((depth - 900) / 4200, 0, 0.62);
    var r = color[0] * light, g = color[1] * light, b = color[2] * light;
    r += (168 - r) * haze; g += (205 - g) * haze; b += (228 - b) * haze;
    return rgb(r, g, b);
  }

  // ---- sky, sun, clouds ------------------------------------------------

  function drawSky(ctx, time) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-cam.roll);
    var horizonY = Math.tan(cam.pitch) * focal;
    var span = Math.max(W, H) * 1.3;
    var grad = ctx.createLinearGradient(0, horizonY - H * 0.85, 0, horizonY + H * 0.3);
    grad.addColorStop(0, '#2e6db4');
    grad.addColorStop(0.45, '#6fa8d8');
    grad.addColorStop(0.82, '#bcd9ec');
    grad.addColorStop(1, '#e8f0e9');
    ctx.fillStyle = grad;
    ctx.fillRect(-span, -span, span * 2, span * 2);
    // Open sea to the horizon, so the terrain mesh edge never shows.
    var sea = ctx.createLinearGradient(0, horizonY, 0, horizonY + H * 0.55);
    sea.addColorStop(0, '#7fb2cf');
    sea.addColorStop(0.25, '#3d7ca6');
    sea.addColorStop(1, '#1d5a86');
    ctx.fillStyle = sea;
    ctx.fillRect(-span, horizonY, span * 2, span);

    // Sun disc and glow, placed by its world direction.
    var sunCam = {
      x: SUN.x * cam.rx + SUN.y * cam.ry + SUN.z * cam.rz,
      y: SUN.x * cam.ux + SUN.y * cam.uy + SUN.z * cam.uz,
      z: SUN.x * cam.fx + SUN.y * cam.fy + SUN.z * cam.fz
    };
    if (sunCam.z > 0.05) {
      var sx = sunCam.x / sunCam.z * focal;
      var sy = -sunCam.y / sunCam.z * focal;
      var glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, H * 0.42);
      glow.addColorStop(0, 'rgba(255,246,214,0.95)');
      glow.addColorStop(0.12, 'rgba(255,238,190,0.55)');
      glow.addColorStop(1, 'rgba(255,238,190,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - H * 0.42, sy - H * 0.42, H * 0.84, H * 0.84);
      ctx.fillStyle = '#fff8e2';
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(13, H * 0.026), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function cloudDrawItem(cloud, time) {
    var drift = (time * 6 + cloud.x + 4500) % 9000 - 4500;
    var c = toCam(drift, cloud.y, cloud.z);
    if (c.z < 60 || c.z > 9500) return null;
    var sx = W / 2 + c.x / c.z * focal;
    var sy = H / 2 - c.y / c.z * focal;
    var scale = focal / c.z;
    if (sx < -cloud.r * scale * 2 || sx > W + cloud.r * scale * 2) return null;
    return {
      depth: c.z + 4000,   // clouds sit behind terrain in painter order
      draw: function (ctx) {
        var rng = SKY.makeRng(Math.floor(cloud.seed * 1e6) + 7);
        for (var i = 0; i < cloud.puffs; i++) {
          var ox = (rng() - 0.5) * cloud.r * 1.5 * scale;
          var oy = (rng() - 0.5) * cloud.r * 0.34 * scale;
          var pr = cloud.r * (0.34 + rng() * 0.3) * scale;
          var g = ctx.createRadialGradient(
            sx + ox, sy + oy - pr * 0.25, pr * 0.1,
            sx + ox, sy + oy, pr);
          g.addColorStop(0, 'rgba(255,255,255,0.92)');
          g.addColorStop(0.7, 'rgba(244,248,252,0.62)');
          g.addColorStop(1, 'rgba(238,244,250,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(sx + ox, sy + oy, pr * 1.35, pr * 0.72, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };
  }

  // ---- terrain mesh -----------------------------------------------------

  var GRID = 62, CELL = 104;

  function terrainItems(items, time) {
    var world = SKY.World;
    var cx = Math.round(cam.x / CELL) * CELL;
    var cz = Math.round(cam.z / CELL) * CELL;
    var half = GRID * CELL / 2;
    var heights = new Float32Array((GRID + 1) * (GRID + 1));
    var camPts = new Array((GRID + 1) * (GRID + 1));
    var i, j, x, z;
    for (j = 0; j <= GRID; j++) {
      for (i = 0; i <= GRID; i++) {
        x = cx - half + i * CELL;
        z = cz - half + j * CELL;
        var h = world.heightAt(x, z);
        heights[j * (GRID + 1) + i] = h;
        camPts[j * (GRID + 1) + i] = toCam(x, Math.max(h, 0), z);
      }
    }
    for (j = 0; j < GRID; j++) {
      for (i = 0; i < GRID; i++) {
        var a = j * (GRID + 1) + i, b = a + 1, cIdx = a + GRID + 1, d = cIdx + 1;
        var quad = [camPts[a], camPts[b], camPts[d], camPts[cIdx]];
        if (quad[0].z < 2.5 && quad[1].z < 2.5 &&
            quad[2].z < 2.5 && quad[3].z < 2.5) continue;
        var hAvg = (heights[a] + heights[b] + heights[cIdx] + heights[d]) / 4;
        var wx = cx - half + (i + 0.5) * CELL;
        var wz = cz - half + (j + 0.5) * CELL;
        // Face normal from the corner heights.
        var dhx = (heights[b] + heights[d] - heights[a] - heights[cIdx]) / (2 * CELL);
        var dhz = (heights[cIdx] + heights[d] - heights[a] - heights[b]) / (2 * CELL);
        var slope = Math.hypot(dhx, dhz);
        var inv = 1 / Math.hypot(dhx, 1, dhz);
        var jitter = SKY.hash2(i + Math.round(cx / CELL), j + Math.round(cz / CELL), 555);
        var fieldHash = SKY.hash2(Math.floor(wx / 210), Math.floor(wz / 210), 777);
        var base = terrainColor(hAvg, slope, jitter, fieldHash);
        // Sun glitter on the water.
        if (hAvg < -1 && SKY.hash2(i * 3 + Math.floor(time * 2), j * 3, 999) > 0.93) {
          base = [base[0] + 46, base[1] + 52, base[2] + 44];
        }
        var depth = (quad[0].z + quad[1].z + quad[2].z + quad[3].z) / 4;
        var fill = shade(base, -dhx * inv, inv, -dhz * inv, depth);
        (function (quad, fill, depth) {
          items.push({
            depth: depth,
            draw: function (ctx) {
              var poly = projectPoly(quad);
              if (!poly) return;
              pathFrom(ctx, poly.pts);
              ctx.fillStyle = fill;
              ctx.fill();
              // Hairline stroke in the same colour hides mesh seams.
              ctx.strokeStyle = fill;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          });
        })(quad, fill, depth);
      }
    }
  }

  // ---- runway and airfield furniture -----------------------------------

  function flatQuadItem(items, corners, fill, lift) {
    var camCorners = corners.map(function (p) {
      return toCam(p[0], p[1] + (lift || 0), p[2]);
    });
    var depth = 0;
    camCorners.forEach(function (c) { depth += c.z; });
    depth /= camCorners.length;
    if (depth < 2) return;
    items.push({
      depth: depth - 0.6,   // sit just proud of the terrain beneath
      draw: function (ctx) {
        var poly = projectPoly(camCorners);
        if (!poly) return;
        pathFrom(ctx, poly.pts);
        ctx.fillStyle = fill;
        ctx.fill();
      }
    });
  }

  function runwayItems(items, time) {
    var r = SKY.World.runway;
    var y = r.elevation + 0.22;
    var hw = r.width / 2, hl = r.length / 2;
    // Asphalt apron with a lighter shoulder.
    flatQuadItem(items, [
      [r.cx - hw - 7, y, r.cz - hl - 14], [r.cx + hw + 7, y, r.cz - hl - 14],
      [r.cx + hw + 7, y, r.cz + hl + 14], [r.cx - hw - 7, y, r.cz + hl + 14]
    ], '#5a6066');
    flatQuadItem(items, [
      [r.cx - hw, y + 0.06, r.cz - hl], [r.cx + hw, y + 0.06, r.cz - hl],
      [r.cx + hw, y + 0.06, r.cz + hl], [r.cx - hw, y + 0.06, r.cz + hl]
    ], '#3c4147');
    // Threshold piano keys at both ends.
    for (var end = -1; end <= 1; end += 2) {
      for (var s = -3; s <= 3; s++) {
        if (s === 0) continue;
        var sx = r.cx + s * 6.4;
        var z0 = r.cz + end * (hl - 26), z1 = r.cz + end * (hl - 6);
        flatQuadItem(items, [
          [sx - 1.7, y + 0.14, z0], [sx + 1.7, y + 0.14, z0],
          [sx + 1.7, y + 0.14, z1], [sx - 1.7, y + 0.14, z1]
        ], '#e9edf0');
      }
    }
    // Centreline dashes.
    for (var dz = -hl + 60; dz < hl - 50; dz += 56) {
      flatQuadItem(items, [
        [r.cx - 1.1, y + 0.14, r.cz + dz], [r.cx + 1.1, y + 0.14, r.cz + dz],
        [r.cx + 1.1, y + 0.14, r.cz + dz + 30], [r.cx - 1.1, y + 0.14, r.cz + dz + 30]
      ], '#f2f4f6');
    }
    // Edge lights, glowing amber.
    var lights = [];
    for (var lz = -hl; lz <= hl; lz += 65) {
      lights.push([r.cx - hw - 3, y + 1.1, r.cz + lz]);
      lights.push([r.cx + hw + 3, y + 1.1, r.cz + lz]);
    }
    items.push({
      depth: Math.hypot(r.cx - cam.x, r.cz - cam.z) - 2,
      draw: function (ctx) {
        ctx.fillStyle = '#ffd98a';
        lights.forEach(function (p) {
          var s = project(p[0], p[1], p[2]);
          if (!s || s.depth > 2600) return;
          var rad = SKY.clamp(focal * 0.55 / s.depth, 1.1, 4.2);
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    });
    // Hangar, fuel drums and a windsock beside the threshold.
    boxItem(items, r.cx + 95, r.cz + hl - 90, 44, 30, 15, 0,
      '#8fa3ad', '#5d6d7e', r.elevation);
    boxItem(items, r.cx - 82, r.cz + hl - 60, 22, 18, 9, 0.3,
      '#c9b896', '#9c4a38', r.elevation);
    var sockX = r.cx - 58, sockZ = r.cz + hl - 130;
    items.push({
      depth: Math.hypot(sockX - cam.x, sockZ - cam.z),
      draw: function (ctx) {
        var base = project(sockX, r.elevation, sockZ);
        var top = project(sockX, r.elevation + 9, sockZ);
        if (!base || !top) return;
        ctx.strokeStyle = '#e8ecee';
        ctx.lineWidth = Math.max(1, focal * 0.16 / top.depth);
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
        var wave = Math.sin(time * 3.1) * 0.16;
        var tip = project(sockX + 6.5, r.elevation + 8.2 + wave * 3, sockZ + 1.5);
        if (!tip) return;
        ctx.strokeStyle = '#e8762c';
        ctx.lineWidth = Math.max(1.6, focal * 0.5 / top.depth);
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
      }
    });
  }

  // ---- boxes: buildings, hangars ----------------------------------------

  function boxItem(items, x, z, w, d, h, rot, wall, roof, groundY) {
    var dist = Math.hypot(x - cam.x, z - cam.z);
    if (dist > 3400) return;
    var gy = groundY !== undefined ? groundY : SKY.World.heightAt(x, z);
    var cos = Math.cos(rot), sin = Math.sin(rot);
    var corners = [];
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s) {
      var lx = s[0] * w / 2, lz = s[1] * d / 2;
      corners.push([x + lx * cos - lz * sin, z + lx * sin + lz * cos]);
    });
    items.push({
      depth: dist,
      draw: function (ctx) {
        var faces = [];
        for (var i = 0; i < 4; i++) {
          var a = corners[i], b = corners[(i + 1) % 4];
          var midX = (a[0] + b[0]) / 2 - x, midZ = (a[1] + b[1]) / 2 - z;
          var toCamX = cam.x - x, toCamZ = cam.z - z;
          if (midX * toCamX + midZ * toCamZ <= 0) continue;   // back face
          var shadeF = 0.72 + 0.28 * Math.abs(midX) / (w / 2 + d / 2);
          faces.push({
            pts: [toCam(a[0], gy - 1, a[1]), toCam(b[0], gy - 1, b[1]),
                  toCam(b[0], gy + h, b[1]), toCam(a[0], gy + h, a[1])],
            fill: tint(wall, shadeF)
          });
        }
        // Roof slab with a small overhang.
        var roofPts = corners.map(function (c) {
          return toCam(x + (c[0] - x) * 1.09, gy + h, z + (c[1] - z) * 1.09);
        });
        faces.push({ pts: roofPts, fill: roof });
        faces.forEach(function (face) {
          var poly = projectPoly(face.pts);
          if (!poly) return;
          pathFrom(ctx, poly.pts);
          ctx.fillStyle = face.fill;
          ctx.fill();
        });
      }
    });
  }

  var tintCache = {};
  function tint(hex, f) {
    var key = hex + '|' + Math.round(f * 24);
    if (tintCache[key]) return tintCache[key];
    var n = parseInt(hex.slice(1), 16);
    var out = rgb(((n >> 16) & 255) * f, ((n >> 8) & 255) * f, (n & 255) * f);
    tintCache[key] = out;
    return out;
  }

  function buildingItems(items) {
    SKY.World.buildings.forEach(function (b) {
      boxItem(items, b.x, b.z, b.w, b.d, b.h, b.rot, b.wall, b.roof, b.y);
      if (b.spire) {
        items.push({
          depth: Math.hypot(b.x - cam.x, b.z - cam.z) - 1,
          draw: function (ctx) {
            var apex = project(b.x, b.y + b.h + 17, b.z);
            var left = project(b.x - 8, b.y + b.h, b.z);
            var right = project(b.x + 8, b.y + b.h, b.z);
            if (!apex || !left || !right) return;
            ctx.fillStyle = '#546e7a';
            ctx.beginPath();
            ctx.moveTo(left.x, left.y); ctx.lineTo(apex.x, apex.y);
            ctx.lineTo(right.x, right.y); ctx.closePath(); ctx.fill();
          }
        });
      }
    });
  }

  // ---- trees, turbines, boats, lighthouse --------------------------------

  function treeItems(items) {
    var trees = SKY.World.trees;
    for (var i = 0; i < trees.length; i++) {
      var t = trees[i];
      var dx = t.x - cam.x, dz = t.z - cam.z;
      var dist2 = dx * dx + dz * dz;
      if (dist2 > 1750 * 1750) continue;
      (function (t, dist) {
        items.push({
          depth: dist,
          draw: function (ctx) {
            var height = 13 * t.s;
            var base = project(t.x, t.y - 0.5, t.z);
            var mid = project(t.x, t.y + height * 0.55, t.z);
            var top = project(t.x, t.y + height, t.z);
            if (!base || !top) return;
            var wBase = focal * 3.4 * t.s / base.depth;
            var wMid = focal * 2.3 * t.s / base.depth;
            if (wBase < 0.7) return;
            var dark = t.seed > 0.5 ? '#2e5d3a' : '#38684a';
            ctx.fillStyle = '#5a4632';
            ctx.fillRect(base.x - wBase * 0.08, mid.y, wBase * 0.16, base.y - mid.y);
            ctx.fillStyle = dark;
            ctx.beginPath();
            ctx.moveTo(base.x - wBase, base.y - (base.y - mid.y) * 0.35);
            ctx.lineTo(base.x, mid.y - (mid.y - top.y) * 0.4);
            ctx.lineTo(base.x + wBase, base.y - (base.y - mid.y) * 0.35);
            ctx.closePath(); ctx.fill();
            ctx.beginPath();
            ctx.moveTo(mid.x - wMid, mid.y);
            ctx.lineTo(top.x, top.y);
            ctx.lineTo(mid.x + wMid, mid.y);
            ctx.closePath(); ctx.fill();
          }
        });
      })(t, Math.sqrt(dist2));
    }
  }

  function turbineItems(items, time) {
    SKY.World.turbines.forEach(function (tb) {
      var dist = Math.hypot(tb.x - cam.x, tb.z - cam.z);
      if (dist > 4200) return;
      items.push({
        depth: dist,
        draw: function (ctx) {
          var base = project(tb.x, tb.y, tb.z);
          var hub = project(tb.x, tb.y + 52, tb.z);
          if (!base || !hub) return;
          ctx.strokeStyle = '#eef2f4';
          ctx.lineWidth = Math.max(1, focal * 1.1 / hub.depth);
          ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
          var bladeLen = focal * 24 / hub.depth;
          ctx.lineWidth = Math.max(1, focal * 0.55 / hub.depth);
          for (var k = 0; k < 3; k++) {
            var ang = time * 1.5 + tb.phase + k * Math.PI * 2 / 3;
            ctx.beginPath();
            ctx.moveTo(hub.x, hub.y);
            ctx.lineTo(hub.x + Math.cos(ang) * bladeLen,
                       hub.y + Math.sin(ang) * bladeLen);
            ctx.stroke();
          }
          ctx.fillStyle = '#dfe6ea';
          ctx.beginPath(); ctx.arc(hub.x, hub.y, Math.max(1.2, bladeLen * 0.07), 0, 6.29); ctx.fill();
        }
      });
    });
  }

  function boatItems(items, time) {
    SKY.World.boats.forEach(function (boat) {
      var dist = Math.hypot(boat.x - cam.x, boat.z - cam.z);
      if (dist > 3200) return;
      items.push({
        depth: dist,
        draw: function (ctx) {
          var bob = Math.sin(time * 1.3 + boat.seed * 9) * 0.35;
          var cos = Math.cos(boat.rot), sin = Math.sin(boat.rot);
          function pt(lx, ly, lz) {
            return project(boat.x + lx * cos - lz * sin, ly + bob,
                           boat.z + lx * sin + lz * cos);
          }
          var bow = pt(9, 1.6, 0), sternL = pt(-8, 1.6, -3.4), sternR = pt(-8, 1.6, 3.4);
          var keel = pt(0, -0.4, 0);
          if (!bow || !sternL || !sternR || !keel) return;
          ctx.fillStyle = boat.seed > 0.5 ? '#a33f32' : '#31597a';
          ctx.beginPath();
          ctx.moveTo(sternL.x, sternL.y); ctx.lineTo(bow.x, bow.y);
          ctx.lineTo(sternR.x, sternR.y); ctx.lineTo(keel.x, keel.y);
          ctx.closePath(); ctx.fill();
          var mastTop = pt(1, 15, 0), mastBase = pt(1, 1.8, 0);
          if (!mastTop || !mastBase) return;
          ctx.strokeStyle = '#6b543c';
          ctx.lineWidth = Math.max(1, focal * 0.22 / mastBase.depth);
          ctx.beginPath(); ctx.moveTo(mastBase.x, mastBase.y);
          ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
          if (boat.sail) {
            var clew = pt(-7.5, 2.6, 0);
            if (!clew) return;
            ctx.fillStyle = 'rgba(250,247,238,0.95)';
            ctx.beginPath();
            ctx.moveTo(mastTop.x, mastTop.y); ctx.lineTo(mastBase.x, mastBase.y);
            ctx.lineTo(clew.x, clew.y); ctx.closePath(); ctx.fill();
          }
        }
      });
    });
  }

  function lighthouseItem(items, time) {
    var lh = SKY.World.lighthouse;
    var groundY = Math.max(SKY.World.heightAt(lh.x, lh.z), 2);
    var dist = Math.hypot(lh.x - cam.x, lh.z - cam.z);
    items.push({
      depth: dist,
      draw: function (ctx) {
        var bands = 5;
        for (var i = 0; i < bands; i++) {
          var y0 = groundY + lh.height * i / bands;
          var y1 = groundY + lh.height * (i + 1) / bands;
          var r0 = 5.2 - i * 0.45, r1 = 5.2 - (i + 1) * 0.45;
          var a = project(lh.x - r0, y0, lh.z), b = project(lh.x + r0, y0, lh.z);
          var c = project(lh.x + r1, y1, lh.z), d = project(lh.x - r1, y1, lh.z);
          if (!a || !b || !c || !d) return;
          ctx.fillStyle = i % 2 ? '#c33d2e' : '#f4f1e8';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
          ctx.closePath(); ctx.fill();
        }
        var lamp = project(lh.x, groundY + lh.height + 3.4, lh.z);
        if (!lamp) return;
        var pulse = 0.55 + 0.45 * Math.sin(time * 2.2);
        var glow = ctx.createRadialGradient(lamp.x, lamp.y, 1, lamp.x, lamp.y, 46);
        glow.addColorStop(0, 'rgba(255,240,180,' + (0.85 * pulse) + ')');
        glow.addColorStop(1, 'rgba(255,240,180,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 46, 0, 6.29); ctx.fill();
        ctx.fillStyle = '#33393f';
        var wLamp = Math.max(3, focal * 3.4 / lamp.depth);
        ctx.fillRect(lamp.x - wLamp / 2, lamp.y - wLamp * 0.7, wLamp, wLamp * 0.8);
      }
    });
  }

  // ---- target rings -------------------------------------------------------

  // status: 'next' | 'future' | 'passed'
  function ringItem(items, ring, status, time) {
    var dist = Math.hypot(ring.x - cam.x, ring.y - cam.y, ring.z - cam.z);
    if (dist > 5200) return;
    var heading = SKY.rad(ring.heading);
    // Ring plane faces the direction of travel: basis right + up.
    var rx = Math.cos(heading), rz = Math.sin(heading);
    var pts = [];
    var SEG = 40;
    for (var i = 0; i <= SEG; i++) {
      var a = i / SEG * Math.PI * 2;
      var lx = Math.cos(a) * ring.radius;
      var ly = Math.sin(a) * ring.radius;
      pts.push(toCam(ring.x + rx * lx, ring.y + ly, ring.z + rz * lx));
    }
    items.push({
      depth: dist,
      draw: function (ctx) {
        var screen = [];
        for (var i = 0; i < pts.length; i++) {
          if (pts[i].z < 3) { screen = null; break; }
          screen.push([W / 2 + pts[i].x / pts[i].z * focal,
                       H / 2 - pts[i].y / pts[i].z * focal]);
        }
        if (!screen) return;
        var pulse = status === 'next' ? 0.5 + 0.5 * Math.sin(time * 4.2) : 0;
        var core, glowCol, fillCol;
        if (status === 'next') {
          core = '#ffd23e'; glowCol = 'rgba(255,170,30,' + (0.35 + pulse * 0.3) + ')';
          fillCol = 'rgba(255,205,60,' + (0.10 + pulse * 0.08) + ')';
        } else if (status === 'passed') {
          core = 'rgba(110,230,150,0.75)'; glowCol = 'rgba(80,220,140,0.16)';
          fillCol = 'rgba(110,230,150,0.05)';
        } else {
          core = 'rgba(120,220,255,0.8)'; glowCol = 'rgba(90,200,255,0.18)';
          fillCol = 'rgba(120,220,255,0.05)';
        }
        // Translucent membrane so the gate reads as a target, not a hoop.
        ctx.beginPath();
        screen.forEach(function (p, idx) {
          if (idx === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        });
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();
        var width = SKY.clamp(focal * 1.5 / dist, 2, 15);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = glowCol;
        ctx.lineWidth = width * 2.6;
        ctx.stroke();
        ctx.strokeStyle = core;
        ctx.lineWidth = width;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = Math.max(1, width * 0.32);
        ctx.stroke();
        // Chevrons on the next gate point the way through.
        if (status === 'next') {
          var centre = project(ring.x, ring.y, ring.z);
          if (centre) {
            var s = SKY.clamp(focal * 7 / dist, 6, 34) * (1 + pulse * 0.18);
            ctx.strokeStyle = 'rgba(255,210,62,0.95)';
            ctx.lineWidth = Math.max(2, s * 0.16);
            for (var k = -1; k <= 1; k++) {
              var cy = centre.y + k * s * 0.85;
              ctx.beginPath();
              ctx.moveTo(centre.x - s * 0.62, cy - s * 0.34);
              ctx.lineTo(centre.x, cy + s * 0.3);
              ctx.lineTo(centre.x + s * 0.62, cy - s * 0.34);
              ctx.stroke();
            }
          }
        }
      }
    });
    // Beacon pillar under the next gate so it can be found from afar.
    if (status === 'next') {
      var groundY = Math.max(SKY.World.heightAt(ring.x, ring.z), 0);
      items.push({
        depth: dist + 4,
        draw: function (ctx) {
          var top = project(ring.x, ring.y - ring.radius * 0.4, ring.z);
          var bot = project(ring.x, groundY, ring.z);
          if (!top || !bot) return;
          var grad = ctx.createLinearGradient(0, top.y, 0, bot.y);
          grad.addColorStop(0, 'rgba(255,205,60,0.34)');
          grad.addColorStop(1, 'rgba(255,205,60,0.02)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = SKY.clamp(focal * 5 / dist, 2, 26);
          ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(bot.x, bot.y); ctx.stroke();
        }
      });
    }
  }

  // ---- particles ----------------------------------------------------------

  var particles = [];
  function spawnParticle(p) {
    if (particles.length > 420) particles.splice(0, particles.length - 420);
    particles.push(p);
  }
  function updateParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy += (p.gravity || 0) * dt;
      p.vx *= (1 - (p.drag || 0) * dt);
      p.vz *= (1 - (p.drag || 0) * dt);
    }
  }
  function particleItems(items) {
    particles.forEach(function (p) {
      var dist = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
      items.push({
        depth: dist - 1,
        draw: function (ctx) {
          var s = project(p.x, p.y, p.z);
          if (!s) return;
          var t = p.life / p.maxLife;
          var rad = Math.max(0.8, focal * p.size * (p.grow ? (1.6 - t) : 1) / s.depth);
          ctx.globalAlpha = Math.min(1, t * 1.6) * (p.alpha || 0.8);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      });
    });
  }

  // ---- the aeroplane sprite ------------------------------------------------
  //
  // Drawn in screen space at the projected position, rolled by the
  // bank the camera did not absorb. A high-wing courier monoplane in
  // cream and crimson: wing with deflecting ailerons, glass canopy,
  // striped fin with registration, blurred propeller, nav lights.

  function drawPlane(ctx, plane, controls, time) {
    var pos = project(plane.x, plane.y, plane.z);
    if (!pos) return;
    var scale = focal / pos.depth;              // pixels per metre
    var relRoll = plane.roll - cam.roll;
    ctx.save();
    ctx.translate(pos.x, pos.y + Math.sin(plane.pitch) * scale * 2.2);
    ctx.rotate(relRoll);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';

    var cream = '#f3ead6', crimson = '#b33a2e', teal = '#1f6f78';
    var outline = 'rgba(43,38,34,0.55)';
    function poly(points, fill, stroke) {
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (var i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke !== false) {
        ctx.strokeStyle = outline;
        ctx.lineWidth = 0.09;
        ctx.stroke();
      }
    }

    // Propeller blur disc at the nose (seen over the cowling).
    var propR = 1.55;
    ctx.fillStyle = 'rgba(60,58,60,0.20)';
    ctx.beginPath();
    ctx.ellipse(0, -3.55, propR, propR * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,66,66,0.35)';
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.ellipse(0, -3.55, propR, propR * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Two blade ghosts sweeping the disc.
    ctx.strokeStyle = 'rgba(48,44,44,0.5)';
    ctx.lineWidth = 0.24;
    for (var bl = 0; bl < 2; bl++) {
      var ba = plane.propAngle + bl * Math.PI;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ba) * -propR * 0.92, -3.55 + Math.sin(ba) * -propR * 0.86);
      ctx.lineTo(Math.cos(ba) * propR * 0.92, -3.55 + Math.sin(ba) * propR * 0.86);
      ctx.stroke();
    }

    // Main wing (behind the fuselage from this angle, tips crimson).
    var ail = (controls ? controls.roll : 0) * 0.34;
    poly([[-6.4, -0.55], [-1.05, -1.5], [1.05, -1.5], [6.4, -0.55],
          [6.55, 0.28], [1.0, -0.28], [-1.0, -0.28], [-6.55, 0.28]], cream);
    poly([[-6.4, -0.55], [-5.15, -0.82], [-5.05, 0.1], [-6.55, 0.28]], crimson);
    poly([[6.4, -0.55], [5.15, -0.82], [5.05, 0.1], [6.55, 0.28]], crimson);
    // Ailerons deflect against each other.
    poly([[-5.0, 0.08], [-2.6, -0.2 + ail], [-2.6, 0.42 + ail], [-5.0, 0.34]], teal);
    poly([[5.0, 0.08], [2.6, -0.2 - ail], [2.6, 0.42 - ail], [5.0, 0.34]], teal);
    // Wing struts down to the fuselage.
    ctx.strokeStyle = 'rgba(90,80,70,0.8)';
    ctx.lineWidth = 0.11;
    ctx.beginPath();
    ctx.moveTo(-3.4, -0.5); ctx.lineTo(-0.55, 0.9);
    ctx.moveTo(3.4, -0.5); ctx.lineTo(0.55, 0.9);
    ctx.stroke();

    // Tailplane and elevator.
    var elev = (controls ? controls.pitch : 0) * 0.3;
    poly([[-2.5, 3.55], [-0.5, 3.15], [0.5, 3.15], [2.5, 3.55],
          [2.55, 4.05], [0.45, 3.8], [-0.45, 3.8], [-2.55, 4.05]], cream);
    poly([[-2.5, 3.55], [-1.85, 3.42], [-1.82, 3.95], [-2.55, 4.05]], crimson);
    poly([[2.5, 3.55], [1.85, 3.42], [1.82, 3.95], [2.55, 4.05]], crimson);
    poly([[-1.7, 3.9], [1.7, 3.9], [1.7, 4.22 + elev], [-1.7, 4.22 + elev]], teal);

    // Fuselage: nose cowling, cabin, tapering tail cone.
    poly([[-0.62, -3.5], [0.62, -3.5], [0.78, -1.9], [0.72, 0.4],
          [0.42, 2.6], [0.2, 4.05], [-0.2, 4.05], [-0.42, 2.6],
          [-0.72, 0.4], [-0.78, -1.9]], cream);
    // Crimson cheatline along the spine.
    poly([[-0.2, -3.5], [0.2, -3.5], [0.24, 0.6], [0.12, 3.2],
          [-0.12, 3.2], [-0.24, 0.6]], crimson, false);
    // Cowling intakes and spinner.
    ctx.fillStyle = '#3a3f44';
    ctx.beginPath(); ctx.ellipse(-0.36, -3.42, 0.17, 0.12, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.36, -3.42, 0.17, 0.12, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = crimson;
    ctx.beginPath(); ctx.ellipse(0, -3.62, 0.24, 0.3, 0, 0, 6.29); ctx.fill();

    // Glass canopy with a sky highlight.
    var canopy = ctx.createLinearGradient(-0.6, -2.2, 0.6, -0.4);
    canopy.addColorStop(0, '#9fd4e8');
    canopy.addColorStop(0.45, '#3d7ea6');
    canopy.addColorStop(1, '#1d4258');
    poly([[-0.58, -2.05], [0.58, -2.05], [0.64, -0.95], [0.4, -0.35],
          [-0.4, -0.35], [-0.64, -0.95]], canopy);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    poly([[-0.44, -1.95], [-0.12, -1.95], [-0.2, -0.8], [-0.48, -0.85]],
      'rgba(255,255,255,0.45)', false);

    // Fin with stripes and registration.
    poly([[-0.13, 2.2], [0.13, 2.2], [0.16, 4.15], [-0.16, 4.15]], crimson);
    poly([[-0.14, 3.3], [0.14, 3.3], [0.15, 3.62], [-0.15, 3.62]], cream, false);
    ctx.fillStyle = '#fff6e0';
    ctx.font = '700 0.52px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.save();
    ctx.translate(0, 3.05);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('SKY-7', 0, 0.18);
    ctx.restore();

    // Fixed gear legs and wheel spats.
    ctx.strokeStyle = 'rgba(70,64,58,0.9)';
    ctx.lineWidth = 0.13;
    ctx.beginPath();
    ctx.moveTo(-0.55, 0.15); ctx.lineTo(-1.15, 1.05);
    ctx.moveTo(0.55, 0.15); ctx.lineTo(1.15, 1.05);
    ctx.stroke();
    poly([[-1.42, 0.78], [-0.88, 0.78], [-0.82, 1.42], [-1.48, 1.42]], crimson);
    poly([[0.88, 0.78], [1.42, 0.78], [1.48, 1.42], [0.82, 1.42]], crimson);

    // Navigation lights: red port, green starboard, white strobe.
    var strobe = (time % 1.1) < 0.07;
    function light(x, y, color, r) {
      var g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 6.29); ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
    }
    light(-6.5, -0.12, '#ff4b3e', 0.15);
    light(6.5, -0.12, '#3eff7a', 0.15);
    if (strobe) light(0, 4.2, '#ffffff', 0.17);

    ctx.restore();
  }

  function planeShadowItem(items, plane) {
    var groundY = Math.max(SKY.World.heightAt(plane.x, plane.z), 0);
    var agl = plane.y - groundY;
    if (agl > 420) return;
    items.push({
      depth: Math.hypot(plane.x - cam.x, plane.z - cam.z) - 3,
      draw: function (ctx) {
        var s = project(plane.x + agl * 0.32, groundY + 0.4, plane.z + agl * 0.2);
        if (!s) return;
        var scale = focal / s.depth;
        var alpha = SKY.clamp(0.42 - agl / 900, 0.05, 0.42);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(-plane.heading + cam.heading);
        ctx.fillStyle = 'rgba(20,34,30,' + alpha + ')';
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.2 * scale, 3.6 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
  }

  // ---- scene assembly -------------------------------------------------------

  // state: { plane, controls, ringStates: ['next'|'future'|'passed'],
  //          orbitAngle (title screen) or null, hidePlane }
  function drawScene(ctx, state, time) {
    placeCamera(state.plane, state.orbitAngle);
    drawSky(ctx, time);

    var items = [];
    SKY.World.clouds.forEach(function (cloud) {
      var item = cloudDrawItem(cloud, time);
      if (item) items.push(item);
    });
    terrainItems(items, time);
    runwayItems(items, time);
    buildingItems(items);
    treeItems(items);
    turbineItems(items, time);
    boatItems(items, time);
    lighthouseItem(items, time);
    SKY.World.ringCourse.forEach(function (ring, i) {
      ringItem(items, ring, state.ringStates[i], time);
    });
    if (!state.hidePlane) planeShadowItem(items, state.plane);
    particleItems(items);

    items.sort(function (a, b) { return b.depth - a.depth; });
    for (var i = 0; i < items.length; i++) items[i].draw(ctx);

    if (!state.hidePlane) drawPlane(ctx, state.plane, state.controls, time);
  }

  return {
    resize: resize,
    drawScene: drawScene,
    project: project,
    spawnParticle: spawnParticle,
    updateParticles: updateParticles,
    clearParticles: function () { particles = []; },
    viewSize: function () { return { w: W, h: H, focal: focal }; },
    camera: function () { return cam; }
  };
})();
