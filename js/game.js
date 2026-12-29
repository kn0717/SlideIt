// ======================================================================
// TABLE OF CONTENTS — find a section below by its "// ---------- X ----------"
// banner (grep for "----------"). Sections run top to bottom in this order;
// each note says what actually lives there so a change request can jump
// straight to it without reading the rest of the file.
//
//  Setup              canvas/ctx, COLORS palette, resize, round & streak
//                      badge DOM refs + updaters, world<->pixel conversions,
//                      measureFreeArea()/centreView() — keeping the game out
//                      from behind the panel, on phones above all
//  Equation parsing    parseMath() — the typed string -> a small tree, and
//                      compileEquation() — that tree -> a callable fn
//  Drawing             drawPaper()/drawGrid()/drawAxisLabels() — the paper,
//                      its lines and its numbers
//  Maths typesetting   typesetHTML()/layoutMath() — the same tree as real
//                      fractions/radicals/exponents, for the HTML preview
//                      and the label on the curve
//  Curve               drawCurve() — the equation's line itself
//  Portal & cube sizing PORTAL_RADIUS/CUBE_SIZE
//  pixelfx             PFX loader, makePixelfxLayer()/stepPixelfxLayer(),
//                      triggerBurst()/drawBurst() — the implosion effect
//                      fired when the cube reaches the portal
//  Cube                getCubePose(), drawCube(), drawCubeFace() — the
//                      cube's position/tilt and its art + expression
//  Sound               the `sound` module — every SFX (click, press, win...)
//  Background music    the `music` module — the looping pad/bass/arp
//  Juice               recordTrail()/drawTrail() — the sword-slash trail
//                      behind the sliding cube
//  Landing squash       landingSquash() — the bounce right after touchdown
//  Hazards              drawHazards() — the red circles to pass through
//  Render                render() — the one place draw order is decided
//  Round setup          newLevel()/placeHazards()/beginLevel()/setupRound()/
//                      retryLevel() — building a level and starting it
//  Physics              curveAt()/stepPhysics()/checkPortal()/update() —
//                      falling, landing, sliding, winning
//  Result pop-up         showResult()/hideResult() — the win/fail card
//  Main loop            loop() — the single requestAnimationFrame driver
//  Events                every addEventListener: Start/Reset, the equation
//                      input, sound toggle
//  Main menu             enterGame(), New game/Daily challenge buttons
//  Skins                 the lists of skins + renderSkinGrid() + opening and
//                      closing the sheets (skins, credits)
//  Drag to pan           mouse/touch handlers that pan the camera
//  Init                  startGame() — what runs when the page opens
// ======================================================================

// ---------- Setup ----------
const canvas = document.getElementById('graph');
const ctx = canvas.getContext('2d');

// a monochrome pink ramp — blush paper, pink-rouge accents, the portal
// carrying the only blue in the whole game
const COLORS = {
  icy: '#bde0fe', // kept only for the cube's sweat-drop — a sweat drop reads as blue whatever the theme
  ink: '#3b2a4a',
  inkSoft: '#6b5a7b',
  paper: '#ffe5ec', // soft-blush
  gridMinor: 'rgba(224, 70, 107, 0.32)',
  gridMajor: 'rgba(179, 38, 74, 0.55)'
};

// viewW/viewH are in CSS pixels; the backing store is scaled by the device
// pixel ratio so lines and text stay sharp on high-DPI screens
let viewW = 0;
let viewH = 0;
let pixelRatio = 1;

const FULL_PX = 32; // pixels per unit, wherever there's room for that
let PX = FULL_PX;
let screenPX = FULL_PX; // the usual scale for this screen: smaller on a narrow one so a whole level fits
const MIN_PX = 10; // the furthest centreView() may zoom out from that

const panelEl = document.querySelector('.panel');

// where the panel is, in canvas pixels. It grows and shrinks with what's in it,
// so it's read again for each frame and each time a level is laid out.
let panelBox = { left: 0, top: 0, right: 0, bottom: 0 };
function readPanelBox() {
  const origin = canvas.getBoundingClientRect();
  const { left, top, right, bottom } = panelEl.getBoundingClientRect();
  panelBox = { left: left - origin.left, top: top - origin.top, right: right - origin.left, bottom: bottom - origin.top };
}

// The panel hides part of the graph. freeArea is the biggest part it leaves
// open, in canvas pixels: beside it on a wide screen, under it on a phone.
// On a small screen (tight) the panel reaches the middle, where the view would
// normally sit, so the game is centred in the free area instead.
let freeArea = { left: 0, top: 0, w: 0, h: 0 };
let tight = false;
let panelNear = false; // is it close to the middle, where the camera keeps the cube during a run?
const PANEL_GROWTH = 72; // a typed equation and a longer message make it taller
const MIN_FREE_H = 164; // the least height under the panel that's worth playing in
const BACK_BTN = { w: 104, h: 54 }; // the corner taken up by the Back button

function measureFreeArea() {
  readPanelBox();
  const right = panelBox.right + 6; // 6 for the panel's shadow
  const bottom = panelBox.bottom + 6;
  const beside = viewW - right;
  const under = viewH - bottom - PANEL_GROWTH;
  tight = right > viewW / 2 - 30;
  // half the cube is 25 across and all of it 50 tall, with 100 to spare because the camera lags
  panelNear = tight || (right > viewW / 2 - 125 && bottom + PANEL_GROWTH > viewH / 2 - 150);
  if (beside < 100 || (under > MIN_FREE_H && viewW * under > beside * (viewH - BACK_BTN.h))) {
    // on the shortest screens there's no room to allow for all of the growth
    const top = Math.max(bottom, Math.min(bottom + PANEL_GROWTH, viewH - MIN_FREE_H));
    freeArea = { left: 0, top: Math.min(top, viewH - 110), w: viewW };
    freeArea.h = viewH - freeArea.top;
  } else {
    freeArea = { left: right, top: BACK_BTN.h, w: beside, h: viewH - BACK_BTN.h };
  }
  const across = tight ? freeArea.w : viewW;
  screenPX = across < 700 ? Math.max(14, Math.min(FULL_PX, Math.round(across / 24))) : FULL_PX;
  PX = screenPX;
}

function resizeCanvas() {
  pixelRatio = window.devicePixelRatio;
  viewW = canvas.clientWidth;
  viewH = canvas.clientHeight;
  measureFreeArea();
  canvas.width = Math.round(viewW * pixelRatio);
  canvas.height = Math.round(viewH * pixelRatio);
}
resizeCanvas();
function refit() {
  const view = camX !== homeX || camY !== homeY ? { camX, camY } : null;
  resizeCanvas();
  if (!level) return;
  centreView(); // e.g. a phone turned on its side
  if (view) ({ camX, camY } = view); // dragged, or following the cube: stay there
}
window.addEventListener('resize', refit);
const eqInput = document.getElementById('eqInput');
const startBtn = document.getElementById('startBtn');
const resetBtn = document.getElementById('resetBtn');
const statusMsg = document.getElementById('statusMsg');
const roundNumEl = document.getElementById('roundNum');
const roundBadgeEl = document.getElementById('roundBadge');
const streakNumEl = document.getElementById('streakNum');
const streakBadgeEl = document.getElementById('streakBadge');

function updateRoundBadge() {
  if (dailyMode) {
    roundBadgeEl.textContent = 'Daily challenge';
    return;
  }
  if (tutorialStep) {
    roundBadgeEl.textContent = 'Tutorial';
    return;
  }
  // rebuild around the same <span id="roundNum"> node (detached and
  // reattached, not recreated) so roundNumEl stays a valid reference
  roundBadgeEl.textContent = '';
  roundBadgeEl.append('Level ', roundNumEl);
  roundNumEl.textContent = round;
}

// a little pop on the streak badge whenever the number actually grows, so a
// win streak feels like it's building rather than just updating silently
let lastShownStreak = 0;
function updateStreakUI() {
  streakBadgeEl.style.display = dailyMode ? 'none' : '';
  if (streak > lastShownStreak) {
    streakBadgeEl.classList.remove('is-bumped');
    void streakBadgeEl.offsetWidth; // restart the animation even if it's still running
    streakBadgeEl.classList.add('is-bumped');
  }
  lastShownStreak = streak;
  streakNumEl.textContent = streak;
}

// camera center, in world units (where the view is currently looking)
let camX = 0;
let camY = 0;
// where it rests at the start of a level, set by centreView()
let homeX = 0;
let homeY = 0;
// follows the cube automatically while it's sliding; a manual drag during a
// run switches it off until the next level, so the player always keeps control
let autoFollow = true;

// a seedable RNG swapped in for Daily Challenge so everyone gets the same
// level; ordinary play keeps using Math.random() via this same reference
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = Math.random;

function toPx(x, y) {
  return {
    px: viewW / 2 + (x - camX) * PX,
    py: viewH / 2 - (y - camY) * PX
  };
}

function toWorld(px, py) {
  return {
    x: camX + (px - viewW / 2) / PX,
    y: camY - (py - viewH / 2) / PX
  };
}

// how far the middle of the free area is from the middle of the screen, in units
function freeOffset() {
  return {
    dx: (freeArea.left + freeArea.w / 2 - viewW / 2) / PX,
    dy: (freeArea.top + freeArea.h / 2 - viewH / 2) / PX
  };
}

// everything that has to stay in view: the cube, the portal, the circles, and the
// hint's dot once it's shown
function levelSpots() {
  const half = CUBE_SIZE / 2 / PX;
  return [
    { x: level.startX, y: level.startY + half, r: half },
    { x: level.portalX, y: level.portalY, r: PORTAL_RADIUS / PX },
    ...level.hazards,
    ...(hintIntercept === null ? [] : [{ x: 0, y: hintIntercept, r: 12 / PX }])
  ];
}

// the smallest box around all of those: its middle and its size
function levelBox() {
  const spots = levelSpots();
  const left = Math.min(...spots.map((s) => s.x - s.r));
  const right = Math.max(...spots.map((s) => s.x + s.r));
  const bottom = Math.min(...spots.map((s) => s.y - s.r));
  const top = Math.max(...spots.map((s) => s.y + s.r));
  return { x: (left + right) / 2, y: (bottom + top) / 2, w: right - left, h: top - bottom };
}

// Puts the middle of the graph in the middle of the screen, or of the free area
// on a small screen. If part of the level would be hidden there, the whole level
// is fitted into the free area instead, zooming out if it has to. That happens
// in the tutorial and the daily challenge, whose levels are the same on every
// screen, and when a phone is turned on its side during a level.
function centreView() {
  readPanelBox();
  PX = screenPX;
  let { dx, dy } = freeOffset();
  camX = tight ? -dx : 0;
  camY = tight ? dy : 0;
  // the panel can get taller, by as much as the free area allows for
  const grow = freeArea.left ? PANEL_GROWTH : Math.max(0, Math.min(PANEL_GROWTH, freeArea.top - panelBox.bottom));
  if (levelSpots().some((s) => isHidden(toPx(s.x, s.y), s.r * PX - 1, grow))) {
    let box = levelBox();
    while (PX > MIN_PX && (box.w * PX > freeArea.w || box.h * PX > freeArea.h)) {
      PX--;
      box = levelBox();
    }
    ({ dx, dy } = freeOffset());
    camX = box.x - dx;
    camY = box.y + dy;
  }
  homeX = camX;
  homeY = camY;
  curveLabel = null; // it was placed for the view before
}

// is this spot on the canvas behind the panel or the Back button?
// growPx allows for the panel getting taller later on
function isCovered(px, py, margin, growPx = 0) {
  return (px > viewW - BACK_BTN.w - margin && py < BACK_BTN.h + margin) ||
    (px > panelBox.left - margin && px < panelBox.right + margin &&
     py > panelBox.top - margin && py < panelBox.bottom + margin + growPx);
}

// is it covered, or off the screen?
function isHidden({ px, py }, margin, growPx = 0) {
  return px < margin || px > viewW - margin || py < margin || py > viewH - margin ||
    isCovered(px, py, margin, growPx);
}

let round = 1;
let equationFn = null;
let parLen = 0; // this level's "par" equation length, set by newLevel()
let dailyMode = false;

