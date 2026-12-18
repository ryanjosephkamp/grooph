import type { Link } from "./types.js";

/** Only unwrap a pair that encloses the entire shape. Each dimension can have its own delimiters. */
function wrapped(text: string): boolean {
  if (text[0] !== "(" && text[0] !== "[") return false;
  const stack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[") stack.push(c === "(" ? ")" : "]");
    if (c === ")" || c === "]") {
      if (stack.pop() !== c) return false;
      if (!stack.length) return i === text.length - 1;
    }
  }
  return false;
}

export function shapeDimensions(shape: string): string[] {
  let text = shape.trim().toLowerCase().replace(/\s+/g, " ");
  if (wrapped(text)) text = text.slice(1, -1);
  // Consume both spaces so the middle x in B x x x d stays a dimension.
  const parts = text.replace(/,\s*$/, "").split(/[×*,]/).flatMap((part) => part.trim().split(" x "));
  return parts.flatMap((part) => {
    // A numeric token can contain several dimensions. Names such as conv2x2 stay intact.
    const words = part.split(" ").map((word) => /^[\dx]+$/.test(word) ? word.replace(/(?<=\d)x(?=\d)/g, "×") : word);
    return words.join("").split("×");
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
