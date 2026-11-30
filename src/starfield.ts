type StarView = { left: number; right: number; bottom: number; top: number; centerX: number; centerY: number };
type Star = { x: number; y: number; layer: number };

const LAYERS = [
  { rate: .12, cell: 88 },
  { rate: .3, cell: 112 },
  { rate: .6, cell: 144 },
] as const;

export function starsInView(view: StarView): Star[] {
  const stars: Star[] = [];
  for (const [layer, { rate, cell }] of LAYERS.entries()) {
    const dx = view.centerX * (1 - rate), dy = view.centerY * (1 - rate);
    // Absolute hashed cells keep the field continuous through pan, zoom and reversal.
    for (let row = Math.floor((view.bottom - dy) / cell); row <= Math.floor((view.top - dy) / cell); row++) {
      for (let column = Math.floor((view.left - dx) / cell); column <= Math.floor((view.right - dx) / cell); column++) {
        let bits = Math.imul(column, 0x1f123bb5) ^ Math.imul(row, 0x5f356495) ^ Math.imul(layer + 1, 0x9e3779b9);
        bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
        bits = (bits ^ (bits >>> 16)) >>> 0;
        if ((bits & 255) > 184) continue;
        const x = Math.round(column * cell + 4 + ((bits >>> 8) & 4095) / 4096 * (cell - 8) + dx);
        const y = Math.round(row * cell + 4 + (bits >>> 20) / 4096 * (cell - 8) + dy);
        if (x >= view.left && x < view.right && y >= view.bottom && y < view.top) stars.push({ x, y, layer });
      }
    }
  }
  return stars;
}
