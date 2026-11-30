import { expect, test } from './browser-fixture';

test('game and tutorial hints scale with actual canvas bounds, not viewport or DPR', async ({ page, isMobile }, info) => {
  test.setTimeout(60000);
  const measure = () => page.evaluate(() => {
    const canvas = document.querySelector('canvas')!.getBoundingClientRect();
    const diagram = document.getElementById('key-diagram')!.getBoundingClientRect();
    const key = document.querySelector('[data-keycap="branch"]')!.getBoundingClientRect();
    return {
      canvas: canvas.width, key: key.width, left: (diagram.left - canvas.left) * devicePixelRatio,
      top: (diagram.top - canvas.top) * devicePixelRatio, zoom: window.forkingHell.diagnostics().zoom,
      layoutQuantum: devicePixelRatio / 32,
      cluster: {
        left: (diagram.left - canvas.left) / canvas.width, top: (diagram.top - canvas.top) / canvas.height,
        right: (diagram.right - canvas.left) / canvas.width, bottom: (diagram.bottom - canvas.top) / canvas.height,
        aspect: diagram.width / diagram.height,
      },
    };
  });
  for (const mode of ['game', 'tutorial']) {
    await page.goto('/');
    await page.locator(mode === 'game' ? '#start' : '#tutorial-start').click();
    const sizes = [];
    const viewports = isMobile
      ? [{ width: 850, height: 500 }, { width: 1300, height: 850 }, { width: 1500, height: 850 }]
      : [{ width: 1000, height: 760 }, { width: 1960, height: 1360 }, { width: 2200, height: 1360 }];
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(100);
      if (mode === 'game' && isMobile) {
        await expect(page.locator('#key-diagram')).toBeHidden();
        await expect(page.locator('#touch-controls')).toBeVisible();
        continue;
      }
      const size = await measure(); sizes.push(size);
      expect(size.key / size.canvas).toBeCloseTo(20.4 / 480, 4);
      expect(size.cluster.left).toBeGreaterThan(.059);
      expect(size.cluster.left).toBeLessThan(.061);
      expect(size.cluster.top).toBeGreaterThan(.225);
      expect(size.cluster.top).toBeLessThan(.235);
      expect(size.cluster.right).toBeLessThan(.201);
      expect(size.cluster.bottom).toBeLessThan(.48);
      expect(size.cluster.aspect).toBeCloseTo(1, 4);
      // Each DOMRect origin can round to a 1/64 CSS-pixel layout unit.
      expect(Math.abs(size.left - Math.round(size.left))).toBeLessThan(size.layoutQuantum);
      expect(Math.abs(size.top - Math.round(size.top))).toBeLessThan(size.layoutQuantum);
    }
    if (sizes.length) {
      expect(sizes[1]!.canvas / sizes[0]!.canvas).toBeGreaterThan(1.7);
      expect(sizes[1]!.key / sizes[0]!.key).toBeCloseTo(sizes[1]!.canvas / sizes[0]!.canvas, 4);
      expect(sizes[2]!.canvas).toBe(sizes[1]!.canvas);
      expect(sizes[2]!.key).toBeCloseTo(sizes[1]!.key, 4);
    }
    if (mode === 'game' && !isMobile) {
      if (info.project.name === 'chromium') {
        await page.locator('#fullscreen').click();
        await page.waitForFunction(() => Boolean(document.fullscreenElement));
        await page.waitForTimeout(100);
        const full = await measure();
        expect(full.key / full.canvas).toBeCloseTo(20.4 / 480, 4);
        await page.locator('#fullscreen').click();
        await page.waitForFunction(() => !document.fullscreenElement);
      }
      await page.locator('#game').focus();
      await page.keyboard.press('KeyW');
      await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
      const zoomed = await measure();
      expect(zoomed.key / zoomed.canvas).toBeCloseTo(20.4 / 480 * zoomed.zoom / .88, 4);
    }
    if (mode === 'tutorial') {
      await page.locator('#tutorial-replay').click();
      await expect(page.locator('#key-diagram .pressed').first()).toBeVisible({ timeout: 8000 });
      await expect(page.locator('#tutorial-exit')).toBeVisible();
    }
  }
});

