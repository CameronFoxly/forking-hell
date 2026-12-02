import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function assertGameDistribution(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (/^(admin|replay-exports|replay-query|replay-export)(\.|$)|\.fh-replay\.json$/.test(entry.name))
      throw new Error('Private replay viewer/export content found in game output');
    if (entry.isDirectory()) await assertGameDistribution(path);
    else if (/\.(js|html|json)$/.test(entry.name)) {
      const content = await readFile(path, 'utf8');
      if (/\b(?:fh-admin-replay-1|PGPASSFILE|PGSERVICEFILE|Replay inspector)\b/.test(content))
        throw new Error('Operator viewer or privileged export code found in game output');
    }
  }
}
if (process.argv[1]?.endsWith('/check-replay-distribution.mjs')) {
  for (const directory of ['dist', 'dist-itch']) await assertGameDistribution(directory);
  console.log('Both game distributions exclude admin replay/export code and data.');
}
