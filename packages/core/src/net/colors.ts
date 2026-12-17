import type { ThemeStyle, ThemeValues } from "../picture/themes.js";

/** Keep the seven hues distinct even on themes that use the same ink for unrelated graph marks. */
export function netColors(theme: ThemeValues, mode: "light" | "dark"): ThemeValues["light"] {
  const p = theme[mode];
  const dark = mode === "dark";
  switch (theme.name) {
    case "blueprint": return { ...p, "loop-0": p["loop-1"], "loop-1": dark ? "#69e3dd" : "#087382", "loop-2": dark ? "#ffa077" : "#bd420c" };
    case "chalk": return dark ? { ...p, "loop-3": p["loop-0"], "loop-0": p["loop-3"], "loop-2": "#ffa079", "loop-1": "#72ded9" } : p;
    case "phosphor": return { ...p, "loop-0": p.merge, "loop-1": "#50e6d0", warning: p["loop-1"] };
    case "transit": return { ...p, "loop-0": p.merge, "loop-1": dark ? "#49d6ed" : "#007a90", "loop-2": dark ? "#ff9760" : "#c44800" };
    case "ink": {
      const gray = (i: number) => "#" + (dark ? 255 - 24 * i : 24 * i).toString(16).padStart(2, "0").repeat(3);
      return { ...p, "loop-3": gray(4), "loop-2": gray(1), check: gray(0), warning: gray(6), ok: gray(2), "loop-0": gray(5), "loop-1": gray(3) };
    }
  }
}

export const netStyle: ThemeStyle = {
  colors: netColors,
  scope: '[data-picture="net"]',
  cards: "& [data-block] rect[data-card],",
  transitDashes: '& [data-edge] path[stroke-dasharray="9 3 2 3"]{stroke-dasharray:15 5 3 5;stroke-linecap:butt}',
  // A straight edge has almost no bounding box. Filter the shapes together in drawing coordinates.
  chalkShapes: "& [data-net-shapes]{filter:url(#gp-net-chalk)}",
  chalkFilter: '<filter id="gp-net-chalk" filterUnits="userSpaceOnUse" x="-10%" y="-10%" width="120%" height="120%">',
};
