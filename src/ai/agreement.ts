import type { ImageKind, LabBookReading, PackReading, TempChartReading } from './schemas.ts';

export type Value = string | number | null;
export type Flat = Record<string, Value>;
export type NameLookup = (kind: 'organism' | 'antibiotic' | 'product', name: string) => string | null;

const clean = (v: Value): Value => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : v);

/** Turns a reading into "field path -> comparable value". */
export function flatten(kind: ImageKind, reading: unknown, lookup: NameLookup): Flat {
  const out: Flat = {};
  const named = (type: 'organism' | 'antibiotic' | 'product', v: string | null): Value =>
    v === null ? null : (lookup(type, v) ?? clean(v));

  if (kind === 'lab_book_photo') {
    (reading as LabBookReading).rows.forEach((row, i) => {
      out[`rows.${i}.date`] = clean(row.date);
      out[`rows.${i}.organism`] = named('organism', row.organism);
      out[`rows.${i}.antibiotic`] = named('antibiotic', row.antibiotic);
      out[`rows.${i}.result`] = row.result;
    });
  } else if (kind === 'pack_photo') {
    const { legibility: _ignored, ...fields } = reading as PackReading;
    for (const [key, value] of Object.entries(fields)) out[key] = clean(value);
    out.product_name = named('product', fields.product_name);
    out.batch_number = fields.batch_number?.trim().toUpperCase() ?? null;
  } else {
    (reading as TempChartReading).readings.forEach((r, i) => {
      out[`readings.${i}.timestamp`] = clean(r.timestamp);
      out[`readings.${i}.temp_c`] = r.temp_c;
    });
  }
  return out;
}

/** true only when both readers gave the same non-null value. */
export function compare(a: Flat | null, b: Flat | null): Record<string, boolean> {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  return Object.fromEntries([...keys].map((k) => [k, a?.[k] != null && a[k] === b?.[k]]));
}
