import type { ThemeStyle, ThemeValues } from "../picture/themes.js";

/** Keep the seven hues distinct even on themes that use the same ink for unrelated graph marks. */
export function netColors(theme: ThemeValues, mode: "light" | "dark"): ThemeValues["light"] {
  const p = theme[mode];
  const dark = mode === "dark";
  switch (theme.name) {
    case "blueprint": return { ...p, "ink-3": dark ? "#b6aeaa" : p["ink-3"], check: dark ? "#85c4ff" : p.check, "loop-0": p["loop-1"], "loop-1": dark ? "#69e3dd" : "#087382", "loop-2": dark ? "#ffa077" : "#bd420c" };
    case "chalk": return dark ? { ...p, accent: p.ink, "loop-3": p["loop-0"], "loop-0": p["loop-3"], "loop-2": "#ffa079", "loop-1": "#72ded9" } : { ...p, accent: p.ink };
    case "phosphor": return { ...p, "ink-3": "#a7b6b1", accent: "#efffd4", "ink-2": "#d1e4dd", "loop-0": p.merge, "loop-1": "#50e6d0", warning: p["loop-1"] };
    case "transit": return { ...p, route: p["ink-2"], "loop-0": p.merge, "loop-1": dark ? "#49d6ed" : "#007a90", "loop-2": dark ? "#ff9760" : "#c44800" };
    case "ink": return { ...p, "ink-3": p.ink };
  }
}

export const netStyle: ThemeStyle = {
  colors: netColors,
  scope: '[data-picture="net"]',
  cards: '& [data-block] rect[data-card][rx="8"],',
  finish(svg, name) {
    // Keep the tip anchored at the port in renderers without CSS transform-box.
    if (name === "transit") return svg.replaceAll('d="M0 0L-8 4L-8 -4Z"', 'd="M0 0L-12 6L-12 -6Z"')
      .replaceAll('stroke-width="3.8"', 'stroke-width="7"');
    if (name !== "ink") return svg;
    const families = /(<g data-key="">)(<rect [^>]+\/>)<g data-families="(\d+)">[^]*?<\/g>(<\/g>)?/.exec(svg);
    if (!families) return svg;
    // The family swatches occupy whole rows. Lift the remaining key and credit into that space.
    const [, key, divider, height, empty] = families;
    const dy = Number(height) + (empty ? 4 : 0);
    const rest = `<g transform="translate(0 -${dy})">`;
    return svg.replace(families[0], empty ? rest : divider! + rest + key!).replace("</svg>", "</g></svg>")
      .replace(/(viewBox="0 0 \d+ )(\d+)(" width="\d+" height=")\d+"/, (_, a, h, b) => a + (h - dy) + b + (h - dy) + '"');
  },
  transitDashes: '& [data-edge] path[stroke-width="1.8"][fill="none"]{stroke-width:5.5}' +
    '& [data-edge] path[stroke-dasharray="9 3 2 3"]{stroke-dasharray:15 5 3 5;stroke-linecap:butt}',
  // A straight edge has almost no bounding box. Filter the shapes together in drawing coordinates.
  chalkShapes: "& [data-net-shapes]{filter:url(#gp-net-chalk)}",
  chalkFilter: '<filter id="gp-net-chalk" filterUnits="userSpaceOnUse" x="-10%" y="-10%" width="120%" height="120%">',
};
