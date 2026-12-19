// Skylark Courier — the island of Gullwater Bay.
//
// One analytic heightfield drives everything: the rendered mesh, the
// collision check and the altimeter all call heightAt(), so what you
// see is exactly what you can hit. Coordinates are metres: +x east,
// +z south, +y up, sea level y = 0. Heading 0 is north (-z).
'use strict';

var SKY = window.SKY;

SKY.World = (function () {
  var seed = 20261219;

  // The airstrip sits on the flat south-east shore, pointing north so a
  // departure climbs straight over the bay toward the first ring.
  var runway = {
    cx: 350, cz: 1500,          // centre
    length: 780, width: 48,
    elevation: 8,
    heading: 0                  // radians, north
  };

  var town = { cx: 1020, cz: 980, radius: 430 };
  var lake = { cx: -420, cz: -430, radius: 330 };
  var lighthouse = { x: -1780, z: 620, height: 46 };

  // The courier route: ten gates loop the island anti-clockwise and the
  // last one lines up with the runway for the landing. heading is the
  // direction of travel through the gate, in degrees.
  var ringCourse = [
    { x: 350,   y: 248, z: 620,   heading: 0,   radius: 42 },
    { x: -260,  y: 338, z: 120,   heading: 318, radius: 42 },
    { x: -1080, y: 395, z: -380,  heading: 302, radius: 40 },
    { x: -1520, y: 315, z: -1180, heading: 348, radius: 40 },
    { x: -720,  y: 475, z: -1780, heading: 62,  radius: 40 },
    { x: 380,   y: 535, z: -1680, heading: 92,  radius: 40 },
    { x: 1280,  y: 395, z: -980,  heading: 138, radius: 40 },
    { x: 1640,  y: 275, z: -80,   heading: 182, radius: 40 },
    { x: 1420,  y: 225, z: 940,   heading: 198, radius: 38 },
    { x: 350,   y: 150, z: 2480,  heading: 0,   radius: 38 }
  ];

  var buildings = [];
  var trees = [];
  var clouds = [];
  var turbines = [];
  var boats = [];

  // ---- terrain height -------------------------------------------------

  function rawHeight(x, z) {
    // Slightly elliptical island, longer north-south.
    var d = Math.sqrt(x * x * 0.86 + z * z);
    var fall = SKY.smooth(2750, 950, d);            // 1 inland, 0 at sea
    var coast = SKY.fbm(x, z, 1500, 3, seed + 7);   // wobbly shoreline
    fall = SKY.clamp(fall + (coast - 0.5) * 0.55 * (1 - fall), 0, 1);

    // Peaks gather in the north-west; the south-east stays gentle.
    var peakBias = SKY.clamp(0.5 - x / 4200 - z / 2600, 0.05, 1);
    var crest = SKY.ridge(x, z, 1250, 4, seed + 21);
    var hills = SKY.fbm(x, z, 620, 4, seed + 33);

    var land = 24 + hills * 118 + Math.pow(crest, 1.7) * 650 * peakBias;
    var h = -30 + fall * (land + 30);

    // A still mountain lake west of the peaks.
    var dl = Math.hypot(x - lake.cx, z - lake.cz);
    var lakeBlend = SKY.smooth(lake.radius, lake.radius * 0.45, dl);
    h = SKY.lerp(h, -2.5, lakeBlend * 0.96);

    // Flatten the town bench above the harbour.
    var dt = Math.hypot(x - town.cx, z - town.cz);
    var townBlend = SKY.smooth(town.radius, town.radius * 0.4, dt);
    h = SKY.lerp(h, 14 + hills * 10, townBlend * 0.9);

    // Grade the airstrip: a level bench with soft shoulders.
    var rx = Math.abs(x - runway.cx);
    var rz = Math.abs(z - runway.cz);
    var stripX = SKY.smooth(runway.width * 3.4, runway.width * 0.75, rx);
    var stripZ = SKY.smooth(runway.length * 0.72, runway.length * 0.52, rz);
    h = SKY.lerp(h, runway.elevation, Math.min(stripX, stripZ));

    // Keep the lighthouse rock just above the surf.
    var dh = Math.hypot(x - lighthouse.x, z - lighthouse.z);
    h = SKY.lerp(h, 9, SKY.smooth(190, 60, dh) * 0.92);

    return h;
  }

  function heightAt(x, z) { return rawHeight(x, z); }

  // Surface normal by central differences, for shading and slope tests.
  function normalAt(x, z) {
    var e = 14;
    var hl = rawHeight(x - e, z), hr = rawHeight(x + e, z);
    var hd = rawHeight(x, z - e), hu = rawHeight(x, z + e);
    var nx = hl - hr, nz = hd - hu, ny = 2 * e;
    var len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  function onRunway(x, z, margin) {
    margin = margin || 0;
    return Math.abs(x - runway.cx) <= runway.width / 2 + margin &&
           Math.abs(z - runway.cz) <= runway.length / 2 + margin;
  }

  // ---- scenery placement (seeded, built once per seed) ----------------

  function buildScenery() {
    var rng = SKY.makeRng(seed ^ 0x9e3779b9);
    buildings = []; trees = []; clouds = []; turbines = []; boats = [];

    // Gullwater town: jittered street grid of cottages and warehouses.
    for (var gx = -6; gx <= 6; gx++) {
      for (var gz = -6; gz <= 6; gz++) {
        if (rng() < 0.34) continue;
        var bx = town.cx + gx * 58 + (rng() - 0.5) * 26;
        var bz = town.cz + gz * 58 + (rng() - 0.5) * 26;
        var bh = rawHeight(bx, bz);
        if (bh < 3 || bh > 60 || onRunway(bx, bz, 90)) continue;
        var tall = rng() < 0.14;
        buildings.push({
          x: bx, z: bz, y: bh,
          w: 15 + rng() * 15, d: 15 + rng() * 15,
          h: tall ? 30 + rng() * 26 : 9 + rng() * 11,
          rot: (rng() - 0.5) * 0.5,
          wall: ['#e8dcc4', '#dfc9a8', '#cfd8dc', '#e6cdb8', '#d9e2c8'][Math.floor(rng() * 5)],
          roof: ['#9c4a38', '#7a4a3a', '#546e7a', '#8d5a44'][Math.floor(rng() * 4)],
          seed: rng()
        });
      }
    }
    // A church spire and a water tower give the town a skyline.
    buildings.push({ x: town.cx - 40, z: town.cz - 30, y: rawHeight(town.cx - 40, town.cz - 30),
      w: 20, d: 34, h: 26, rot: 0.2, wall: '#f2ead8', roof: '#5d6d7e', spire: true, seed: 0.5 });
    buildings.push({ x: town.cx + 210, z: town.cz + 150, y: rawHeight(town.cx + 210, town.cz + 150),
      w: 16, d: 16, h: 34, rot: 0, wall: '#b8c4c9', roof: '#7a4a3a', tower: true, seed: 0.7 });

    // Pine forest where the slopes are kind and the noise says woodland.
    var attempts = 0;
    while (trees.length < 1500 && attempts < 9000) {
      attempts++;
      var tx = (rng() - 0.5) * 4800;
      var tz = (rng() - 0.5) * 5200;
      var th = rawHeight(tx, tz);
      if (th < 12 || th > 310) continue;
      if (onRunway(tx, tz, 70)) continue;
      if (Math.hypot(tx - town.cx, tz - town.cz) < 300) continue;
      if (SKY.fbm(tx, tz, 480, 2, seed + 91) < 0.46) continue;
      trees.push({ x: tx, z: tz, y: th, s: 0.75 + rng() * 0.9, seed: rng() });
    }

    // Wind turbines along the east ridge.
    var turbineSpots = [[1330, -520], [1470, -300], [1520, -60], [1460, 190]];
    for (var i = 0; i < turbineSpots.length; i++) {
      var wx = turbineSpots[i][0], wz = turbineSpots[i][1];
      turbines.push({ x: wx, z: wz, y: Math.max(rawHeight(wx, wz), 4), phase: rng() * 6.28 });
    }

    // Fishing boats moored off the harbour and one under sail.
    for (var b = 0; b < 9; b++) {
      var boatX = town.cx + 330 + rng() * 260;
      var boatZ = town.cz - 220 + rng() * 520;
      boats.push({ x: boatX, z: boatZ, rot: rng() * 6.28, sail: b === 0, seed: rng() });
    }

    // Cumulus drifting in from the west.
    for (var c = 0; c < 44; c++) {
      clouds.push({
        x: (rng() - 0.5) * 9000,
        y: 640 + rng() * 380,
        z: (rng() - 0.5) * 9000,
        r: 130 + rng() * 230,
        puffs: 4 + Math.floor(rng() * 4),
        seed: rng()
      });
    }
  }

  function reset(newSeed) {
    seed = newSeed >>> 0;
    buildScenery();
  }

  buildScenery();

  return {
    reset: reset,
    get seed() { return seed; },
    runway: runway,
    town: town,
    lake: lake,
    lighthouse: lighthouse,
    ringCourse: ringCourse,
    get buildings() { return buildings; },
    get trees() { return trees; },
    get clouds() { return clouds; },
    get turbines() { return turbines; },
    get boats() { return boats; },
    heightAt: heightAt,
    normalAt: normalAt,
    onRunway: onRunway
  };
})();
