"""Refresh or verify the self-contained controls in the public theme files."""
import argparse
import json
from pathlib import Path

from terminal import RAMPS, terminal_theme

ROOT = Path(__file__).resolve().parent
MARKER = "/* Pixel Horizons controls."
RADII = {
    "amber-orchard":14, "aurora-watch":12, "bookshop-rain":15, "christmas-village":14,
    "cloudwake":12, "dragon-pass":7, "ember-foundry":2, "glass-reef":15, "jelly-nook":17,
    "lunar-relay":3, "matrix-afterimage":0, "pearl-abyss":16, "pixel-quest-enhanced":9,
    "port-aster":2, "prism-rift":5, "signal-city":0, "sky-harbor":12, "snowline-express":10,
    "tempest-run":2, "windmill-meadow":14,
    **{"fallout-terminal-" + hue: 3 for hue in RAMPS},
}


def with_controls(theme):
    slug = theme["id"].removeprefix("pixel-horizons-")
    template = (ROOT / "controls.css").read_text(encoding="utf-8").strip()
    if not template.startswith(MARKER):
        raise ValueError("Missing controls marker")
    base = theme["css"].partition(MARKER)[0].rstrip()
    css = base + "\n\n" + template.replace("__RADIUS__", f"{RADII[slug]}px")
    if len(css) > 100_000:
        raise ValueError(f"CSS limit exceeded for {slug}")
    return {**theme, "css": css}


def verify(write=False):
    terminals = {f"fallout-terminal-{hue}": hue for hue in RAMPS}
    for theme_id, hue in terminals.items():
        path = ROOT / "themes" / f"{theme_id}.json"
        expected = with_controls(terminal_theme(hue))
        if path.is_file() and json.loads(path.read_text(encoding="utf-8")) == expected:
            continue
        if not write:
            raise ValueError(f"Run python controls.py --write to build {path.name}.")
        path.write_text(json.dumps(expected, indent=2, ensure_ascii=False) + "\n",
                        encoding="utf-8", newline="\n")
    for path in sorted((ROOT / "themes").glob("*.json")):
        if path.stem in terminals:
            continue
        current = json.loads(path.read_text(encoding="utf-8"))
        updated = with_controls(current)
        if current == updated:
            continue
        if not write:
            raise ValueError(f"Outdated controls in {path.name}. Run python controls.py --write.")
        path.write_text(json.dumps(updated, indent=2, ensure_ascii=False) + "\n",
                        encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    verify(parser.parse_args().write)
