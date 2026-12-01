# Forking Hell

![Forking Hell gameplay with branching paths and AI Credits](docs/images/gameplay.gif)

**Branch the path. Stage your commits. Merge to win!**

An endless pixel-art platformer where you guide an Octocat along a git graph, control time with your movement, and collect AI Credits.

## [Play in your browser](https://cameronfoxly.github.io/forking-hell/)

Also on [itch.io](https://cameronfoxly.itch.io/forking-hell).

No installation or account needed. Choose **Tutorial** in the game to learn how to play.

## Development

Use **Node.js 24** and npm. Built with Phaser 4, TypeScript and Vite.

```sh
npm ci
npm run dev
```

`npm test` runs unit tests. `npm run build` creates the Pages build in `dist/`; `npm run package` also creates the game-only itch ZIP in `releases/`.

[Architecture](docs/ARCHITECTURE.md) | [Tuning](docs/TUNING.md) | [Deployment](docs/DEPLOYMENT.md) | [Validation](docs/VALIDATION.md)

## License and credits

Code and generated assets are [MIT-licensed](LICENSE). Supplied artwork has reserved rights, with permission for this project's use and redistribution; see [asset terms and credits](ASSET-LICENSE.md). This is an independent, unofficial project. GitHub's character and trademark rights remain separate.

The concept and character artwork predate this implementation. Built with GitHub Copilot assistance; see the [AI disclosure](docs/DEPLOYMENT.md#prototype-and-ai-disclosure).
