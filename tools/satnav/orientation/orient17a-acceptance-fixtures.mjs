// ORIENT-17A acceptance fixtures (mandate section 13).
//
// Expected device headings are derived INDEPENDENTLY of heading.mjs,
// orient17a-navigation.mjs and orient17a-v9211-heading.mjs. This module
// imports nothing. It builds explicit 3x3 rotation matrices from the W3C
// DeviceOrientation definition (intrinsic Z-X'-Y'': alpha about Z, then beta
// about the rotated X', then gamma about the twice-rotated Y''), maps the
// screen's "up" vector from the device frame into the earth frame
// (x = east, y = north, z = up), projects it onto the horizontal plane and
// takes its compass bearing.
//
// Reference model. webkitCompassHeading (H) is the magnetic bearing of the
// device's top edge (+y device axis) in portrait, clockwise from magnetic
// north. We choose alpha so that the horizontal projection of the device's
// top edge has bearing exactly H, then read the bearing of the screen-up
// vector under the same full rotation. The answer is therefore magnetic.
//
// Screen-up vector in device coordinates for screen orientation angle theta
// (0 portrait, 90 landscape with the device turned 90 deg anticlockwise so
// its right edge is up, 180 upside down, 270 the other landscape):
//   u = (sin theta, cos theta, 0)
//
// Two separate flags per case:
//   mathematicallyDefined: horizontal magnitude of the projected screen-up
//     vector >= 0.15 (well conditioned bearing).
//   physicallyDocumented: WebKit documents webkitCompassHeading for this
//     pose. WebKit does not document behaviour at or past vertical
//     (|beta| >= 90), nor a negative webkitCompassAccuracy (invalid). Past
//     vertical the expectation is SUPPRESSION (null), never a 180 deg flip.
// expected is null unless BOTH flags are true.
//
// Each case also carries referenceMagnitude: the horizontal magnitude of the
// device top edge, i.e. how well conditioned H itself is. It is
// informational and does not affect expected.

const RAD = Math.PI / 180;
export const CONDITION_THRESHOLD = 0.15;
export const norm = d => ((d % 360) + 360) % 360;
export const wrapDiff = (a, b) => norm(a - b + 180) - 180;

// Elementary rotations (active, right-handed, column vectors).
export function rotZ(deg) {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return [[c, -s, 0], [s, c, 0], [0, 0, 1]];
}
export function rotX(deg) {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return [[1, 0, 0], [0, c, -s], [0, s, c]];
}
export function rotY(deg) {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return [[c, 0, s], [0, 1, 0], [-s, 0, c]];
}
export function matMul(a, b) {
  return a.map((row, i) => b[0].map((_, j) => row.reduce((sum, _v, k) => sum + a[i][k] * b[k][j], 0)));
}
export function matVec(m, v) {
  return m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
}

// W3C intrinsic Z-X'-Y'': R = Rz(alpha) * Rx(beta) * Ry(gamma), device -> earth.
export function deviceToEarth(alpha, beta, gamma) {
  return matMul(matMul(rotZ(alpha), rotX(beta)), rotY(gamma));
}

export function screenUpDevice(screenAngle) {
  const t = screenAngle * RAD;
  return [Math.sin(t), Math.cos(t), 0];
}

// Compass bearing of the horizontal projection: clockwise from +y (north).
function horizontal(v) {
  return { magnitude: Math.hypot(v[0], v[1]), bearing: norm(Math.atan2(v[0], v[1]) / RAD) };
}

// Pure geometry: bearing of the screen-up vector given H, beta, gamma, angle.
export function geometricHeading({ webkitCompassHeading: H, beta, gamma, screenAngle }) {
  // Bearing of the top edge with alpha = 0; alpha rotates anticlockwise
  // about up, so bearing(alpha) = bearing(0) - alpha. Solve for bearing = H.
  const top0 = horizontal(matVec(deviceToEarth(0, beta, gamma), [0, 1, 0]));
  const alpha = norm(top0.bearing - H);
  const R = deviceToEarth(alpha, beta, gamma);
  const top = horizontal(matVec(R, [0, 1, 0]));
  const up = horizontal(matVec(R, screenUpDevice(screenAngle)));
  return { alpha, topBearing: top.bearing, referenceMagnitude: top.magnitude,
    magnitude: up.magnitude, bearing: up.bearing };
}

