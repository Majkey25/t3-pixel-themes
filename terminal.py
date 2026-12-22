"""Build the four standalone Fallout Terminal themes from one set of controls."""
from pathlib import Path
import re
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent

# Each ramp runs from the inside of the tube to its brightest phosphor.
RAMPS = {
    "green": [
        "030c07", "06140c", "081d11", "0e2918", "163d25", "24643b", "358952",
        "65b67c", "8bd49b", "69ff8b", "aef7b6", "d3ffcd", "ecf8e6", "f7fcf2",
    ],
    "amber": [
        "100902", "1c1106", "261805", "352209", "4a310f", "78501d", "996823",
        "d09c52", "eaba72", "ffbc48", "ffda8e", "ffe7af", "fcf1d8", "fffaee",
    ],
    "blue": [
        "020b12", "04141e", "081e2b", "0c2b3d", "103e53", "1c627e", "287c9b",
        "64adc8", "91d4e5", "66ddff", "b3ecff", "cff7ff", "e5f4f8", "f4fcff",
    ],
    "white": [
        "0a0c0b", "111412", "1a1e1c", "242a27", "353e39", "535f58", "717d76",
        "a1ada2", "c4cfc5", "f8f6df", "e3e9dd", "f6f7ed", "eeefe7", "fcfcf6",
    ],
}

NOTES = {
    "green": "Green phosphor on deep bottle glass. A radio tower marks the corner of the screen. In daylight the text turns forest green on pale mint.",
    "amber": "Warm amber type on smoked glass, with an instrument dial below the thread list. Light mode uses dark sepia ink on cream.",
    "blue": "Ice blue type lights a midnight console. Light mode pairs a pale blue screen with dark teal ink.",
    "white": "Warm white phosphor on graphite with a faint green cast. Switch to light mode for charcoal type on ivory.",
}


def palette(hue, light):
    ramp = ["#" + value for value in RAMPS[hue]]
    if light:
        screen, ground, raised, recess = 12, 13, 13, 12
        ink, quiet, bright, stroke, primary, inverse, fill = 2, 4, 1, 6, 4, 13, 3
        edge, selection, subtle, hover = 7, 8, 12, 11
        semantic = {
            "error": "#a22721", "errorForeground": "#881c17", "errorSurface": "#ffe5df",
            "warning": "#8f5105", "warningForeground": "#703801", "warningSurface": "#fff0cd",
        }
    else:
        screen, ground, raised, recess = 1, 2, 3, 0
        ink, quiet, bright, stroke, primary, inverse, fill = 10, 8, 11, 7, 9, 0, 10
        edge, selection, subtle, hover = 5, 5, 3, 4
        semantic = {
            "error": "#d8392e", "errorForeground": "#ff9684", "errorSurface": "#371512",
            "warning": "#f4a641", "warningForeground": "#ffcf72", "warningSurface": "#352409",
        }
    roles = {
        "canvas": screen, "chrome": recess, "toolbar": ground,
        "toolbarForeground": ink, "toolbarBorder": edge, "toolbarControl": raised,
        "toolbarControlForeground": ink, "toolbarControlHover": hover,
        "surface": ground, "surfaceRaised": raised, "surfaceOverlay": raised,
        "text": ink, "textMuted": quiet, "border": edge, "input": recess,
        "focus": primary, "accent": primary, "accentForeground": inverse,
        "secondary": subtle, "secondaryForeground": ink, "muted": subtle,
        "mutedForeground": quiet, "placeholder": quiet, "secondaryLabel": quiet,
        "iconMuted": stroke, "update": primary, "updateForeground": primary,
        "updateSurface": subtle, "accentSurface": hover, "accentSurfaceForeground": bright,
        "messageSurface": subtle, "messageForeground": bright, "messageAction": primary,
        "messageActionForeground": inverse, "messageActionHover": fill, "codeBackground": recess,
        "codeForeground": ink, "searchMatchBackground": selection, "searchMatchForeground": bright,
        "searchMatchActiveBackground": primary, "searchMatchActiveForeground": inverse,
        "sidebar": recess, "sidebarForeground": ink, "sidebarMutedForeground": quiet,
        "sidebarControlSurface": ground, "sidebarRowHover": subtle, "sidebarRowActive": hover,
        "sidebarRowSelected": hover, "sidebarBorder": edge, "terminalBackground": recess,
        "terminalForeground": ink, "terminalCursor": primary, "terminalSelection": selection,
        "terminalScrollbar": stroke, "terminalScrollbarHover": primary,
    }
    return {**{key: ramp[i] for key, i in roles.items()}, **semantic}


def data_url(svg):
    svg = re.sub(r">\s+<", "><", " ".join(svg.split())).replace('"', "'")
    data = quote(svg, safe=" /,:;=-_.()'<>!*+@{}").replace("<style", "%3Cstyle").replace("</style", "%3C/style")
    return f'url("data:image/svg+xml,{data}")'


def terminal_theme(hue):
    css = (ROOT / "terminal.css").read_text(encoding="utf-8")
    for path in sorted((ROOT / "assets").glob("terminal-*.svg")):
        svg = path.read_text(encoding="utf-8").replace("__HOT__", "#" + RAMPS[hue][9])
        name = path.stem.removeprefix("terminal-").replace("-", "_").upper()
        # An SVG background ignores the reduced-motion setting, so it needs a still copy.
        still = re.sub(r"<!--live-->.*?<!--/live-->", "", svg, flags=re.S)
        svg = re.sub(r"<!--/?live-->", "", svg)
        css = css.replace(f"__{name}__", data_url(svg)).replace(f"__{name}_STILL__", data_url(still))
    if "__" in css:
        raise ValueError("Unknown artwork in terminal.css")
    return {
        "version": 1, "id": "fallout-terminal-" + hue,
        "name": "Fallout Terminal " + hue.title(), "appearance": "dark",
        "author": "Majkey25", "description": NOTES[hue],
        "colors": palette(hue, False), "variants": {"light": palette(hue, True)},
        "css": css,
    }
