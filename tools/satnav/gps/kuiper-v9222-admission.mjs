// SPDX-License-Identifier: Apache-2.0
// V9.222 GPS reading admission (TD-1). The R02 watch callback makes three
// separate decisions:
//   1. ordering   - is the reading newer than the last COMMITTED reading?
//                   (kuiper-v9221-fix-order.mjs; a rejected reading never commits)
//   2. admission  - may this reading become the displayed position?
//                   (canonical assessFieldState / fixQuality: usable or poor)
//   3. freshness  - is the position already displayed still young enough?
//                   (the same canonical fixQuality, 10 000 ms, re-checked by the
//                   500 ms refresh and by getFix())
// V9.221 conflated 2 with 3: any reading that failed admission called
// setFix(null), so one future-stamped or timestamp-less reading erased a valid
// fix. holdsFix() answers only "does a reading rejected solely for its
// timestamp leave the current position alone?". It never changes the held
// fix, its timestamp or the watermark, so the held fix still expires on its
// own timestamp: preserving it cannot extend its lifetime.
// Fail-closed cases are unchanged: invalid coordinates or accuracy, permission
// denial, background, pre-resume readings, or no currently valid fix.
export const TIMESTAMP_REJECTIONS = Object.freeze(['stale', 'invalid']);

export function validPosition(reading) {
  if (!reading) return false;
  const {longitude, latitude, accuracyM} = reading;
  return [longitude, latitude, accuracyM].every(Number.isFinite)
    && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90 && accuracyM >= 0;
}

/**
 * readingState: canonical gpsState of the incoming reading.
 * currentState: canonical gpsState of the displayed fix, evaluated now.
 */
export function holdsFix(reading, readingState, currentState) {
  return TIMESTAMP_REJECTIONS.includes(readingState)
    && validPosition(reading)
    && (currentState === 'usable' || currentState === 'poor');
}
