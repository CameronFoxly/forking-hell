import data from './visibility-data.json' with { type: 'json' };
import type { Simulation } from './simulation';
import type { CameraRig } from './camera';
import { barrelContains, TURRET } from './turret';
import { walkerFrame } from './walker';

const masks: Record<string, { width: number; height: number; rows: number[][] }> = data.frames;

export function forkTargets(game: Simulation, camera: CameraRig = game.camera): string[] {
  const visible = new Set<string>();
  const rect = (x: number, y: number, width: number, height: number): boolean =>
    camera.originX + x * camera.zoom < 480 && camera.originX + (x + width) * camera.zoom > 0 &&
    camera.originY + y * camera.zoom < 270 && camera.originY + (y + height) * camera.zoom > 34;
  const mask = (key: string, x: number, y: number, origin: number, flip = false): boolean => {
    const frame = masks[key];
    if (!frame) throw new Error(`Missing authoritative visibility mask: ${key}`);
    return frame.rows.some(row => rect(x - frame.width / 2 + (flip ? frame.width - row[1]! - row[2]! : row[1]!),
      y - origin + row[0]!, row[2]!, 1));
  };
  const hazards = game.nearby(camera.left - 45, camera.right + 45);
  for (let depth = 0; depth <= game.depth; depth++) {
    if (depth !== game.currentDepth && game.config.effects.inactiveOpacity <= 0) continue;
    for (const hazard of hazards) {
      if (visible.has(hazard.id) || hazard.x < game.branches[depth]!.forkX || game.isConverted(depth, hazard.id)) continue;
      const pose = game.pose(hazard), x = Math.round(pose.x);
      let shown = false;
      if (game.isOrdinaryActive(depth, hazard)) {
        const y = -Math.round(game.surfaceAt(depth, pose.x).height + pose.y - (hazard.kind === 'spinner' ? 8 : 0));
        if (hazard.kind === 'shooter') {
          const turret = game.turretPose(depth, hazard), sy = -Math.round(turret.pivot.y);
          shown = mask('shooter/shooter_01 0.aseprite', x, sy, 13);
          if (!shown && rect(x - 16, sy - 16, TURRET.texture, TURRET.texture)) {
            for (let py = 0; py < TURRET.texture && !shown; py++) for (let px = 0; px < TURRET.texture; px++) {
              if (barrelContains(px - 16, 16 - py, turret.aim) && rect(x + px - 16, sy + py - 16, 1, 1)) { shown = true; break; }
            }
          }
        } else if (hazard.kind === 'patrol') shown = mask(`walker/${walkerFrame(game.time)}`, x, y, 25);
        else if (hazard.kind === 'jumper') shown = mask(`jumper/jumper_01 ${pose.spriteFrame}.aseprite`, x, y, 36, pose.facing === -1);
        else {
          const name = hazard.kind === 'gate' ? (pose.active ? 'gate-up' : 'gate-down') :
            `spinner-${((Math.floor(pose.angle / (Math.PI / 8)) % 16) + 16) % 16}`;
          shown = mask(`hazards/${name}`, x, y, masks[`hazards/${name}`]!.height);
        }
      }
      if (!shown && game.isSwitch(depth, hazard.id)) {
        const sy = -Math.round(game.switchPose(depth, hazard).y);
        shown = [[-6, -6, 2, 12], [4, -6, 2, 12], [-4, -6, 8, 2], [-4, 4, 8, 2], [-9, -1, 4, 2], [5, -1, 4, 2]]
          .some(r => rect(x + r[0]!, sy + r[1]!, r[2]!, r[3]!));
      }
      if (shown) visible.add(hazard.id);
    }
  }
  return [...visible].sort();
}
