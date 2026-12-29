<div align="center">

<img src="assets/favicon.svg" width="84" alt="Slide It !! mascot" />

# Slide It !!

**A little cube, a sheet of graph paper, and whatever line you're brave enough to draw for it.**

A graph-equation physics puzzle game built with vanilla HTML, CSS, and JavaScript.

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)

<br />

<img src="assets/demo.gif" alt="Slide It !! gameplay: typing an equation and watching the cube slide along the curve into the portal" width="760" />

</div>

---

## How to Play

1. **Type an equation** for the cube's path, like `-x/3 + 2` or `0.2x^2 - 3`.
2. **Mind the red circles** — your line has to pass through every one of them on its way to the portal.
3. **Press Start** — the cube drops onto your line and slides, uphill or downhill, into the portal.
4. **Stuck?** After 2 fails, **Hint** unlocks and marks where the line crosses the y-axis. **Reset** restarts the level.

## Features

- **Guided tutorial** — a first level that shows where to type and what to press.
- **Daily challenge** — one level a day, the same for everyone.
- **Skins** — new cube colours and trails, unlocked by winning.
- **Custom equation parser & live preview** — type math naturally with formatted `y = ...` typesetting.
- **Physics-driven sliding** — numeric slope tracking, landing squash, motion trail, and momentum.
- **Infinite pannable grid** — drag to look around, drawn on a crisp high-DPI HTML5 Canvas.
- **Keyboard and small screens** — the whole game works without a mouse, adapts to phones, and respects reduced motion.
- **Live-synthesized audio** — sound effects generated with the Web Audio API (with mute toggle).
- **Zero build step** — pure HTML, CSS, and JavaScript.

## Run Locally

```bash
python scripts/serve.py
```

Pass an optional custom port (e.g. `python scripts/serve.py 3000`). Default port is `8780`. Only this computer can open it; add `--lan` to try the game on a phone on the same network.

## Project Structure

```text
SlideIt/
├── index.html          # Game layout, menu, HUD, and result overlay
├── css/
│   └── style.css       # Pastel graph-paper styling and UI components
├── js/
│   └── game.js         # Equation parser, renderer, physics, and Web Audio
├── scripts/
│   └── serve.py        # Lightweight local no-cache HTTP server
├── assets/             # Cube, portal, title art, menu video and README images
└── vendor/
    └── pixelfx/        # Pixel-art effects library (MIT)
```

## Credits

- **Design & code:** Kaustubh N
- **Fonts:** Fredoka and STIX Two Text (Google Fonts)
- **Sound:** Synthesized live with the Web Audio API
- **Effects:** [pixelfx](vendor/pixelfx) by Patch and Hugo Duprez, MIT licence

## License

Copyright © 2026 Kaustubh N — **All Rights Reserved**.
No copying, modification, redistribution, or derivative works (commercial or non-commercial) are permitted without written permission. See [LICENSE](LICENSE). The library in `vendor/pixelfx` keeps its own MIT licence.
