// Checks on model-drafted text. A sentence that fails any check is dropped.
export interface Sentence {
  text: string;
  evidence_ids: string[];
}

export const BANNED = ['fake', 'counterfeit', 'caused', 'safe', 'cure', 'diagnose', 'prescribe', 'treat with'];
const bannedPattern = new RegExp(`\\b(${BANNED.join('|')})\\b`, 'i');
const placeholder = /\{\{\s*([a-z_]+)\s*\}\}/g;

/**
 * Swaps every batch or product name and every number in a finding for a placeholder,
 * so the model can reword the finding but cannot state a figure of its own.
 */
export function templatise(text: string, names: string[], prefix: string): { text: string; values: Record<string, string> } {
  const values: Record<string, string> = {};
  const escaped = [...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp([...escaped, '\\d+(?:[.,]\\d+)*%?'].join('|'), 'g');
  const seen = new Map<string, string>();
  const out = text.replace(pattern, (found) => {
    let key = seen.get(found);
    if (!key) {
      let i = seen.size;
      let letters = '';
      do {
        letters = String.fromCharCode(97 + (i % 26)) + letters;
        i = Math.floor(i / 26) - 1;
      } while (i >= 0);
      key = `${prefix}_${letters}`;
      seen.set(found, key);
      values[key] = found;
    }
    return `{{${key}}}`;
  });
  return { text: out, values };
}

export function checkSentences(sentences: Sentence[], allowedIds: Set<string>, values: Record<string, string>): Sentence[] {
  return sentences.flatMap((s) => {
    if (s.evidence_ids.length === 0 || !s.evidence_ids.every((id) => allowedIds.has(id))) return [];
    const names = [...s.text.matchAll(placeholder)].map((m) => m[1]!);
    if (!names.every((n) => Object.hasOwn(values, n))) return [];
    const rest = s.text.replace(placeholder, ' ');
    // Numbers, batch and product names may only arrive through placeholders.
    if (/[0-9{}]/.test(rest) || bannedPattern.test(rest)) return [];
    const text = s.text.replace(placeholder, (_m, name: string) => values[name]!);
    return [{ text, evidence_ids: s.evidence_ids }];
  });
}
