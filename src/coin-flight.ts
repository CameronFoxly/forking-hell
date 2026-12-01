export const COIN_FLIGHT_TIME = .7;
export const COIN_LAUNCH_INTERVAL = .05;
export const MAX_COIN_FLIGHTS = 16;
export const COIN_HUD = { x: 166, y: 16 } as const;
export type CoinFlight = {
  id: string; readonly originId: string; x: number; y: number; startedAt: number; age: number; duration: number; reduced: boolean;
  readonly rotationTime: number; readonly phase: number;
};

export function coinCountScale(actionTime: number, impacts: readonly { at: number }[], reduced = false): number {
  const at = impacts.at(-1)?.at;
  if (reduced || at === undefined || actionTime < at || actionTime - at >= .25) return 1;
  return 1 + .2 * (1 - (actionTime - at) / .25) ** 3;
}

export function coinFlightPosition(flight: CoinFlight, origin: { x: number; y: number }, reduced = false): { x: number; y: number; alpha: number } {
  const t = Math.min(1, Math.max(0, flight.age / flight.duration));
  const x = Math.max(5, Math.min(475, origin.x)), y = Math.max(39, Math.min(265, origin.y));
  if (reduced || flight.reduced) return { x: Math.round(x), y: Math.round(y), alpha: Math.max(0, 1 - t * 3) };
  const pull = .3 * t + .7 * t ** 3;
  const arc = Math.min(18, (y - COIN_HUD.y) / 8);
  return {
    x: Math.round(x + (COIN_HUD.x - x) * pull),
    y: Math.round(y + (COIN_HUD.y - y) * pull - Math.sin(t * Math.PI) * arc),
    alpha: 1,
  };
}