test('shared Git branch/merge glyphs retain hollow nodes and a solid left trunk at keycap and touch sizes', async ({ page }) => {
  await page.goto('/'); await page.locator('#tutorial-start').click();
  const results = await page.evaluate(async () => {
    const results = [];
    for (const kind of ['branch', 'merge']) {
      const icons = [...document.querySelectorAll<SVGElement>(`[data-icon="${kind}"] svg`)];
      const paths = icons.map(icon => icon.querySelector('path')!.getAttribute('d'));
      const svg = icons[0]!.cloneNode(true) as SVGElement;
      svg.setAttribute('width', '16'); svg.setAttribute('height', '16');
      const image = new Image(); image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
      await image.decode();
      for (const size of [13, 16, 32]) {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
        const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0, size, size);
        const alpha = (x: number, y: number): number => context.getImageData(Math.floor(x * size / 16), Math.floor(y * size / 16), 1, 1).data[3]!;
        results.push({ kind, size, paths, holes: [[3, 3], [3, 13], [13, kind === 'branch' ? 3 : 8]].map(([x, y]) => alpha(x!, y!)), trunk: [6, 7, 8, 9].map(y => alpha(3, y)) });
      }
    }
    return results;
  });
  for (const result of results) {
    expect(new Set(result.paths).size).toBe(1);
    expect(result.holes, JSON.stringify(result)).toEqual([0, 0, 0]);
    expect(result.trunk.every(alpha => alpha === 255)).toBe(true);
  }
  expect(results[0]!.paths[0]).not.toBe(results.at(-1)!.paths[0]);
});

test('opening map reaches the left edge, preserves player framing and blocks the complete body without driving time', async ({ page }) => {
  await page.goto('/'); await page.locator('#start').click();
  const initial = await page.evaluate(() => {
    const state = window.forkingHell.snapshot(), view = window.forkingHell.diagnostics();
    return { state, x: (view.cameraOrigin[0]! + state.x * view.zoom), y: view.cameraOrigin[1], zoom: view.zoom };
  });
  expect(initial.x).toBeCloseTo(480 * .38, 4);
  expect(initial.state.x).toBe(64);
  await page.locator('#tuning-toggle').click();
  await page.getByText('CRT monitor optics', { exact: true }).click(); await page.locator('#tune-crt-enabled').uncheck();
  await page.getByText('Object motion aberration', { exact: true }).first().click(); await page.locator('#tune-motion-enabled').uncheck();
  await page.locator('#tuning-close').click();
  const passes = await page.evaluate(() => window.forkingHell.diagnostics().shaderPasses);
  await page.waitForFunction(passes => window.forkingHell.diagnostics().shaderPasses >= passes + 2, passes);
  const samples = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
    const scale = window.forkingHell.diagnostics().physicalPixelScale;
    const row = Math.round(window.forkingHell.diagnostics().cameraOrigin[1]! * scale);
    const data = new Uint8Array(4 * scale * scale * 8);
    gl.readPixels(0, canvas.height - row - scale * 2, scale * 4, scale * 2, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return [...data];
  });
  expect(samples.some((n, i) => i % 4 === 0 && n === 117 && samples[i + 1] === 246 && samples[i + 2] === 236)).toBe(true);
  await page.locator('#game').focus(); await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.forkingHell.snapshot().x === window.forkingHell.snapshot().mapStart + 13);
  const boundary = await page.evaluate(() => window.forkingHell.snapshot());
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.forkingHell.snapshot().time)).toBe(boundary.time);
  await page.keyboard.up('ArrowLeft');
  expect(boundary.mapStart).toBe(initial.state.mapStart);
  expect(boundary.coinCount).toBe(0);
});

test('normal keycaps follow world pan and backtracking while tutorial captions/navigation stay separate', async ({ page, isMobile }) => {
  await page.goto('/'); await page.locator('#start').click();
  const origin = await page.locator('#key-diagram').evaluate(node => parseFloat((node as HTMLElement).style.left));
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.snapshot().x > 310);
  await page.keyboard.up('ArrowRight');
  const out = await page.locator('#key-diagram').evaluate(node => parseFloat((node as HTMLElement).style.left));
  expect(out).toBeLessThan(origin - 20);
  if (!isMobile) {
    const key = await page.locator('#key-diagram').boundingBox(), canvas = await page.locator('canvas').boundingBox();
    expect(key!.x + key!.width).toBeLessThan(canvas!.x);
  }
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.forkingHell.snapshot().x < 100);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(700);
  const back = await page.locator('#key-diagram').evaluate(node => parseFloat((node as HTMLElement).style.left));
  expect(back).toBeGreaterThan(out + 10);
  await expect(page.locator('#tutorial-panel')).toBeHidden();
  await expect(page.locator('#status')).not.toContainText('JUMP, THEN');
  await page.reload(); await page.locator('#tutorial-start').click();
  const tutorialLeft = await page.locator('#key-diagram').evaluate(node =>
    parseFloat((node as HTMLElement).style.left) / document.querySelector('canvas')!.getBoundingClientRect().width);
  expect(tutorialLeft).toBeCloseTo(.06, 2);
  await expect(page.locator('#tutorial-replay')).toBeVisible();
  await expect(page.locator('#tutorial-title')).toContainText('MOVE THROUGH TIME');
});