function loadCount(key) {
  try {
    const v = parseInt(localStorage.getItem(key), 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch (e) {
    return 0;
  }
}
function saveCount(key, v) {
  try {
    localStorage.setItem(key, String(v));
  } catch (e) {
    // storage blocked: just won't persist
  }
}

let streak = 0;
let levelRetried = false; // true once Reset, Try again or Hint is used on the current level

// what the skins are unlocked with. Read again before each change and each time
// the skins are shown, because the game may be open in another tab as well.
let bestStreak = 0;
let dailyWins = 0;
let totalWins = 0;
function readProgress() {
  bestStreak = Math.max(bestStreak, loadCount('slideit-best-streak'));
  dailyWins = Math.max(dailyWins, loadCount('slideit-daily-wins'));
  totalWins = Math.max(totalWins, loadCount('slideit-wins'));
}
readProgress();

let running = false;
let ball = null;
let portal = null;
const gravity = 9.8;
let onCurve = false;
let absorb = null; // { startTime, duration, pose } while the cube is being pulled into the portal
let failed = false; // missed the portal; the cube stays scared until the level restarts
let ballAngle = 0; // cube tilt (radians) kept while airborne after leaving the curve

// ---------- Equation parsing ----------
// parseMath() reads what was typed into a small tree, and compileEquation()
// turns that tree into the function the cube slides on. The preview and the
// label are drawn from the same tree, so the line is always the one shown.
const ALLOWED_FNS = ['sqrt', 'sin', 'cos', 'tan', 'abs', 'log', 'pow', 'min', 'max'];
const FNS_WITH_COMMAS = ['pow', 'min', 'max']; // these take more than one number
const FN_LIST_TEXT = 'sin, cos, tan, sqrt, abs, log';
const INCOMPLETE = 'That equation looks incomplete. Check for a missing number or bracket.';
const NO_COMMAS = 'Use a dot for decimals, like 0.5x.';

// one spelling for everything: no "y =" in front, x^2 for x², and plain signs
// for the − × ÷ that come with an equation copied from a page
function tidyEquation(raw) {
  return raw.trim()
    .replace(/^y\s*=\s*/i, '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/\*\*/g, '^')
    .replace(/[−–]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/');
}

const MATH_WORDS = [...ALLOWED_FNS, 'pi'];
function tokenizeMath(s) {
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/[0-9.]/.test(ch)) {
      const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+|\.)/);
      tokens.push({ type: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[a-z]/i.test(ch)) {
      const rest = s.slice(i, i + 4).toLowerCase();
      const word = MATH_WORDS.find((w) => rest.startsWith(w));
      if (word === 'pi') tokens.push({ type: 'const', v: 'π' });
      else if (word) tokens.push({ type: 'func', name: word });
      else if (/x/i.test(ch)) tokens.push({ type: 'var' });
      i += word ? word.length : 1;
      continue;
    }
    if (ch === 'π') tokens.push({ type: 'const', v: 'π' });
    else if ('+-*/^(),'.includes(ch)) tokens.push({ type: ch });
    i++; // a space, or something compileEquation() refuses
  }
  return tokens;
}

// a small recursive-descent parser: + and - lowest, then * and / (written out or
// implied, as in 2x), then a minus sign, then ^, which groups from the right.
// Half-typed equations are parsed too, for the preview. `error` says what's wrong
// with one, and is null once it can be drawn as a line.
function parseMath(raw) {
  const tokens = tokenizeMath(tidyEquation(raw));
  let pos = 0;
  let error = null;
  const at = (type) => tokens[pos] && tokens[pos].type === type;
  const eat = () => tokens[pos++];
  const startsFactor = (t) => t && (t.type === 'num' || t.type === 'var' || t.type === 'const' || t.type === 'func' || t.type === '(');
  const problem = (message) => { error = error || message; };
  const missing = () => { problem(INCOMPLETE); return { t: 'num', v: '' }; };

  function parseExpr() {
    let node = parseTerm();
    while (at('+') || at('-')) {
      const op = eat().type;
      node = { t: op === '+' ? 'add' : 'sub', a: node, b: parseTerm() };
    }
    return node;
  }
  function parseTerm() {
    let node = parseUnary();
    for (;;) {
      if (at('*')) { eat(); node = mulWith(node, parseUnary()); continue; }
      if (at('/')) { eat(); node = { t: 'div', a: node, b: parseUnary() }; continue; }
      if (startsFactor(tokens[pos])) {
        // 2x and 2(x+1) are products, but x2 is more likely a slip for x^2
        if (at('num') && ![')', 'const'].includes(tokens[pos - 1].type)) {
          problem(`Something is missing before "${tokens[pos].v}", like + - * or ^.`);
        }
        node = mulWith(node, parseUnary());
        continue;
      }
      break;
    }
    return node;
  }
  function mulWith(a, b) {
    if (a.t === 'mul') { a.items.push(b); return a; }
    return { t: 'mul', items: [a, b] };
  }
  function parseUnary() {
    if (at('-')) { eat(); return { t: 'neg', a: parseUnary() }; }
    if (at('+')) { eat(); return parseUnary(); }
    return parsePow();
  }
  function parsePow() {
    let node = parseAtom();
    if (at('^')) { eat(); node = { t: 'pow', a: node, b: parseUnary() }; }
    return node;
  }
  function parseAtom() {
    const tok = eat();
    if (!tok) return missing();
    if (tok.type === 'num') {
      if (tok.v === '.') problem(INCOMPLETE);
      return { t: 'num', v: tok.v };
    }
    if (tok.type === 'var') return { t: 'var' };
    if (tok.type === 'const') return { t: 'const', v: tok.v };
    if (tok.type === 'func') {
      const args = [];
      if (at('(')) {
        eat();
        if (!at(')')) {
          args.push(parseExpr());
          while (at(',')) {
            if (!FNS_WITH_COMMAS.includes(tok.name)) problem(NO_COMMAS);
            eat();
            args.push(parseExpr());
          }
        }
        if (at(')')) eat();
      }
      if (!args.length) problem(INCOMPLETE);
      return { t: 'func', name: tok.name, args };
    }
    if (tok.type === '(') {
      const inner = parseExpr();
      if (at(')')) eat();
      return { t: 'group', a: inner };
    }
    return missing(); // a sign where a number should be
  }

  const tree = parseExpr();
  if (pos < tokens.length) problem(at(',') ? NO_COMMAS : INCOMPLETE);
  return { tree, error };
}

// the tree as JavaScript, all in brackets so that nothing depends on the order
// JavaScript would work it out in
function nodeToJS(node) {
  const js = nodeToJS;
  switch (node.t) {
    case 'num': return `(${Number(node.v)})`;
    case 'var': return 'x';
    case 'const': return 'Math.PI';
    case 'neg': return `(-${js(node.a)})`;
    case 'add': return `(${js(node.a)} + ${js(node.b)})`;
    case 'sub': return `(${js(node.a)} - ${js(node.b)})`;
    case 'mul': return `(${node.items.map(js).join(' * ')})`;
    case 'div': return `(${js(node.a)} / ${js(node.b)})`;
    case 'pow': return `(${js(node.a)} ** ${js(node.b)})`;
    case 'func': return `Math.${node.name}(${node.args.map(js).join(', ')})`;
    default: return js(node.a); // a bracketed group
  }
}

// the typed equation as a function of x, or an Error with a message for the player
function compileEquation(raw) {
  const expr = tidyEquation(raw);
  if (expr === '') throw new Error('Type an equation first, like 0.5x + 2.');

  // with the function names and pi taken out, x is the only letter left
  const rest = expr.replace(new RegExp(MATH_WORDS.join('|') + '|π', 'gi'), '');
  const unknown = rest.match(/[a-z]*[a-wyz][a-z]*/i);
  if (unknown) {
    throw new Error(`"${unknown[0]}" isn't allowed. Use x, numbers and ${FN_LIST_TEXT}.`);
  }
  // a constant line (no x anywhere) is a degenerate answer — the cube has to
  // actually slide along a curve, not sit on a flat shelf typed in blind
  if (!/x/i.test(rest)) {
    throw new Error('Your equation needs an x in it — a constant on its own won’t do.');
  }
  const bareFn = expr.match(new RegExp(`(${ALLOWED_FNS.join('|')})(?!\\s*\\()`, 'i'));
  if (bareFn) {
    const name = bareFn[1].toLowerCase();
    throw new Error(`Put brackets after ${name}, like ${name}(x).`);
  }
  if (!/^[0-9x+\-*/^().,\s]*$/i.test(rest)) {
    throw new Error('Only numbers, x, + - * / ^ and brackets are allowed.');
  }
  let depth = 0;
  for (const ch of expr) {
    depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
    if (depth < 0) throw new Error('There is an extra ")" in the equation.');
  }
  if (depth > 0) throw new Error('A closing bracket ")" is missing.');

  const { tree, error } = parseMath(expr);
  if (error) throw new Error(error);
  // nodeToJS() only ever writes numbers, x, operators and Math functions, so no
  // typed text reaches this
  // eslint-disable-next-line no-new-func
  const f = new Function('x', `"use strict"; return ${nodeToJS(tree)};`);

  // it only needs to exist somewhere on the playfield, so sample a wide range
  // instead of a single point (sqrt(x - 5) is undefined at x = 1, which is fine)
  for (let x = -40; x <= 40; x += 0.25) {
    if (Number.isFinite(f(x))) return f;
  }
  throw new Error('That equation has no points on the graph. Try another one.');
}

// ---------- Drawing ----------
// The graph paper, with its axes and numbers, takes the longest to draw and only
// changes when the view does. Once the view has been still for a frame, a copy is
// kept and used until it moves again.
const paper = { copy: document.createElement('canvas'), view: '', lastView: '' };

// If the graphics driver restarts, every canvas comes back blank. Pictures that
// are drawn once and kept have to be thrown away, so that they're drawn again.
function forgetPictures() {
  paper.view = '';
  recoloured.clear();
}
canvas.addEventListener('contextrestored', forgetPictures);
paper.copy.addEventListener('contextrestored', forgetPictures);

function drawPaper() {
  const view = [camX, camY, PX, canvas.width, canvas.height, ...Object.values(panelBox)].join();
  if (view === paper.view) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0); // pixel for pixel, replacing what's there
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(paper.copy, 0, 0);
    ctx.restore();
    return;
  }
  drawGrid();
  if (view === paper.lastView) {
    paper.copy.width = canvas.width;
    paper.copy.height = canvas.height;
    paper.copy.getContext('2d').drawImage(canvas, 0, 0);
    paper.view = view;
  }
  paper.lastView = view;
}

function drawGrid() {
  ctx.clearRect(0, 0, viewW, viewH);
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, viewW, viewH);

  // visible world bounds, so the grid tiles infinitely as the camera pans
  const worldLeft = camX - viewW / 2 / PX;
  const worldRight = camX + viewW / 2 / PX;
  const worldTop = camY + viewH / 2 / PX;
  const worldBottom = camY - viewH / 2 / PX;

  const xStart = Math.floor(worldLeft) - 1;
  const xEnd = Math.ceil(worldRight) + 1;
  const yStart = Math.floor(worldBottom) - 1;
  const yEnd = Math.ceil(worldTop) + 1;

  // snap to the pixel grid so 1px lines render crisp instead of blurred over two pixels
  const crisp = (v, width) => (width % 2 === 1 ? Math.round(v) + 0.5 : Math.round(v));

  function strokeGridLines(predicate, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = xStart; i <= xEnd; i++) {
      if (!predicate(i)) continue;
      const x = crisp(toPx(i, 0).px, width);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, viewH);
    }
    for (let i = yStart; i <= yEnd; i++) {
      if (!predicate(i)) continue;
      const y = crisp(toPx(0, i).py, width);
      ctx.moveTo(0, y);
      ctx.lineTo(viewW, y);
    }
    ctx.stroke();
  }

  // major lines (every 5th) are drawn thicker as well as darker, so the grid
  // reads as graph paper with a clear 5-unit rhythm instead of one flat mesh
  strokeGridLines((i) => i % 5 !== 0, COLORS.gridMinor, 1);
  strokeGridLines((i) => i % 5 === 0 && i !== 0, COLORS.gridMajor, 2);

  // axes
  const origin = toPx(0, 0);
  const axisX = crisp(origin.px, 3);
  const axisY = crisp(origin.py, 3);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (origin.px >= 0 && origin.px <= viewW) {
    ctx.moveTo(axisX, 0);
    ctx.lineTo(axisX, viewH);
  }
  if (origin.py >= 0 && origin.py <= viewH) {
    ctx.moveTo(0, axisY);
    ctx.lineTo(viewW, axisY);
  }
  ctx.stroke();

  drawAxisLabels(origin, xStart, xEnd, yStart, yEnd);
}

