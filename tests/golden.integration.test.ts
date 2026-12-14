// The three demo stories. Run against a freshly seeded app: APP_URL=... npx vitest run tests/golden
import { describe, expect, it } from 'vitest';

const base = process.env.APP_URL;
const headers = { 'x-demo-role': 'investigator', 'x-demo-user': 'Demo Investigator A' };
interface Case { case: { id: string }; hypotheses: { hypothesis: string; state: string }[]; nextTest: string }
const get = async <T>(path: string) => (await (await fetch(`${base}${path}`, { headers })).json()) as T;

describe.runIf(base)('golden cases', () => {
  it('produce exactly the expected states', async () => {
    const queue = await get<{ cases: { id: string; product: string }[] }>('/api/queue');
    const byProduct = async (product: string) => {
      const found = queue.cases.find((c) => c.product === product)!;
      const detail = await get<Case>(`/api/cases/${found.id}`);
      return { states: Object.fromEntries(detail.hypotheses.map((h) => [h.hypothesis, h.state])), nextTest: detail.nextTest };
    };
    const a = await byProduct('Amoxiclav-D 625');
    expect(a.states).toEqual({ resistance: 'weakened', quality: 'supported', storage: 'weakened' });
    expect(a.nextTest).toBe('Send samples of batch DEMO-A123 for assay and dissolution testing.');
    expect((await byProduct('Ciprofen-D 500')).states).toEqual({ resistance: 'supported', quality: 'weakened', storage: 'weakened' });
    // Vaccine: resistance does not apply.
    expect((await byProduct('HepB-D vaccine')).states).toEqual({ quality: 'open', storage: 'supported' });
  }, 120_000);
});
