# Artwork, audio and third-party credits

## User-authored character artwork

`public/assets/octocat.png`, `octocat-lighting.png` and `octocat.json` are the unmodified **Gameset_01.png**, **Gameset_Lighting_01.png** and **GameSet_01.json** files authored and supplied by **CameronFoxly**. The author confirmed permission for this project's use and redistribution. The base colors, named frames, transparent margins and silhouette are preserved; a runtime shader uses the companion off-white lighting mask, clipped to the base alpha, to reflect the active teal ground.

This artwork is **not covered by the repository's MIT code license**. Original artwork rights are reserved by its author. No additional general-purpose asset license is granted here; contact the author for other uses.
`public/favicon.png` is the supplied 116x116 character icon, preserved byte-for-byte with its original colors and crop. `docs/images/gameplay.gif` (original name `screenshot1-2.gif`) is the supplied animated gameplay capture; `docs/images/gameplay.png` is the earlier still. Both are unmodified documentation assets, not part of the runtime download. The same reserved-artwork terms apply.

Octocat, GitHub and associated character/trademark rights belong to their respective rights holders. Permission to distribute this particular artwork does not transfer or waive those rights. Forking Hell is an independent project and is not endorsed by GitHub.

## Original project assets

The supplied AI Credit strip (`public/assets/coin.png`, original name `coin_02.png`) and static icon (`public/assets/coin-static.png`, original name `coin_static_02.png`) are CameronFoxly's authored artwork, stored byte-for-byte under the reserved-artwork terms above. The five 10x12 world/flight frames and 10x12 HUD icon retain their colors, transparency and native texel size. The world loop uses the existing approximately 785ms signed-time rotation period; acquired credits continue rotating on forward action time. Reduced effects holds frame zero. Highlights are baked into the artwork, without an additional procedural shimmer; the one-frame acquisition flash is a runtime alpha-preserving white tint.

The supplied Copilot pickup sheet and atlas (`public/assets/copilot.png/json`, original names `copilot_01.png/json`) are CameronFoxly's authored artwork, stored byte-for-byte under the reserved-artwork terms above. All eight 18x12 frames retain their colors, alpha and fixed centered registration. The separately requested 700ms first-frame hold overrides the atlas's 100ms preview duration; subsequent frames retain 100ms. This replaces the previous rasterized Primer Octicon. Copilot trademark rights remain separate.

The supplied jumper sheet (`public/assets/jumper.png`, original name `Jumper_03.png`) and compatible original atlas (`public/assets/jumper.json`, original name `Jumper_01.json`) are CameronFoxly's authored artwork, stored byte-for-byte under the reserved-artwork terms above. All eight 26x36 frames retain their colors, transparent margins and common support origin. The runtime honors the separately requested 33ms action frames and final 200ms frame-seven hold, not the atlas's exported preview durations. Its staged cyan/white appearance is a runtime palette variant. The old generated jumper frames remain only as unused legacy atlas data.

The supplied walker sheet (`public/assets/walker.png`, original name `walker_02.png`) is CameronFoxly's authored artwork, stored byte-for-byte under the reserved-artwork terms above. Its four 26x26 frames retain their original colors, transparent silhouette and order. The staged cyan/white appearance is a runtime palette variant, not a modification to the source file. The old AI-assisted patrol frames remain only as unused legacy atlas data.

The supplied turret sheet (`public/assets/shooter.png`, original name `shooter_02.png`) and compatible original atlas (`public/assets/shooter.json`, original name `shooter_01.json`) are also CameronFoxly's authored artwork, retained without modification under the same reserved-artwork terms above. The first pair supplies the neutral/charged base. Code recreates the companion barrel's measured silhouette and colors with a world-up-lit procedural shader; it does not rotate or resample the authored barrel image. The current frame pairs are the appearance reference; the older neutral-left example belongs to the superseded sheet and is not distributed. The original AI-assisted shooter remains only as unused legacy atlas data.

The hazard atlas (`public/assets/hazards.png/json`) including activated palette variants, its generator, bitmap interface glyphs, original pixel keycap icons (`src/control-icons.ts`), graph geometry, particle effects and synthesized sound/audio implementation were created for this project with AI assistance. These original project contributions are covered by the repository's MIT license.

`public/assets/fork-pixel.ttf` is an original font generated from this project's bitmap interface glyphs by `scripts/pixel-font.py`, also under MIT. It is self-hosted; there is no third-party font or remote font service. Normal builds use the committed font. Optional regeneration uses Python and FontTools (a development tool, not redistributed with the game).

No reference JPG/GIF, reference scenery, prototype audio, private prototype source or development caches are distributed with the game.

## Runtime dependency

The power-on shader formulas are adapted from `github/bug-bash`'s MIT-licensed `MainMenuPP` at revision `87a8d64b7055e53144fa9c51d81321c86be0aa50`. Its copyright and full permission notice are retained in `public/bug-bash-shader-LICENSE.txt`. No reference artwork, music or other assets are included.

Phaser 4.2.1 is copyright its contributors and licensed under MIT. Its license notice is retained in the bundled JavaScript and a copy is available in `public/phaser-LICENSE.md`, included in the static build. Development dependencies retain their respective licenses and are not game artwork.
