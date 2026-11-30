# Artwork, audio and third-party credits

## User-authored character artwork

`public/assets/octocat.png` and its frame metadata derive from the character sheet authored and supplied by **CameronFoxly**. The author confirmed permission for this project's use and redistribution. The palette is adapted for Forking Hell; the authored frames, transparent margins and silhouette are preserved.

This artwork is **not covered by the repository's MIT code license**. Original artwork rights are reserved by its author. No additional general-purpose asset license is granted here; contact the author for other uses.

Octocat, GitHub and associated character/trademark rights belong to their respective rights holders. Permission to distribute this particular artwork does not transfer or waive those rights. Forking Hell is an independent project and is not endorsed by GitHub.

## Original project assets

The hazard atlas (`public/assets/hazards.png/json`) including activated palette variants, its generator, bitmap interface glyphs, original pixel keycap icons (`src/control-icons.ts`), graph geometry, particle effects and synthesized sound/audio implementation were created for this project with AI assistance. These original project contributions are covered by the repository's MIT license.

`public/assets/fork-pixel.ttf` is an original font generated from this project's bitmap interface glyphs by `scripts/pixel-font.py`, also under MIT. It is self-hosted; there is no third-party font or remote font service. Normal builds use the committed font. Optional regeneration uses Python and FontTools (a development tool, not redistributed with the game).

No reference JPG/GIF, reference scenery, prototype audio, private prototype source or development caches are distributed with the game.

## Runtime dependency

The Copilot collectible uses the MIT-licensed [Primer Octicons copilot-24 icon](https://github.com/primer/octicons/blob/main/icons/copilot-24.svg), rasterized to a binary-alpha 24-pixel grid. Its source is retained in `src/copilot-icon.ts` and its full GitHub Inc. notice in `public/octicons-LICENSE.md`, included in the static build. GitHub/Copilot trademark rights remain separate; this is not an endorsement.

Phaser 4.2.1 is copyright its contributors and licensed under MIT. Its license notice is retained in the bundled JavaScript and a copy is available in `public/phaser-LICENSE.md`, included in the static build. Development dependencies retain their respective licenses and are not game artwork.
