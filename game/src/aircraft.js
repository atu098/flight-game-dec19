// Skylark Courier — the aeroplane and how it flies.
//
// A forgiving arcade model with honest ingredients: throttle drives
// thrust against drag, pitch trades speed for height, bank turns the
// nose, and slow flight stalls. State is plain data; step() advances
// it by dt seconds given the pilot's control inputs.
'use strict';

var SKY = window.SKY;

SKY.Aircraft = (function () {
  var STALL_SPEED = 26;        // m/s, below this the wing gives up
  var MAX_SPEED = 118;         // m/s in a dive, drag limited
  var GRAVITY = 9.81;

  function create() {
    return {
      x: 0, y: 0, z: 0,          // position, metres
      heading: 0,                // radians, 0 = north, clockwise
      pitch: 0,                  // radians, nose up positive
      roll: 0,                   // radians, right wing down positive
      speed: 0,                  // m/s along the flight path
      throttle: 0,               // 0..1
      verticalSpeed: 0,          // m/s, derived each step
      gForce: 1,
      stalled: false,
      onGround: true,
      propAngle: 0,
      gearDown: true
    };
  }

  // Park at the south threshold, ready to roll north.
  function placeOnRunway(plane) {
    var r = SKY.World.runway;
    plane.x = r.cx;
    plane.z = r.cz + r.length / 2 - 60;
    plane.y = r.elevation + 1.6;
    plane.heading = 0;
    plane.pitch = 0;
    plane.roll = 0;
    plane.speed = 0;
    plane.throttle = 0;
    plane.onGround = true;
    plane.stalled = false;
  }

  function placeInFlight(plane, x, y, z, headingDeg, speed, pitchDeg, rollDeg) {
    plane.x = x; plane.y = y; plane.z = z;
    plane.heading = SKY.rad(headingDeg);
    plane.pitch = SKY.rad(pitchDeg || 0);
    plane.roll = SKY.rad(rollDeg || 0);
    plane.speed = speed;
    plane.throttle = 0.72;
    plane.onGround = false;
    plane.stalled = false;
  }

  // controls: { pitch: -1..1 (pull up positive), roll: -1..1,
  //             throttleDelta: per-second change, brake: bool }
  function step(plane, controls, dt) {
    plane.throttle = SKY.clamp(
      plane.throttle + controls.throttleDelta * dt, 0, 1);
    plane.propAngle += dt * (4 + plane.throttle * 46);

    var authority = SKY.clamp(plane.speed / 46, 0, 1);   // control feel
    var wasOnGround = plane.onGround;

    if (plane.onGround) {
      // Rolling: steering by rudder, lift only once fast enough.
      plane.roll = SKY.lerp(plane.roll, 0, dt * 4);
      plane.heading += controls.roll * dt * 0.55 *
        SKY.clamp(plane.speed / 22, 0, 1);
      var groundAccel = plane.throttle * 7.2 - plane.speed * 0.028 -
        (controls.brake ? 6.5 : 0);
      plane.speed = Math.max(0, plane.speed + groundAccel * dt);
      if (controls.pitch > 0.25 && plane.speed > STALL_SPEED + 7) {
        plane.pitch = Math.min(plane.pitch + dt * 0.5, SKY.rad(13));
        if (plane.pitch > SKY.rad(6)) plane.onGround = false;
      } else {
        plane.pitch = SKY.lerp(plane.pitch, SKY.rad(1.5), dt * 3);
      }
    } else {
      // Bank: ailerons roll, the wing slowly self-levels.
      var targetRoll = controls.roll * SKY.rad(62);
      plane.roll += (targetRoll - plane.roll) *
        Math.min(1, dt * (2.6 + authority * 2.2));
      if (Math.abs(controls.roll) < 0.05) {
        plane.roll = SKY.lerp(plane.roll, 0, dt * 0.55);
      }

      // Pitch: elevator, with a gentle pull toward level flight.
      var pitchRate = controls.pitch * SKY.rad(38) * (0.35 + authority);
      plane.pitch += pitchRate * dt;
      if (Math.abs(controls.pitch) < 0.05) {
        plane.pitch = SKY.lerp(plane.pitch, 0, dt * 0.5);
      }
      plane.pitch = SKY.clamp(plane.pitch, SKY.rad(-52), SKY.rad(38));

      // Coordinated turn from bank; steeper bank, faster turn.
      var turnRate = GRAVITY * Math.tan(SKY.clamp(plane.roll, -1.25, 1.25)) /
        Math.max(plane.speed, 24);
      plane.heading += turnRate * dt * authority;

      // Energy: thrust - drag - gravity along the flight path.
      var thrust = plane.throttle * 9.4;
      var drag = 0.0019 * plane.speed * plane.speed +
        Math.abs(Math.sin(plane.roll)) * 1.1 +
        (controls.brake ? 3.2 : 0);
      var accel = thrust - drag - GRAVITY * Math.sin(plane.pitch) * 0.92;
      plane.speed = SKY.clamp(plane.speed + accel * dt, 8, MAX_SPEED);

      // Stall: nose drops, lift fades, the aeroplane mushes downward.
      plane.stalled = plane.speed < STALL_SPEED;
      if (plane.stalled) {
        plane.pitch = SKY.lerp(plane.pitch, SKY.rad(-16), dt * 1.6);
      }
      plane.gForce = 1 / Math.max(Math.cos(plane.roll), 0.35) +
        controls.pitch * authority * 0.9;
    }

    // Integrate position along heading and pitch.
    var horiz = Math.cos(plane.pitch) * plane.speed;
    var sink = plane.stalled && !plane.onGround ? -7.5 : 0;
    var vy = Math.sin(plane.pitch) * plane.speed + sink;
    if (plane.onGround) vy = 0;
    plane.x += Math.sin(plane.heading) * horiz * dt;
    plane.z += -Math.cos(plane.heading) * horiz * dt;
    plane.y += vy * dt;
    plane.verticalSpeed = vy;

    // Soft ceiling and world edge keep the courier near the island.
    if (plane.y > 1150) { plane.y = 1150; plane.pitch = Math.min(plane.pitch, 0); }
    var edge = Math.hypot(plane.x, plane.z);
    if (edge > 4600) {
      var push = (edge - 4600) / edge;
      plane.x -= plane.x * push;
      plane.z -= plane.z * push;
    }
    return wasOnGround;
  }

  // Judge a touchdown: gentle, aligned and on the strip is a landing;
  // anything else at ground contact is a crash. Returns a verdict
  // string, or null while still airborne.
  function touchdownVerdict(plane) {
    var ground = SKY.World.heightAt(plane.x, plane.z);
    var surface = Math.max(ground, 0);
    if (plane.y > surface + 1.7) return null;
    var onStrip = SKY.World.onRunway(plane.x, plane.z, 6);
    var headingError = Math.abs(SKY.angleDelta(plane.heading, 0));
    var headingErrorSouth = Math.abs(SKY.angleDelta(plane.heading, Math.PI));
    var aligned = Math.min(headingError, headingErrorSouth) < SKY.rad(24);
    var gentle = plane.verticalSpeed > -4.6 &&
      Math.abs(plane.roll) < SKY.rad(16) &&
      plane.pitch > SKY.rad(-7) && plane.pitch < SKY.rad(15);
    if (onStrip && aligned && gentle && plane.speed < 62) return 'landed';
    if (!onStrip && ground < 1 && gentle && plane.speed < 40) return 'ditched';
    return 'crashed';
  }

  function altitudeAboveGround(plane) {
    return plane.y - Math.max(SKY.World.heightAt(plane.x, plane.z), 0);
  }

  return {
    create: create,
    placeOnRunway: placeOnRunway,
    placeInFlight: placeInFlight,
    step: step,
    touchdownVerdict: touchdownVerdict,
    altitudeAboveGround: altitudeAboveGround,
    STALL_SPEED: STALL_SPEED
  };
})();