// plain small numerals like printed graph paper, with a thin paper-coloured
// halo so grid lines don't cut through them; when an axis scrolls off screen
// its numbers stick to the nearest edge
function drawAxisLabels(origin, xStart, xEnd, yStart, yEnd) {
  const EDGE = 12;
  const TICK = 4;
  ctx.font = '500 11.5px Fredoka, sans-serif';
  ctx.textBaseline = 'middle';

  const chipWidth = (text) => ctx.measureText(text).width + 6;

  function chip(text, cx, cy) {
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = COLORS.paper;
    ctx.strokeText(text, cx, cy + 0.5);
    ctx.fillStyle = COLORS.inkSoft;
    ctx.fillText(text, cx, cy + 0.5);
  }

  const xAxisVisible = origin.py >= 0 && origin.py <= viewH;
  const yAxisVisible = origin.px >= 0 && origin.px <= viewW;

  // the floating panel covers part of the canvas; a number that would land
  // under it is moved to the other side of its axis so it stays readable
  const hidden = (cx, cy, w, h) =>
    cx + w / 2 > panelBox.left && cx - w / 2 < panelBox.right &&
    cy + h / 2 > panelBox.top && cy - h / 2 < panelBox.bottom;
  const clampY = (y) => Math.min(Math.max(y, EDGE), viewH - EDGE);

  // on a small screen the numbers would run into each other, so only the even
  // ones are written; every mark on the axis is still there to count
  const crowded = (i, minPX) => PX < minPX && i % 2 !== 0;

  // x-axis numbers: positives above the axis (quadrant I), negatives below it
  // (quadrant III), so the two signs always sit on opposite sides
  for (let i = xStart; i <= xEnd; i++) {
    if (i === 0) continue;
    const px = toPx(i, 0).px;
    if (px < EDGE || px > viewW - EDGE) continue;
    const w = chipWidth(String(i));
    let xLabelY = clampY(origin.py + (i > 0 ? -14 : 14));
    if (hidden(px, xLabelY, w, 16)) xLabelY = clampY(origin.py + (i > 0 ? 14 : -14));
    if (xAxisVisible) {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.round(px), origin.py - TICK);
      ctx.lineTo(Math.round(px), origin.py + TICK);
      ctx.stroke();
    }
    if (!crowded(i, Math.abs(i) > 9 ? 20 : 14)) chip(String(i), px, xLabelY);
  }

  // y-axis numbers: positives left of the axis (quadrant II), negatives right
  // of it (quadrant IV)
  for (let i = yStart; i <= yEnd; i++) {
    if (i === 0) continue;
    const py = toPx(0, i).py;
    if (py < EDGE || py > viewH - EDGE) continue;
    const w = chipWidth(String(i));
    const half = w / 2;
    const offset = 8 + half;
    const clampX = (x) => Math.min(Math.max(x, EDGE / 2 + half), viewW - EDGE / 2 - half);
    let yLabelX = clampX(origin.px + (i > 0 ? -offset : offset));
    if (hidden(yLabelX, py, w, 16)) yLabelX = clampX(origin.px + (i > 0 ? offset : -offset));
    if (yAxisVisible) {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(origin.px - TICK, Math.round(py));
      ctx.lineTo(origin.px + TICK, Math.round(py));
      ctx.stroke();
    }
    if (!crowded(i, 14)) chip(String(i), yLabelX, py);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// ---------- Maths typesetting ----------
// Lays out parseMath()'s tree as real 2D maths rather than a flat line of text:
// a fraction gets a numerator stacked over a denominator with a bar between
// them, a square root gets an actual radical sign with an overline reaching
// across its argument, and x^2 is a raised exponent — so the player never sees
// a literal "/" or "^". Used for the live preview under the input (as HTML, via
// typesetHTML) and the label drawn beside the curve (on canvas, via layoutMath).
const unwrapGroup = (n) => (n && n.t === 'group' ? n.a : n);
// a number needs a dot between it and whatever it multiplies: 0.5·2^x, not 0.52^x
const startsWithDigit = (n) => n.t === 'num' || (n.t === 'pow' && startsWithDigit(n.a));

// ---- HTML rendering (the live preview under the input) ----
function escHTML(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

function nodeToHTML(node, needsGroup) {
  switch (node.t) {
    case 'num': return escHTML(node.v);
    case 'var': return '<i>x</i>';
    case 'const': return node.v;
    case 'neg': {
      const res = '−' + nodeToHTML(node.a, true);
      return needsGroup ? `(${res})` : res;
    }
    case 'add': {
      const res = `${nodeToHTML(node.a, false)} + ${nodeToHTML(node.b, true)}`;
      return needsGroup ? `(${res})` : res;
    }
    case 'sub': {
      const res = `${nodeToHTML(node.a, false)} − ${nodeToHTML(node.b, true)}`;
      return needsGroup ? `(${res})` : res;
    }
    case 'mul':
      return node.items.map((it, i) => (i > 0 && startsWithDigit(it) ? '·' : '') + nodeToHTML(it, i > 0)).join('');
    case 'div': {
      const num = nodeToHTML(unwrapGroup(node.a), false);
      const den = nodeToHTML(unwrapGroup(node.b), false);
      return `<span class="frac"><span class="num">${num}</span><span class="den">${den}</span></span>`;
    }
    case 'pow': {
      const base = nodeToHTML(node.a, true);
      const exp = nodeToHTML(unwrapGroup(node.b), false);
      return `${base}<sup>${exp}</sup>`;
    }
    case 'func': {
      if (node.name === 'sqrt') {
        const arg = nodeToHTML(node.args[0] ?? { t: 'num', v: '' }, false);
        return `<span class="radical"><span class="radical-sign">√</span><span class="radical-body">${arg}</span></span>`;
      }
      const args = node.args.map((a) => nodeToHTML(a, false)).join(', ');
      return `${node.name}(${args})`;
    }
    case 'group': return `(${nodeToHTML(node.a, false)})`;
    default: return '';
  }
}

function typesetHTML(raw) {
  if (!raw.trim()) return '';
  return nodeToHTML(parseMath(raw).tree, false);
}

// ---- Canvas rendering (the label drawn beside the curve) ----
const MATH_FONT = '"STIX Two Text", "Times New Roman", serif';
// a label is drawn twice: first its outline in the colour of the paper, so grid
// lines don't cut through it, then the label itself
let outlining = false;

function textBox(text, { italic = false, size }) {
  const font = `${italic ? 'italic ' : ''}400 ${size}px ${MATH_FONT}`;
  ctx.font = font;
  const width = ctx.measureText(text).width + (italic ? size * 0.04 : 0);
  return {
    width,
    ascent: size * 0.72,
    descent: size * 0.22,
    draw(x, baseY) {
      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      if (outlining) {
        ctx.lineWidth = 5;
        ctx.strokeText(text, x, baseY);
      } else {
        ctx.fillText(text, x, baseY);
      }
    }
  };
}

// the bar of a fraction or the top of a root
function drawBar(x1, x2, y, thickness) {
  ctx.lineWidth = thickness + (outlining ? 5 : 0);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
}

function rowBox(children) {
  const width = children.reduce((sum, c) => sum + c.width, 0);
  const ascent = Math.max(0, ...children.map((c) => c.ascent));
  const descent = Math.max(0, ...children.map((c) => c.descent));
  return {
    width,
    ascent,
    descent,
    draw(x, baseY) {
      let cx = x;
      for (const c of children) { c.draw(cx, baseY); cx += c.width; }
    }
  };
}

function wrapParens(box, size) {
  return rowBox([textBox('(', { size }), box, textBox(')', { size })]);
}

function supBox(baseBox, expBox, size) {
  const shift = size * 0.38;
  return {
    width: baseBox.width + expBox.width,
    ascent: Math.max(baseBox.ascent, shift + expBox.ascent),
    descent: baseBox.descent,
    draw(x, baseY) {
      baseBox.draw(x, baseY);
      expBox.draw(x + baseBox.width, baseY - shift);
    }
  };
}

// a real radical: the √ glyph plus a hand-drawn overline that reaches across
// however wide the argument turns out to be, instead of a fixed-width symbol.
// The glyph is measured, so that it runs from the overline to the bottom of the
// argument whichever font is used and however tall a fraction inside it is.
function sqrtBox(argBox, size) {
  const innerGap = size * 0.1;
  const barLift = size * 0.14;
  const barThickness = Math.max(1.3, size * 0.07);
  ctx.font = `400 100px ${MATH_FONT}`;
  const glyph = ctx.measureText('√');
  const glyphAscent = glyph.actualBoundingBoxAscent / 100;
  const glyphHeight = glyphAscent + glyph.actualBoundingBoxDescent / 100;
  const top = argBox.ascent + barLift + barThickness / 2; // above the baseline
  const signSize = (top + argBox.descent * 0.8) / glyphHeight;
  const sign = textBox('√', { size: signSize });
  const width = sign.width + innerGap + argBox.width + size * 0.08;
  return {
    width,
    ascent: argBox.ascent + barLift + barThickness,
    descent: argBox.descent,
    draw(x, baseY) {
      sign.draw(x, baseY - top + glyphAscent * signSize);
      drawBar(x + sign.width - size * 0.03, x + width, baseY - argBox.ascent - barLift, barThickness);
      argBox.draw(x + sign.width + innerGap, baseY);
    }
  };
}

// numerator stacked over denominator with a bar between, rather than "a / b"
function fracBox(numBox, denBox, size) {
  const gap = size * 0.1;
  const barThickness = Math.max(1.3, size * 0.07);
  const barHeight = size * 0.25; // above the baseline: level with the middle of = and +
  const up = barThickness / 2 + gap + numBox.descent; // from the bar to each baseline
  const down = barThickness / 2 + gap + denBox.ascent;
  const width = Math.max(numBox.width, denBox.width) + size * 0.16;
  return {
    width,
    ascent: barHeight + up + numBox.ascent,
    descent: down + denBox.descent - barHeight,
    draw(x, baseY) {
      const barY = baseY - barHeight;
      drawBar(x, x + width, barY, barThickness);
      numBox.draw(x + (width - numBox.width) / 2, barY - up);
      denBox.draw(x + (width - denBox.width) / 2, barY + down);
    }
  };
}

function buildBox(node, size, needsGroup) {
  switch (node.t) {
    case 'num': return textBox(node.v, { size });
    case 'var': return textBox('x', { italic: true, size });
    case 'const': return textBox(node.v, { size });
    case 'neg': {
      const row = rowBox([textBox('−', { size }), buildBox(node.a, size, true)]);
      return needsGroup ? wrapParens(row, size) : row;
    }
    case 'add': {
      const row = rowBox([buildBox(node.a, size, false), textBox(' + ', { size }), buildBox(node.b, size, true)]);
      return needsGroup ? wrapParens(row, size) : row;
    }
    case 'sub': {
      const row = rowBox([buildBox(node.a, size, false), textBox(' − ', { size }), buildBox(node.b, size, true)]);
      return needsGroup ? wrapParens(row, size) : row;
    }
    case 'mul':
      return rowBox(node.items.flatMap((it, i) => [
        ...(i > 0 && startsWithDigit(it) ? [textBox('·', { size })] : []),
        buildBox(it, size, i > 0)
      ]));
    case 'div':
      return fracBox(buildBox(unwrapGroup(node.a), size * 0.88, false), buildBox(unwrapGroup(node.b), size * 0.88, false), size);
    case 'pow':
      return supBox(buildBox(node.a, size, true), buildBox(unwrapGroup(node.b), size * 0.68, false), size);
    case 'func': {
      if (node.name === 'sqrt') return sqrtBox(buildBox(node.args[0] ?? { t: 'num', v: '' }, size, false), size);
      const parts = [textBox(`${node.name}(`, { size })];
      node.args.forEach((a, idx) => {
        if (idx > 0) parts.push(textBox(', ', { size }));
        parts.push(buildBox(a, size, false));
      });
      parts.push(textBox(')', { size }));
      return rowBox(parts);
    }
    case 'group': return wrapParens(buildBox(node.a, size, false), size);
    default: return textBox('', { size });
  }
}

// lays out "y = <equation>" in a maths serif, ready to draw
function layoutMath(raw, size) {
  return rowBox([textBox('y', { italic: true, size }), textBox(' = ', { size }), buildBox(parseMath(raw).tree, size, false)]);
}

let equationText = '';
let curveLabel = null; // equationText laid out, and its place beside the curve
// a web font has arrived: draw again what was drawn in its stand-in
document.fonts.addEventListener('loadingdone', () => {
  curveLabel = null;
  paper.view = '';
});

// Writes the equation beside the curve, textbook style. It keeps its place on the
// graph while the view follows the cube, unless that takes it out of sight.
function drawCurveLabel() {
  if (!equationText || !equationFn) return;
  if (!curveLabel || curveLabel.text !== equationText) {
    curveLabel = layoutMath(equationText, 20);
    curveLabel.text = equationText;
    curveLabel.place = findLabelPlace();
  } else if (curveLabel.place && !isInSight(curveLabel.place)) {
    curveLabel.place = findLabelPlace();
  }
  const { place } = curveLabel;
  if (!place) return;
  const { px, py } = toPx(place.x, place.y);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(place.tilt);
  ctx.scale(place.size, place.size);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.paper;
  outlining = true;
  curveLabel.draw(-curveLabel.width / 2, place.baseline);
  ctx.strokeStyle = COLORS.ink;
  ctx.fillStyle = COLORS.ink;
  outlining = false;
  curveLabel.draw(-curveLabel.width / 2, place.baseline);
  ctx.restore();
}

// Tries the portal's side of the screen first, as that's where the view is going.
// The label can be smaller to fit beside the curve. If there's no room at all, it
// goes across the curve.
function findLabelPlace() {
  const side = portal.x < ball.x ? -1 : 1;
  for (const beside of [true, false]) {
    for (const size of [1, 0.8, 0.6]) {
      for (let across = 0.4; across > -0.41; across -= 0.02) {
        const { x } = toWorld(viewW * (0.5 + side * across), 0);
        const place = labelPlace(x, size, false, beside) || labelPlace(x, size, true, beside);
        if (place) return place;
      }
    }
  }
  return null;
}

function isInSight({ x, y, box }) {
  const { px, py } = toPx(x, y);
  const [left, right, top, bottom] = [px + box.left, px + box.right, py + box.top, py + box.bottom];
  const onScreen = right > 0 && left < viewW && bottom > 0 && top < viewH;
  return onScreen && !(left > panelBox.left && right < panelBox.right && top > panelBox.top && bottom < panelBox.bottom);
}

// Works out where the label goes if its middle is at x, above or `below` the curve
// and tilted to match it. Returns null if any of it would be off the screen, behind
// the panel or over a circle, the portal or the cube. If it has to be `beside` the
// curve, it can't be over that or in the cube's way, either.
function labelPlace(x, size, below, beside) {
  const y = curveAt(x);
  const { px, py } = toPx(x, y);
  const tilt = -Math.atan(numericSlope(equationFn, x));
  if (!(py > 0 && py < viewH) || !Number.isFinite(tilt)) return null;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  // where a point is from (px, py): how far along the tilted label, and how far down
  const tilted = (p) => ({ along: (p.px - px) * cos + (p.py - py) * sin, down: (p.py - py) * cos - (p.px - px) * sin });
  const half = (curveLabel.width * size) / 2;
  const height = (curveLabel.ascent + curveLabel.descent) * size;
  let gap = 10;
  if (beside) {
    // further away if the curve bends towards it
    for (const end of [-half, half]) {
      const endX = x + (end * cos) / PX;
      const bend = tilted(toPx(endX, curveAt(endX))).down;
      gap = Math.max(gap, 10 + (below ? bend : -bend));
    }
    if (!(gap < 40)) return null;
  }
  const top = below ? gap : -gap - height;
  const corners = [[-half, top], [half, top], [-half, top + height], [half, top + height]];
  const xs = corners.map(([along, down]) => along * cos - down * sin);
  const ys = corners.map(([along, down]) => along * sin + down * cos);
  const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  const [left, right] = [px + box.left, px + box.right];
  // the Back button is in the top 50px
  if (left < 8 || right > viewW - 8 || py + box.top < 50 || py + box.bottom > viewH - 8) return null;
  if (right > panelBox.left - 10 && left < panelBox.right + 10 &&
    py + box.bottom > panelBox.top && py + box.top < panelBox.bottom + 10) return null;
  if (beside && !below) {
    const [from, to] = [toPx(ball.x, 0).px, toPx(portal.x, 0).px].sort((a, b) => a - b);
    if (right > from && left < to) return null; // the cube is going to slide along here
  }
  for (const spot of levelSpots()) {
    const { along, down } = tilted(toPx(spot.x, spot.y));
    const away = Math.hypot(Math.max(Math.abs(along) - half, 0), Math.max(top - down, down - top - height, 0));
    if (away < spot.r * PX) return null;
  }
  return { x, y, size, tilt, box, baseline: top / size + curveLabel.ascent };
}

// ---------- Curve ----------
function drawCurve() {
  if (!equationFn) return;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // following every turn of sin(999x) would hold up the game, so a line like
  // that is drawn from the evenly spaced points alone
  if (!traceCurve(3000)) traceCurve(0);
  ctx.stroke();
}

// Lays the path of the curve through points 2px apart. Where two neighbours are
// far apart, join() looks in between them: a steep line or an arm of tan(x) is
// followed all the way to the edge of the screen, and the two sides of a break
// are left apart. Returns false if that takes more than `inBetween` extra points.
function traceCurve(inBetween) {
  const past = 50; // it's drawn this far past the edge of the screen
  let spare = inBetween;
  let pen = null;
  const point = (px) => {
    const { py } = toPx(0, curveAt(toWorld(px, 0).x));
    return { px, py, ok: py >= -past && py <= viewH + past };
  };
  const join = (a, b, depth) => {
    if (!a.ok && !b.ok) return;
    if (a.ok && b.ok && (Math.abs(a.py - b.py) < 24 || !spare)) {
      if (pen !== a) ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
      pen = b;
    } else if (depth && spare) {
      spare--;
      const mid = point((a.px + b.px) / 2);
      join(a, mid, depth - 1);
      join(mid, b, depth - 1);
    }
  };
  ctx.beginPath();
  let last = point(0);
  for (let px = 2; px <= viewW; px += 2) {
    const next = point(px);
    join(last, next, 10);
    if (inBetween && !spare) return false;
    last = next;
  }
  return true;
}

// ---------- Portal & cube sizing ----------
const PORTAL_RADIUS = 38;
const CUBE_SIZE = 50;

function getCubeHalfWorld() {
  return CUBE_SIZE / 2 / PX;
}

function circle(x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

// Hand-drawn portal and cube art. Loads async, so either may not be there yet.
const portalImg = new Image();
portalImg.src = 'assets/portal.png';
const cubeImg = new Image();
cubeImg.src = 'assets/cube.png';

// Draws a picture centred on (0, 0) in the colours of a skin. Safari can't filter
// a canvas, so each recoloured copy is worked out here once and kept. Returns
// false if there's no picture: it's still loading, or it failed to load.
const recoloured = new Map();
function drawArt(img, hue, size) {
  if (!img.complete || !img.naturalWidth) return false;
  const key = `${img.src} ${hue}`;
  if (!recoloured.has(key)) recoloured.set(key, hue ? recolour(img, hue) : img);
  const art = recoloured.get(key);
  if (!art) ctx.filter = `hue-rotate(${hue}deg)`; // its pixels can't be read
  ctx.drawImage(art || img, -size / 2, -size / 2, size, size);
  if (!art) ctx.filter = 'none';
  return true;
}

// a copy of the picture with CSS hue-rotate(hue) applied to every pixel, or null
// if the browser won't let them be read (when the page is opened as a local file)
function recolour(img, hue) {
  const copy = document.createElement('canvas');
  copy.width = img.naturalWidth;
  copy.height = img.naturalHeight;
  copy.addEventListener('contextrestored', forgetPictures);
  const g = copy.getContext('2d');
  g.drawImage(img, 0, 0);
  let pixels;
  try {
    pixels = g.getImageData(0, 0, copy.width, copy.height);
  } catch (e) {
    return null;
  }
  const c = Math.cos((hue * Math.PI) / 180);
  const s = Math.sin((hue * Math.PI) / 180);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const [red, green, blue] = [d[i], d[i + 1], d[i + 2]];
    d[i] = (0.213 + 0.787 * c - 0.213 * s) * red + (0.715 - 0.715 * c - 0.715 * s) * green + (0.072 - 0.072 * c + 0.928 * s) * blue;
    d[i + 1] = (0.213 - 0.213 * c + 0.143 * s) * red + (0.715 + 0.285 * c + 0.14 * s) * green + (0.072 - 0.072 * c - 0.283 * s) * blue;
    d[i + 2] = (0.213 - 0.213 * c - 0.787 * s) * red + (0.715 - 0.715 * c + 0.715 * s) * green + (0.072 + 0.928 * c + 0.072 * s) * blue;
  }
  g.putImageData(pixels, 0, 0);
  return copy;
}

// ---------- pixelfx (win burst) ----------
// implosion, a one-shot burst at the portal the instant the cube wins,
// loaded lazily via dynamic import() so game.js can stay a classic script
let PFX = null;

// a self-contained offscreen frame+canvas+ImageData for one effect
function makePixelfxLayer(mod) {
  const [w, h] = mod.meta.size;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { mod, canvas, lctx: canvas.getContext('2d'), frame: null, imgData: null, fx: null };
}

function initPixelfxLayer(layer, opts) {
  layer.frame = PFX.createFrame(layer.canvas.width, layer.canvas.height);
  layer.imgData = layer.lctx.createImageData(layer.canvas.width, layer.canvas.height);
  layer.fx = PFX.createFx(layer.mod, { x: layer.mod.meta.origin[0], y: layer.mod.meta.origin[1], ...opts });
}

// composites one frame of a layer's effect onto its offscreen canvas; the
// caller then drawImage()s that canvas onto the main one, positioned/rotated
// however that effect needs
function stepPixelfxLayer(layer, dt) {
  layer.fx.update(dt);
  PFX.clearFrame(layer.frame);
  layer.fx.draw(layer.frame);
  PFX.composite(layer.frame, layer.imgData.data, null);
  layer.lctx.putImageData(layer.imgData, 0, 0);
}

const BURST_PALETTE = ['#1c1230', '#3b2a4a', '#6a3d6f', '#a85a8e', '#fb6f92', '#ffb3c6', '#ffffff'];

let burstMod = null; // implosion is one-shot: a fresh fx per trigger, not a persistent layer

(async () => {
  try {
    PFX = await import('../vendor/pixelfx/core/index.js');
    burstMod = await import('../vendor/pixelfx/fx/explosions/implosion.js');
  } catch (e) {
    PFX = null;
  }
})();

// the implosion plays once at the portal the instant the cube wins; a plain
// object (not a pixelfx layer) since a fresh fx + frame is made per trigger
let burst = null; // { layer, x, y }

function triggerBurst(x, y) {
  if (!PFX || !burstMod) return;
  const layer = makePixelfxLayer(burstMod);
  initPixelfxLayer(layer, { palette: BURST_PALETTE });
  burst = { layer, x, y };
}

function drawBurst(dt) {
  if (!burst) return;
  stepPixelfxLayer(burst.layer, dt);
  const { px, py } = toPx(burst.x, burst.y);
  const [ox, oy] = burst.layer.mod.meta.origin;
  const scale = (PORTAL_RADIUS * 4.4) / burst.layer.canvas.width;
  ctx.drawImage(burst.layer.canvas, px - ox * scale, py - oy * scale, burst.layer.canvas.width * scale, burst.layer.canvas.height * scale);
  if (burst.layer.fx.done()) burst = null;
}

function drawPortal() {
  if (!portal) return;
  const { px, py } = toPx(portal.x, portal.y);
  const t = Date.now() / 1000;
  const pull = absorb ? Math.min((Date.now() - absorb.startTime) / absorb.duration, 1) : 0;
  const pulse = 1 + Math.sin(t * 3) * 0.04 + pull * 0.12;
  const size = PORTAL_RADIUS * 2 * pulse;
  // faces whichever side the cube is on, rather than spinning past it
  const faceLeft = ball && ball.x < portal.x;

  ctx.save();
  ctx.translate(px, py);
  if (faceLeft) ctx.scale(-1, 1);
  if (!drawArt(portalImg, portalHue(), size)) {
    // no picture (yet): a plain ring, so there's always a portal to aim for
    circle(0, 0, size * 0.4);
    ctx.fillStyle = COLORS.icy;
    ctx.fill();
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- Cube ----------
// the cube's physics position is the midpoint of its bottom face on the
// curve; its center sits half a side up along the curve's normal
// the middle of a cube standing at (x, y) on a line with this slope
function cubeMiddle(x, y, slope, half) {
  const norm = Math.sqrt(1 + slope * slope);
  return { x: x - (slope / norm) * half, y: y + half / norm };
}

function getCubePose() {
  if (onCurve && equationFn) {
    const raw = numericSlope(equationFn, ball.x);
    const slope = Number.isFinite(raw) ? raw : Math.tan(ballAngle);
    return { ...cubeMiddle(ball.x, ball.y, slope, getCubeHalfWorld()), angle: Math.atan(slope) };
  }
  return { x: ball.x, y: ball.y + getCubeHalfWorld(), angle: ballAngle };
}

function roundRectPath(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCube() {
  if (!ball) return;

  let drawX, drawY, angle;
  let scale = 1;
  const pose = absorb ? absorb.pose : getCubePose();

  if (absorb) {
    const t = Math.min((Date.now() - absorb.startTime) / absorb.duration, 1);
    const ease = t * t;
    drawX = pose.x + (portal.x - pose.x) * ease;
    drawY = pose.y + (portal.y - pose.y) * ease;
    angle = pose.angle + ease * Math.PI * 2; // spins as it's pulled in
    scale = 1 - ease;
  } else {
    drawX = pose.x;
    drawY = pose.y;
    angle = pose.angle;
  }

  if (scale <= 0) return;

  const { px, py } = toPx(drawX, drawY);
  const s = CUBE_SIZE * scale;
  const r = s * 0.16;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-angle); // world y is up, canvas y is down

  // squash on landing, anchored at the bottom face so it stays on the line
  const squash = landingSquash();
  if (squash) {
    ctx.translate(0, s / 2);
    ctx.scale(1 + squash * 0.9, 1 - squash);
    ctx.translate(0, -s / 2);
  }

  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  roundRectPath(-s / 2 + 3, -s / 2 + 4, s, s, r);
  ctx.fill();

  if (drawArt(cubeImg, cubeHue(), s)) {
    // a consistent ink border around the image itself, on top of whatever
    // border the art may or may not already have baked in
    ctx.lineWidth = Math.max(2, s * 0.06);
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeRect(-s / 2, -s / 2, s, s);
  } else {
    // no picture (yet): a plain one, so the cube is never invisible
    ctx.fillStyle = '#ffafcc';
    roundRectPath(-s / 2, -s / 2, s, s, r);
    ctx.fill();
  }

  const mood = absorb ? 'happy' : (running || failed) ? 'scared' : 'idle';
  drawCubeFace(s, mood);

  ctx.restore();
}

function isBlinking() {
  return Date.now() % 3200 < 140;
}

// draws the face in the cube's local (rotated) space; s is the cube side
function drawCubeFace(s, mood) {
  const t = Date.now() / 1000;
  const eyeY = -s * 0.02;
  const eyeDX = s * 0.17;
  const mouthY = s * 0.22;
  const line = Math.max(1.5, s * 0.055);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.ink;
  ctx.fillStyle = COLORS.ink;
  ctx.lineWidth = line;

  // rosy cheeks
  ctx.fillStyle = 'rgba(255, 120, 170, 0.45)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * s * 0.3, s * 0.12, s * 0.08, s * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (mood === 'happy') {
    // ^ ^ eyes
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * eyeDX, eyeY + s * 0.05, s * 0.08, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
    // big open grin with a tongue
    ctx.fillStyle = COLORS.ink;
    ctx.beginPath();
    ctx.arc(0, mouthY - s * 0.06, s * 0.15, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff7fa8';
    ctx.beginPath();
    ctx.ellipse(0, mouthY + s * 0.04, s * 0.07, s * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (mood === 'scared') {
    const shake = Math.sin(t * 45) * s * 0.012;
    // worried brows, raised in the middle
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * (eyeDX + s * 0.1), eyeY - s * 0.13);
      ctx.lineTo(side * (eyeDX - s * 0.06), eyeY - s * 0.2);
      ctx.stroke();
    }
    if (isBlinking()) {
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * eyeDX - s * 0.08, eyeY);
        ctx.lineTo(side * eyeDX + s * 0.08, eyeY);
        ctx.stroke();
      }
    } else {
      // wide white eyes with tiny trembling pupils
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#ffffff';
        circle(side * eyeDX, eyeY, s * 0.1);
        ctx.fill();
        ctx.lineWidth = line * 0.8;
        ctx.stroke();
        ctx.fillStyle = COLORS.ink;
        circle(side * eyeDX + shake, eyeY + s * 0.01, s * 0.04);
        ctx.fill();
      }
      ctx.lineWidth = line;
    }
    // small "o" mouth
    ctx.fillStyle = COLORS.ink;
    ctx.beginPath();
    ctx.ellipse(0, mouthY, s * 0.06, s * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    // sweat drop
    const dropY = -s * 0.3 + Math.sin(t * 6) * s * 0.03;
    const dropX = s * 0.36;
    ctx.fillStyle = COLORS.icy;
    ctx.beginPath();
    ctx.moveTo(dropX, dropY - s * 0.1);
    ctx.quadraticCurveTo(dropX + s * 0.07, dropY, dropX, dropY + s * 0.05);
    ctx.quadraticCurveTo(dropX - s * 0.07, dropY, dropX, dropY - s * 0.1);
    ctx.fill();
    ctx.lineWidth = line * 0.6;
    ctx.stroke();
    return;
  }

  // idle: oval eyes that blink, gentle smile
  ctx.fillStyle = COLORS.ink;
  for (const side of [-1, 1]) {
    if (isBlinking()) {
      ctx.beginPath();
      ctx.moveTo(side * eyeDX - s * 0.06, eyeY);
      ctx.lineTo(side * eyeDX + s * 0.06, eyeY);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(side * eyeDX, eyeY, s * 0.05, s * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      circle(side * eyeDX + s * 0.015, eyeY - s * 0.03, s * 0.018);
      ctx.fill();
      ctx.fillStyle = COLORS.ink;
    }
  }
  ctx.beginPath();
  ctx.arc(0, mouthY - s * 0.08, s * 0.09, Math.PI * 0.2, Math.PI * 0.8);
  ctx.stroke();
}

// ---------- Sound ----------
// small effects synthesised live with Web Audio, no sound files needed. The
// audio context starts on the first click or key press (browsers require a
// gesture), and the mute choice is remembered.
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

// a short, soft noise burst shaped into a room-ish tail — built once per
// AudioContext instead of shipping an audio file
function makeReverbImpulse(a, duration = 1.1, decay = 2.6) {
  const len = Math.ceil(a.sampleRate * duration);
  const impulse = a.createBuffer(2, len, a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
  }
  return impulse;
}

const sound = (() => {
  let ac = null;
  let master = null;
  let enabled = true;
  try {
    enabled = localStorage.getItem('slideit-sound') !== 'off';
  } catch (e) {
    enabled = true;
  }

  // master -> a gentle lowpass to round off harsh oscillator edges -> a
  // dry path and a quiet reverb send, both through a limiter so layered
  // notes (chords, the win jingle) never clip
  function audio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.5;

      const warmth = ac.createBiquadFilter();
      warmth.type = 'lowpass';
      warmth.frequency.value = 9000;
      master.connect(warmth);

      const limiter = ac.createDynamicsCompressor();
      limiter.threshold.value = -16;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      limiter.connect(ac.destination);

      warmth.connect(limiter);

      const convolver = ac.createConvolver();
      convolver.buffer = makeReverbImpulse(ac);
      const wet = ac.createGain();
      wet.gain.value = 0.15;
      warmth.connect(convolver);
      convolver.connect(wet);
      wet.connect(limiter);
    }
    if (ac.state !== 'running') playOrPause();
    return ac;
  }

  // When it's muted, or the game's tab is out of sight, the sound is paused where
  // it is: it stops at once, and carries on from the same note afterwards.
  function playOrPause() {
    if (!ac) return;
    const done = enabled && !document.hidden ? ac.resume() : ac.suspend();
    done.catch(() => {}); // not allowed yet: the next click or key press tries again
  }
  document.addEventListener('visibilitychange', playOrPause);

  function tone({ freq, to = freq, dur = 0.15, type = 'sine', gain = 0.2, delay = 0, attack = 0.005, filterFreq = null }) {
    if (!enabled) return;
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime + delay;
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    let out = g;
    if (filterFreq) {
      const f = a.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq;
      g.connect(f);
      out = f;
    }
    out.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // two voices a few cents apart instead of one flat oscillator — the same
  // trick a real synth pad uses to sound alive instead of static
  function chime({ freq, dur = 0.6, gain = 0.09, delay = 0, type = 'sine', filterFreq = 4000 }) {
    tone({ freq, dur, gain: gain * 0.7, delay, type, attack: 0.012, filterFreq });
    tone({ freq: freq * 2 ** (7 / 1200), dur, gain: gain * 0.6, delay, type, attack: 0.012, filterFreq });
  }

  function noise({ dur = 0.05, gain = 0.1, delay = 0, highpass = 2000 }) {
    if (!enabled) return;
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime + delay;
    const len = Math.ceil(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.createBufferSource();
    src.buffer = buf;
    const filter = a.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpass;
    const g = a.createGain();
    g.gain.value = gain;
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
  }

  // a filtered noise sweep — a real "whoosh" rather than a plain tone slide
  function whoosh({ freqFrom = 2000, freqTo = 300, dur = 0.5, gain = 0.1, delay = 0, q = 0.9 }) {
    if (!enabled) return;
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime + delay;
    const len = Math.ceil(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource();
    src.buffer = buf;
    const filter = a.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqFrom, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(freqTo, 40), t0 + dur);
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.05, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
  }

  const bell = (midi, delay = 0, gain = 0.09) => chime({ freq: midiHz(midi), dur: 0.65, gain, delay, filterFreq: 5000 });

  return {
    get enabled() {
      return enabled;
    },
    toggle() {
      enabled = !enabled;
      try {
        localStorage.setItem('slideit-sound', enabled ? 'on' : 'off');
      } catch (e) {
        // storage blocked: the choice just won't be remembered
      }
      playOrPause();
      if (enabled) this.click();
      return enabled;
    },
    // for the background music, so it shares this AudioContext and mute: a note,
    // and the audio clock, which stands still while the sound is paused
    tone,
    now() {
      return enabled && audio() ? ac.currentTime : null;
    },
    type() {
      tone({ freq: 1900 + Math.random() * 400, dur: 0.028, gain: 0.03, type: 'triangle', filterFreq: 5200 });
      noise({ dur: 0.014, gain: 0.03, highpass: 4500 });
    },
    click() {
      tone({ freq: 540, to: 780, dur: 0.08, gain: 0.09, type: 'triangle', filterFreq: 4200 });
      tone({ freq: 1080, to: 1560, dur: 0.05, gain: 0.025, type: 'sine', filterFreq: 6000 });
    },
    press() {
      tone({ freq: 190, to: 70, dur: 0.12, gain: 0.26, filterFreq: 1400 });
      noise({ dur: 0.02, gain: 0.05, highpass: 1500 });
    },
    land() {
      tone({ freq: 150, to: 48, dur: 0.18, gain: 0.3, filterFreq: 900 });
      noise({ dur: 0.03, gain: 0.04, highpass: 2000 });
    },
    portal() {
      whoosh({ freqFrom: 320, freqTo: 2600, dur: 0.45, gain: 0.1 });
      [79, 84, 88, 91, 96].forEach((m, i) => bell(m, 0.08 + i * 0.055, 0.065));
    },
    win() {
      tone({ freq: midiHz(55), dur: 0.9, gain: 0.05, type: 'sine', attack: 0.02, filterFreq: 1200 });
      bell(79, 0, 0.1);
      bell(84, 0.13, 0.11);
      bell(91, 0.26, 0.08);
      bell(96, 0.38, 0.06);
    },
    lose() {
      tone({ freq: 587, dur: 0.18, gain: 0.07, type: 'triangle', filterFreq: 2400 });
      tone({ freq: 494, to: 440, dur: 0.34, gain: 0.07, type: 'triangle', delay: 0.17, filterFreq: 2000 });
    },
    fall() {
      whoosh({ freqFrom: 1600, freqTo: 140, dur: 0.7, gain: 0.09 });
      tone({ freq: 220, to: 90, dur: 0.6, gain: 0.04, filterFreq: 800, delay: 0.05 });
    }
  };
})();

// ---------- Background music ----------
// a gentle loop built from three layers — a slow pad swell (the original
// sound), a soft root-note pluck on the downbeat, and a three-note arpeggio
// drifting up through the chord — all through the sound module's own
// AudioContext/reverb so the one mute toggle covers everything
const music = (() => {
  // four soft chords (MIDI note numbers), each held for one bar — a gentle
  // i-vi-iv-vi loop in A minor, nothing fancier than that
  const CHORDS = [
    [45, 52, 57], // Am
    [43, 50, 55], // G
    [41, 48, 53], // F
    [43, 50, 57]  // G(add6)-ish, keeps it from feeling too resolved
  ];
  const BAR = 4.4;
  let timer = null;
  let step = 0;
  let nextBar = 0; // when the next bar starts, on the audio clock

  // `wait` is how long from now it starts
  function playBar(wait) {
    const chord = CHORDS[step % CHORDS.length];
    for (const midi of chord) {
      sound.tone({ freq: midiHz(midi), dur: BAR * 0.92, gain: 0.02, delay: wait, type: 'sine', attack: 0.9, filterFreq: 2600 });
    }
    sound.tone({ freq: midiHz(chord[0] - 12), dur: 1.1, gain: 0.05, delay: wait, type: 'sine', attack: 0.02, filterFreq: 500 });
    const arp = [chord[1], chord[2], chord[0] + 12];
    arp.forEach((midi, i) => {
      sound.tone({
        freq: midiHz(midi),
        dur: 1.0,
        gain: 0.018 + Math.random() * 0.006,
        type: 'triangle',
        attack: 0.09,
        delay: wait + (i + 1) * (BAR / 4) + (Math.random() * 0.03 - 0.015),
        filterFreq: 3000
      });
    });
    step += 1;
  }

  // looks a few times a second whether the next bar is due
  function tick() {
    const now = sound.now();
    if (now === null || nextBar > now + 0.5) return;
    nextBar = Math.max(nextBar, now); // the first one, or one that's late
    playBar(nextBar - now);
    nextBar += BAR;
  }

  return {
    start() {
      if (timer || !sound.enabled) return;
      timer = setInterval(tick, 200);
      tick();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    }
  };
})();

// ---------- Juice: sword-slash trail ----------
let trail = [];
let landedAt = 0;
const TRAIL_LENGTH = 70;

function recordTrail() {
  if (!onCurve || !ball) return;
  // follow the cube's centre, not the point it rests on, so the slash comes
  // out of the cube itself
  const pose = getCubePose();
  const last = trail[trail.length - 1];
  if (last && Math.hypot(last.x - pose.x, last.y - pose.y) < 0.08) return;
  trail.push({ x: pose.x, y: pose.y });
  if (trail.length > TRAIL_LENGTH) trail.shift();
}

// sword-slash trail: a tapered, glowing ribbon that is thin at the tail and
// full width at the cube, with a bright white edge down the middle
function drawTrail() {
  if (trail.length < 3) return;
  const [tr, tg, tb] = trailRGB();
  const pts = trail.map((p) => toPx(p.x, p.y));
  const n = pts.length;
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let dx = b.px - a.px;
    let dy = b.py - a.py;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const k = i / (n - 1);
    const half = 1 + 15 * Math.pow(k, 1.3); // taper to a point at the tail
    const cx = pts[i].px;
    const cy = pts[i].py;
    left.push([cx - dy * half, cy + dx * half]);
    right.push([cx + dy * half, cy - dx * half]);
  }
  const first = pts[0];
  const last = pts[n - 1];
  const grad = ctx.createLinearGradient(first.px, first.py, last.px, last.py);
  grad.addColorStop(0, `rgba(${tr}, ${tg}, ${tb}, 0)`);
  grad.addColorStop(1, `rgba(${tr}, ${tg}, ${tb}, 0.85)`);
  ctx.save();
  ctx.shadowColor = `rgba(${tr}, ${tg}, ${tb}, 0.8)`;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n; i++) ctx.lineTo(left[i][0], left[i][1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // bright core along the middle of the slash
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = Math.floor(n * 0.35); i < n - 1; i++) {
    const k = i / (n - 1);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * k})`;
    ctx.lineWidth = 1 + 3 * k;
    ctx.beginPath();
    ctx.moveTo(pts[i].px, pts[i].py);
    ctx.lineTo(pts[i + 1].px, pts[i + 1].py);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- Landing squash ----------
// how squashed the cube is right now: a quick bounce just after it lands
function landingSquash() {
  if (!landedAt || absorb) return 0;
  const k = (Date.now() - landedAt) / 300;
  if (k >= 1) return 0;
  return Math.sin(k * Math.PI) * 0.24 * (1 - k * 0.6);
}

// ---------- Hazards ----------
// the hint: a pulsing dot where the hidden answer crosses the y-axis
function drawHintIntercept() {
  if (!hintShown || hintIntercept === null) return;
  const { px, py } = toPx(0, hintIntercept);
  const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 180);
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, 8 + 4 * pulse, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(251, 111, 146, ${0.35 + 0.3 * pulse})`;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(px, py, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#fb6f92';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#3b2a4a';
  ctx.stroke();
  ctx.restore();
}

// the circles the line has to pass through; drawn under it
function drawHazards() {
  if (!level || !level.hazards) return;
  const hintTarget = hintShown ? level.hazards.find((hz) => !hz.visited) : null;
  for (const hz of level.hazards) {
    const { px, py } = toPx(hz.x, hz.y);
    const r = hz.r * PX;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(214, 61, 61, 0.2)';
    ctx.fill();
    if (hz === hintTarget) {
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 180);
      ctx.strokeStyle = `rgba(255, 143, 171, ${0.6 + 0.4 * pulse})`;
      ctx.lineWidth = 8 + 6 * pulse;
      ctx.stroke();
    }
    if (failed && !hz.visited) {
      ctx.strokeStyle = 'rgba(176, 42, 42, 1)';
      ctx.lineWidth = 5;
    } else {
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = 'rgba(176, 42, 42, 0.85)';
      ctx.lineWidth = 3;
    }
    ctx.stroke();
    ctx.restore();
  }
}

// ---------- Render ----------
// the one place draw order is decided — later calls paint over earlier ones
function render(dt = 0) {
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  readPanelBox();
  drawPaper();
  drawHazards();
  drawHintIntercept();
  drawCurve();
  drawTrail();
  drawPortal();
  drawCurveLabel();
  drawCube();
  drawBurst(dt);
}

// ---------- Round setup ----------
function randRange(min, max) {
  return rng() * (max - min) + min;
}

// the current level's fixed start/portal positions, kept across retries
let level = null;

const START_Y = 7;
const START_MESSAGE = 'Enter an equation and press Start';

// true if world point (x, y) would be covered at the start of a level. growPx
// allows for the panel getting taller (on a small screen the free area does)
function isUnderPanel(x, y, marginPx, growPx = 0) {
  if (dailyMode) return false; // laid out without the panel in mind: centreView() moves it clear
  if (!tight) return isCovered(viewW / 2 + x * PX, viewH / 2 - y * PX, marginPx, growPx);
  return freeArea.left
    ? freeArea.w / 2 + x * PX < marginPx
    : freeArea.h / 2 - y * PX < marginPx;
}

// where a portal may appear: anywhere in x -23..23, y -10..10. The cube never
// drops below MIN_SLIDE_SPEED, so it can climb up to a portal above it too.
const PORTAL_AREA = { x: 23, y: 10 };

// The daily challenge has to be the same level on every screen, so it's laid out
// in an area of its own, small enough for a phone; centreView() fits it in.
const DAILY_AREA = { px: 12, viewX: 11, viewY: 6.5, xMax: 8, yTop: 5, portalX: 9.5, portalY: 4.5 };

// Other levels are laid out inside the area visible at the start of a level (the
// free area on a small screen), less a margin, so nothing spawns off-screen.
function playBounds() {
  if (dailyMode) return DAILY_AREA;
  const w = tight ? freeArea.w : viewW;
  const h = tight ? freeArea.h : viewH;
  const viewX = w / 2 / PX; // how far the visible area reaches from its middle
  const viewY = h / 2 / PX;
  const margin = Math.max(1.2, PORTAL_RADIUS / PX); // the whole portal shows
  const halfW = viewX - margin;
  const halfH = viewY - margin;
  return {
    px: PX, // the scale it's seen at: how many units the cube and portal take up
    viewX,
    viewY,
    xMax: Math.min(8, halfW),
    yTop: Math.min(START_Y, viewY - CUBE_SIZE / PX - 0.1), // the whole cube shows
    // the portal's area, cut down to what's on screen on smaller windows
    portalX: Math.min(PORTAL_AREA.x, halfW),
    portalY: Math.min(PORTAL_AREA.y, halfH)
  };
}

// drop the cube from as high as possible at a spot the panel doesn't cover
function pickStart(b) {
  let x = 0;
  for (let t = 0; t < 80; t++) {
    x = randRange(-b.xMax, b.xMax);
    if (!isUnderPanel(x, b.yTop, CUBE_SIZE, PANEL_GROWTH)) break;
  }
  return { x, y: b.yTop };
}

// The circles the line has to pass through: one, or two from level 8 on. Each is
// set a little to one side of the straight line from the cube to the portal, so
// the most obvious answer always misses it.
function placeHazards(b, start, portalX, portalY) {
  const count = !dailyMode && round >= 8 ? 2 : 1;
  const hazards = [];
  const dx = portalX - start.x;
  const dy = portalY - start.y;
  const pathLen = Math.hypot(dx, dy) || 1;
  const nx = -dy / pathLen;
  const ny = dx / pathLen;
  const gap = Math.max(2.2, (PORTAL_RADIUS + 6) / b.px); // clear of the cube and the portal's ring
  for (let n = 0; n < count; n++) {
    for (let tries = 0; tries < 60; tries++) {
      const t = randRange(0.3, 0.7); // along the path, away from both ends
      const r = randRange(0.5, 0.75);
      const side = rng() < 0.5 ? -1 : 1;
      const offset = side * randRange(r * 1.5, r * 2.5); // off to one side, so the straight line misses it
      const hx = start.x + dx * t + nx * offset;
      const hy = start.y + dy * t + ny * offset;
      const clearOf = (x, y, pad) => Math.hypot(hx - x, hy - y) > r + pad;
      if (clearOf(start.x, start.y, gap) && clearOf(portalX, portalY, gap) &&
          hazards.every((h) => Math.hypot(hx - h.x, hy - h.y) > r + h.r + 1) &&
          Math.abs(hx) + r < b.viewX && Math.abs(hy) + r < b.viewY &&
          !isUnderPanel(hx, hy, r * PX, PANEL_GROWTH)) {
        hazards.push({ x: hx, y: hy, r });
        break;
      }
    }
  }
  return hazards;
}

// the shortest straight-line equation that would connect the start to the
// portal, as a rough "par" to beat — not a real solver, just a yardstick so
// a win can say whether your equation was simpler or fancier than it needed
// to be
function computePar(startX, startY, portalX, portalY) {
  const m = (portalY - startY) / (portalX - startX);
  const b = startY - m * startX;
  const text = `${m.toFixed(1)}x ${b >= 0 ? '+' : '-'} ${Math.abs(b).toFixed(1)}`;
  return text.replace(/\s+/g, '').length;
}

// a hidden answer curve is built first, then the level is laid out around it:
// it runs from just under the cube's start, through every hazard circle, to
// the portal. Each level is checked against that answer before it's used, so
// it's always solvable. The answer is stored on the level and never shown.
function interpolatePoly(pts) {
  const n = pts.length;
  const A = pts.map((p) => Array.from({ length: n }, (_, j) => p.x ** j));
  const B = pts.map((p) => p.y);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
    [A[i], A[piv]] = [A[piv], A[i]];
    [B[i], B[piv]] = [B[piv], B[i]];
    if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      B[r] -= f * B[i];
    }
  }
  return B.map((v, i) => v / A[i][i]);
}

