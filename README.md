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

1. **Type an equation** — start with a line like `-0.5x + 3`, or try a parabola like `0.2x^2 - 3`.
2. **Press Start** — the cube drops onto your curve and slides toward the portal under physics.
3. **Reach the portal** — your curve must pass under the cube and through the portal.
4. **Explore** — drag the graph paper to pan around, or press **Reset** to restart the level.

## Features

- **Custom equation parser & live preview** — type math naturally with formatted `y = ...` typesetting.
- **Physics-driven sliding** — numeric slope tracking, landing squash, motion trail, and momentum.
- **Infinite pannable grid** — crisp high-DPI HTML5 Canvas rendering.
- **Live-synthesized audio** — sound effects generated with the Web Audio API (with mute toggle).
- **Zero build step** — pure HTML, CSS, and JavaScript.

## Run Locally

```bash
python scripts/serve.py
```

Pass an optional custom port (e.g. `python scripts/serve.py 3000`). Default port is `8780`.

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
└── assets/
    ├── demo.gif        # Gameplay preview animation
    └── favicon.svg     # Cube mascot icon
```

## Credits

- **Design & code:** Kaustubh N
- **Fonts:** Fredoka and STIX Two Text (Google Fonts)
- **Sound:** Synthesized live with the Web Audio API

## License

Copyright © 2026 Kaustubh N — **All Rights Reserved**.
No copying, modification, redistribution, or derivative works (commercial or non-commercial) are permitted without written permission. See [LICENSE](LICENSE).
