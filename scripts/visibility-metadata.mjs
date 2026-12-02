import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { unzlibSync } from 'fflate';

// Extract committed PNG alpha without a browser, Phaser, or private source artwork.
function png(data) {
  let width, height, channels, alpha, paletteAlpha;
  const chunks = [];
  for (let at = 8; at < data.length;) {
    const length = data.readUInt32BE(at), kind = data.toString('ascii', at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0 || ![2, 3, 6].includes(body[9])) throw new Error('Unsupported visibility PNG encoding');
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 1;
    } else if (kind === 'tRNS') paletteAlpha = body;
    else if (kind === 'IDAT') chunks.push(body);
    at += length + 12;
  }
  const bytes = unzlibSync(Buffer.concat(chunks)), stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  const paeth = (a, b, c) => {
    const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c);
    return x <= y && x <= z ? a : y <= z ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = bytes[y * (stride + 1)];
    if (filter > 4) throw new Error('Invalid PNG filter');
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x, a = x < channels ? 0 : pixels[i - channels], b = y ? pixels[i - stride] : 0;
      const c = y && x >= channels ? pixels[i - stride - channels] : 0;
      pixels[i] = bytes[y * (stride + 1) + x + 1] + [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter];
    }
  }
  alpha = (x, y) => channels === 4 ? pixels[(y * width + x) * 4 + 3] :
    channels === 1 ? paletteAlpha?.[pixels[y * width + x]] ?? 255 : 255;
  return { width, height, alpha };
}

const frames = {}, sources = {};
for (const name of ['walker', 'jumper', 'hazards', 'shooter']) {
  const path = `public/assets/${name}.png`, data = await readFile(path), image = png(data);
  sources[path] = createHash('sha256').update(data).digest('hex');
  const atlasPath = `public/assets/${name}.json`;
  const atlas = name === 'walker' ? Object.fromEntries([0, 1, 2, 3].map(i => [i, { frame: { x: i * 26, y: 0, w: 26, h: 26 } }])) :
    JSON.parse(await readFile(atlasPath, 'utf8')).frames;
  if (name !== 'walker') sources[atlasPath] = createHash('sha256').update(await readFile(atlasPath)).digest('hex');
  for (const [key, { frame: f }] of Object.entries(atlas)) {
    if (key.startsWith('activated-') || name === 'hazards' && !/^(spinner-|gate-)/.test(key)) continue;
    const rows = [];
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w;) {
        if (!image.alpha(f.x + x, f.y + y)) { x++; continue; }
        const start = x++;
        while (x < f.w && image.alpha(f.x + x, f.y + y)) x++;
        rows.push([y, start, x - start]);
      }
    }
    if (!rows.length) throw new Error(`Empty visibility frame: ${name}/${key}`);
    frames[`${name}/${key}`] = { width: f.w, height: f.h, rows };
  }
}
const path = 'src/visibility-data.json', output = JSON.stringify({ sources, frames }) + '\n';
if (process.argv.includes('--check')) {
  if (await readFile(path, 'utf8') !== output) throw new Error('Run node scripts/visibility-metadata.mjs after changing hazard artwork');
} else await writeFile(path, output);
console.log(`${Object.keys(frames).length} native visibility masks verified`);
