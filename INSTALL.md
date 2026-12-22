# Install Pixel Horizons in T3 Code

1. Unzip the download. Each theme includes both Light and Dark.
2. Find the themes directory for your T3 Code profile. The default is `~/.t3/userdata/themes` on macOS and Linux or `%USERPROFILE%\.t3\userdata\themes` on Windows. With a custom profile, ask your T3 Code agent to read `themesDir` using `t3_theme_read`.
3. Back up files with matching names outside the themes directory. Copy the contents of the extracted `themes` folder into it. Keep each animated WebP next to its JSON with the same base name. Fallout Terminal, Matrix Afterimage and Pixel Quest Enhanced are self-contained JSON files.
4. Choose the theme in T3 Code settings. Switch appearance between Light and Dark to see both versions.

For Lighthouse Cove, choose Sea Glass, Sun Gold, Coral or Violet. You can install all four. Keep the matching JSON and WebP files together for each color. Light mode shows daylight, and Dark mode shows the beacon at night.

For Fallout Terminal, install any or all of Green, Amber, Blue and White. Each color appears separately in the theme picker. Screen effects follow the motion setting.

For Van Gogh, choose The Starry Night, Café Terrace at Night, Sunflowers or Wheat Field with Cypresses. Each painting includes a separate light and dark interpretation.

The full download uses 32 theme slots. If you have other themes in the directory, keep your favorites and install only the new pairs you want. T3 Code reads up to 32 files and 2 MiB of JSON from this directory. The background files have a separate limit.

On a slower PC, use the [Lite collection](https://majkey25.github.io/t3-pixel-themes/downloads/pixel-horizons-lite.zip) or the Lite link next to a theme in the gallery. It includes the original 18 landscape animations and four Fallout Terminal colors. Matrix Afterimage, Pixel Quest, Lighthouse Cove and Van Gogh use still backgrounds in Lite. You can also download the [original 24 themes with their original timing](https://github.com/Majkey25/t3-pixel-themes/releases/download/v2026.12.21/pixel-horizons.zip).

Lite uses the same names as the full collection. To switch versions, move the matching JSON and WebP files to a backup folder outside the themes directory. Then copy in the files from the version you want. Keep only the JSON for Lite versions of Lighthouse Cove and Van Gogh.

Each complete collection fits the 2 MiB limit. Some Lite JSON files are larger because they contain the artwork. If you mix Full and Lite, any 30 themes from this release fit together. For 31 or 32, check that the combined size of all JSON files in the themes directory stays at or below 2,097,152 bytes. Move a theme and its matching WebP to your backup folder if necessary.

For one card per series, use the [optional import pack](https://majkey25.github.io/t3-pixel-themes/downloads/theme-collections.zip) and its import guide instead. The imported versions use compact animations for Lighthouse Cove and Van Gogh and take priority over matching folder themes.

Use a T3 Code client with support for theme CSS and companion background files. If an animated scene stays still, check that its WebP is present and that the system allows animation. With reduced motion enabled, the landscapes hold still and the Matrix rain stops.

To uninstall, select a different theme, then remove only the files you copied. Restore your backups if you replaced an earlier version.

[Gallery](https://majkey25.github.io/t3-pixel-themes/) | [Source and credits](https://github.com/Majkey25/t3-pixel-themes#credits)
