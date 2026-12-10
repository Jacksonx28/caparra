#!/usr/bin/env python3
"""Draw a naira sign (U+20A6) for the two site fonts that do not have one.

Neither JetBrains Mono (figures) nor Hanken Grotesk (body) contains a naira
sign, so browsers borrowed one from a system font. Through next/font's metric
fallback that glyph came out about a third too large and heavy, and at small
sizes its bars read like a strikethrough across the amount.

This script builds the sign from each font's own N: the N at a given weight,
plus two bars sized from that weight's crossbar, kept inside the glyph's own
width so they never run into the next digit. Each result is a one-glyph font,
inlined into src/app/naira-sign.css with unicode-range U+20A6, so the
browser uses it for the naira sign only and the real font for everything else.
Bricolage Grotesque (display) has its own naira sign and is left alone.

    pip install fonttools brotli skia-pathops
    python3 scripts/naira-sign.py            # fetches the fonts from Google Fonts
    python3 scripts/naira-sign.py --src DIR  # or reads DIR/jetbrains-latin.woff2, DIR/hanken-latin.woff2
"""
import argparse, base64, io, re, sys, urllib.parse, urllib.request
from pathlib import Path

from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer

FONTS = {
    # css family name: (Google Fonts family, weight range, source file stem)
    "Naira Mono": ("JetBrains Mono", "100..800", "jetbrains-latin"),
    "Naira Sans": ("Hanken Grotesk", "100..900", "hanken-latin"),
}
WEIGHTS = (400, 500, 600, 700)
BAR = 0.55  # bar thickness, as a share of the font's own H crossbar at that weight
GAP = 1.45  # space between the two bars, in bar thicknesses
OVERHANG = 0.3  # how far the bars reach past the N's stems, in stem widths
MARGIN = 0.06  # the bars stop this share of the advance short of the glyph's edges
OUT = Path(__file__).resolve().parent.parent / "src" / "app" / "naira-sign.css"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"


def fetch_latin(family: str, wght: str) -> bytes:
    q = urllib.parse.urlencode({"family": f"{family}:wght@{wght}"})
    css = urllib.request.urlopen(urllib.request.Request(f"https://fonts.googleapis.com/css2?{q}", headers={"User-Agent": UA})).read().decode()
    # the plain latin block is the one whose range starts at U+0000
    for block in css.split("@font-face")[1:]:
        if "U+0000-00FF" in block:
            url = re.search(r"url\((https://[^)]+)\)", block).group(1)
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA})).read()
    sys.exit(f"no latin subset found for {family}")


def outline(font: TTFont, ch: str):
    gs = font.getGlyphSet()
    rp = RecordingPen()
    gs[font.getBestCmap()[ord(ch)]].draw(rp)
    return rp


def bounds_x(rp: RecordingPen):
    xs = [p[0] for _, args in rp.value for p in args]
    return min(xs), max(xs)


def h_metrics(font: TTFont):
    """stem width and crossbar (bottom, top) of the H at this weight"""
    rp = outline(font, "H")
    pts = [p for _, args in rp.value for p in args]
    x0 = min(p[0] for p in pts)
    stem = min(p[0] for p in pts if p[0] > x0 + 5) - x0
    cap = max(p[1] for p in pts)
    inner = sorted({p[1] for p in pts if 5 < p[1] < cap - 5})
    return stem, inner[0], inner[-1]


def build(src: bytes, weight: int) -> bytes:
    font = instancer.instantiateVariableFont(TTFont(io.BytesIO(src)), {"wght": weight})
    stem, cb0, cb1 = h_metrics(font)
    n = outline(font, "N")
    nx0, nx1 = bounds_x(n)
    adv = font["hmtx"][font.getBestCmap()[ord("N")]][0]
    t = round((cb1 - cb0) * BAR)
    gap = round(t * GAP)
    mid = (cb0 + cb1) / 2
    lo = round(mid - gap / 2 - t)
    hi = round(mid + gap / 2)
    bx0 = round(max(nx0 - stem * OVERHANG, adv * MARGIN))
    bx1 = round(min(nx1 + stem * OVERHANG, adv * (1 - MARGIN)))

    pen = TTGlyphPen(None)
    n.replay(pen)
    for y in (lo, hi):  # clockwise, like the font's own outer contours
        pen.moveTo((bx0, y))
        pen.lineTo((bx0, y + t))
        pen.lineTo((bx1, y + t))
        pen.lineTo((bx1, y))
        pen.closePath()
    name = "uni20A6"
    glyph = pen.glyph()
    order = font.getGlyphOrder()
    if name not in order:
        font.setGlyphOrder(order + [name])
    font["glyf"][name] = glyph
    glyph.recalcBounds(font["glyf"])
    font["hmtx"][name] = (adv, glyph.xMin)
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap[0x20A6] = name
    removeOverlaps(font, [name], removeHinting=True)

    opts = Options()
    opts.layout_features = []
    opts.hinting = False
    opts.notdef_outline = False
    opts.name_IDs = [1, 2]
    opts.flavor = "woff2"
    sub = Subsetter(opts)
    sub.populate(unicodes=[0x20A6])
    sub.subset(font)
    font.flavor = "woff2"
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", help="folder with jetbrains-latin.woff2 and hanken-latin.woff2")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()
    css = [
        "/* Generated by scripts/naira-sign.py: the naira sign drawn from each font's own N.",
        "   Used for U+20A6 only (see unicode-range); everything else comes from the real font. */",
    ]
    for family, (gfam, wght, stem) in FONTS.items():
        src = Path(args.src, f"{stem}.woff2").read_bytes() if args.src else fetch_latin(gfam, wght)
        for w in WEIGHTS:
            data = build(src, w)
            b64 = base64.b64encode(data).decode()
            css.append(
                f'@font-face {{ font-family: "{family}"; font-style: normal; font-weight: {w}; font-display: block;'
                f' unicode-range: U+20A6; src: url(data:font/woff2;base64,{b64}) format("woff2"); }}'
            )
            print(f"{family} {w}: {len(data)} bytes")
    Path(args.out).write_text("\n".join(css) + "\n")
    print("wrote", args.out)


if __name__ == "__main__":
    main()