function formatPoly(c) {
  const terms = [];
  for (let j = c.length - 1; j >= 0; j--) {
    const k = c[j].toFixed(6);
    terms.push(j === 0 ? `(${k})` : j === 1 ? `(${k})*x` : `(${k})*x^${j}`);
  }
  return terms.join('+');
}

// the same polynomial as a function
const polyFunction = (c) => (x) => c.reduceRight((sum, k) => sum * x + k, 0);

function answerIsValid(f, b, start, portal, hazards) {
  const lo = Math.min(start.x, portal.x) - 0.5;
  const hi = Math.max(start.x, portal.x) + 0.5;
  const maxY = Math.min(12, b.viewY + OFF_SCREEN / b.px);
  for (let x = lo; x <= hi; x += 0.05) {
    const y = f(x);
    if (!Number.isFinite(y) || Math.abs(y) > maxY) return false;
  }
  if (!(Math.abs(f(portal.x) - portal.y) < 0.01)) return false;
  if (!(f(start.x) < start.y - 1)) return false;
  if (!hazards.every((hz) => Math.abs(f(hz.x) - hz.y) < 0.01)) return false;
  // at full size too: that's how a big screen shows the daily challenge
  return answerWins(f, b.px, start, portal, hazards) && answerWins(f, FULL_PX, start, portal, hazards);
}

