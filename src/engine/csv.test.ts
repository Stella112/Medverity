import { describe, expect, it } from 'vitest';
import { parseLoggerCsv } from './csv.ts';

describe('logger CSV', () => {
  it('skips the header and counts bad lines', () => {
    const out = parseLoggerCsv('timestamp,temp_c\n2026-12-14 08:00,4.5\n2026-12-14T09:00:00Z,-1\nrubbish,hot\n2026-12-14 10:00,');
    expect(out.readings).toEqual([
      { timestamp: '2026-12-14T08:00', temp_c: 4.5 },
      { timestamp: '2026-12-14T09:00', temp_c: -1 },
    ]);
    expect(out.rejected).toBe(2);
  });
});
