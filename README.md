# Forking Hell

![Forking Hell gameplay with branching paths and AI Credits](docs/images/gameplay.png)

**Branch the path. Stage your commits. Merge to win!**

An endless pixel-art platformer where you guide an Octocat along a git graph, control time with your movement, and collect AI Credits.

## [Play in your browser](https://cameronfoxly.github.io/forking-hell/)

No installation or account needed. The link opens the last published build; source revisions are not live until deployed. Use the **arrow keys** to choose **Start the game** or **Tutorial**, then **Enter** or **Space** to activate it. Clicking, tapping and Tab navigation also work; other keys do not start a run. The eight-step tutorial demonstrates the real game and never changes your high score.

| Control | Action |
| --- | --- |
| Left / A, Right / D | Move left/right; environmental time reverses/advances with your actual movement and freezes when you stop |
| Space | Jump; release early for a shorter jump, then press again for one air jump |
| Up / W | Create a branch, up to eight above Main |
| Down / S | Merge down one level; hold to merge successive levels |
| Escape | Pause/resume gameplay; exit the tutorial |

Touch buttons provide the same gameplay actions. All four arrows and Tab navigate the pause menu; Enter/Space activate the focused choice. Pause stays inside the CRT screen, with scrollable controls on smaller screens. Losing focus clears held inputs without opening Pause. Hidden tabs freeze the simulation and return without catching up.

Stage switches on the top branch, then merge to turn the corresponding bugs into physical AI Credits. Unstaged bugs and ranged attacks remain dangerous. Nested merges descend one level at a time. Jump while a branch rises for extra lift: later takeoff gives a stronger launch, and releasing Jump still controls its height.

Your collected **AI Credits** total is your score: each counts only when its pickup reaches the HUD, not on initial contact. Distance and destroyed enemies award no separate points. Choose **Main menu** while paused to end the run and retain its eligible personal best; unfinished pickups are not credited.

World AI Credits use an authored pixel-art loop that freezes and reverses with environmental time, including dropped credits. Their shine is baked in. Collection flashes the current silhouette white for one displayed frame, then rotation continues on forward action time throughout the flight. The stationary HUD uses the matching static icon; reduced effects holds frame zero and substitutes an in-place fade.

Hearts restore one health, up to three. Copilot grants five action-seconds of double movement speed, bug-contact destruction, attraction for AI Credits and immunity to enemies and projectiles. Damage immunity continues for 0.25 seconds after its visible countdown ends; other effects do not. Its violet/cyan/white colors change at 12 Hz; reduced effects keeps a steady cyan appearance without changing protection.

The pause menu controls **Sound effects** and **Music** independently. Music defaults **on**, preserving any saved off choice, and starts only after gameplay entry and browser audio permission. Music stays silent in the main menu, tutorial, pause and results; gameplay resumes its original exploring chiptune soundtrack. Heart pickups play a gentle ascending success cue; Copilot uses a fuller success fanfare.

## Development-only fine tuning

**Tune is available only through `npm run dev`, not production previews, Pages or HTML5 builds. Fine-tuned runs do not retain high scores.** Opening Tune during a run or playing with modified/imported settings makes that run ineligible, even after closing the panel or resetting settings. Existing legitimate bests are preserved. Start a fresh run with default settings and Tune closed to qualify again; current-run AI Credit collection and feedback always work.

Open **Tune** in development to adjust the game. Most changes apply live; enemy, jumper and branch changes require **Apply & start new run**, replacing the current run. While a restart-required edit is pending, the whole draft waits together.

**Color correction** has independent purple, teal/cyan, red and yellow/gold hue sliders, plus teal brightness and saturation. All default to an unchanged appearance. They affect all sprites, effects, canvas UI and native game controls, with CRT on or off and with reduced effects. Export/import/reset includes these settings; reviewed values can ship as production defaults without exposing Tune.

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

The Pages build is written to `dist/`; `npm run preview` serves it locally without Tune, preserving the site's header and toolbar. `npm run build:itch` writes a game-only production build to `dist-itch/`, without surrounding site chrome or its layout space; essential in-game Pause, menus and touch controls remain. Black letterboxing preserves the pixel canvas.

`npm run package` builds both distributions and packages only `dist-itch/` into `releases/forking-hell-html5.zip`, with `index.html` at its root and a SHA-256 checksum alongside it. Packaging does not publish to itch.io.

Include your browser, device, reproduction steps and expected behavior in bug reports. Keep changes focused and add tests for behavior you change.

See [Architecture](docs/ARCHITECTURE.md) for the simulation and rendering contracts, [Deployment](docs/DEPLOYMENT.md) for hosting and HTML5 packaging, and [Validation](docs/VALIDATION.md) for recorded checks and limitations.

## License and credits

Code and original generated game art/audio are [MIT-licensed](LICENSE). **The supplied character, enemy and collectible artwork is not:** CameronFoxly permitted this project's use and redistribution while reserving artwork rights. No general-purpose asset license is granted. See [asset terms and credits](ASSET-LICENSE.md), including Phaser's notice. GitHub's character and trademark rights remain separate; this is an independent, unofficial project.

The concept and character artwork predate this implementation. GitHub Copilot assisted with code, tests, documentation and original generated assets; see the [prototype and AI disclosure](docs/DEPLOYMENT.md#prototype-and-ai-disclosure).
