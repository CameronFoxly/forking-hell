import { expect, test } from './browser-fixture';
import { writeFileSync } from 'node:fs';

test('one presented white acquisition frame then authored rotating travel, even with frozen world time and a pause', async ({ page }, info) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.coinFeedbackProbe);
  for (const reduced of [false, true]) for (const steps of [1, 4]) {
    const result = await page.evaluate(({ reduced, steps }) => window.coinFeedbackProbe(reduced, steps), { reduced, steps });
    writeFileSync(info.outputPath(`feedback-${reduced}-${steps}.json`), JSON.stringify(result.samples, null, 2));
    if (!reduced && steps === 1) for (const image of result.images) {
      writeFileSync(info.outputPath(image.name), Buffer.from(image.image.split(',')[1]!, 'base64'));
    }
    const white = result.samples.filter(sample => sample.flash);
    expect(white).toHaveLength(1);
    expect(white[0]!.white).toBe(white[0]!.opaque); expect(white[0]!.alpha).toBe(1);
    expect(white[0]!.frame).toBe(reduced ? 0 : 1);
    expect(new Set(result.samples.map(sample => sample.time))).toEqual(new Set([.1]));
    expect(result.samples.slice(1, 4).every(sample => !sample.flash && sample.age === white[0]!.age)).toBe(true);
    for (const sample of result.samples.filter(sample => !sample.flash && sample.alpha === 1)) expect(sample.wrongColor).toBe(0);
    expect(new Set(result.samples.map(sample => sample.frame)).size).toBe(reduced ? 1 : 5);
    expect(result.samples.every(sample => sample.count === 0)).toBe(true);
    expect(result.count).toBe(1); expect(result.hudWrong).toBe(0);
  }
});
