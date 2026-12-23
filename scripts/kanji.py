# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.69.1"]
# ///
# uv installs the package above for this run only, so no editor environment has it.
# pyright: reportMissingImports=false
"""Writes mods/kumi-side/kanji/: one SVG per Japanese word of lib/words.js, tinted where it is drawn.

    uv run scripts/kanji.py [NotoSerifCJK-VF.ttc]

(tests/kanji-words.test.mjs reports a word without its file, or a file without its word.)
Source: Noto Serif CJK JP, weight 900 (SIL OFL 1.1, licenses/noto-serif-cjk-OFL.txt), condensed to
62% in the coordinates. Files, not paths built by the mods: gpui drops the thin strokes of a path
this small, and Herdr stops a render whose script takes over 50 ms, of which a word takes over one.
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "mods/kumi-side/kanji"
FAMILY = "Noto Serif CJK JP"
WEIGHT = 900
CONDENSE = 0.62
# eva.js draws a word in this box: 960 high, its baseline at 860, 640 from one character to the
# next, each 620 wide.
BASELINE, HEIGHT, ADVANCE, WIDTH = 860, 960, 640, 620


def words() -> list[str]:
    text = (ROOT / "lib/words.js").read_text(encoding="utf-8")
    return sorted(set(re.findall(r'"([぀-ヿ一-鿿]+)"', text)))


def file_of(word: str) -> str:
    """The same name as wordFile() in lib/words.js."""
    return "-".join(f"{ord(c):x}" for c in word) + ".svg"


def load(argument: str | None):
    from fontTools.ttLib import TTCollection

    file = argument or subprocess.run(["fc-match", "-f", "%{file}", FAMILY], check=True, capture_output=True, text=True).stdout
    for font in TTCollection(file).fonts:
        if str(font["name"].getDebugName(16) or font["name"].getDebugName(1)) == FAMILY:
            return font
    raise SystemExit(f"{file}: no {FAMILY}")


def main() -> None:
    from fontTools.misc.transform import Transform
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen

    font = load(sys.argv[1] if len(sys.argv) > 1 else None)
    cmap, glyphs = font.getBestCmap(), font.getGlyphSet(location={"wght": WEIGHT})
    credit = f"{FAMILY} {WEIGHT}, {str(font['name'].getDebugName(5)).split(';')[0]}, condensed. (c) Adobe, SIL OFL 1.1"
    TARGET.mkdir(exist_ok=True)
    for old in TARGET.glob("*.svg"):
        old.unlink()
    for word in words():
        missing = [c for c in word if ord(c) not in cmap]
        if missing:
            raise SystemExit(f"the font lacks {''.join(missing)}")
        pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
        for i, char in enumerate(word):
            glyphs[cmap[ord(char)]].draw(TransformPen(pen, Transform(CONDENSE, 0, 0, -1, i * ADVANCE, BASELINE)))
        width = len(word) * ADVANCE - (ADVANCE - WIDTH)
        (TARGET / file_of(word)).write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {HEIGHT}"><!-- {word}: {credit} -->'
            f'<path d="{pen.getCommands()}"/></svg>\n', encoding="utf-8")
    print(f"wrote {TARGET.relative_to(ROOT)}/: {len(words())} words")


if __name__ == "__main__":
    main()
