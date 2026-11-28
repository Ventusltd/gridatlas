import {createGateHandoff} from '../handoff.mjs';
import {pilot} from './plan.mjs';

// Off-site phone replay. Its fixes stay inside separate model instances.
export function replayGateChecks(saved, maths, compass) {
  const cases = [
    ['8 m beside gate', [[-15,-8,4], [0,-8,4], [15,-8,4]]],
    ['Through gate', [[0,-12,4], [0,0,4], [0,12,4]]],
    ['Uncertain crossing', [[0,-12,4], [0,0,9], [0,12,4]]],
  ];
  return cases.map(([label, samples]) => {
    const model = createGateHandoff(pilot, maths, compass);
    model.setRoad(saved);
    let result;
    for (const [i, [east, north, accuracyM]] of samples.entries()) {
      const across = maths.destinationPoint(...pilot.gate.centre, Math.abs(east) / 1000, east < 0 ? 270 : 90);
      const [longitude, latitude] = maths.destinationPoint(...across, Math.abs(north) / 1000, north < 0 ? 180 : 0);
      const timestampMs = 1000 + i * 1000;
      result = model.locate({longitude, latitude, accuracyM, timestampMs}, timestampMs);
    }
    return {label, leg:result.leg};
  });
}