// Follows the cube along the answer by the rules of a real run (checkPortal): the
// line can bend past the portal on its way to a circle, and that would lose.
function answerWins(f, px, start, portal, hazards) {
  const dir = Math.sign(portal.x - start.x);
  const half = CUBE_SIZE / 2 / px;
  let wasInside = false;
  let slope;
  for (let x = start.x; (x - portal.x) * dir < 3; x += (dir * 0.05) / Math.hypot(1, slope)) {
    slope = numericSlope(f, x);
    const middle = cubeMiddle(x, f(x), slope, half);
    const inside = Math.hypot(middle.x - portal.x, middle.y - portal.y) < portalCatch(px);
    const [from, to] = dir > 0 ? [start.x, x] : [x, start.x];
    if (inside && hazards.every((hz) => to >= hz.x - hz.r && from <= hz.x + hz.r)) return true;
    if (wasInside && !inside) return false;
    wasInside = inside;
  }
  return false;
}

function newLevel() {
  // measure the panel as it is at the start of a level, not as the last one left it
  eqInput.value = '';
  updateEqPreview();
  statusMsg.textContent = START_MESSAGE;
  measureFreeArea();
  for (let attempt = 0; attempt < 2000; attempt++) {
    const b = playBounds();
    const start = pickStart(b);
    const portalX = randRange(-b.portalX, b.portalX);
    const portalY = randRange(-b.portalY, b.portalY);
    if (Math.abs(portalX - start.x) < 3) continue;
    if (isUnderPanel(portalX, portalY, PORTAL_RADIUS * 1.5, PANEL_GROWTH - PORTAL_RADIUS / 2)) continue;
    const hazards = placeHazards(b, start, portalX, portalY);
    if (hazards.length === 0) continue;

    const pts = [{ x: start.x, y: start.y - 2 }, ...hazards.map((h) => ({ x: h.x, y: h.y })), { x: portalX, y: portalY }]
      .sort((p, q) => p.x - q.x);
    if (new Set(pts.map((p) => p.x.toFixed(6))).size !== pts.length) continue;
    const solved = interpolatePoly(pts);
    if (!solved) continue;
    const coeffs = solved.map((k) => Number(k.toFixed(6))); // as formatPoly() writes them
    const f = polyFunction(coeffs);
    const portal = { x: portalX, y: portalY };
    if (!answerIsValid(f, b, start, portal, hazards)) continue;
    // Hint puts a dot where the answer crosses the y-axis, so that spot should be
    // in view: not behind the portal, the cube, or the panel once it has grown to
    // fit an equation and the hint's text. On a tiny screen that may be
    // impossible, so stop insisting after a while.
    const crossY = f(0);
    const dotR = 12;
    const dotClearOf = (x, y, r) => Math.hypot(x, crossY - y) > (r + dotR) / b.px;
    const hintInView = Math.abs(crossY) < b.viewY - 0.5 &&
      !isUnderPanel(0, crossY, dotR, PANEL_GROWTH) &&
      dotClearOf(portalX, portalY, PORTAL_RADIUS) &&
      dotClearOf(start.x, start.y + CUBE_SIZE / 2 / b.px, CUBE_SIZE * 0.7); // to its corners
    if (!hintInView && attempt < 300) continue;

    parLen = computePar(start.x, start.y, portalX, portalY);
    level = { startX: start.x, startY: start.y, portalX, portalY, hazards, answer: formatPoly(coeffs) };
    return;
  }
  loadFixedLevel(); // the window is too small to fit one: use the tutorial's
}

