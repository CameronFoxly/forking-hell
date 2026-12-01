import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/camera';
import { PLAYER_WIDTH, Simulation } from '../src/simulation';

describe('deadzone, look-ahead and branch framing', () => {
  it('starts the map at the opening left edge without moving the player and keeps that boundary fixed', () => {
    const game = new Simulation(), camera = new CameraRig();
    expect(camera.x(game.player.x)).toBeCloseTo(480 * .38);
    expect(camera.x(game.mapStart)).toBeGreaterThanOrEqual(-1);
    expect(camera.x(game.mapStart)).toBeLessThanOrEqual(0);
    const boundary = game.mapStart;
    for (let n = 0; n < 150; n++) game.step({ move: -1, jump: false, branch: false, merge: false });
    expect(game.player.x).toBe(boundary + PLAYER_WIDTH / 2);
    const time = game.time;
    game.config.camera.startZoom = .5;
    for (let n = 0; n < 120; n++) {
      game.step({ move: -1, jump: false, branch: false, merge: false });
      camera.update(1 / 60, { x: game.player.x, ground: 0, axis: -1, depth: 2, physicalDepth: 0, mapStart: boundary });
    }
    expect(game.mapStart).toBe(boundary);
    expect(game.time).toBe(time);
    expect(game.coinCount).toBe(0);
    expect(camera.left).toBeGreaterThanOrEqual(boundary - 1e-8);
    expect(camera.x(game.player.x)).toBeGreaterThan(0);
  });
  it('does not pin the player or drift for idle movement inside the central deadzone', () => {
    const camera = new CameraRig();
    const initial = camera.centerX, zoom = camera.zoom;
    for (let i = 0; i < 60; i++) camera.update(1 / 60, { x: 84, ground: 0, axis: 0, depth: 0, physicalDepth: 0 });
    expect(camera.centerX).toBe(initial);
    expect(camera.zoom).toBe(zoom);
  });
  it('damps edge pushes and reverses look-ahead rather than snapping screen position', () => {
    const camera = new CameraRig();
    const initial = camera.centerX;
    const target = { x: 300, ground: 0, axis: 1, depth: 0, physicalDepth: 0 };
    camera.update(1 / 60, target);
    expect(camera.centerX).toBeGreaterThan(initial);
    expect(camera.centerX).toBeLessThan(300);
    for (let i = 0; i < 120; i++) camera.update(1 / 60, target);
    const right = camera.centerX;
    target.axis = -1;
    camera.update(1 / 60, target);
    expect(Math.abs(camera.centerX - right)).toBeLessThan(5);
    for (let i = 0; i < 120; i++) camera.update(1 / 60, target);
    expect(camera.centerX).toBeLessThan(right - 50);
    expect(camera.lookAhead).toBeLessThan(0);
  });
  it('zooms out progressively without rounding away subpixel camera motion', () => {
    const camera = new CameraRig();
    let previous = camera.zoom;
    for (const depth of [1, 2, 4, 8]) {
      for (let i = 0; i < 120; i++) camera.update(1 / 60, { x: 300, ground: depth * 58, axis: 1, depth, physicalDepth: depth });
      expect(camera.zoom).toBeLessThan(previous);
      previous = camera.zoom;
      expect(camera.originX).toBeCloseTo(240 - camera.centerX * camera.zoom);
      expect(camera.originY).toBeCloseTo(135 + camera.centerY * camera.zoom);
    }
  });
  it('camera motion and zoom never advance the environmental clock', () => {
    const game = new Simulation();
    const camera = new CameraRig();
    for (let i = 0; i < 120; i++) {
      camera.update(1 / 60, { x: 200, ground: 116, axis: 1, depth: 2, physicalDepth: 2 });
      game.step();
    }
    expect(game.time).toBe(0);
    const position = [camera.centerX, camera.centerY, camera.zoom];
    camera.update(0, { x: 0, ground: 0, axis: -1, depth: 0, physicalDepth: 0 });
    expect([camera.centerX, camera.centerY, camera.zoom]).toEqual(position);
  });
});
