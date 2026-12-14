// Turns data/regulator_alerts.json into a migration. Only real, sourced alerts belong in that file.
// Run: node scripts/load-alerts.mjs, review the new .sql file, then deploy.
import { readFileSync, writeFileSync } from 'node:fs';

const alerts = JSON.parse(readFileSync(new URL('../data/regulator_alerts.json', import.meta.url), 'utf8'));
if (!Array.isArray(alerts)) throw new Error('data/regulator_alerts.json must be a list.');
if (alerts.length === 0) {
  console.log('No alerts listed. Nothing to do.');
  process.exit(0);
}

const FIELDS = ['product_name', 'batch_number', 'finding', 'publish_date', 'source_url'];
const literal = (value) => `'${value.replaceAll("'", "''")}'`;

const rows = alerts.map((alert, i) => {
  for (const field of FIELDS) {
    if (typeof alert[field] !== 'string' || !alert[field].trim()) throw new Error(`Alert ${i + 1}: "${field}" is missing.`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(alert.publish_date)) throw new Error(`Alert ${i + 1}: publish_date must be YYYY-MM-DD.`);
  if (!alert.source_url.startsWith('https://')) throw new Error(`Alert ${i + 1}: source_url must start with https://`);
  return `(${FIELDS.map((f) => literal(alert[f].trim())).join(', ')}, false)`;
});

const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const file = `netlify/database/migrations/${stamp}_regulator_alerts.sql`;
writeFileSync(
  new URL(`../${file}`, import.meta.url),
  `-- Generated from data/regulator_alerts.json by scripts/load-alerts.mjs.
insert into regulator_alerts (${FIELDS.join(', ')}, is_synthetic)
select * from (values
  ${rows.join(',\n  ')}
) as v(${FIELDS.join(', ')}, is_synthetic)
where not exists (
  select 1 from regulator_alerts a where a.batch_number = v.batch_number and a.source_url = v.source_url);
`.replace('select * from (values', 'select product_name, batch_number, finding, publish_date::date, source_url, is_synthetic from (values'),
);
console.log(`Wrote ${file} with ${rows.length} alert(s).`);
