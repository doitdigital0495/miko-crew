type Projected = { readProjection: <T>(read: () => T) => T };

/** One synchronous read over every store given, the first outermost, each answering from rows it reads once. */
export function readTogether<T>(stores: readonly Projected[], read: () => T): T {
  const [first, ...rest] = stores;
  return first ? first.readProjection(() => readTogether(rest, read)) : read();
}
