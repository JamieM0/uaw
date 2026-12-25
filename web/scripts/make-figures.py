#!/usr/bin/env python3
"""Make the small font that draws Studio's numbers.

    python3 scripts/make-figures.py Inter[opsz,wght].ttf

Clash Grotesk has no tabular figures, so times and amounts set in it do not
line up. This takes the tabular figures of Inter, and the signs that stand
beside them, scales them to the height of Clash Grotesk's figures, and writes
assets/InterFigures/InterFigures-Variable.woff2. Nothing else is in the file.

Inter comes from https://github.com/google/fonts/tree/main/ofl/inter under the
SIL Open Font License 1.1, which allows a changed copy. The licence is beside
the font. Needs fontTools and brotli.
"""

import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
CLASH = ROOT / "assets/ClashGrotesk/WEB/fonts/ClashGrotesk-Variable.woff2"
OUT = ROOT / "assets/InterFigures/InterFigures-Variable.woff2"
SIGNS = "%:.°×+−"
# Inter's weights that look like Clash Grotesk at 400 and at 700.
LIGHT, HEAVY = 360, 840
# Clash Grotesk is set tighter than Inter. This much, in em, goes from each side of a figure.
TIGHTER = 0.012


def tabular(font):
    """The glyph that the `tnum` feature gives for each glyph that it changes."""
    table = font["GSUB"].table
    lookups = {
        index
        for record in table.FeatureList.FeatureRecord
        if record.FeatureTag == "tnum"
        for index in record.Feature.LookupListIndex
    }
    out = {}
    for index in lookups:
        for sub in table.LookupList.Lookup[index].SubTable:
            out.update(getattr(sub, "ExtSubTable", sub).mapping)
    return out


def main(source):
    font = instantiateVariableFont(
        TTFont(source), {"opsz": 14, "wght": (LIGHT, LIGHT, HEAVY)}
    )
    weight = font["fvar"].axes[0]
    weight.minValue, weight.defaultValue, weight.maxValue = 400, 400, 700
    clash = TTFont(CLASH)
    same_width = tabular(font)
    for table in font["cmap"].tables:
        for digit in map(ord, "0123456789"):
            if digit in table.cmap:
                table.cmap[digit] = same_width.get(table.cmap[digit], table.cmap[digit])

    options = Options()
    options.layout_features = []
    options.name_IDs = [0, 1, 2, 5, 13, 14]
    options.hinting = False
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=[ord(sign) for sign in "0123456789" + SIGNS])
    subsetter.subset(font)

    # A bigger em makes everything smaller, without touching an outline.
    zero = font["glyf"][font.getBestCmap()[ord("0")]].yMax / font["head"].unitsPerEm
    clash_units = clash["head"].unitsPerEm
    clash_zero = clash["glyf"][clash.getBestCmap()[ord("0")]].yMax / clash_units
    units = round(font["head"].unitsPerEm * zero / clash_zero)
    font["head"].unitsPerEm = units
    side = round(TIGHTER * units)
    glyphs = font["glyf"]
    for name in font.getGlyphOrder():
        glyph = glyphs[name]
        glyph.expand(glyphs)
        if not glyph.numberOfContours:
            continue
        # A glyph made of others moves when they do.
        if not glyph.isComposite():
            glyph.coordinates.translate((-side, 0))
            glyph.recalcBounds(glyphs)
        advance, bearing = font["hmtx"][name]
        font["hmtx"][name] = (advance - 2 * side, bearing - side)
    # The same line box as Clash Grotesk, so a number never moves its line.
    scale = units / clash_units
    for field in ("ascent", "descent", "lineGap"):
        setattr(font["hhea"], field, round(getattr(clash["hhea"], field) * scale))
    for field in ("sTypoAscender", "sTypoDescender", "sTypoLineGap", "usWinAscent", "usWinDescent"):
        setattr(font["OS/2"], field, round(getattr(clash["OS/2"], field) * scale))

    widths = {font["hmtx"][font.getBestCmap()[ord(digit)]][0] for digit in "0123456789"}
    if len(widths) != 1:
        sys.exit(f"The figures have {len(widths)} widths, not one.")
    font.flavor = "woff2"
    font.save(OUT)
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size} bytes, each figure {widths.pop() / units:.3f} em")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
