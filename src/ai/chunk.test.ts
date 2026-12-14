import { describe, expect, it } from 'vitest';
import { chunk } from './chunk.ts';

describe('chunk', () => {
  it('keeps short input together and splits long input, in order', () => {
    expect(chunk(['aa', 'bb'], 100)).toEqual([['aa', 'bb']]);
    expect(chunk(['aaaa', 'bbbb', 'cccc'], 13)).toEqual([['aaaa', 'bbbb'], ['cccc']]);
    expect(chunk(['x'.repeat(50), 'y'], 10)).toEqual([['x'.repeat(50)], ['y']]);
    expect(chunk([], 10)).toEqual([]);
  });
});
