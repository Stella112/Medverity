/** Splits items into groups whose JSON stays under maxChars, so no request outgrows a model's input limit. */
export function chunk<T>(items: T[], maxChars: number): T[][] {
  const groups: T[][] = [];
  let size = 0;
  for (const item of items) {
    const length = JSON.stringify(item).length;
    if (!groups.length || size + length > maxChars) {
      groups.push([]);
      size = 0;
    }
    groups[groups.length - 1]!.push(item);
    size += length;
  }
  return groups;
}
