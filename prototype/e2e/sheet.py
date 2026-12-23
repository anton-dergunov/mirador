# /// script
# dependencies = ["pillow"]
# ///
"""Puts several screenshots side by side: uv run e2e/sheet.py out.png height name..."""
import sys; from pathlib import Path; from PIL import Image
d = Path(__file__).resolve().parents[2] / "private/mockups/looks"; h = int(sys.argv[2])
ims = [Image.open(d / f"{n}.png").convert("RGB") for n in sys.argv[3:]]; ims = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]
out = Image.new("RGB", (sum(i.width for i in ims) + 12 * (len(ims) - 1), h), "#888"); x = 0
for i in ims: out.paste(i, (x, 0)); x += i.width + 12
out.save(sys.argv[1])
