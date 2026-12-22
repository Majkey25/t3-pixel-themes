"""Shared layout and animation checks for illustrated themes."""
from base64 import b64encode
from pathlib import Path
from struct import unpack

ROOT = Path(__file__).resolve().parent


def dimensions(theme_id):
    sizes = []
    for mode in ("light", "dark"):
        with (ROOT / "assets" / "scenes" / f"{theme_id}-{mode}.png").open("rb") as poster:
            poster.seek(16)
            sizes.append(unpack(">II", poster.read(8)))
    if sizes[0] != sizes[1]:
        raise ValueError(f"Mismatched posters for {theme_id}")
    return sizes[0]


def check_animation(path):
    """The CSS reveals one half of a looping day/night pair."""
    w, h = dimensions(path.stem)
    expected = (w * 2, h)
    data = path.read_bytes()
    offset, frames, duration = 12, 0, 0
    size = loop = None
    while offset + 8 <= len(data):
        kind = data[offset:offset + 4]
        length = int.from_bytes(data[offset + 4:offset + 8], "little")
        start = offset + 8
        offset = start + length + length % 2
        if kind == b"VP8X":
            size = tuple(int.from_bytes(data[start + i:start + i + 3], "little") + 1 for i in (4, 7))
        elif kind == b"ANIM":
            loop = data[start + 4:start + 6]
        elif kind == b"ANMF":
            frames += 1
            delay = int.from_bytes(data[start + 12:start + 15], "little")
            if delay not in (33, 34):
                raise ValueError(f"{path.name} has an unexpected delay at frame {frames}")
            duration += delay
    if (offset != len(data) or size != expected or loop != b"\x00\x00"
            or frames != 1080 or duration != 36_000):
        raise ValueError(f"{path.name} must contain a 36-second day/night loop at 30 fps")


def scene_css(stills, key, theme_id, *, focus, anchor=None):
    """Anchor a detail of the scene as the workspace changes shape."""
    w, h = dimensions(theme_id)
    css = (ROOT / "scene.css").read_text(encoding="utf-8")
    if anchor is None:
        offset = """/* Keep the lantern in frame on phones and beside the chat on desktop. */
  --lamp:clamp(28cqw,(var(--view) - 46rem)/4,34cqw);
  --offset:clamp(var(--view) - var(--scene),var(--lamp) - var(--scene)*.21875,0px);"""
        wide = """@media(min-width:950px){
  [data-workspace-area=conversation]::before{--lamp:max(75px,(var(--view) - 58rem)/4)}
}"""
    else:
        # A phone shows a third of the scene. Desktop windows cut a little off one or both sides.
        phone, desktop = (f"--offset:calc((var(--view) - var(--scene))*{side})" for side in anchor)
        offset = phone + ";"
        wide = f"@media(min-width:950px){{[data-workspace-area=conversation]::before{{{desktop}}}}}"
    for marker, value in {
        "ASPECT": f"{100 * w / h:.6f}", "FOCUS": str(focus), "OFFSET": offset, "WIDE": wide,
    }.items():
        css = css.replace(f"__{marker}__", value)
    for mode in ("light", "dark"):
        [still] = stills.glob(f"{key}-{mode}.*")
        encoded = b64encode(still.read_bytes()).decode("ascii")
        css = css.replace(f"__{mode.upper()}__", f'url("data:image/{still.suffix[1:]};base64,{encoded}")')
    return css
