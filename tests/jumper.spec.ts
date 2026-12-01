import { expect, test } from './browser-fixture';
import { encounters, hazardPose } from '../src/simulation';

test('all eight authored jumper frames retain their full registration, palette and native pitch', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.walkerProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const sheet = await read('/assets/jumper.png'), results = [];
    for (const [time, frame] of [[0, 1], [.4, 2], [.433, 3], [.466, 4], [.7, 5], [.733, 6], [.766, 7], [.799, 6], [.999, 0]]) {
      for (const [zoom, scale, depth, activated, opacity, hop] of [
        [1, 1, 0, false, 1, 0], [.48, 3, 0, false, 1, 1], [.6, 1, 2, true, 1, 0], [.6, 1, 2, true, .25, 1],
      ] as const) {
        const probe = await window.walkerProbe({ kind: 'jumper', period: 3, time: time! + hop * 1.16, zoom, scale, depth, activated, opacity });
        const raw = await read(probe.authored), filtered = await read(probe.filtered), screen = await read(probe.screen);
        let nativeWrong = 0, paletteWrong = 0, physicalWrong = 0, checked = 0;
        if (probe.rects.length !== (depth ? 2 : 1) || probe.switches !== (depth ? 1 : 0)) throw new Error('Jumper copy/switch mismatch');
        for (const [index, rect] of probe.rects.entries()) {
          for (let y = 0; y < 36; y++) for (let x = 0; x < 26; x++) {
            const sx = probe.facing < 0 ? 25 - x : x;
            const source = (y * 208 + frame! * 26 + sx) * 4, target = ((rect[1]! + y) * raw.width + rect[0]! + x) * 4;
            const rgb = (sheet.data[source]! << 16) | (sheet.data[source + 1]! << 8) | sheet.data[source + 2]!;
            const color = activated ? (rgb === 0xa88ae1 ? 0x75f6ec : rgb === 0xdbc3fb ? 0xf5ecff : rgb) : rgb;
            if (raw.data[target + 3] !== (sheet.data[source + 3] ? Math.floor(255 * opacity) : 0)) nativeWrong++;
            if (opacity === 1) for (const [channel, shift] of [16, 8, 0].entries()) {
              const desired = color >> shift & 255;
              if (raw.data[target + channel] !== desired) nativeWrong++;
              if (sheet.data[source + 3] && filtered.data[target + channel] !== desired) paletteWrong++;
            }
          }
          if (depth) continue;
          const [left, top] = probe.screenRects[index]!, pitch = probe.pitch;
          for (let y = Math.ceil(top!); y < top! + 36 * pitch; y++) for (let x = Math.ceil(left!); x < left! + 26 * pitch; x++) {
            const sx = (x + .5 - left!) / pitch, sy = (y + .5 - top!) / pitch;
            if (sx < 0 || sx >= 26 || sy < 0 || sy >= 36 ||
              Math.abs(sx - Math.round(sx)) < 1 / 16 || Math.abs(sy - Math.round(sy)) < 1 / 16) continue;
            const source = ((rect[1]! + Math.floor(sy)) * filtered.width + rect[0]! + Math.floor(sx)) * 4;
            const target = (y * screen.width + x) * 4;
            if ([0, 1, 2, 3].some(channel => screen.data[target + channel] !== filtered.data[source + channel])) physicalWrong++;
            checked++;
          }
        }
        results.push({ time, frame, depth, opacity, nativeWrong, paletteWrong, physicalWrong, checked });
      }
    }
    const converted = await window.walkerProbe({ kind: 'jumper', time: .8, depth: 1, activated: true, merges: 1 });
    if (!converted.converted || converted.rects.length || converted.authoredVisible) throw new Error('Converted jumper left an authored body.');
    return results;
  });
  for (const result of results) {
    expect(result.nativeWrong, JSON.stringify(result)).toBe(0);
    expect(result.paletteWrong, JSON.stringify(result)).toBe(0);
    expect(result.physicalWrong, JSON.stringify(result)).toBe(0);
    if (!result.depth) expect(result.checked).toBeGreaterThan(100);
  }
});

test('jumper artwork and registration errors are explicit', async ({ page }) => {
  await page.route('**/assets/jumper.png', route => route.abort());
  await page.goto('/'); await expect(page.locator('#error-message')).toContainText('artwork could not load');
  await page.unroute('**/assets/jumper.png');
  await page.route('**/assets/jumper.json', async route => {
    const response = await route.fetch(), atlas = await response.json();
    atlas.frames['jumper_01 0.aseprite'].frame.h = 35;
    await route.fulfill({ json: atlas });
  });
  await page.reload(); await expect(page.locator('#error-message')).toContainText('untrimmed 26 x 36');
  await expect(page.locator('#start')).toBeDisabled();
});

test('jumper fork eligibility follows the current tall frame rather than the old hazard sheet', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.forkViewProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const results = [];
    for (const time of [0, .4, .433, .466, .7, .733, .766, .999]) for (const [zoom, scale] of [[.88, 1], [.3, 3]]) {
      for (const side of ['top', 'bottom']) for (const offset of [-30, 10, 30]) {
        const probe = await window.forkViewProbe(zoom!, scale!, side, offset, 'jumper', time);
        const before = await read(probe.baseline), after = await read(probe.image);
        let changed = 0;
        for (let i = 0; i < before.length; i += 4) if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) changed++;
        results.push({ time, zoom, scale, side, offset, changed, visible: probe.visible, covered: probe.covered, afterPan: probe.afterPan });
      }
    }
    return results;
  });
  for (const result of results) {
    expect(result.visible, JSON.stringify(result)).toBe(result.changed > 0);
    expect(result.covered).toBe(result.visible); expect(result.afterPan).toBe(result.covered);
  }
});

test('real controls encounter, freeze, rewind and refork a seeded moving jumper', async ({ page }) => {
  test.setTimeout(30000);
  const target = encounters(19, 1).find(hazard => hazard.kind === 'jumper')!;
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 19; return array; } });
  });
  await page.goto('/'); await page.locator('#start').click();
  for (const depth of [1, 2]) {
    await page.keyboard.press('KeyW');
    await page.waitForFunction(depth => window.forkingHell.snapshot().depth === depth && !window.forkingHell.snapshot().transition, depth);
  }
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.snapshot().x >= 340);
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(id => window.forkingHell.diagnostics().visibleEncounters.includes(id), target.id);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).covered).not.toContain(target.id);
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 3 && !window.forkingHell.snapshot().transition);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).covered).toContain(target.id);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(id => window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!.y > 25, target.id);
  await page.keyboard.up('ArrowRight');
  const frozen = await page.evaluate(id => ({
    state: window.forkingHell.snapshot(),
    pose: window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!,
  }), target.id);
  await page.waitForTimeout(200);
  expect(await page.evaluate(id => window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!, target.id)).toEqual(frozen.pose);
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(220); await page.keyboard.up('ArrowLeft');
  const reversed = await page.evaluate(id => ({
    state: window.forkingHell.snapshot(),
    pose: window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!,
  }), target.id);
  expect(reversed.state.time).toBeLessThan(frozen.state.time);
  expect(reversed.pose.x).toBeCloseTo(hazardPose(target, reversed.state.time).x, 7);
  expect(reversed.pose.y).toBeCloseTo(hazardPose(target, reversed.state.time).y, 7);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(id => window.forkingHell.snapshot().staged.includes(id), target.id);
  await page.keyboard.up('ArrowRight'); await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 2 && !window.forkingHell.snapshot().transition);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).converted).toBeGreaterThan(0);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).gameOver).toBe(false);
});
