import { sin } from './deterministic-math';

export const COPILOT_ART = { width: 18, height: 12, hover: 2 } as const;

export function copilotPose(time: number): { frame: number; hover: number } {
  // Match exact signed 100ms boundaries despite fixed-step round-off.
  const tick = ((Math.floor(time * 10 + 1e-9) % 14) + 14) % 14;
  return { frame: Math.max(0, tick - 6), hover: Math.round(COPILOT_ART.hover * sin(tick * Math.PI / 7)) };
}
