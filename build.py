"""Build the static gallery and deterministic downloads with Python 3.10+."""

from hashlib import sha256
import json
from pathlib import Path
from shutil import copyfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from controls import verify
from compact import compact_theme
from lighthouse.theme import COLORS, PREFIX
from paintings import PAINTINGS
from scene import check_animation
from terminal import RAMPS

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "_site"
THEMES = ROOT / "themes"
DOWNLOADS = SITE / "downloads"


def package(name: str, files: list[Path], *, grouped: bool = False) -> str:
    path = DOWNLOADS / f"{name}.zip"
    guide = ROOT / ("IMPORT.md" if grouped else "INSTALL.md")
    with ZipFile(path, "w") as archive:
        for src in [guide, ROOT / "LICENSE", *files]:
            entry = ZipInfo(src.name if grouped else src.relative_to(ROOT).as_posix())
            entry.external_attr = 0o100644 << 16
            data = compact_theme(src) if grouped and src.suffix == ".json" else src.read_bytes()
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED)
    with ZipFile(path) as archive:
        if archive.testzip() is not None:
            raise ValueError(f"Corrupt archive: {name}")
    return f"{sha256(path.read_bytes()).hexdigest()}  {path.name}\n"


def build() -> None:
    verify()
    if SITE.exists():
        raise SystemExit("Build in a clean checkout without an existing _site directory.")
    catalog = (ROOT / "gallery.js").read_text(encoding="utf-8")
    files: list[Path] = []
    packs: dict[str, list[Path]] = {}
    for src in sorted(THEMES.glob("*.json")):
        theme = json.loads(src.read_text(encoding="utf-8"))
        slug = src.stem.removeprefix("pixel-horizons-")
        if theme["id"] != src.stem or f'"{slug}"' not in catalog or theme["version"] != 1:
            raise ValueError(f"Check the gallery entry for {src.name}")
        if {theme["appearance"], *theme["variants"]} != {"light", "dark"}:
            raise ValueError(f"Missing appearance in {src.name}")
        if not 0 < len(theme["css"]) <= 100_000:
            raise ValueError(f"Check CSS length in {src.name}")
        for mode in ("light", "dark"):
            if not (ROOT / "assets" / "scenes" / f"{src.stem}-{mode}.png").is_file():
                raise ValueError(f"Missing {mode} poster for {src.name}")
        members = [src]
        if "--theme-background-image" in theme["css"]:
            film = src.with_suffix(".webp")
            with film.open("rb") as stream:
                header = stream.read(12)
            if header[:4] != b"RIFF" or header[8:] != b"WEBP" or film.stat().st_size > 16 * 1024**2:
                raise ValueError(f"Invalid background for {src.name}")
            check_animation(film)
            members.append(film)
        packs[src.stem] = members
        files.extend(members)

    terminals = [THEMES / f"fallout-terminal-{hue}.json" for hue in RAMPS]
    lighthouse = [file for hue in COLORS for file in packs[PREFIX + hue]]
    paintings = [file for slug in PAINTINGS for file in packs["van-gogh-" + slug]]
    grouped = [f for f in [*terminals, *lighthouse, *paintings] if f.suffix == ".json"]
    if len(packs) != 32 or len(files) != 58 or set(THEMES.iterdir()) != set(files):
        raise ValueError("Expected 32 themes and 26 companion files")
    size = sum(path.stat().st_size for path in THEMES.glob("*.json"))
    if size > 2 * 1024**2:
        raise ValueError(f"T3 Code only reads 2 MiB of JSON. This collection uses {size} bytes.")
    DOWNLOADS.mkdir(parents=True)
    for src in [ROOT / "LICENSE", ROOT / "index.html", ROOT / "gallery.css", ROOT / "gallery.js",
                ROOT / "simulator.css", ROOT / "simulator.js",
                *files, *(ROOT / "assets").rglob("*")]:
        if src.is_file():
            dest = SITE / src.relative_to(ROOT)
            dest.parent.mkdir(parents=True, exist_ok=True)
            copyfile(src, dest)

    sums = [package("pixel-horizons", files), package("fallout-terminal", terminals),
            package("lighthouse-cove", lighthouse), package("van-gogh", paintings),
            package("theme-collections", grouped, grouped=True)]
    sums.extend(package(name, members) for name, members in packs.items())
    (DOWNLOADS / "SHA256SUMS.txt").write_text("".join(sums), encoding="ascii", newline="\n")
    site_bytes = sum(path.stat().st_size for path in SITE.rglob("*") if path.is_file())
    if site_bytes > 1_000_000_000:
        raise ValueError(f"GitHub Pages allows 1 GB. This build uses {site_bytes:,} bytes.")
    print(f"Built {len(packs)} themes ({size} JSON bytes) and {len(sums)} verified downloads. "
          f"Site size: {site_bytes:,} bytes.")


if __name__ == "__main__":
    build()
