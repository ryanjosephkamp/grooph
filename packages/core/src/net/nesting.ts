/** Root-first chains first differ at the two siblings that share a ranking. */
export function siblingDepth<T>(from: readonly T[], to: readonly T[]): number {
  let depth = 0;
  while (depth < from.length && from[depth] === to[depth]) depth++;
  return depth;
}
