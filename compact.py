"""Build the optional grouped import. Imported themes cannot load companion WebPs."""
from base64 import b64encode
from json import dumps, loads
from math import cos, sin, tau

from lighthouse.theme import PREFIX
from scene import dimensions

SERIES = {
    PREFIX: ("lighthouse-cove", "Lighthouse Cove"),
    "fallout-terminal-": ("fallout-terminal", "Fallout Terminal"),
    "van-gogh-": ("van-gogh", "Van Gogh"),
}


def pulse(duration, delay=0, peak=.8):
    return (f'<animate attributeName="opacity" values="0;{peak};0" dur="{duration}s" '
            f'begin="-{delay}s" repeatCount="indefinite"/>')


def beacon(night):
    rays = ""
    if night:
        # The still already includes the beam. Brighten its cone in place.
        rays = ('<path fill="#fff3ba" d="M112 53 0 -7V11Z">'
                + pulse(6, 0, .18) + '</path><circle cx="112" cy="53" r="6" fill="#fff7bf">'
                + pulse(6) + '</circle>')
    else:
        rays = ('<path fill="#fffbe7" d="m0 1 4 1 3 2 3-2 4-1-4 3-3 2-3-2Z">'
                '<animateMotion path="M-20 87 Q185 24 337 84 T530 65" dur="24s" '
                'repeatCount="indefinite"/></path>')
    # Short glints follow broken wave crests under the sun or moon.
    for i, (x, y, width) in enumerate(((385, 171, 4), (399, 174, 6), (387, 180, 8),
                                        (384, 185, 7), (407, 187, 3), (392, 193, 13),
                                        (377, 199, 9), (395, 202, 7), (389, 210, 14),
                                        (381, 217, 8), (371, 220, 4), (403, 225, 7),
                                        (365, 232, 10))):
        half = width / 2
        rays += (f'<path fill="#fffadb" d="M{x} {y}q{half} -1.8 {width} 0l-3 1Z">'
                 + pulse(3 + i % 2, round(i * .7, 1)) + '</path>')
    return rays


def brushwork(slug, night):
    """The transparent overlay follows the same crop and proportions as the still."""
    ink = "#ffe799" if night else "#ffffd9"
    if slug == "starry-night":
        rings = ""
        for i, (x, y, r) in enumerate(((11, 5, 3), (35, 5, 2), (61, 8, 4), (70, 22, 3),
                                       (24, 16, 2), (33, 30, 2), (91, 16, 8), (13, 45, 2))):
            rings += (f'<path d="M{x-r} {y}q{r * .7} {-2*r} {r*2} -.6" fill="none" '
                      f'stroke="{ink}" stroke-width=".58" stroke-linecap="round">'
                      f'<animateTransform attributeName="transform" type="rotate" from="0 {x} {y}" '
                      f'to="360 {x} {y}" dur="{6 + i % 3 * 3}s" repeatCount="indefinite"/>'
                      + pulse(4, i * .7, .56) + '</path>')
        return rings
    if slug == "cafe-terrace":
        lights = ""
        for i, (x, y) in enumerate(((40, 35), (54, 25), (62, 16), (70, 6), (81, 11),
                                    (24, 47), (25, 55), (51, 61), (61, 60))):
            lights += (f'<ellipse cx="{x}" cy="{y}" rx="{.42 if i < 5 else .7}" ry=".36" fill="{ink}">'
                       + pulse(3 + i % 3, i * .7, .7) + '</ellipse>')
        return lights
    if slug == "sunflowers":
        dust = ""
        for i in range(12):
            x = round(47 + 28 * cos(tau * i / 12))
            y = round(36 + 21 * sin(tau * i / 12))
            dust += (f'<circle r=".31" fill="{ink}"><animateMotion path="M{x} {y}q4 -4 1 -10t2 -10" '
                     f'dur="8s" begin="-{i * .66}s" repeatCount="indefinite"/>'
                     + pulse(8, i * .66, .86) + '</circle>')
        return dust
    waves = ""
    for i in range(9):
        x = i * 7
        y = 77 + (i * 11) % 18
        waves += (f'<path d="M{x} {y}q4 -2 9 -1l-6 .1Z" fill="{ink}">'
                  f'<animateMotion path="M0 0q12 -1 24 1" dur="6s" begin="-{i * .5}s" '
                  'repeatCount="indefinite"/>' + pulse(6, i * .5, .52) + '</path>')
    return waves


def compact_theme(path):
    theme = loads(path.read_text(encoding="utf-8"))
    prefix = next(key for key in SERIES if theme["id"].startswith(key))
    family, label = SERIES[prefix]
    theme["collection"] = {"id": "majkey25." + family, "label": label}
    if family != "fallout-terminal":
        w, h = dimensions(theme["id"])
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * 2}" height="{h}">'
        for side in range(2):
            svg += f'<svg x="{side * w}" width="{w}" height="{h}" overflow="hidden">'
            if family == "lighthouse-cove":
                svg += beacon(side)
            else:
                art = brushwork(theme["id"].removeprefix(prefix), side)
                svg += f'<g transform="scale({w / 100} {h / 100})">{art}</g>'
            svg += '</svg>'
        payload = b64encode((svg + '</svg>').encode("ascii")).decode("ascii")
        css = theme["css"]
        token = "var(--theme-background-image,none)"
        if css.count(token) != 1:
            raise ValueError(f"Expected a single optional animated layer in {path.name}")
        theme["css"] = css.replace(token, f'url("data:image/svg+xml;base64,{payload}")')
    if len(theme["css"]) > 100_000:
        raise ValueError(f"Compact import exceeds the CSS limit for {path.name}")
    return (dumps(theme, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
