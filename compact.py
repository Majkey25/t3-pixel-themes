"""Build animated grouped imports and still Lite themes without companion WebPs."""
from base64 import b64encode
from json import dumps, loads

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
                + pulse(9, 0, .18) + '</path><circle cx="112" cy="53" r="6" fill="#fff7bf">'
                + pulse(9) + '</circle>')
    else:
        rays = ('<path fill="#fffbe7" d="m0 1 4 1 3 2 3-2 4-1-4 3-3 2-3-2Z">'
                '<animateMotion path="M-20 87 Q185 24 337 84 T530 65" dur="36s" '
                'repeatCount="indefinite"/></path>')
    # Short glints follow broken wave crests under the sun or moon.
    for i, (x, y, width) in enumerate(((385, 171, 4), (399, 174, 6), (387, 180, 8),
                                        (384, 185, 7), (407, 187, 3), (392, 193, 13),
                                        (377, 199, 9), (395, 202, 7), (389, 210, 14),
                                        (381, 217, 8), (371, 220, 4), (403, 225, 7),
                                        (365, 232, 10))):
        half = width / 2
        rays += (f'<path fill="#fffadb" d="M{x} {y}q{half} -1.8 {width} 0l-3 1Z">'
                 + pulse(5 + i % 2, round(i * .9, 1)) + '</path>')
    return rays


# Lights that already burn in the stills, in scene pixels: x, y and half width.
STARS = ((33, 20, 3), (104, 11, 2), (152, 16, 3), (190, 20, 2), (106, 47, 3), (297, 25, 3), (352, 62, 3),
         (138, 95, 2), (11, 121, 2), (42, 139, 2), (160, 147, 4), (452, 49, 5))
CAFE_STARS = ((131, 14, 3), (176, 33, 2), (241, 15, 3), (214, 62, 3), (318, 13, 2), (339, 52, 3), (421, 22, 3), (478, 14, 2))
PANES = ((409, 49, 2), (437, 47, 2), (463, 50, 2), (411, 66, 2), (438, 64, 2), (424, 78, 2))


def lights(spots, ink, peak):
    """Each spot swells and fades as a small pixel cross."""
    return "".join(
        f'<path d="M{x - r} {y}h{2 * r + 1}v1h-{2 * r + 1}zM{x} {y - r}h1v{2 * r + 1}h-1z" fill="{ink}">'
        + pulse(5 + i % 4, round(i * 1.3, 1), peak) + '</path>'
        for i, (x, y, r) in enumerate(spots))


def drifting(count, ink, path, seconds, place):
    """Small dashes that follow one path at different times."""
    marks = ""
    for i in range(count):
        x, y, width = place(i)
        start = round(i * seconds / count, 1)
        marks += (f'<path d="M{x} {y}h{width}v1h-{width}z" fill="{ink}">'
                  f'<animateMotion path="{path}" dur="{seconds}s" begin="-{start}s" repeatCount="indefinite"/>'
                  + pulse(seconds, start, .7) + '</path>')
    return marks


def brushwork(slug, night):
    """A transparent overlay with the same crop and proportions as the still."""
    if slug == "starry-night":
        return lights(STARS, "#fff3b8" if night else "#ffffff", .75)
    if slug == "cafe-terrace":
        if night:
            return lights(((104, 153, 3), *CAFE_STARS), "#fff0b0", .7)
        return lights(((24, 160, 1), (420, 180, 1), (460, 180, 1), (136, 190, 1)), "#ffffff", .8)
    if slug == "sunflowers":
        if night:
            return lights(((138, 180, 3), *PANES), "#fff0a8", .7)
        # Dust hangs in the sunbeam that falls from the window to the floor.
        return drifting(10, "#fffbe0", "M0 0q-14 22 -34 40", 16, lambda i: (440 - i * 11, 150 + i * 37 % 60, 1))
    if night:
        return lights([(30 + i * 97 % 460, 196 + i * 29 % 70, 1) for i in range(14)], "#eaff9a", .9)
    return drifting(12, "#fff6c8", "M0 0q40 -3 80 2", 14, lambda i: (10 + i * 83 % 400, 200 + i * 31 % 60, 9))


def compact_theme(path, grouped=True):
    theme = loads(path.read_text(encoding="utf-8"))
    prefix = next(key for key in SERIES if theme["id"].startswith(key))
    family, label = SERIES[prefix]
    if grouped:
        theme["collection"] = {"id": "majkey25." + family, "label": label}
    layer = "none"
    if grouped and family != "fallout-terminal":
        w, h = dimensions(theme["id"])
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * 2}" height="{h}">'
        for side in range(2):
            svg += f'<svg x="{side * w}" width="{w}" height="{h}" overflow="hidden">'
            if family == "lighthouse-cove":
                svg += beacon(side)
            else:
                svg += brushwork(theme["id"].removeprefix(prefix), side)
            svg += '</svg>'
        payload = b64encode((svg + '</svg>').encode("ascii")).decode("ascii")
        layer = f'url("data:image/svg+xml;base64,{payload}")'
    if family != "fallout-terminal":
        css = theme["css"]
        token = "var(--theme-background-image,none)"
        if css.count(token) != 1:
            raise ValueError(f"Expected a single optional animated layer in {path.name}")
        theme["css"] = css.replace(token, layer)
    if len(theme["css"]) > 100_000:
        raise ValueError(f"Compact import exceeds the CSS limit for {path.name}")
    return (dumps(theme, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
