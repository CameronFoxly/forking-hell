import type { MotionFringes } from './motion-fringes';

export function platformFringe(motion: Pick<MotionFringes, 'rect'>, id: string | number, geometry: {
  left: number; right: number; supportY: number; anchorX: number; color: number; thickness?: number;
}): void {
  const { left, right, supportY, anchorX, color, thickness = 2 } = geometry;
  motion.rect(`platform:${id}`, (left + right) / 2, supportY - thickness / 2, right - left, thickness, color, { x: anchorX, y: supportY });
}

export function connectorFringe(motion: Pick<MotionFringes, 'segment'>, id: string | number, geometry: {
  ax: number; ay: number; bx: number; by: number; color: number; thickness?: number;
}): void {
  const { ax, ay, bx, by, color, thickness = 2 } = geometry;
  motion.segment(`connector:${id}:a`, `connector:${id}:b`, ax, ay - thickness / 2, bx, by - thickness / 2, thickness, color);
}
