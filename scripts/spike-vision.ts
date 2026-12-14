// Captures real readings of the sample images from the temporary spike function and writes
// the seed migration for the labelled fallback: node scripts/spike-vision.ts <site-url>
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const base = process.argv[2];
if (!base) throw new Error('Usage: node scripts/spike-vision.ts <site-url>');

const samples = [
  ['lab_book_photo', 'lab-book'],
  ['pack_photo', 'pack'],
  ['temp_chart_photo', 'temp-chart'],
] as const;
const rows: string[] = [];
for (const [kind, name] of samples) {
  const bytes = await readFile(new URL(`../public/samples/${name}.png`, import.meta.url));
  const hash = createHash('sha256').update(bytes).digest('hex');
  for (const model of ['claude-sonnet-5-5', 'gemini-3.8-flash']) {
    const response = await fetch(`${base}/api/spike-vision`, {
      method: 'POST',
      body: JSON.stringify({ data: bytes.toString('base64'), kind, model }),
    });
    const result = (await response.json()) as { ok: boolean; output?: unknown; error?: string };
    console.log(kind, model, result.ok ? JSON.stringify(result.output) : result.error);
    if (!result.ok) process.exitCode = 1;
    else rows.push(`('${hash}', '${kind}', '${model}', '${JSON.stringify(result.output).replaceAll("'", "''")}'::jsonb, true)`);
  }
}
await writeFile(
  new URL('../netlify/database/migrations/20261214000005_sample_readings.sql', import.meta.url),
  '-- Real model outputs for the bundled sample images, captured through AI Gateway.\n' +
    '-- Used only when a live reading is not possible, and labelled as pre-extracted in the UI.\n' +
    `insert into ai_cache (image_hash, kind, model, output, preextracted) values\n${rows.join(',\n')};\n`,
);
console.log('rows written:', rows.length);
