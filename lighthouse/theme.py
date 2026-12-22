"""Build the four Lighthouse Cove themes using the rendered stills and palettes."""
from scene import scene_css
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
COLORS = ("sea-glass", "sun-gold", "coral", "violet")
PREFIX = "pixel-horizons-lighthouse-cove-"


def lighthouse_theme(hue):
    title = hue.replace("-", " ").title()
    palette = json.loads((ROOT / "palettes.json").read_text(encoding="utf-8"))[hue]
    css = scene_css(ROOT / "stills", hue, PREFIX + hue, focus=10)
    return {
        "version": 1, "id": PREFIX + hue, "name": f"Lighthouse Cove · {title}",
        "appearance": "dark", "author": "Majkey25",
        "description": f"A lighthouse watches over a rocky cove with {title} accents. "
                       "Waves break on the cliffs by day. At night, the beam sweeps over the water. "
                       "Includes a still scene for reduced motion.",
        "colors": palette["dark"], "variants": {"light": palette["light"]}, "css": css,
    }