const HINT_AFTER_FAILS = 2; // Hint unlocks after this many fails at one level
let levelFails = 0;
let hintShown = false;
const hintBtn = document.getElementById('hintBtn');
// a fail is a run that doesn't make it, or a line Start refuses for missing a circle
function countFail() {
  levelFails += 1;
  hintBtn.disabled = levelFails < HINT_AFTER_FAILS && !tutorialStep;
}
// the hint reveals where the answer curve crosses the y-axis
let hintIntercept = null;
function hintInterceptText() {
  try {
    const v = compileEquation(level.answer)(0);
    if (!Number.isFinite(v)) return null;
    hintIntercept = Math.round(v * 100) / 100;
    return `Hint: the line crosses the y-axis at y\u00a0=\u00a0${hintIntercept}. Look for the pulsing dot.`;
  } catch (e) {
    return null;
  }
}
hintBtn.addEventListener('click', () => {
  const wasTutorialHint = tutorialStep === 4;
  if (wasTutorialHint) setTutorialStep(5);
  hintShown = true;
  levelRetried = true; // a win with a hint isn't a first-try clear
  const base = hintInterceptText() || 'Hint: aim the line through the glowing red circle.';
  statusMsg.textContent = wasTutorialHint
    ? base + ' Step 5: click Reset to begin Level 1.'
    : base;
  // go back to the level if the dot is hidden or the graph was dragged away
  readPanelBox(); // the hint has just made it taller
  if (!running && hintIntercept !== null && isHidden(toPx(0, hintIntercept), 12)) centreView();
  curveLabel = null; // it could be over the dot
});

function beginLevel(message, keepEquation = false) {
  clearTimeout(resultTimer);
  if (!keepEquation) levelFails = 0; // only a new level clears it, not a retry
  hintShown = false;
  hintIntercept = null;
  hintBtn.disabled = levelFails < HINT_AFTER_FAILS;
  hideResult();
  running = false;
  onCurve = false;
  absorb = null;
  ballAngle = 0;
  failed = false;
  equationFn = null;
  if (!keepEquation) eqInput.value = '';
  equationText = '';
  trail = [];
  burst = null;
  prevCubeX = null;
  insidePortal = false;
  landedAt = 0;
  autoFollow = true;
  updateEqPreview();
  eqInput.disabled = false;
  startBtn.disabled = false;
  resetBtn.disabled = false;

  ball = { x: level.startX, y: level.startY, vx: 0, vy: 0, v: 0 };
  portal = { x: level.portalX, y: level.portalY };
  slideTime = 0;
  runTime = 0;

  statusMsg.textContent = message;
  centreView();
  level.hazards.forEach((hz) => { hz.visited = false; });
  updateRoundBadge();
  updateStreakUI();
  describeLevel();
  render();
}

// the level in words, for anyone who can't see the graph
function describeLevel() {
  const at = (x, y) => `(${x.toFixed(1)}, ${y.toFixed(1)})`;
  const circles = level.hazards.map((hz) => at(hz.x, hz.y));
  canvas.setAttribute('aria-label', `Graph. The cube drops from ${at(level.startX, level.startY)}. ` +
    `Red circle${circles.length > 1 ? 's' : ''} at ${circles.join(' and ')}. Portal at ${at(level.portalX, level.portalY)}.`);
}

// The tutorial's level: one straight line, one circle. Its answer is
// y = -x/3 + 2, which passes under the cube at (-6, 6) and through the circle at
// (0, 2) on its way to the portal at (6, 0).
const TUTORIAL_LEVEL = {
  startX: -6, startY: 6, portalX: 6, portalY: 0,
  hazards: [{ x: 0, y: 2, r: 0.7 }],
  answer: '(-0.333333)*x+(2)'
};
function loadFixedLevel() {
  level = JSON.parse(JSON.stringify(TUTORIAL_LEVEL));
  parLen = computePar(level.startX, level.startY, level.portalX, level.portalY);
}
let tutorialPending = false;
let tutorialStep = 0; // 0 when no tutorial is running, otherwise 1..5
const TUTORIAL_ANSWER = '-x/3+2';
const TUTORIAL_MESSAGES = {
  1: `Step 1: type the grey equation in the box:\n${TUTORIAL_ANSWER}`, // on a line of its own, or it could be split after the minus
  2: 'Step 2: click Start to drop the cube.',
  3: 'Step 3: watch the cube slide. Pass through the red circle to reach the portal.',
  4: 'Step 4: Hint unlocks after 2 fails and shows where the line crosses the y-axis. Click Hint now.',
  5: 'Step 5: Reset restarts the level. Click Reset to begin Level 1.'
};
const TUTORIAL_TARGETS = { 1: '.eq-field', 2: '#startBtn', 4: '#hintBtn', 5: '#resetBtn' };
const skipTutorialBtn = document.getElementById('skipTutorialBtn');
const DEFAULT_PLACEHOLDER = eqInput.placeholder;

// `lead` is what just happened, to go before the instruction
function setTutorialStep(n, lead = '') {
  tutorialStep = n;
  document.querySelectorAll('.tutorial-highlight').forEach((el) => el.classList.remove('tutorial-highlight'));
  if (n && TUTORIAL_TARGETS[n]) document.querySelector(TUTORIAL_TARGETS[n]).classList.add('tutorial-highlight');
  if (n) statusMsg.textContent = `${lead} ${TUTORIAL_MESSAGES[n]}`.trim();
  eqInput.placeholder = n ? TUTORIAL_ANSWER : DEFAULT_PLACEHOLDER;
  if (n === 4) hintBtn.disabled = false;
  skipTutorialBtn.hidden = !n;
  updateRoundBadge();
}

