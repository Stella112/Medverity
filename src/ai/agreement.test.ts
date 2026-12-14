import { describe, expect, it } from 'vitest';
import { compare, flatten, type NameLookup } from './agreement.ts';

const lookup: NameLookup = (_kind, name) => (['e. coli', 'escherichia coli'].includes(name.toLowerCase()) ? 'ecoli' : null);
const row = { date: '2026-12-07', specimen: 'Urine', organism: 'E. coli', antibiotic: 'Amox-clav', result: 'S' as const, facility_hint: null };

describe('field agreement', () => {
  it('matches the same organism written two ways, and flags a different result', () => {
    const a = flatten('lab_book_photo', { rows: [row], legibility: 'good' }, lookup);
    const b = flatten('lab_book_photo', { rows: [{ ...row, organism: 'Escherichia coli', result: 'R' }], legibility: 'good' }, lookup);
    const agreement = compare(a, b);
    expect(agreement['rows.0.organism']).toBe(true);
    expect(agreement['rows.0.result']).toBe(false);
  });

  it('never counts two unreadable values or a failed reader as agreement', () => {
    const a = flatten('lab_book_photo', { rows: [{ ...row, result: null }], legibility: 'good' }, lookup);
    expect(compare(a, a)['rows.0.result']).toBe(false);
    expect(Object.values(compare(a, null)).every((v) => v === false)).toBe(true);
  });
});
