// Skylark Courier — deterministic randomness and value noise.
//
// Everything in the world (terrain, town, trees, clouds) is derived from
// one seed through the helpers in this file, so a given seed always
// builds the same island and screenshot staging is reproducible.
'use strict';

var SKY = window.SKY = window.SKY || {};

// mulberry32: small, fast, good enough for scenery placement.
SKY.makeRng = function (seed) {
  var a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// Integer lattice hash -> [0, 1). Stable across runs and browsers.
SKY.hash2 = function (ix, iz, seed) {
  var h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) +
          Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function smoothStep(t) { return t * t * (3 - 2 * t); }

// Bilinear value noise at world scale `cell` metres, output [0, 1).
SKY.valueNoise = function (x, z, cell, seed) {
  var gx = x / cell, gz = z / cell;
  var ix = Math.floor(gx), iz = Math.floor(gz);
  var fx = smoothStep(gx - ix), fz = smoothStep(gz - iz);
  var a = SKY.hash2(ix, iz, seed);
  var b = SKY.hash2(ix + 1, iz, seed);
  var c = SKY.hash2(ix, iz + 1, seed);
  var d = SKY.hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
};

// Fractal Brownian motion: stacked octaves of value noise, output [0, 1).
SKY.fbm = function (x, z, baseCell, octaves, seed) {
  var sum = 0, amp = 0.5, norm = 0, cell = baseCell;
  for (var i = 0; i < octaves; i++) {
    sum += amp * SKY.valueNoise(x, z, cell, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    cell *= 0.5;
  }
  return sum / norm;
};

// Ridged noise for mountain crests: sharp where the noise crosses 0.5.
SKY.ridge = function (x, z, baseCell, octaves, seed) {
  var sum = 0, amp = 0.55, norm = 0, cell = baseCell;
  for (var i = 0; i < octaves; i++) {
    var n = 1 - Math.abs(2 * SKY.valueNoise(x, z, cell, seed + i * 57) - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    cell *= 0.48;
  }
  return sum / norm;
};

SKY.clamp = function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); };
SKY.lerp = function (a, b, t) { return a + (b - a) * t; };
SKY.smooth = function (a, b, v) {
  var t = SKY.clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
SKY.deg = function (rad) { return rad * 180 / Math.PI; };
SKY.rad = function (deg) { return deg * Math.PI / 180; };

// Shortest signed angle from a to b, in radians, wrapped to (-PI, PI].
SKY.angleDelta = function (a, b) {
  var d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