function endTutorial() {
  tutorialPending = false;
  setTutorialStep(0);
}

// the tutorial is not a level: from here the next level shown is Level 1
function startLevelOne() {
  endTutorial();
  round = 1;
  levelRetried = false;
  newLevel();
  beginLevel(START_MESSAGE);
}

skipTutorialBtn.addEventListener('click', () => {
  startLevelOne();
  focusEquation();
});

function setupRound() {
  levelRetried = false;
  if (tutorialPending && !dailyMode) {
    tutorialPending = false;
    loadFixedLevel();
    beginLevel('');
    setTutorialStep(1);
    measureFreeArea(); // the panel is taller during the tutorial
    centreView();
    return;
  }
  endTutorial(); // it may have been left half-way
  newLevel();
  beginLevel(START_MESSAGE);
}

// same start and portal: used by Reset and "Try again". The last equation
// stays in the box so it can be tweaked instead of retyped. Its line is drawn
// again only if Start would accept it, so one that misses a circle stays hidden.
function retryLevel() {
  levelRetried = true;
  beginLevel('Same level. Adjust your equation and press Start', true);
  equationFn = typedLine();
  if (equationFn) equationText = eqInput.value;
  if (tutorialStep) setTutorialStep(equationFn ? 2 : 1);
}

// ---------- Physics ----------
// the curve's height at x, or NaN where it's undefined (sqrt of a negative,
// log of 0, division by zero...)
function curveAt(x) {
  try {
    const y = equationFn(x);
    return typeof y === 'number' && Number.isFinite(y) ? y : NaN;
  } catch (e) {
    return NaN;
  }
}

// slope of f at x; falls back to a one-sided difference right at the edge of
// a curve's domain (e.g. the end of sqrt(5 - x)), and is NaN only when the
// curve isn't defined on either side
function numericSlope(f, x, h = 0.001) {
  const at = (v) => {
    try {
      const y = f(v);
      return typeof y === 'number' && Number.isFinite(y) ? y : NaN;
    } catch (e) {
      return NaN;
    }
  };
  const y0 = at(x);
  const yl = at(x - h);
  const yr = at(x + h);
  const central = (yr - yl) / (2 * h);
  if (Number.isFinite(central)) return central;
  const back = (y0 - yl) / h;
  if (Number.isFinite(back)) return back;
  const fwd = (yr - y0) / h;
  return Number.isFinite(fwd) ? fwd : NaN;
}

const MAX_ROLL_SPEED = 16;
const MIN_SLIDE_SPEED = 3;
const FRICTION = 0.04;
const MAX_SLIDE_SECONDS = 15;
const MAX_RUN_SECONDS = 25;

const OFF_SCREEN = 160; // how many pixels out of view the cube can go before the run is over

// measured against the level's own view (where the camera rests at the start), so
// dragging the graph around mid-run can't make the cube "fall off the screen"
function isOffScreen() {
  const px = viewW / 2 + (ball.x - homeX) * PX;
  const py = viewH / 2 - (ball.y - homeY) * PX;
  return px < -OFF_SCREEN || px > viewW + OFF_SCREEN || py < -OFF_SCREEN || py > viewH + OFF_SCREEN;
}

function stepPhysics(dt) {
  if (!onCurve) {
    // free fall (with any sideways speed it had) until it reaches the curve
    const prevX = ball.x;
    const prevY = ball.y;
    ball.vy -= gravity * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // only land when coming down onto the curve from above it; a curve that
    // is above the cube is something it falls past, not a floor to snap up to
    const before = curveAt(prevX);
    const curveY = curveAt(ball.x);
    const wasAbove = Number.isFinite(before) ? prevY >= before : prevY >= curveY;
    if (Number.isFinite(curveY) && ball.y <= curveY && wasAbove) {
      // The cube always heads for the portal's side, whichever way the line
      // tilts. It keeps whatever part of its falling speed already points that
      // way, but never less than a steady crawl.
      const slope = numericSlope(equationFn, ball.x);
      const angle = Number.isFinite(slope) ? Math.atan(slope) : 0;
      ball.dir = Math.sign(portal.x - ball.x) || 1;
      const along = (ball.vx * Math.cos(angle) + ball.vy * Math.sin(angle)) * ball.dir;
      ball.v = ball.dir * Math.min(MAX_ROLL_SPEED, Math.max(MIN_SLIDE_SPEED, along));
      ball.y = curveY;
      ball.vy = 0;
      onCurve = true;
      everLanded = true;
      landedAt = Date.now();
      sound.land();
      if (tutorialStep !== 3) statusMsg.textContent = 'Sliding to the portal...';
    }
  } else {
    // sliding along the curve towards the portal. ball.v is speed along the
    // tangent (positive = towards +x). Going downhill speeds it up, uphill and
    // friction slow it down, but it never drops below MIN_SLIDE_SPEED, so it
    // can climb any slope that leads to the portal.
    const slope = numericSlope(equationFn, ball.x);
    if (!Number.isFinite(slope)) {
      // no usable slope here: leave the curve with the velocity it had
      onCurve = false;
      ball.vx = ball.v * Math.cos(ballAngle);
      ball.vy = ball.v * Math.sin(ballAngle);
      return;
    }
    const angle = Math.atan(slope);
    ballAngle = angle;
    const dir = ball.dir;
    let speed = ball.v * dir;
    speed += -gravity * Math.sin(angle) * dir * dt;
    speed -= FRICTION * gravity * Math.cos(angle) * dt;
    speed = Math.min(MAX_ROLL_SPEED, Math.max(MIN_SLIDE_SPEED, speed));
    ball.v = speed * dir;
    ball.vx = ball.v * Math.cos(angle);
    ball.x += ball.vx * dt;

    const curveY = curveAt(ball.x);
    if (Number.isFinite(curveY)) {
      ball.y = curveY;
    } else {
      // the curve is undefined here (e.g. a gap/asymptote): it flies off the end
      onCurve = false;
      ball.vy = ball.v * Math.sin(angle);
    }
  }
}

// The cube counts as in once its middle is inside the portal ring (plus a
// little slack), measured from the drawn cube rather than the point where it
// touches the line, so a win always looks like one. Checked on the line and
// in the air.
const portalCatch = (px) => PORTAL_RADIUS / px + 0.35;
let insidePortal = false;

// the cube's x as of the previous sub-step, so a fast step can't skip a circle
let prevCubeX = null;

// does this line pass through the circle? sampled finely across it
function lineHitsCircle(f, hz) {
  for (let x = hz.x - hz.r; x <= hz.x + hz.r; x += 0.01) {
    if (Math.hypot(x - hz.x, f(x) - hz.y) <= hz.r) return true; // never for a NaN
  }
  return false;
}
const lineHitsAllCircles = (f) => level.hazards.every((hz) => lineHitsCircle(f, hz));

// the line in the box, or null if Start wouldn't accept it
function typedLine() {
  try {
    const f = compileEquation(eqInput.value);
    return lineHitsAllCircles(f) ? f : null;
  } catch (e) {
    return null;
  }
}

// A circle counts as passed once the cube has moved across it. Start has already
// checked that the line goes through every one of them.
function markHazardsVisited() {
  const a = prevCubeX === null ? ball.x : prevCubeX;
  const lo = Math.min(a, ball.x), hi = Math.max(a, ball.x);
  prevCubeX = ball.x;
  for (const hz of level.hazards) {
    if (hi >= hz.x - hz.r && lo <= hz.x + hz.r) hz.visited = true;
  }
}

function checkPortal() {
  const pose = getCubePose();
  const missed = level.hazards.filter((hz) => !hz.visited).length;
  if (Math.hypot(pose.x - portal.x, pose.y - portal.y) >= portalCatch(PX)) {
    if (insidePortal) { // it went in, wasn't let through, and is out again
      failLevel(missed === 1
        ? 'You missed a red circle. The one that is still outlined is the one to hit.'
        : `You missed ${missed} red circles. Each one still outlined must be hit.`);
    }
    return;
  }
  insidePortal = true;
  // Going down a steep line, the cube's middle is ahead of the point where it
  // touches the line, so it can get here just before that point has crossed the
  // last circle. Give it the chance to.
  if (missed) return;
  running = false;
  statusMsg.textContent = 'Portal reached!';
  trail = []; // the slash vanishes as the cube is pulled into the portal
  absorb = { startTime: Date.now(), duration: 550, pose };
  sound.portal();
  triggerBurst(portal.x, portal.y);
  resetBtn.disabled = true;

  if (tutorialStep) {
    // the tutorial is not a level: no result card, no win counted. Carry on
    // to the Hint and Reset steps so both buttons get explained
    resultTimer = setTimeout(() => {
      resetBtn.disabled = false;
      setTutorialStep(4, 'You did it!');
    }, absorb.duration + 250);
    return;
  }

  readProgress();
  totalWins += 1;
  saveCount('slideit-wins', totalWins);
  // a win only counts toward the streak if the level was solved first try;
  // the daily challenge keeps no streak at all
  if (dailyMode) {
    dailyWins += 1;
    saveCount('slideit-daily-wins', dailyWins);
  } else if (levelRetried) {
    streak = 0;
  } else {
    streak += 1;
    if (streak > bestStreak) {
      bestStreak = streak;
      saveCount('slideit-best-streak', bestStreak);
    }
  }
  updateStreakUI();

  resultTimer = setTimeout(() => showResult(true), absorb.duration + 250);
}

function update(dt) {
  if (!running || !ball || !equationFn) return;

  // sub-step the integration so a fast-moving cube can't tunnel through a
  // steep part of the curve, and sliding stays smooth rather than jumpy
  const substeps = 6;
  const subDt = dt / substeps;
  for (let i = 0; i < substeps; i++) {
    if (!running) break;
    stepPhysics(subDt);
    recordTrail();
    markHazardsVisited();
    checkPortal();

    // last line of defence: never leave a run going with a cube that has no
    // real position (it would vanish and the game would never end)
    if (running && !(Number.isFinite(ball.x) && Number.isFinite(ball.y))) {
      failLevel('The cube flew off the curve.');
      break;
    }
    if (running && isOffScreen()) {
      // a line that isn't under the cube (above it, missing there, or below
      // the screen) never catches it, so it just drops straight down
      failLevel(everLanded
        ? 'The cube fell off the screen.'
        : 'The cube fell straight down. Your line wasn\'t under it.');
      break;
    }
  }

  if (running) {
    runTime += dt;
    if (onCurve) slideTime += dt;
    if (slideTime > MAX_SLIDE_SECONDS || runTime > MAX_RUN_SECONDS) {
      failLevel('The cube ran out of steam.');
    }
  }
}

let slideTime = 0;
let runTime = 0;
let everLanded = false;

function failLevel(reason) {
  running = false;
  failed = true;
  countFail();
  statusMsg.textContent = reason;
  if (!everLanded) sound.fall();
  if (tutorialStep === 3) {
    setTutorialStep(4, reason);
    return;
  }
  resultTimer = setTimeout(() => showResult(false, reason), 700);
}

let resultTimer = null;

// ---------- Result pop-up ----------
const resultEl = document.getElementById('result');
const resultTitle = document.getElementById('resultTitle');
const resultText = document.getElementById('resultText');
const resultPrimary = document.getElementById('resultPrimary');
let resultSuccess = false;

// par bar chart: equation length (characters) vs the par yardstick
const parChart = document.getElementById('parChart');
function renderParChart(show) {
  parChart.hidden = !show;
  if (!show) return;
  const len = equationText.replace(/\s+/g, '').replace(/^y=/i, '').length;
  const max = Math.max(len, parLen, 1);
  const over = len - parLen;
  const verdict = over <= 0 ? 'At or under par!' : `${over} over par`;
  const row = (label, val, cls) =>
    `<div class="par-row"><span class="par-label">${label}</span>` +
    `<span class="par-track"><span class="par-bar ${cls}" style="width:${Math.max(6, (val / max) * 100)}%"></span></span>` +
    `<span class="par-val">${val}</span></div>`;
  parChart.innerHTML =
    '<div class="par-title">Equation length (characters)</div>' +
    row('Par', parLen, 'par-bar--par') +
    row('You', len, over <= 0 ? 'par-bar--good' : 'par-bar--over') +
    `<div class="par-verdict ${over <= 0 ? 'good' : 'over'}">${verdict}</div>`;
}

function showResult(success, reason) {
  resultSuccess = success;
  resultEl.classList.toggle('is-success', success);
  resultTitle.textContent = success ? 'Well done!' : 'So close!';
  if (success) {
    const place = dailyMode ? 'Daily Challenge' : `Level ${round}`;
    const praise = ['Nice line!', 'Right on the curve!', 'The cube is home!', 'Beautiful solve!'][Math.floor(Math.random() * 4)];
    const streakNote = !dailyMode && streak >= 3 ? ` Streak x${streak}!` : '';
    resultText.textContent = `${praise} ${place} cleared.${streakNote}`;
    renderParChart(true);
  } else {
    resultText.textContent = `${reason} Try a different equation.`;
    renderParChart(false);
  }
  resultPrimary.textContent = success ? (dailyMode ? 'Back to menu' : 'Next level') : 'Try again';
  resultEl.hidden = false;
  syncCovered();
  resultPrimary.focus();
  if (success) sound.win();
  else sound.lose();
}

function hideResult() {
  resultEl.hidden = true;
  syncCovered();
}

resultPrimary.addEventListener('click', () => {
  if (resultSuccess && dailyMode) {
    showMenu();
    return;
  }
  if (resultSuccess) {
    round += 1;
    setupRound();
  } else {
    retryLevel();
  }
  focusEquation();
});

// eases the camera toward the cube while it's sliding, so the portal end of
// a long curve scrolls into view without the player having to drag for it
function followCamera(dt) {
  if (!running || !autoFollow || !ball) return;
  const k = 1 - Math.exp(-dt * 4);
  const { dx, dy } = panelNear ? freeOffset() : { dx: 0, dy: 0 }; // in the clear, not behind the panel
  camX += (ball.x - dx - camX) * k;
  camY += (ball.y + dy - camY) * k;
}

