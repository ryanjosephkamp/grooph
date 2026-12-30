"""
Makes packages/core/src/picture/looks/faces.ts: the lettering the looks draw with, cut down to what a picture needs.

    python scripts/looks-faces.py <folder of the fonts named below>

Needs fontTools and brotli. Each face is one weight and width of an open font (SIL Open Font License 1.1). Every
character is kept as its outline (a TrueType glyph record, composites flattened) and its advance, with the pairs that
are set closer or wider. `face.ts` builds a font of only the letters a picture uses, so nothing here reaches a picture whole.
"""
import base64, json, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen

SRC = Path(sys.argv[1])
OUT = Path(__file__).parent.parent / "packages/core/src/picture/looks/faces.ts"
CHARS = [chr(c) for c in range(0x20, 0x7F)] + [chr(c) for c in range(0xC0, 0x100) if c not in (0xD7, 0xF7)] + list("·×–—‘’“”…•°&±")
FACES = {
    "glass-name": ("anybody.v1.woff2", {"wght": 700}),
    "glass-text": ("atkinson-hyperlegible-next.v1.woff2", {"wght": 440}),
    "glass-bold": ("atkinson-hyperlegible-next.v1.woff2", {"wght": 700}),
    "ribbon-name": ("mona-sans-latin.woff2", {"wght": 700, "wdth": 108}),
    "ribbon-text": ("mona-sans-latin.woff2", {"wght": 430, "wdth": 100}),
    "ribbon-bold": ("mona-sans-latin.woff2", {"wght": 680, "wdth": 100}),
    "arc-name": ("archivo-variable-latin.woff2", {"wght": 820, "wdth": 64}),
    "arc-text": ("archivo-variable-latin.woff2", {"wght": 520, "wdth": 92}),
    "arc-bold": ("archivo-variable-latin.woff2", {"wght": 780, "wdth": 92}),
}
EM = 1000


def pairs(font, wanted):
    """Every kerning pair among `wanted` glyphs, flattened out of the font's GPOS."""
    out = {}
    if "GPOS" not in font:
        return out
    gpos = font["GPOS"].table
    lookups = sorted({i for f in gpos.FeatureList.FeatureRecord if f.FeatureTag == "kern" for i in f.Feature.LookupListIndex})
    for i in lookups:
        for sub in gpos.LookupList.Lookup[i].SubTable:
            if sub.LookupType == 9:
                sub = sub.ExtSubTable
            if sub.LookupType != 2:
                continue
            cover = set(sub.Coverage.glyphs)
            if sub.Format == 1:
                for g, ps in zip(sub.Coverage.glyphs, sub.PairSet):
                    if g not in wanted:
                        continue
                    for r in ps.PairValueRecord:
                        if r.SecondGlyph in wanted and (g, r.SecondGlyph) not in out:
                            out[(g, r.SecondGlyph)] = getattr(r.Value1, "XAdvance", 0) or 0 if r.Value1 else 0
            else:
                c1, c2 = sub.ClassDef1.classDefs, sub.ClassDef2.classDefs
                for a in wanted & cover:
                    row = sub.Class1Record[c1.get(a, 0)].Class2Record
                    for b in wanted:
                        if (a, b) in out:
                            continue
                        v = row[c2.get(b, 0)].Value1
                        out[(a, b)] = (getattr(v, "XAdvance", 0) or 0) if v else 0
    return {k: v for k, v in out.items() if v}


faces = {}
for name, (file, axes) in FACES.items():
    font = TTFont(SRC / file)
    font = instantiateVariableFont(font, axes, inplace=False) if "fvar" in font else font
    cmap, glyphs, upm = font.getBestCmap(), font.getGlyphSet(), font["head"].unitsPerEm
    k = EM / upm
    chars, of = {}, {}
    for ch in CHARS:
        g = cmap.get(ord(ch))
        if g is None:
            continue
        of.setdefault(g, ch)
        rec = DecomposingRecordingPen(glyphs)
        glyphs[g].draw(rec)
        pen = TTGlyphPen(None)
        rec.replay(TransformPen(pen, (k, 0, 0, k, 0, 0)))
        glyph = pen.glyph(round=round) if "round" in TTGlyphPen.glyph.__code__.co_varnames else pen.glyph()
        glyph.recalcBounds(None)
        if glyph.numberOfContours:
            glyph.flags[0] |= 0x40  # its strokes may cross: said so, a Mac draws no seam where they do
        data = glyph.compile(None, recalcBBoxes=True) if glyph.numberOfContours else b""
        chars[ch] = [round(glyphs[g].width * k), base64.b64encode(data).decode()]
    kern = {}
    for (a, b), v in pairs(font, set(of)).items():
        v = round(v * k)
        if abs(v) >= 4 and ord(of[a]) < 0x100 and (ord(of[a]) < 0x7F and (ord(of[b]) < 0x7F or of[b] in "’”")):
            kern.setdefault(of[a], {})[of[b]] = v
    # A row of pairs as text: the second letters that share a value, together.
    rows = {a: "\n".join(f"{v}:{''.join(sorted(b for b in row if row[b] == v))}" for v in sorted(set(row.values()))) for a, row in sorted(kern.items())}
    os2, hhea = font["OS/2"], font["hhea"]
    faces[name] = {"up": round(hhea.ascent * k), "down": round(-hhea.descent * k), "cap": round((getattr(os2, "sCapHeight", 0) or 700 * upm / 1000) * k), "x": round((getattr(os2, "sxHeight", 0) or 500 * upm / 1000) * k), "chars": chars, "kern": rows}
    print(name, len(chars), "characters", sum(len(r) for r in kern.values()), "pairs", sum(len(c[1]) for c in chars.values()) // 1024, "KB")

body = "/** Made by scripts/looks-faces.py from open fonts (SIL Open Font License 1.1); do not edit. Each character is [advance, glyph record], at 1,000 units to the em. */\n"
body += "export type FaceData = { up: number; down: number; cap: number; x: number; chars: Record<string, [number, string]>; kern: Record<string, string> };\n"
body += "export const FACES: Record<string, FaceData> = " + json.dumps(faces, ensure_ascii=False, separators=(",", ":")) + ";\n"
OUT.write_text(body)
print(OUT.name, len(body) // 1024, "KB")
