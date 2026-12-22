"""Van Gogh scenes in pixel art and their T3 Code palettes in two lights."""
from pathlib import Path
from scene import scene_css

ROOT = Path(__file__).resolve().parent / "van-gogh"
PAINTINGS = {
    # Title, vertical focus, horizontal focus on phones and desktops, and the pigments for each mode.
    "starry-night": (
        "The Starry Night", 35, (.18, .62),
        ("#f0f3f7", "#172954", "#244f8a", "#5981ce"),
        ("#0b1533", "#f0f2fd", "#ffce59", "#5476d6"),
        "Brush dashes stream through a slowly turning sky above Saint-Rémy. Windows go out one by one while a shepherd "
        "leads the flock home by lantern. By day, swallows ride the swirl over ripe wheat.",
    ),
    "cafe-terrace": (
        "Café Terrace at Night", 40, (.12, .45),
        ("#fff3d4", "#30283b", "#714206", "#e7a12d"),
        ("#0a1430", "#fff4d8", "#81caff", "#4875ba"),
        "The gaslit terrace glows on the Place du Forum in Arles while a waiter serves under flower-like stars. By day the "
        "same square wakes up with a flower cart, pigeons and a shopkeeper sweeping his step.",
    ),
    "sunflowers": (
        "Sunflowers", 55, (.03, .5),
        ("#fcf2d3", "#2f331f", "#695006", "#c09304"),
        ("#061a3a", "#fff4cd", "#ffb858", "#b99239"),
        "A bee visits the sunflowers by the window in Vincent's studio in Arles. At night, an oil lamp "
        "turns the yellow wall gold while the cat watches the stars.",
    ),
    "wheat-field": (
        "Wheat Field with Cypresses", 45, (.98, .72),
        ("#edf5e6", "#112d2b", "#155642", "#38887c"),
        ("#0c201f", "#f7f3d9", "#85d6ae", "#629b75"),
        "Wind ripples the wheat below two cypresses. Clouds curl above the Alpilles as a painter works at his easel. "
        "At night a barn owl flies over the field of fireflies.",
    ),
}


def mix(a, b, amount):
    def channel(i):
        first, second = int(a[i:i + 2], 16), int(b[i:i + 2], 16)
        return round(first + (second - first) * amount)
    return "#" + "".join(f"{channel(i):02x}" for i in (1, 3, 5))


def palette(slug, mode):
    light = mode == "light"
    paper, ink, accent, pigment = PAINTINGS[slug][3 if light else 4]
    reverse = "#ffffff" if light else paper
    muted = mix(ink, paper, .175 if light else .24)
    surface = mix(paper, "#ffffff", .48) if light else mix(paper, pigment, .135)
    raised = mix(surface, "#ffffff", .4) if light else mix(paper, pigment, .24)
    edge = mix(paper, pigment, .4)
    accent_wash = mix(paper, pigment, .22 if light else .33)
    sidebar = mix(paper, pigment, .08)
    return {
        "canvas": paper, "chrome": paper, "sidebar": sidebar, "sidebarForeground": ink,
        "sidebarMutedForeground": muted, "surface": surface, "surfaceRaised": raised,
        "text": ink, "textMuted": muted, "border": edge, "accent": accent,
        "accentForeground": reverse, "accentSurface": accent_wash,
        "messageSurface": mix(paper, pigment, .16 if light else .28),
        "messageForeground": ink, "messageAction": accent, "messageActionForeground": reverse,
        "codeBackground": sidebar, "codeForeground": ink, "terminalBackground": paper,
        "terminalForeground": ink, "terminalCursor": accent,
        "toolbar": paper, "toolbarForeground": ink, "toolbarBorder": edge,
        "toolbarControl": raised, "toolbarControlForeground": ink, "toolbarControlHover": accent_wash,
        "focus": accent, "input": surface, "sidebarControlSurface": raised,
        "sidebarRowHover": mix(paper, pigment, .15), "sidebarRowActive": accent_wash,
        "sidebarRowSelected": mix(paper, pigment, .26 if light else .36),
        "sidebarBorder": edge, "terminalSelection": accent_wash,
        "terminalScrollbar": mix(ink, paper, .37), "terminalScrollbarHover": accent,
        "surfaceOverlay": surface, "secondary": sidebar, "secondaryForeground": ink,
        "muted": surface, "mutedForeground": muted, "placeholder": muted,
        "secondaryLabel": muted, "iconMuted": muted,
        "searchMatchBackground": "#f8dfa1" if light else "#54462c",
        "searchMatchForeground": ink, "searchMatchActiveBackground": accent,
        "searchMatchActiveForeground": reverse,
        "error": "#b72e37", "errorForeground": "#962231" if light else "#ffada7",
        "errorSurface": "#ffeae7" if light else "#4c2025",
        "warning": "#8f5105" if light else "#ffcf74",
        "warningForeground": "#673506" if light else "#ffdb95",
        "warningSurface": "#fff0c4" if light else "#432f1e",
        "update": accent, "updateForeground": accent, "updateSurface": sidebar,
        "accentSurfaceForeground": ink, "messageActionHover": mix(accent, ink, .15),
    }


def painting_theme(slug):
    title, focus, anchor, _, _, description = PAINTINGS[slug]
    theme_id = "van-gogh-" + slug
    css = scene_css(ROOT / "stills", slug, theme_id, focus=focus, anchor=anchor)
    return {
        "version": 1, "id": theme_id, "name": f"Van Gogh · {title}", "appearance": "dark",
        "author": "Majkey25", "description": description,
        "colors": palette(slug, "dark"), "variants": {"light": palette(slug, "light")}, "css": css,
    }
