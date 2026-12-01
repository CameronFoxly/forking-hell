# Forking Hell

**Branch the path. Stage your commits. Merge to win!**

An endless pixel-art platformer where you guide an Octocat along a git graph, control time with your movement, and collect coins.

## [Play in your browser](https://cameronfoxly.github.io/forking-hell/)

No installation or account needed. Use the **arrow keys** to choose **Enter the graph** or **Tutorial**, then **Enter** or **Space** to activate it. Clicking, tapping and Tab navigation also work; other keys do not start a run. In-game keycaps and touch buttons show the controls; the tutorial explains how to play.

The pause menu controls **Sound effects** and **Music** independently. Music is off by default; enable it for an original, seamless exploring chiptune soundtrack.

Jump while a fork rises for extra lift. Jumping later in the rise gives a stronger launch; releasing Jump still controls the jump height.

Choose **Main menu** while paused to end the run and return to the title screen or Tutorial. Already-earned personal-best coins are saved; unfinished pickups are not credited.

## Tune

Open **Tune** to adjust the game. Most changes apply live; enemy and branch changes require **Apply & start new run**, replacing the current run. While a restart-required edit is pending, the whole draft waits together.

**Export JSON** saves the complete applied configuration, not pending edits. Apply those edits first if you want to include them. **Import JSON** restores a configuration using the same restart rules; **Reset defaults** restores the shipped values through those rules.

Tuning is tab-local: export before reloading. Share an export with a short description of what feels better to propose new [source defaults](src/defaults.json). Exporting does not change the repository. See [Tuning](docs/TUNING.md) for details.

## Develop and contribute

Use **Node.js 24** and npm:

```sh
git clone https://github.com/CameronFoxly/forking-hell.git
cd forking-hell
npm ci
npm run dev
```

Open the URL Vite prints. The game uses Phaser 4, TypeScript and Vite. Committed artwork is sufficient for normal builds; private source images and Python are not required.

Before proposing a code change, run the relevant tests and production build:

```sh
npm test
npm run build
```

For browser-facing changes, install the test browsers and run the browser checks:

```sh
npx playwright install chromium firefox webkit
npm run test:browser
```

The static build is written to `dist/`; `npm run preview` serves it locally. Include your browser, device, reproduction steps and expected behavior in bug reports. Keep changes focused and add tests for behavior you change.

See [Architecture](docs/ARCHITECTURE.md) for the simulation and rendering contracts, [Deployment](docs/DEPLOYMENT.md) for hosting and HTML5 packaging, and [Validation](docs/VALIDATION.md) for recorded checks and limitations.

## License and credits

Code and original generated game art/audio are [MIT-licensed](LICENSE). **The Octocat artwork is not:** CameronFoxly permitted this project's use and redistribution while reserving artwork rights. No general-purpose asset license is granted. See [asset terms and credits](ASSET-LICENSE.md), including Phaser's notice. GitHub's character and trademark rights remain separate; this is an independent, unofficial project.

The concept and character artwork predate this implementation. GitHub Copilot assisted with code, tests, documentation and original generated assets; see the [prototype and AI disclosure](docs/DEPLOYMENT.md#prototype-and-ai-disclosure).