// ---------- Main loop ----------
let lastTime = performance.now();
function loop(now) {
  requestAnimationFrame(loop); // first, so an error in one frame can't stop the game
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;
  if (!startScreen.hidden && !startScreen.classList.contains('is-leaving')) return; // the menu covers it all
  if (window.devicePixelRatio !== pixelRatio) refit(); // on another screen now, which isn't a resize
  update(dt);
  followCamera(dt);
  render(dt);
}

// ---------- Events ----------
startBtn.addEventListener('click', () => {
  let line;
  try {
    line = compileEquation(eqInput.value);
  } catch (e) {
    statusMsg.textContent = e.message;
    if (tutorialStep) setTutorialStep(tutorialStep, e.message);
    sound.lose();
    return;
  }
  if (!lineHitsAllCircles(line)) {
    equationFn = null; // don't leave the last line up as if it were this one
    countFail();
    statusMsg.textContent = 'Your line must pass through every red circle. Try a different equation.';
    if (tutorialStep) setTutorialStep(Math.max(tutorialStep, 4), 'Your line must pass through the red circle.');
    sound.lose();
    return;
  }
  equationFn = line;
  equationText = eqInput.value;
  prevCubeX = null;
  trail = [];
  landedAt = 0;
  sound.press();
  everLanded = false;
  eqInput.disabled = true;
  startBtn.disabled = true;
  onCurve = false;
  ball.vy = 0;
  statusMsg.textContent = 'Cube is falling...';
  running = true;
  if (tutorialStep === 1 || tutorialStep === 2) setTutorialStep(3);
});

resetBtn.addEventListener('click', () => {
  if (absorb && !tutorialStep) return; // the cube is already going into the portal
  if (tutorialStep) startLevelOne();
  else retryLevel();
  focusEquation();
});

// Ready to type, with the cursor at the end. Not on a phone or tablet: its
// keyboard would come up over the level before there's been a look at it.
const touchOnly = window.matchMedia('(hover: none) and (pointer: coarse)');
function focusEquation() {
  if (touchOnly.matches) return;
  eqInput.focus();
  eqInput.setSelectionRange(eqInput.value.length, eqInput.value.length);
}

eqInput.addEventListener('keydown', (e) => {
  // holding Enter down is one try, not many
  if (e.key === 'Enter' && !e.repeat) startBtn.click();
  else if (e.key.length === 1 || e.key === 'Backspace') sound.type();
});

// live typeset preview under the box, so x^2 reads as x² before Start
const eqPreview = document.getElementById('eqPreview');
function updateEqPreview() {
  const raw = eqInput.value.trim();
  eqPreview.innerHTML = raw ? `<i>y</i> = ${typesetHTML(raw)}` : '';
}
eqInput.addEventListener('input', () => {
  updateEqPreview();
  // the tutorial moves on to Start once the line in the box is one it accepts
  if (tutorialStep === 1 || tutorialStep === 2) {
    const step = typedLine() ? 2 : 1;
    if (step !== tutorialStep) setTutorialStep(step);
  }
});

// Browsers only allow sound after a click, a tap or a key press (other than
// Escape), so that's also what starts the music. Setting the sound up takes a
// moment: with a mouse it's done as the button goes down, before the click lands.
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') music.start();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') music.start();
});
document.addEventListener('click', (e) => {
  music.start();
  // any button gets a soft click
  const btn = e.target.closest('button');
  if (btn && btn !== startBtn && btn !== soundToggle) sound.click();
});

const soundToggle = document.getElementById('soundToggle');
function syncSoundToggle() {
  soundToggle.setAttribute('aria-pressed', String(sound.enabled));
  soundToggle.title = sound.enabled ? 'Sound on' : 'Sound off';
}
soundToggle.addEventListener('click', () => {
  if (!sound.toggle()) music.stop();
  syncSoundToggle();
});
syncSoundToggle();

// ---------- Main menu ----------
const startScreen = document.getElementById('startScreen');
const menuBtn = document.getElementById('menuBtn');
const demoClip = document.querySelector('.demo video');
const stillPlease = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// What's behind the menu, a sheet or the result card can't be clicked, so the Tab
// key and screen readers shouldn't reach it either.
function syncCovered() {
  const sheetOpen = document.querySelector('.menu-sheet:not([hidden])') !== null;
  for (const el of [canvas, panelEl, menuBtn]) el.inert = !startScreen.hidden || !resultEl.hidden;
  for (const el of startScreen.querySelectorAll('.menu-left, .menu-right')) el.inert = sheetOpen;
}

function enterGame() {
  startScreen.classList.add('is-leaving');
  setTimeout(() => {
    startScreen.hidden = true;
    startScreen.classList.remove('is-leaving');
    demoClip.pause();
    syncCovered();
    focusEquation();
  }, 250);
}

// leaves the level in progress, if any
function showMenu() {
  clearTimeout(resultTimer);
  hideResult();
  running = false;
  failed = false;
  absorb = null;
  dailyMode = false;
  rng = Math.random;
  startScreen.hidden = false;
  syncCovered();
  startScreen.focus({ preventScroll: true });
  if (!stillPlease) demoClip.play().catch(() => {}); // it can't play: the first frame stays up
}
menuBtn.addEventListener('click', showMenu);

// someone who has asked for less motion can start the clip themselves
if (stillPlease) {
  demoClip.autoplay = false;
  demoClip.pause();
  demoClip.controls = true;
}

document.getElementById('newGameBtn').addEventListener('click', () => {
  dailyMode = false;
  rng = Math.random;
  round = 1;
  tutorialPending = true;
  setupRound();
  enterGame();
});

// the same level for everyone, every day: today's date becomes the seed, so
// the usual Math.random() is swapped for a seeded one just for this round
document.getElementById('dailyBtn').addEventListener('click', () => {
  const d = new Date();
  const seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  rng = mulberry32(seed);
  dailyMode = true;
  setupRound();
  enterGame();
});

// ---------- Skins ----------
// three kinds: cube and portal are recolours of their art (a CSS hue-rotate),
// trail is a plain colour. Each one unlocks by playing, never bought.
const CUBE_SKINS = [
  { id: 'classic', name: 'Classic', hue: 0, req: 'Always available', unlocked: () => true },
  { id: 'mint', name: 'Mint', hue: 150, req: 'Reach a streak of 2', unlocked: () => bestStreak >= 2 },
  { id: 'dusk', name: 'Dusk', hue: 120, req: 'Reach a streak of 3', unlocked: () => bestStreak >= 3 },
  { id: 'gold', name: 'Gold', hue: 45, req: 'Reach a streak of 5', unlocked: () => bestStreak >= 5 },
  { id: 'ocean', name: 'Ocean', hue: 200, req: 'Clear a Daily Challenge', unlocked: () => dailyWins >= 1 },
  { id: 'sunset', name: 'Sunset', hue: 30, req: 'Win 10 levels', unlocked: () => totalWins >= 10 },
  { id: 'royal', name: 'Royal', hue: 280, req: 'Reach a streak of 10', unlocked: () => bestStreak >= 10 },
  { id: 'crimson', name: 'Crimson', hue: 330, req: 'Win 25 levels', unlocked: () => totalWins >= 25 },
  { id: 'midnight', name: 'Midnight', hue: 240, req: 'Reach a streak of 15', unlocked: () => bestStreak >= 15 }
];
const TRAIL_SKINS = [
  { id: 'ink', name: 'Pinks', rgb: [251, 111, 146], req: 'Always available', unlocked: () => true },
  { id: 'sky', name: 'Sky', rgb: [120, 180, 255], req: 'Reach a streak of 2', unlocked: () => bestStreak >= 2 },
  { id: 'mintTrail', name: 'Mint', rgb: [96, 201, 160], req: 'Reach a streak of 3', unlocked: () => bestStreak >= 3 },
  { id: 'violet', name: 'Violet', rgb: [157, 92, 236], req: 'Reach a streak of 5', unlocked: () => bestStreak >= 5 },
  { id: 'rose', name: 'Rose', rgb: [251, 111, 146], req: 'Win 10 levels', unlocked: () => totalWins >= 10 },
  { id: 'gold', name: 'Gold', rgb: [255, 180, 40], req: 'Win 25 levels', unlocked: () => totalWins >= 25 }
];
const PORTAL_SKINS = [
  { id: 'classic', name: 'Classic', hue: 0, req: 'Always available', unlocked: () => true },
  { id: 'ice', name: 'Ice', hue: 200, req: 'Reach a streak of 4', unlocked: () => bestStreak >= 4 },
  { id: 'sunrise', name: 'Sunrise', hue: 40, req: 'Reach a streak of 6', unlocked: () => bestStreak >= 6 },
  { id: 'emerald', name: 'Emerald', hue: 140, req: 'Clear a Daily Challenge', unlocked: () => dailyWins >= 1 },
  { id: 'plum', name: 'Plum', hue: 280, req: 'Win 10 levels', unlocked: () => totalWins >= 10 },
  { id: 'ember', name: 'Ember', hue: 320, req: 'Win 25 levels', unlocked: () => totalWins >= 25 }
];

function loadStr(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (e) {
    return fallback;
  }
}
function saveStr(key, v) {
  try {
    localStorage.setItem(key, v);
  } catch (e) {
    // storage blocked: the choice just won't persist
  }
}

let selectedCubeId = loadStr('slideit-cube-skin', 'classic');
let selectedTrailId = loadStr('slideit-trail-skin', 'ink');
let selectedPortalId = loadStr('slideit-portal-skin', 'classic');

// the first skin of each kind is worn if the chosen one isn't unlocked, or isn't
// there any more
const pickSkin = (list, id) => list.find((s) => s.id === id && s.unlocked()) || list[0];
function cubeHue() { return pickSkin(CUBE_SKINS, selectedCubeId).hue; }
function portalHue() { return pickSkin(PORTAL_SKINS, selectedPortalId).hue; }
function trailRGB() { return pickSkin(TRAIL_SKINS, selectedTrailId).rgb; }

function renderSkinGrid() {
  readProgress();
  document.getElementById('skinGrid').replaceChildren(
    skinSection('Cube', CUBE_SKINS, selectedCubeId, (id) => { selectedCubeId = id; saveStr('slideit-cube-skin', id); },
      (s) => `<img src="assets/cube.png" alt="" style="filter: hue-rotate(${s.hue}deg)">`),
    skinSection('Trail', TRAIL_SKINS, selectedTrailId, (id) => { selectedTrailId = id; saveStr('slideit-trail-skin', id); },
      (s) => `<span class="trail-preview" style="background: rgb(${s.rgb.join(',')})"></span>`),
    skinSection('Portal', PORTAL_SKINS, selectedPortalId, (id) => { selectedPortalId = id; saveStr('slideit-portal-skin', id); },
      (s) => `<img src="assets/portal.png" alt="" style="filter: hue-rotate(${s.hue}deg)">`)
  );
}

function skinSection(title, list, chosenId, choose, previewHTML) {
  const wrap = document.createElement('div');
  wrap.className = 'skin-section';
  wrap.innerHTML = `<h3 class="skin-section-title">${title}</h3><div class="skin-grid"></div>`;
  const swatches = list.map((skin) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'skin-swatch';
    el.disabled = !skin.unlocked();
    el.innerHTML = `
      ${previewHTML(skin)}
      <span class="skin-name">${skin.name}</span>
      <span class="skin-req">${skin.req}</span>
    `;
    el.addEventListener('click', () => {
      choose(skin.id);
      mark(skin);
    });
    return el;
  });
  const mark = (worn) => list.forEach((skin, i) => {
    if (swatches[i].disabled) return;
    swatches[i].setAttribute('aria-pressed', String(skin === worn));
    swatches[i].querySelector('.skin-req').textContent = skin === worn ? 'Selected' : 'Tap to wear';
  });
  mark(pickSkin(list, chosenId));
  wrap.querySelector('.skin-grid').append(...swatches);
  return wrap;
}

let sheetOpener = null; // the button that opened the sheet, to go back to
function openSheet(id, opener) {
  const sheet = document.getElementById(id);
  sheet.hidden = false;
  sheetOpener = opener;
  syncCovered();
  sheet.querySelector('button').focus({ preventScroll: true });
}
function closeSheet() {
  const sheet = document.querySelector('.menu-sheet:not([hidden])');
  if (!sheet) return;
  sheet.hidden = true;
  syncCovered();
  sheetOpener.focus();
}
document.getElementById('skinsBtn').addEventListener('click', (e) => {
  renderSkinGrid();
  openSheet('skinsSheet', e.currentTarget);
});
document.getElementById('creditsBtn').addEventListener('click', (e) => openSheet('creditsSheet', e.currentTarget));
document.querySelectorAll('[data-close-sheet]').forEach((btn) => btn.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
});

// ---------- Drag to pan ----------
// mouse, finger or pen. The canvas keeps hold of the pointer until it's let go,
// even outside the window.
let drag = null; // { x, y, camX, camY } where it started

const holdGraph = (e) => { drag = { x: e.clientX, y: e.clientY, camX, camY }; };

canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0) return; // the first finger, or the left button
  canvas.setPointerCapture(e.pointerId);
  holdGraph(e);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || !e.isPrimary) return;
  if (running && autoFollow) {
    // a tap leaves the camera with the cube; a real drag takes it over for good
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    autoFollow = false;
    holdGraph(e);
  }
  camX = drag.camX - (e.clientX - drag.x) / PX;
  camY = drag.camY + (e.clientY - drag.y) / PX;
});
canvas.addEventListener('lostpointercapture', () => { drag = null; });

// ---------- Init ----------
updateStreakUI();
// On itch.io the game opens inside a frame, which may have no size yet. No level
// fits in that, so wait for the real size before making the first one.
function startGame() {
  resizeCanvas();
  if (!viewW || !viewH) {
    requestAnimationFrame(startGame);
    return;
  }
  setupRound();
  requestAnimationFrame(loop);
}
startGame();
