import type { Link } from "./types.js";

/** Split before removing spaces. An x between explicit separators can itself be a dimension. */
export function shapeDimensions(shape: string): string[] {
  let text = shape.trim().toLowerCase();
  if ((text.startsWith("(") && text.endsWith(")")) || (text.startsWith("[") && text.endsWith("]"))) {
    text = text.slice(1, -1);
  }
  return text.split(/[×*,]/).flatMap((part) => {
    const words = part.trim().split(/\s+/);
    return words.map((word, i) => {
      // Leave names such as x_t, max_len, and conv2x2 intact.
      if (!/^[\dx]+$/.test(word)) return word;
      return word.replace(/x/g, (_, j: number) => {
        const left = j === 0 ? i > 0 : /\d/.test(word[j - 1]!);
        const right = j === word.length - 1 ? i < words.length - 1 : /\d/.test(word[j + 1]!);
        return left && right ? "×" : "x";
      });
    }).join("").split("×");
  });
}

export function normalizeShape(shape: string): string {
  return shapeDimensions(shape).join("×");
}

/**
 * At each position from the right, the first dimension other than 1 constrains every later input.
 * Missing leading dimensions act like 1. A single dimension is a scalar in a net.
 */
export function incompatibleInputs(inputs: readonly Link[]): [Link, Link] | undefined {
  const required: { value: string; index: number }[] = [];
  for (const [index, link] of inputs.entries()) {
    if (link.shape === undefined) continue;
    const dimensions = shapeDimensions(link.shape);
    if (dimensions.length === 1) continue;
    let first = index;
    for (const [offset, value] of dimensions.reverse().entries()) {
      if (value === "1") continue;
      const prior = required[offset];
      if (!prior) required[offset] = { value, index };
      else if (value !== prior.value) first = Math.min(first, prior.index);
    }
    if (first < index) return [inputs[first]!, link];
  }
}
