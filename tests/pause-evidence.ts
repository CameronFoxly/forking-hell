import { writeFileSync } from 'node:fs';
import type { Frame, Page, TestInfo } from '@playwright/test';
import { expect } from './browser-fixture';

export async function assertPauseContained(page: Page, info: TestInfo, label: string, scope: Page | Frame = page): Promise<void> {
  const panel = scope.locator('#pause-panel'), game = scope.locator('#game');
  await expect(panel).toBeVisible();
  await page.waitForTimeout(100);
  const geometry = await scope.evaluate(() => {
    const game = document.getElementById('game')!.getBoundingClientRect();
    const canvas = document.querySelector('canvas')!.getBoundingClientRect();
    const state = window.forkingHell.diagnostics();
    return { width: game.width, height: game.height, canvas: {
      x: canvas.x - game.x, y: canvas.y - game.y, width: canvas.width, height: canvas.height,
    }, active: state.crtActive, uniforms: state.crtUniforms };
  });
  const overlay = await game.screenshot({ path: info.outputPath(`${label}-pause.png`) });
  await panel.evaluate(node => { node.style.visibility = 'hidden'; });
  let background: Buffer;
  try { background = await game.screenshot({ path: info.outputPath(`${label}-canvas.png`) }); }
  finally { await panel.evaluate(node => { node.style.visibility = ''; }); }
  const evidence = await page.evaluate(async ({ overlay, background, geometry }) => {
    const pixels = async (data: string) => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      return { data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
    };
    const shown = await pixels(overlay), hidden = await pixels(background);
    const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    let changed = 0, outside = 0;
    for (let y = 0; y < shown.height; y++) for (let x = 0; x < shown.width; x++) {
      const i = (y * shown.width + x) * 4;
      if (Math.max(Math.abs(shown.data[i]! - hidden.data[i]!), Math.abs(shown.data[i + 1]! - hidden.data[i + 1]!),
        Math.abs(shown.data[i + 2]! - hidden.data[i + 2]!)) <= 2) continue;
      changed++;
      const u = ((x + .5) * geometry.width / shown.width - geometry.canvas.x) / geometry.canvas.width;
      const v = 1 - ((y + .5) * geometry.height / shown.height - geometry.canvas.y) / geometry.canvas.height;
      if (!geometry.active || !geometry.uniforms) { if (u < 0 || u > 1 || v < 0 || v > 1) outside++; continue; }
      const uniforms = geometry.uniforms, px = (u * 2 - 1) / .94, py = (v * 2 - 1) / .94;
      const band = smooth(.27, .31, v) * (1 - smooth(.83, .87, v));
      const treatment = uniforms.hud + (1 - uniforms.hud) * band * (1 - uniforms.splash);
      const stretch = 1 + uniforms.curvature * (px * px + py * py) * .5 * treatment;
      const aspect = geometry.canvas.width / geometry.canvas.height;
      const qx = Math.abs(px * .5 * stretch * aspect) - (aspect * .5 - .055);
      const qy = Math.abs(py * .5 * stretch) - (.5 - .055);
      const distance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - .055;
      if (distance >= 0) outside++;
    }
    return { changed, outside, geometry };
  }, { overlay: overlay.toString('base64'), background: background!.toString('base64'), geometry });
  writeFileSync(info.outputPath(`${label}-containment.json`), JSON.stringify(evidence, null, 2));
  expect(evidence.changed).toBeGreaterThan(100);
  expect(evidence.outside, `${label}: pause paint must not reach the cabinet or letterbox`).toBe(0);
}
