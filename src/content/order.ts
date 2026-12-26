/** Things in a table's order. The ones without a value go last either way. */
export function orderBy<Item>(items: Item[], down: boolean, valueOf: (item: Item) => string | null | undefined): Item[] {
  return [...items].sort((a, b) => {
    const [x, y] = [valueOf(a), valueOf(b)];
    if (!x || !y) return Number(!x) - Number(!y);
    return x.localeCompare(y) * (down ? -1 : 1);
  });
}
