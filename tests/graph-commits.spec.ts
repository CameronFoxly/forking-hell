import { expect, test } from './browser-fixture';

test('active paths have one white texel inside teal, inactive paths stay purple, and fork centers stay filled', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.graphProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const color = (image: ImageData, x: number, y: number) => {
      const i = (y * image.width + x) * 4;
      return (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!;
    };
    const results = [];
    for (const depth of [0, 1, 2]) for (const [zoom, scale, pan] of [[1, 1, 0], [.48, 3, .7]]) {
      const probe = await window.graphProbe({ depth, zoom, scale, pan }), raw = await read(probe.native);
      const filtered = await read(probe.filtered), screen = await read(probe.screen);
      const pixel = (x: number, y: number) => color(raw, x - probe.left, y + probe.top);
      let coreWrong = 0, nodeWrong = 0, hatches = 0, physicalWrong = 0, checked = 0;
      for (const line of probe.lines) {
        for (let x = 300; x < 420; x++) {
          const expected = line.active ? [0x75f6ec, 0xf5ecff, 0x75f6ec] : [0x6951a6, 0x6951a6, 0x352558];
          if (expected.some((value, row) => pixel(x, line.y + row) !== value)) coreWrong++;
        }
        for (const x of [336, 384]) if ([9, 10, 11, 12, 13].every(row => pixel(x, line.y + row) === 0x352558)) hatches++;
        const left = probe.x + (300 - probe.left) * probe.pitch, top = probe.y + (line.y + probe.top) * probe.pitch;
        for (let y = Math.ceil(top); y < top + 7 * probe.pitch; y++) for (let x = Math.ceil(left); x < left + 120 * probe.pitch; x++) {
          const sx = (x + .5 - probe.x) / probe.pitch, sy = (y + .5 - probe.y) / probe.pitch;
          if (Math.abs(sx - Math.round(sx)) < 1 / 16 || Math.abs(sy - Math.round(sy)) < 1 / 16) continue;
          if (color(screen, x, y) !== color(filtered, Math.floor(sx), Math.floor(sy))) physicalWrong++;
          checked++;
        }
      }
      for (const node of probe.nodes) for (let y = -2; y < 2; y++) for (let x = -2; x < 2; x++) {
        if (pixel(node.x + x, node.y + y) !== 0x6951a6) nodeWrong++;
      }
      results.push({ depth, zoom, scale, coreWrong, nodeWrong, hatches, physicalWrong, checked, marks: probe.marks.length });
    }
    return results;
  });
  for (const result of results) {
    expect(result.coreWrong, JSON.stringify(result)).toBe(0);
    expect(result.nodeWrong, JSON.stringify(result)).toBe(0);
    expect(result.hatches).toBe(0); expect(result.marks).toBe(0);
    expect(result.physicalWrong, JSON.stringify(result)).toBe(0); expect(result.checked).toBeGreaterThan(100);
  }
});

test('only actual merge conversions leave square notches at stable receiving-path locations', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.graphProbe);
  const results = await page.evaluate(async () => {
    const results = [];
    for (const staged of [false, true]) for (const merges of [0, 1, 2]) for (const collapse of [undefined, .5, .9]) {
      if (collapse !== undefined && merges !== 1) continue;
      const probe = await window.graphProbe({ depth: 2, staged, merges, collapse, reenter: true });
      const image = new Image(); image.src = probe.native; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      const pixel = (x: number, y: number) => {
        const data = context.getImageData(x - probe.left, y + probe.top, 1, 1).data;
        return (data[0]! << 16) | (data[1]! << 8) | data[2]!;
      };
      results.push({ staged, merges, collapse, unchanged: probe.unchanged, marks: probe.marks.map(mark => ({
        ...mark, left: pixel(mark.x - 2, mark.y + 1), inner: pixel(mark.x, mark.y + 1), right: pixel(mark.x + 2, mark.y + 1),
      })) });
    }
    return results;
  });
  for (const result of results) {
    expect(result.unchanged).toBe(true);
    expect(result.marks.length).toBe(result.staged && result.merges ? 1 : 0);
    for (const mark of result.marks) {
      expect(mark.x).not.toBe(240);
      expect(mark.left).toBe(0x08060f); expect(mark.right).toBe(0x08060f);
      expect(mark.inner).toBe(0x75f6ec);
    }
  }
  const moving = results.filter(result => result.staged && result.merges === 1).map(result => result.marks[0]!);
  expect(new Set(moving.map(mark => mark.x)).size).toBe(1);
  expect(new Set(moving.map(mark => mark.y)).size).toBe(3);
});