function makeCase(group, name, input) {
  const inputs = { webkitCompassHeading: 0, webkitCompassAccuracy: 10, beta: 0, gamma: 0, screenAngle: 0, ...input };
  const g = geometricHeading(inputs);
  const mathematicallyDefined = g.magnitude >= CONDITION_THRESHOLD;
  const physicallyDocumented = Math.abs(inputs.beta) < 90 && Math.abs(inputs.gamma) <= 90 &&
    inputs.webkitCompassAccuracy >= 0 && inputs.webkitCompassHeading >= 0 && inputs.webkitCompassHeading < 360;
  const expected = mathematicallyDefined && physicallyDocumented ? g.bearing : null;
  return {
    id: `${group}/${name}`, group, inputs,
    expected, mathematicallyDefined, physicallyDocumented,
    geometricBearing: g.bearing, horizontalMagnitude: g.magnitude, referenceMagnitude: g.referenceMagnitude,
  };
}

function build() {
  const out = [];
  const add = (group, name, input) => out.push(makeCase(group, name, input));

  // Eight headings at 45 deg steps, flat portrait, plus each in landscape 90.
  for (let h = 0; h < 360; h += 45) {
    add('eight-headings', `H${h}-flat-portrait`, { webkitCompassHeading: h });
    add('eight-headings', `H${h}-flat-landscape90`, { webkitCompassHeading: h, screenAngle: 90 });
  }

  // Wraparound 359 / 0 / 1, including screen offsets that cross north.
  for (const h of [359, 0, 1]) {
    add('wraparound', `H${h}-portrait`, { webkitCompassHeading: h });
    add('wraparound', `H${h}-landscape270`, { webkitCompassHeading: h, screenAngle: 270 });
    add('wraparound', `H${h}-beta30-portrait`, { webkitCompassHeading: h, beta: 30 });
  }

  // Abrupt reversal (consecutive samples 180 deg apart; each sample stateless).
  add('abrupt-reversal', 'step0-H10', { webkitCompassHeading: 10, beta: 30 });
  add('abrupt-reversal', 'step1-H190', { webkitCompassHeading: 190, beta: 30 });
  add('abrupt-reversal', 'step2-H10', { webkitCompassHeading: 10, beta: 30 });

  // Stationary rotation: user turns on the spot, moderate pitch, portrait.
  for (let h = 0; h < 360; h += 30) add('stationary-rotation', `H${h}-beta40`, { webkitCompassHeading: h, beta: 40 });

  // Screen angles 0/90/180/270, flat.
  for (const a of [0, 90, 180, 270]) add('screen-angle', `H100-flat-angle${a}`, { webkitCompassHeading: 100, screenAngle: a });

  // Pitch sweep across all four screen angles.
  for (const beta of [0, 30, 60, 85, 89.9, 100, 135, -100, -30, -60]) {
    for (const a of [0, 90, 180, 270]) {
      add('pitch', `beta${beta}-angle${a}-H200`, { webkitCompassHeading: 200, beta, screenAngle: a });
    }
  }

  // Gamma variations (roll) under various pitches and screen angles.
  for (const [beta, gamma] of [[0, 30], [0, -45], [30, 30], [30, -60], [60, 45], [45, 89], [100, 30]]) {
    for (const a of [0, 90, 270]) {
      add('gamma', `beta${beta}-gamma${gamma}-angle${a}-H70`, { webkitCompassHeading: 70, beta, gamma, screenAngle: a });
    }
  }

  // Invalid WebKit accuracy (negative = invalid heading) must suppress.
  add('invalid', 'accuracy-negative', { webkitCompassHeading: 50, webkitCompassAccuracy: -1 });
  return out;
}

export const CASES = Object.freeze(build());

export function toEvent(inputs) {
  return {
    webkitCompassHeading: inputs.webkitCompassHeading,
    webkitCompassAccuracy: inputs.webkitCompassAccuracy,
    beta: inputs.beta, gamma: inputs.gamma,
    alpha: null, absolute: false,
  };
}
