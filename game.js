// ======================================================================
// TABLE OF CONTENTS — find a section below by its "// ---------- X ----------"
// banner (grep for "----------"). Sections run top to bottom in this order;
// each note says what actually lives there so a change request can jump
// straight to it without reading the rest of the file.
//
//  Setup              canvas/ctx, COLORS palette, resize, round & streak
//                      badge DOM refs + updaters, world<->pixel conversions
//  Equation parsing    compileEquation() — the typed string -> a callable fn
//  Drawing             drawGrid()/drawAxisLabels() — the paper + grid lines
//  Maths typesetting   parseMath()/typesetHTML()/drawMath() — turns the raw
//                      equation into real fractions/radicals/exponents, for
//                      both the HTML preview and the canvas curve label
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
//  Hazards              drawHazards() — the forbidden red circles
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
//  Skins                 SKINS list + renderSkinGrid() + the sheets (credits
//                      etc.) open/close wiring
//  Drag to pan           mouse/touch handlers that pan the camera
//  Init                  the three calls that actually start the game
// ======================================================================

// ---------- Setup ----------
const canvas = document.getElementById('graph');
const ctx = canvas.getContext('2d');

// a monochrome pink ramp — blush paper, pink-rouge accents, the portal
// carrying the only blue in the whole game
const COLORS = {
  thistle: '#ffc2d1', // pastel-pink
  thistleDeep: '#fb6f92', // petal-rouge
  petal: '#ffb3c6', // cherry-blossom
  pink: '#ff8fab', // cotton-candy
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

let PX = 32; // pixels per unit; smaller on narrow screens so a whole level fits

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  viewW = canvas.clientWidth;
  viewH = canvas.clientHeight;
  PX = viewW < 700 ? Math.max(14, Math.min(32, Math.round(viewW / 24))) : 32;
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);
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

const GRID_MIN = -1000;
const GRID_MAX = 1000;

// camera center, in world units (where the view is currently looking)
let camX = 0;
let camY = 0;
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

let round = 1;
let equationFn = null;
let parLen = 0; // this level's "par" equation length, set by newLevel()
let dailyMode = false;

function loadNum(key, fallback) {
  try {
    const v = parseInt(localStorage.getItem(key), 10);
    return Number.isFinite(v) ? v : fallback;
  } catch (e) {
    return fallback;
  }
}
function saveNum(key, v) {
  try {
    localStorage.setItem(key, String(v));
  } catch (e) {
    // storage blocked: just won't persist
  }
}

let streak = 0;
let bestStreak = loadNum('slideit-best-streak', 0);
let levelRetried = false; // true once Reset/Try again has touched the current level
let dailyWins = loadNum('slideit-daily-wins', 0);
let totalWins = loadNum('slideit-wins', 0);
let running = false;
let ball = null;
let portal = null;
let gravity = 9.8;
let onCurve = false;
let absorb = null; // { startTime, duration, pose } while the cube is being pulled into the portal
let failed = false; // missed the portal; the cube stays scared until the level restarts
let ballAngle = 0; // cube tilt (radians) kept while airborne after leaving the curve

// ---------- Equation parsing ----------
// Only digits, x, + - * / ^ ( ) , . and a small function whitelist are allowed,
// so the expression handed to new Function can't contain arbitrary code.
const ALLOWED_FNS = ['sqrt', 'sin', 'cos', 'tan', 'abs', 'log', 'pow', 'min', 'max'];
const FN_LIST_TEXT = 'sin, cos, tan, sqrt, abs, log';

function compileEquation(raw) {
  // accept a typed "y =" prefix, superscript powers like x² / x³, and pi
  let expr = raw.trim()
    .replace(/^y\s*=\s*/i, '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/X/g, 'x')
    .replace(/π|pi/gi, `(${Math.PI})`);
  if (expr === '') throw new Error('Type an equation first, like 0.5x + 2.');

  // swap function names for #A#-style tokens so their letters (the x in
  // "max", say) can't confuse the x and implicit-multiplication rules below
  ALLOWED_FNS.forEach((fn, i) => {
    expr = expr.replace(new RegExp(fn, 'gi'), `#${String.fromCharCode(65 + i)}#`);
  });

  const leftover = expr.replace(/#[A-I]#/g, '').match(/[a-z]*[a-wyz][a-z]*/i);
  if (leftover) {
    throw new Error(`"${leftover[0]}" isn't allowed. Use x, numbers and ${FN_LIST_TEXT}.`);
  }
  // a constant line (no x anywhere) is a degenerate answer — the cube has to
  // actually slide along a curve, not sit on a flat shelf typed in blind
  if (!/x/i.test(expr)) {
    throw new Error('Your equation needs an x in it — a constant on its own won’t do.');
  }
  const bareFn = expr.match(/#([A-I])#(?!\s*\()/);
  if (bareFn) {
    const name = ALLOWED_FNS[bareFn[1].charCodeAt(0) - 65];
    throw new Error(`Put brackets after ${name}, like ${name}(x).`);
  }
  if (!/^[0-9x+\-*/^().,\s#A-I]+$/.test(expr)) {
    throw new Error('Only numbers, x, + - * / ^ and brackets are allowed.');
  }
  let depth = 0;
  for (const ch of expr) {
    depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
    if (depth < 0) throw new Error('There is an extra ")" in the equation.');
  }
  if (depth > 0) throw new Error('A closing bracket ")" is missing.');

  // JS rejects a unary sign right before ** (e.g. -x**2), so turn a leading
  // or post-operator "-" into "(-1)*" and drop a unary "+"; a sign right after
  // ^ is left alone because "2**-x" is valid
  expr = expr
    .replace(/(^|[+\-*/(,])(\s*)-/g, '$1$2(-1)*')
    .replace(/(^|[+\-*/(,])(\s*)\+/g, '$1$2');

  expr = expr.replace(/\^/g, '**');

  // implicit multiplication: 2x, 2(, x(, )x, )(, xx, and 2sin( / xsin( / )sin(
  expr = expr
    .replace(/(\d)\s*(x)/g, '$1*$2')
    .replace(/x(?=\s*x)/g, 'x*')
    .replace(/(\d|x)\s*\(/g, '$1*(')
    .replace(/\)\s*(x|\d)/g, ')*$1')
    .replace(/\)\s*\(/g, ')*(')
    .replace(/(\d|x|\))\s*#/g, '$1*#');

  const body = expr.replace(/#([A-I])#/g, (_, c) => 'Math.' + ALLOWED_FNS[c.charCodeAt(0) - 65]);

  let f;
  try {
    // eslint-disable-next-line no-new-func
    f = new Function('x', `"use strict"; return (${body});`);
  } catch (e) {
    throw new Error('That equation looks incomplete. Check for a missing number or bracket.');
  }

  // it only needs to exist somewhere on the playfield, so sample a wide range
  // instead of a single point (sqrt(x - 5) is undefined at x = 1, which is fine)
  let defined = false;
  for (let x = -40; x <= 40 && !defined; x += 0.25) {
    let y;
    try {
      y = f(x);
    } catch (e) {
      throw new Error('That equation looks incomplete. Check for a missing number or bracket.');
    }
    if (typeof y === 'number' && Number.isFinite(y)) defined = true;
  }
  if (!defined) throw new Error('That equation has no points on the graph. Try another one.');
  return f;
}

// ---------- Drawing ----------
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
  const panelRect = panelEl.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const hidden = (cx, cy, w, h) =>
    cx + w / 2 > panelRect.left - canvasRect.left &&
    cx - w / 2 < panelRect.right - canvasRect.left &&
    cy + h / 2 > panelRect.top - canvasRect.top &&
    cy - h / 2 < panelRect.bottom - canvasRect.top;
  const clampY = (y) => Math.min(Math.max(y, EDGE), viewH - EDGE);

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
    chip(String(i), px, xLabelY);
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
    chip(String(i), yLabelX, py);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// ---------- Maths typesetting ----------
// Turns what the player typed ("0.2x^2 - 4") into a small expression tree
// (parseMath), then lays that tree out as real 2D maths rather than a flat
// line of text: a fraction gets a numerator stacked over a denominator with
// a bar between them, a square root gets an actual radical sign with an
// overline reaching across its argument, and x^2 is a raised exponent — so
// the player never sees a literal "/" or "^". Used for the live preview
// under the input (as HTML, via typesetHTML) and the label drawn beside the
// curve (on canvas, via drawMath).
const TYPESET_FN_NAMES = ['sqrt', 'sin', 'cos', 'tan', 'abs', 'log', 'pow', 'min', 'max', 'pi'];

function tokenizeMath(s) {
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+|\.)/);
      tokens.push({ type: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[a-zπ]/i.test(ch)) {
      const word = s.slice(i).match(/^[a-zπ]+/i)[0].toLowerCase();
      const fn = TYPESET_FN_NAMES.find((f) => word.startsWith(f));
      if (fn === 'pi') { tokens.push({ type: 'const', v: 'π' }); i += fn.length; continue; }
      if (fn) { tokens.push({ type: 'func', name: fn }); i += fn.length; continue; }
      if (ch === 'π') { tokens.push({ type: 'const', v: 'π' }); i++; continue; }
      if (/x/i.test(ch)) { tokens.push({ type: 'var' }); i++; continue; }
      i++; // not part of the whitelist the equation parser accepts
      continue;
    }
    if ('+-*/^(),'.includes(ch)) { tokens.push({ type: ch }); i++; continue; }
    i++;
  }
  return tokens;
}

// a small recursive-descent parser over the same grammar compileEquation()
// accepts (+ - lowest, implicit/explicit * and / next, unary minus, ^
// highest, right-associative) — built only to drive display, never evaluated
function parseMath(raw) {
  const s = raw.trim().replace(/^y\s*=\s*/i, '').replace(/\*\*/g, '^').replace(/²/g, '^2').replace(/³/g, '^3');
  const tokens = tokenizeMath(s);
  let pos = 0;
  const at = (type) => tokens[pos] && tokens[pos].type === type;
  const eat = () => tokens[pos++];
  const startsFactor = (t) => t && (t.type === 'num' || t.type === 'var' || t.type === 'const' || t.type === 'func' || t.type === '(');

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
      if (startsFactor(tokens[pos])) { node = mulWith(node, parseUnary()); continue; }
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
    const tok = tokens[pos];
    if (!tok) return { t: 'num', v: '' };
    if (tok.type === 'num') { eat(); return { t: 'num', v: tok.v }; }
    if (tok.type === 'var') { eat(); return { t: 'var' }; }
    if (tok.type === 'const') { eat(); return { t: 'const', v: tok.v }; }
    if (tok.type === 'func') {
      eat();
      const args = [];
      if (at('(')) {
        eat();
        if (!at(')')) {
          args.push(parseExpr());
          while (at(',')) { eat(); args.push(parseExpr()); }
        }
        if (at(')')) eat();
      }
      return { t: 'func', name: tok.name, args };
    }
    if (tok.type === '(') {
      eat();
      const inner = parseExpr();
      if (at(')')) eat();
      return { t: 'group', a: inner };
    }
    eat();
    return { t: 'num', v: '' };
  }
  return parseExpr();
}

const unwrapGroup = (n) => (n && n.t === 'group' ? n.a : n);
const FUNC_LABELS = { sin: 'sin', cos: 'cos', tan: 'tan', abs: 'abs', log: 'log', pow: 'pow', min: 'min', max: 'max' };

// ---- HTML rendering (the live preview under the input) ----
function escHTML(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

function nodeToHTML(node, needsGroup) {
  switch (node.t) {
    case 'num': return escHTML(node.v);
    case 'var': return '<i>x</i>';
    case 'const': return node.v;
    case 'neg': return '−' + nodeToHTML(node.a, true);
    case 'add': {
      const res = `${nodeToHTML(node.a, false)} + ${nodeToHTML(node.b, false)}`;
      return needsGroup ? `(${res})` : res;
    }
    case 'sub': {
      const res = `${nodeToHTML(node.a, false)} − ${nodeToHTML(node.b, true)}`;
      return needsGroup ? `(${res})` : res;
    }
    case 'mul': {
      let out = '';
      let prevWasNum = false;
      for (const it of node.items) {
        const isNum = it.t === 'num';
        if (prevWasNum && isNum) out += '·';
        out += nodeToHTML(it, true);
        prevWasNum = isNum;
      }
      return out;
    }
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
      return `${FUNC_LABELS[node.name] ?? node.name}(${args})`;
    }
    case 'group': return `(${nodeToHTML(node.a, false)})`;
    default: return '';
  }
}

function typesetHTML(raw) {
  if (!raw.trim()) return '';
  return nodeToHTML(parseMath(raw), false);
}

// ---- Canvas rendering (the label drawn beside the curve) ----
const MATH_FONT = '"STIX Two Text", "Times New Roman", serif';
let haloColor = null; // read by leaf boxes while drawing; set/cleared per drawMath() call

function textBox(text, { italic = false, size }) {
  ctx.font = `${italic ? 'italic ' : ''}400 ${size}px ${MATH_FONT}`;
  const width = ctx.measureText(text).width + (italic ? size * 0.04 : 0);
  return {
    width,
    ascent: size * 0.72,
    descent: size * 0.22,
    draw(x, baseY) {
      ctx.font = `${italic ? 'italic ' : ''}400 ${size}px ${MATH_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      if (haloColor) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5;
        ctx.strokeStyle = haloColor;
        ctx.strokeText(text, x, baseY);
      }
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(text, x, baseY);
    }
  };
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
// however wide the argument turns out to be, instead of a fixed-width symbol
function sqrtBox(argBox, size) {
  const sign = textBox('√', { size: size * 1.05 });
  const innerGap = size * 0.1;
  const barLift = size * 0.14;
  const barThickness = Math.max(1.3, size * 0.07);
  const width = sign.width + innerGap + argBox.width + size * 0.08;
  return {
    width,
    ascent: argBox.ascent + barLift + barThickness,
    descent: argBox.descent,
    draw(x, baseY) {
      sign.draw(x, baseY + size * 0.03);
      const lineY = baseY - argBox.ascent - barLift;
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = barThickness;
      ctx.beginPath();
      ctx.moveTo(x + sign.width - size * 0.03, lineY);
      ctx.lineTo(x + width, lineY);
      ctx.stroke();
      argBox.draw(x + sign.width + innerGap, baseY);
    }
  };
}

// numerator stacked over denominator with a bar between, rather than "a / b"
function fracBox(numBox, denBox, size) {
  const gap = size * 0.1;
  const barThickness = Math.max(1.3, size * 0.07);
  const width = Math.max(numBox.width, denBox.width) + size * 0.16;
  const descent = denBox.ascent + denBox.descent + gap + barThickness / 2;
  const ascent = numBox.ascent + numBox.descent + gap + barThickness / 2;
  return {
    width,
    ascent,
    descent,
    draw(x, baseY) {
      const barY = baseY - descent + barThickness / 2;
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = barThickness;
      ctx.beginPath();
      ctx.moveTo(x, barY);
      ctx.lineTo(x + width, barY);
      ctx.stroke();
      numBox.draw(x + (width - numBox.width) / 2, barY - barThickness / 2 - gap - numBox.descent);
      denBox.draw(x + (width - denBox.width) / 2, barY + barThickness / 2 + gap + denBox.ascent);
    }
  };
}

function buildBox(node, size, needsGroup) {
  switch (node.t) {
    case 'num': return textBox(node.v, { size });
    case 'var': return textBox('x', { italic: true, size });
    case 'const': return textBox(node.v, { size });
    case 'neg': return rowBox([textBox('−', { size }), buildBox(node.a, size, true)]);
    case 'add': {
      const row = rowBox([buildBox(node.a, size, false), textBox(' + ', { size }), buildBox(node.b, size, false)]);
      return needsGroup ? wrapParens(row, size) : row;
    }
    case 'sub': {
      const row = rowBox([buildBox(node.a, size, false), textBox(' − ', { size }), buildBox(node.b, size, true)]);
      return needsGroup ? wrapParens(row, size) : row;
    }
    case 'mul': {
      const parts = [];
      let prevWasNum = false;
      for (const it of node.items) {
        const isNum = it.t === 'num';
        if (prevWasNum && isNum) parts.push(textBox('·', { size }));
        parts.push(buildBox(it, size, true));
        prevWasNum = isNum;
      }
      return rowBox(parts);
    }
    case 'div':
      return fracBox(buildBox(unwrapGroup(node.a), size * 0.88, false), buildBox(unwrapGroup(node.b), size * 0.88, false), size);
    case 'pow':
      return supBox(buildBox(node.a, size, true), buildBox(unwrapGroup(node.b), size * 0.68, true), size);
    case 'func': {
      if (node.name === 'sqrt') return sqrtBox(buildBox(node.args[0] ?? { t: 'num', v: '' }, size, false), size);
      const parts = [textBox(`${FUNC_LABELS[node.name] ?? node.name}(`, { size })];
      node.args.forEach((a, idx) => {
        if (idx > 0) parts.push(textBox(', ', { size }));
        parts.push(buildBox(a, size, false));
      });
      parts.push(textBox(')', { size }));
      return rowBox(parts);
    }
    case 'group': return rowBox([textBox('(', { size }), buildBox(node.a, size, false), textBox(')', { size })]);
    default: return textBox('', { size });
  }
}

// draws "y = <equation>" in a maths serif and returns its width; with a halo
// colour it first strokes a paper-coloured outline so grid lines don't cut it
function drawMath(raw, x, y, size, { measureOnly = false, halo = null } = {}) {
  const label = rowBox([textBox('y', { italic: true, size }), textBox(' = ', { size }), buildBox(parseMath(raw), size, false)]);
  if (!measureOnly) {
    haloColor = halo;
    label.draw(x, y);
    haloColor = null;
  }
  return label.width;
}

let equationText = '';

// writes the equation beside the curve, textbook style, at a spot towards
// the right that's on screen and clear of the panel
function drawCurveLabel() {
  if (!equationText || !equationFn) return;
  const size = 20;
  const width = drawMath(equationText, 0, 0, size, { measureOnly: true });
  const panelRect = panelEl.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const underPanel = (x, y) =>
    x + width > panelRect.left - canvasRect.left && x < panelRect.right - canvasRect.left + 10 &&
    y + 8 > panelRect.top - canvasRect.top && y - size < panelRect.bottom - canvasRect.top + 10;
  for (let frac = 0.84; frac >= 0.3; frac -= 0.04) {
    const x = toWorld(viewW * frac, 0).x;
    const y = curveAt(x);
    if (!Number.isFinite(y)) continue;
    const p = toPx(x, y);
    if (p.py < 50 || p.py > viewH - 30) continue;
    const lx = Math.min(p.px + 12, viewW - width - 14);
    const ly = p.py - 16;
    if (underPanel(lx, ly)) continue;
    // tilted to match the curve's own tangent at this point, not just sat
    // flat above it — a function graph's slope is never past vertical, so
    // this never needs an upside-down correction
    const slope = numericSlope(equationFn, x);
    const angle = Number.isFinite(slope) ? -Math.atan(slope) : 0;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(angle);
    drawMath(equationText, 0, 0, size, { halo: COLORS.paper });
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
    return;
  }
}

// ---------- Curve ----------
function drawCurve() {
  if (!equationFn) return;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  let started = false;
  for (let px = 0; px <= viewW; px += 2) {
    const x = toWorld(px, 0).x;
    let y;
    try {
      y = equationFn(x);
    } catch (e) {
      continue;
    }
    if (typeof y !== 'number' || Number.isNaN(y) || !Number.isFinite(y)) {
      started = false;
      continue;
    }
    const { px: cx, py: cy } = toPx(x, y);
    if (cy < -50 || cy > viewH + 50) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(cx, cy);
      started = true;
    } else {
      ctx.lineTo(cx, cy);
    }
  }
  ctx.stroke();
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

// Hand-drawn portal and cube art. Loads async; everything that draws it
// checks .complete first and simply skips a frame or two at startup.
const portalImg = new Image();
portalImg.src = 'assets/portal.png';
const cubeImg = new Image();
cubeImg.src = 'assets/cube.png';

// ---------- pixelfx (win burst) ----------
// implosion, a one-shot burst at the portal the instant the cube wins,
// loaded lazily via dynamic import() so game.js can stay a classic script
let PFX = null;

// a self-contained offscreen frame+canvas+ImageData for one effect, so the
// three run independently without fighting over a shared buffer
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
    PFX = await import('./vendor/pixelfx/core/index.js');
    burstMod = await import('./vendor/pixelfx/fx/explosions/implosion.js');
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
  if (!portal || !portalImg.complete) return;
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
  ctx.filter = `hue-rotate(${portalHue()}deg)`;
  ctx.drawImage(
    portalImg,
    -size / 2,
    -size / 2,
    size,
    size
  );
  ctx.filter = 'none';
  ctx.restore();
}

// ---------- Cube ----------
// the cube's physics position is the midpoint of its bottom face on the
// curve; its center sits half a side up along the curve's normal
function getCubePose() {
  if (onCurve && equationFn) {
    const raw = numericSlope(equationFn, ball.x);
    const slope = Number.isFinite(raw) ? raw : Math.tan(ballAngle);
    const norm = Math.sqrt(1 + slope * slope);
    const half = getCubeHalfWorld();
    return {
      x: ball.x + (-slope / norm) * half,
      y: ball.y + (1 / norm) * half,
      angle: Math.atan(slope)
    };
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

  if (cubeImg.complete) {
    ctx.filter = `hue-rotate(${cubeHue()}deg)`;
    ctx.drawImage(cubeImg, -s / 2, -s / 2, s, s);
    ctx.filter = 'none';
    // a consistent ink border around the image itself, on top of whatever
    // border the art may or may not already have baked in
    ctx.lineWidth = Math.max(2, s * 0.06);
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeRect(-s / 2, -s / 2, s, s);
  } else {
    // art not loaded yet (first frame or two) — a plain fallback so the
    // cube is never invisible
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
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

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
      if (enabled) this.click();
      return enabled;
    },
    unlock() {
      if (enabled) audio();
    },
    // exposed so the background-music module can share this same
    // AudioContext/master gain, instead of opening a second one
    _tone: tone,
    _audio: audio,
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
  let playing = false;
  let timer = null;
  let step = 0;

  function playBar() {
    if (!sound.enabled) {
      playing = false;
      return;
    }
    const chord = CHORDS[step % CHORDS.length];
    for (const midi of chord) {
      sound._tone({ freq: midiHz(midi), dur: BAR * 0.92, gain: 0.02, type: 'sine', attack: 0.9, filterFreq: 2600 });
    }
    sound._tone({ freq: midiHz(chord[0] - 12), dur: 1.1, gain: 0.05, type: 'sine', attack: 0.02, filterFreq: 500 });
    const arp = [chord[1], chord[2], chord[0] + 12];
    arp.forEach((midi, i) => {
      sound._tone({
        freq: midiHz(midi),
        dur: 1.0,
        gain: 0.018 + Math.random() * 0.006,
        type: 'triangle',
        attack: 0.09,
        delay: (i + 1) * (BAR / 4) + (Math.random() * 0.03 - 0.015),
        filterFreq: 3000
      });
    });
    step += 1;
    timer = setTimeout(playBar, BAR * 1000);
  }

  return {
    start() {
      if (playing || !sound.enabled) return;
      playing = true;
      playBar();
    },
    stop() {
      playing = false;
      clearTimeout(timer);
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
// forbidden circles the curve must avoid; drawn under the curve so the line
// crossing through one still looks like a clear rule violation, not a secret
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
    if (failed && !hz.visited) {
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(176, 42, 42, 1)';
      ctx.lineWidth = 5;
    } else if (hz === hintTarget) {
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 180);
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(255, 143, 171, ${0.6 + 0.4 * pulse})`;
      ctx.lineWidth = 6 + 4 * pulse;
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
  drawGrid();
  drawHazards();
  drawHintIntercept();
  drawCurve();
  drawTrail(dt);
  drawPortal(dt);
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
const panelEl = document.querySelector('.panel');

// true if world point (x, y) would be drawn under the floating panel,
// assuming the camera is at the origin (as it is at the start of a level)
function isUnderPanel(x, y, marginPx) {
  const rect = panelEl.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const sx = canvasRect.left + viewW / 2 + x * PX;
  const sy = canvasRect.top + viewH / 2 - y * PX;
  return (
    sx > rect.left - marginPx && sx < rect.right + marginPx &&
    sy > rect.top - marginPx && sy < rect.bottom + marginPx
  );
}

// keeps a dropped-from-below-the-panel cube (phones) high enough above the
// bottom of the screen to leave room for a line under it
const PORTAL_HEADROOM = 2.5;

// where a portal may appear: anywhere in x -23..23, y -10..10. The cube never
// drops below MIN_SLIDE_SPEED, so it can climb up to a portal above it too.
const PORTAL_AREA = { x: 23, y: 10 };

// Levels are laid out inside the area visible at the start of a level
// (camera at the origin), less a margin, so nothing spawns off-screen on
// narrow windows such as phones.
function playBounds() {
  const margin = 1.2;
  const halfW = viewW / 2 / PX - margin;
  const halfH = viewH / 2 / PX - margin;
  return {
    xMax: Math.min(8, halfW),
    yTop: Math.min(START_Y, halfH),
    yBottom: Math.max(-7, -halfH),
    // the portal's area, cut down to what's on screen on smaller windows
    portalX: Math.min(PORTAL_AREA.x, halfW),
    portalY: Math.min(PORTAL_AREA.y, halfH)
  };
}

// Drop the cube from as high as possible at a spot the panel doesn't cover.
// When the panel spans the whole width (phones), drop it from just below
// the panel instead.
function pickStart(b) {
  for (let t = 0; t < 80; t++) {
    const x = randRange(-b.xMax, b.xMax);
    if (!isUnderPanel(x, b.yTop, CUBE_SIZE)) return { x, y: b.yTop };
  }
  const x = randRange(-b.xMax, b.xMax);
  let y = b.yTop;
  while (y > b.yBottom + PORTAL_HEADROOM + 2 && isUnderPanel(x, y, CUBE_SIZE)) y -= 0.25;
  return { x, y };
}

// forbidden circles the curve can't pass through — introduced from round 2
// onward, more of them as the round number climbs. Each one is centered
// *on* the straight line between start and portal (with a small sideways
// jitter, not dead-center every time), so the straight-line "obvious"
// equation is always actually blocked by it and solving the level means
// bending a real curve around it — a hazard placed off to the side would
// just be decoration nothing ever has to react to.
function placeHazards(b, start, portalX, portalY) {
  // every level has at least one hazard now, round 1 included; later rounds
  // just get a second one
  const count = !dailyMode && round >= 8 ? 2 : 1;
  const hazards = [];
  const dx = portalX - start.x;
  const dy = portalY - start.y;
  const pathLen = Math.hypot(dx, dy) || 1;
  const nx = -dy / pathLen;
  const ny = dx / pathLen;
  for (let n = 0; n < count; n++) {
    for (let tries = 0; tries < 60; tries++) {
      const t = randRange(0.3, 0.7); // along the path, away from both ends
      const r = randRange(0.5, 0.75);
      const side = rng() < 0.5 ? -1 : 1;
      const offset = side * randRange(r * 1.5, r * 2.5); // off to one side, so the straight line misses it
      const hx = start.x + dx * t + nx * offset;
      const hy = start.y + dy * t + ny * offset;
      const clearOf = (x, y, pad) => Math.hypot(hx - x, hy - y) > r + pad;
      if (clearOf(start.x, start.y, 2.2) && clearOf(portalX, portalY, 2.2) &&
          hazards.every((h) => Math.hypot(hx - h.x, hy - h.y) > r + h.r + 1) &&
          !isUnderPanel(hx, hy, r * PX)) {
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

function answerIsValid(f, start, portal, hazards) {
  const lo = Math.min(start.x, portal.x) - 0.5;
  const hi = Math.max(start.x, portal.x) + 0.5;
  for (let x = lo; x <= hi; x += 0.05) {
    const y = f(x);
    if (!Number.isFinite(y) || Math.abs(y) > 12) return false;
  }
  if (!(Math.abs(f(portal.x) - portal.y) < 0.01)) return false;
  if (!(f(start.x) < start.y - 1)) return false;
  return hazards.every((hz) => Math.abs(f(hz.x) - hz.y) < 0.01);
}

function newLevel() {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const b = playBounds();
    const start = pickStart(b);
    const portalX = randRange(-b.portalX, b.portalX);
    const portalY = randRange(-b.portalY, b.portalY);
    if (Math.abs(portalX - start.x) < 3) continue;
    if (isUnderPanel(portalX, portalY, PORTAL_RADIUS * 1.5)) continue;
    const hazards = placeHazards(b, start, portalX, portalY);
    if (hazards.length === 0) continue;

    const pts = [{ x: start.x, y: start.y - 2 }, ...hazards.map((h) => ({ x: h.x, y: h.y })), { x: portalX, y: portalY }]
      .sort((p, q) => p.x - q.x);
    if (new Set(pts.map((p) => p.x.toFixed(6))).size !== pts.length) continue;
    const coeffs = interpolatePoly(pts);
    if (!coeffs) continue;
    const answer = formatPoly(coeffs);
    let f;
    try {
      f = compileEquation(answer);
    } catch (e) {
      continue;
    }
    const portal = { x: portalX, y: portalY };
    if (!answerIsValid(f, start, portal, hazards)) continue;

    parLen = computePar(start.x, start.y, portalX, portalY);
    level = { startX: start.x, startY: start.y, portalX, portalY, hazards, answer };
    return;
  }
  throw new Error('could not build a solvable level');
}

let levelFails = 0;
let hintShown = false;
const hintBtn = document.getElementById('hintBtn');
// the hint reveals where the answer curve crosses the y-axis
let hintIntercept = null;
function hintInterceptText() {
  try {
    const v = compileEquation(level.answer)(0);
    if (!Number.isFinite(v)) return null;
    hintIntercept = Math.round(v * 100) / 100;
    return `Hint: the line crosses the y-axis at y = ${hintIntercept}. Look for the pulsing dot.`;
  } catch (e) {
    return null;
  }
}
hintBtn.addEventListener('click', () => {
  const wasTutorialHint = tutorialStep === 4;
  if (wasTutorialHint) setTutorialStep(5);
  hintShown = true;
  sound.click();
  const base = hintInterceptText() || 'Hint: aim the line through the glowing red circle.';
  statusMsg.textContent = wasTutorialHint
    ? base + ' Step 5: click Reset to begin Level 1.'
    : base;
});

function beginLevel(message, keepEquation = false) {
  clearTimeout(resultTimer);
  levelFails = 0;
  hintShown = false;
  hintIntercept = null;
  hintBtn.disabled = true;
  hideResult();
  running = false;
  onCurve = false;
  absorb = null;
  ballAngle = 0;
  failed = false;
  equationFn = null;
  camX = 0;
  camY = 0;
  if (!keepEquation) eqInput.value = '';
  equationText = '';
  trail = [];
  prevCubeX = null;
  landedAt = 0;
  autoFollow = true;
  updateEqPreview();
  eqInput.disabled = false;
  startBtn.disabled = false;
  resetBtn.disabled = false;

  ball = { x: level.startX, y: level.startY, vx: 0, vy: 0, v: 0 };
  portal = { x: level.portalX, y: level.portalY };
  stoppedFor = 0;
  slideTime = 0;
  runTime = 0;

  statusMsg.textContent = message;
  if (level && level.hazards) level.hazards.forEach((hz) => { hz.visited = false; hz.hit = undefined; });
  updateRoundBadge();
  updateStreakUI();
  render();
}

// a brand new layout (first load and after "Next level")
// the very first level of a new game: one straight line, one circle, plus a
// plain-language hint. Its answer is y = -x/3 + 2, which passes the circle at
// (0, 2) on its way from the start (-6, 4) to the portal (6, 0).
const TUTORIAL_LEVEL = {
  startX: -6, startY: 6, portalX: 6, portalY: 0,
  hazards: [{ x: 0, y: 2, r: 0.7 }],
  answer: '(-0.333333)*x+(2)'
};
let tutorialPending = false;
let tutorialStep = 0; // 0 when no tutorial is running, otherwise 1..3
const TUTORIAL_ANSWER = '-x/3+2';
const TUTORIAL_MESSAGES = {
  1: 'Step 1: type the equation shown in grey in the box.',
  2: 'Step 2: click Start to drop the cube.',
  3: 'Step 3: watch the cube slide. Pass through the red circle to reach the portal.',
  4: 'Step 4: Hint unlocks after 2 fails and shows where the line crosses the y-axis. Click Hint now.',
  5: 'Step 5: Reset restarts the level. Click Reset to begin Level 1.'
};
const TUTORIAL_TARGETS = { 1: '.eq-field', 2: '#startBtn', 4: '#hintBtn', 5: '#resetBtn' };
const skipTutorialBtn = document.getElementById('skipTutorialBtn');
const DEFAULT_PLACEHOLDER = eqInput.placeholder;
let tutorialWon = false;

function setTutorialStep(n) {
  tutorialStep = n;
  document.querySelectorAll('.tutorial-highlight').forEach((el) => el.classList.remove('tutorial-highlight'));
  if (n && TUTORIAL_TARGETS[n]) document.querySelector(TUTORIAL_TARGETS[n]).classList.add('tutorial-highlight');
  if (n) statusMsg.textContent = TUTORIAL_MESSAGES[n];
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
  tutorialWon = false;
  round = 1;
  levelRetried = false;
  newLevel();
  beginLevel('Enter an equation and press Start');
}

skipTutorialBtn.addEventListener('click', () => startLevelOne());

function setupRound() {
  levelRetried = false;
  if (tutorialPending && !dailyMode) {
    tutorialPending = false;
    level = JSON.parse(JSON.stringify(TUTORIAL_LEVEL));
    parLen = computePar(level.startX, level.startY, level.portalX, level.portalY);
    beginLevel('');
    setTutorialStep(1);
    return;
  }
  newLevel();
  beginLevel('Enter an equation and press Start');
}

// same start and portal: used by Reset and "Try again". The last equation
// stays in the box so it can be tweaked instead of retyped.
function retryLevel() {
  levelRetried = true;
  beginLevel('Same level. Adjust your equation and press Start', true);
  if (tutorialStep) setTutorialStep(eqInput.value.trim() ? 2 : 1);
  try {
    equationFn = compileEquation(eqInput.value);
    equationText = eqInput.value;
  } catch (e) {
    equationFn = null;
  }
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

// measured against the level's own view (camera at the origin), so dragging
// the graph around mid-run can't make the cube "fall off the screen"
function isOffScreen() {
  const px = viewW / 2 + ball.x * PX;
  const py = viewH / 2 - ball.y * PX;
  const margin = 160;
  return px < -margin || px > viewW + margin || py < -margin || py > viewH + margin;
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
      statusMsg.textContent = 'Sliding to the portal...';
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
const PORTAL_CATCH = PORTAL_RADIUS / PX + 0.35;

// the cube's x as of the previous sub-step, so a fast step can't skip a circle
let prevCubeX = null;

// does the curve pass through this circle at all? sampled finely across the circle
function curveHitsCircle(hz) {
  for (let x = hz.x - hz.r; x <= hz.x + hz.r; x += 0.01) {
    const y = curveAt(x);
    if (Number.isFinite(y) && Math.hypot(x - hz.x, y - hz.y) <= hz.r) return true;
  }
  return false;
}

// a circle counts as passed once the cube has moved across its x-span, as long
// as the curve really does pass through that circle
function markHazardsVisited() {
  if (!level || !level.hazards || !ball) return;
  const a = prevCubeX === null ? ball.x : prevCubeX;
  const lo = Math.min(a, ball.x), hi = Math.max(a, ball.x);
  prevCubeX = ball.x;
  for (const hz of level.hazards) {
    if (hz.visited || hi < hz.x - hz.r || lo > hz.x + hz.r) continue;
    if (hz.hit === undefined) hz.hit = curveHitsCircle(hz);
    if (hz.hit) hz.visited = true;
  }
}

function checkPortal() {
  const pose = getCubePose();
  if (Math.hypot(pose.x - portal.x, pose.y - portal.y) >= PORTAL_CATCH) return;
  if (level.hazards && level.hazards.some((hz) => !hz.visited)) {
    const missed = level.hazards.filter((hz) => !hz.visited).length;
    failLevel(missed === 1
      ? 'You missed a red circle. The one that is still outlined is the one to hit.'
      : `You missed ${missed} red circles. Each one still outlined must be hit.`);
    return;
  }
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
      setTutorialStep(4);
      statusMsg.textContent = 'You did it! ' + TUTORIAL_MESSAGES[4];
    }, absorb.duration + 250);
    return;
  }

  totalWins += 1;
  saveNum('slideit-wins', totalWins);
  // a win only counts toward the streak if the level was solved first try;
  // the daily challenge keeps no streak at all
  if (!dailyMode) {
    if (levelRetried) {
      streak = 0;
    } else {
      streak += 1;
      if (streak > bestStreak) {
        bestStreak = streak;
        saveNum('slideit-best-streak', bestStreak);
      }
    }
  }
  updateStreakUI();

  if (dailyMode) {
    dailyWins += 1;
    saveNum('slideit-daily-wins', dailyWins);
  }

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

  if (running && onCurve && Math.abs(ball.v) < 0.02) {
    stoppedFor += dt;
    if (stoppedFor > 1.5) failLevel('The cube got stuck on the line.');
  } else {
    stoppedFor = 0;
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

let stoppedFor = 0;

function failLevel(reason) {
  running = false;
  failed = true;
  stoppedFor = 0;
  levelFails += 1;
  hintBtn.disabled = levelFails < 2 && !tutorialStep;
  statusMsg.textContent = reason;
  if (!everLanded) sound.fall();
  if (tutorialStep === 3) {
    setTutorialStep(4);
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
  resultPrimary.focus();
  if (success) sound.win();
  else sound.lose();
}

function hideResult() {
  resultEl.hidden = true;
}

resultPrimary.addEventListener('click', () => {
  if (resultSuccess && dailyMode) {
    hideResult();
    dailyMode = false;
    rng = Math.random;
    startScreen.hidden = false;
    return;
  }
  if (resultSuccess && tutorialWon) {
    tutorialWon = false;
    setupRound();
    return;
  }
  if (resultSuccess) {
    round += 1;
    setupRound();
  } else {
    retryLevel();
  }
  eqInput.focus();
  eqInput.setSelectionRange(eqInput.value.length, eqInput.value.length);
});

// eases the camera toward the cube while it's sliding, so the portal end of
// a long curve scrolls into view without the player having to drag for it
function followCamera(dt) {
  if (!running || !autoFollow || !ball) return;
  const k = 1 - Math.exp(-dt * 4);
  camX += (ball.x - camX) * k;
  camY += (ball.y - camY) * k;
}

// ---------- Main loop ----------
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;
  update(dt);
  followCamera(dt);
  render(dt);
  requestAnimationFrame(loop);
}

// ---------- Events ----------
// does the curve pass through every one of this level's constraint circles?
// sampled densely across each circle's own x-range
function curveHitsAllHazards() {
  if (!level.hazards || !level.hazards.length) return true;
  return level.hazards.every((hz) => {
    for (let x = hz.x - hz.r; x <= hz.x + hz.r; x += 0.02) {
      let y;
      try {
        y = equationFn(x);
      } catch (e) {
        continue;
      }
      if (typeof y === 'number' && Number.isFinite(y) && Math.hypot(x - hz.x, y - hz.y) <= hz.r) {
        return true;
      }
    }
    return false;
  });
}

startBtn.addEventListener('click', () => {
  try {
    equationFn = compileEquation(eqInput.value);
  } catch (e) {
    statusMsg.textContent = e.message;
    sound.lose();
    return;
  }
  if (!curveHitsAllHazards()) {
    statusMsg.textContent = 'Your line must pass through every red circle. Try a different equation.';
    sound.lose();
    equationFn = null;
    if (tutorialStep === 2) setTutorialStep(4);
    return;
  }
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
  if (tutorialStep === 2) setTutorialStep(3);
});

resetBtn.addEventListener('click', () => {
  if (absorb && !tutorialStep) return; // the cube is already going into the portal
  if (tutorialStep) {
    startLevelOne();
    return;
  }
  retryLevel();
});

eqInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startBtn.click();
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
  if (tutorialStep === 1 && eqInput.value.trim()) setTutorialStep(2);
});

// any button gets a soft click; the first gesture also unlocks audio and
// starts the background music
document.addEventListener('pointerdown', () => {
  sound.unlock();
  music.start();
}, { once: true });
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (btn && btn !== startBtn && btn !== soundToggle) sound.click();
});

const soundToggle = document.getElementById('soundToggle');
function syncSoundToggle() {
  soundToggle.setAttribute('aria-pressed', String(sound.enabled));
  soundToggle.title = sound.enabled ? 'Sound on' : 'Sound off';
}
soundToggle.addEventListener('click', () => {
  sound.toggle();
  syncSoundToggle();
  if (sound.enabled) music.start();
  else music.stop();
});
syncSoundToggle();

// ---------- Main menu ----------
const startScreen = document.getElementById('startScreen');
function enterGame() {
  startScreen.classList.add('is-leaving');
  setTimeout(() => {
    startScreen.hidden = true;
    startScreen.classList.remove('is-leaving');
    eqInput.focus();
  }, 250);
}

// leaves the level in progress (if any) and returns to the main menu
document.getElementById('menuBtn').addEventListener('click', () => {
  clearTimeout(resultTimer);
  hideResult();
  running = false;
  failed = false;
  absorb = null;
  if (dailyMode) { dailyMode = false; rng = Math.random; }
  startScreen.hidden = false;
});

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

const pickSkin = (list, id) => list.find((s) => s.id === id) || list[0];
function cubeHue() { return pickSkin(CUBE_SKINS, selectedCubeId).hue; }
function portalHue() { return pickSkin(PORTAL_SKINS, selectedPortalId).hue; }
function trailRGB() { return pickSkin(TRAIL_SKINS, selectedTrailId).rgb; }

function renderSkinGrid() {
  const root = document.getElementById('skinGrid');
  root.innerHTML = '';
  root.append(
    skinSection('Cube', CUBE_SKINS, selectedCubeId, (id) => { selectedCubeId = id; saveStr('slideit-cube-skin', id); },
      (s) => `<img src="assets/cube.png" alt="" style="filter: hue-rotate(${s.hue}deg)">`),
    skinSection('Trail', TRAIL_SKINS, selectedTrailId, (id) => { selectedTrailId = id; saveStr('slideit-trail-skin', id); },
      (s) => `<span class="trail-preview" style="background: rgb(${s.rgb.join(',')})"></span>`),
    skinSection('Portal', PORTAL_SKINS, selectedPortalId, (id) => { selectedPortalId = id; saveStr('slideit-portal-skin', id); },
      (s) => `<img src="assets/portal.png" alt="" style="filter: hue-rotate(${s.hue}deg)">`)
  );
}

function skinSection(title, list, selectedId, setSelected, previewHTML) {
  const wrap = document.createElement('div');
  wrap.className = 'skin-section';
  const heading = document.createElement('h3');
  heading.className = 'skin-section-title';
  heading.textContent = title;
  const grid = document.createElement('div');
  grid.className = 'skin-grid';
  for (const skin of list) {
    const unlocked = skin.unlocked();
    const el = document.createElement('div');
    el.className = 'skin-swatch';
    el.dataset.locked = String(!unlocked);
    el.dataset.selected = String(unlocked && selectedId === skin.id);
    el.innerHTML = `
      ${previewHTML(skin)}
      <span class="skin-name">${skin.name}</span>
      <span class="skin-req">${unlocked ? (selectedId === skin.id ? 'Selected' : 'Tap to wear') : skin.req}</span>
    `;
    if (unlocked) {
      el.addEventListener('click', () => {
        setSelected(skin.id);
        sound.click();
        renderSkinGrid();
      });
    }
    grid.appendChild(el);
  }
  wrap.append(heading, grid);
  return wrap;
}

document.getElementById('skinsBtn').addEventListener('click', () => {
  renderSkinGrid();
  openSheet('skinsSheet');
});

function openSheet(id) {
  const sheet = document.getElementById(id);
  sheet.hidden = false;
  sheet.querySelector('button').focus();
}
document.getElementById('creditsBtn').addEventListener('click', () => openSheet('creditsSheet'));
document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
  btn.addEventListener('click', () => {
    btn.closest('.menu-sheet').hidden = true;
  });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.menu-sheet:not([hidden])').forEach((sheet) => { sheet.hidden = true; });
});

// ---------- Drag to pan ----------
let dragging = false;
let dragStart = null; // { px, py, camX, camY }

canvas.addEventListener('mousedown', (e) => {
  dragging = true;
  autoFollow = false; // a manual drag takes over from the camera until the next level
  const rect = canvas.getBoundingClientRect();
  dragStart = {
    px: (e.clientX - rect.left) * (viewW / rect.width),
    py: (e.clientY - rect.top) * (viewH / rect.height),
    camX,
    camY
  };
  canvas.style.cursor = 'grabbing';
});

window.addEventListener('mousemove', (e) => {
  if (!dragging || !dragStart) return;
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left) * (viewW / rect.width);
  const py = (e.clientY - rect.top) * (viewH / rect.height);
  camX = dragStart.camX - (px - dragStart.px) / PX;
  camY = dragStart.camY + (py - dragStart.py) / PX;
});

window.addEventListener('mouseup', () => {
  dragging = false;
  dragStart = null;
  canvas.style.cursor = 'grab';
});

// touch support
canvas.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  dragging = true;
  autoFollow = false;
  const rect = canvas.getBoundingClientRect();
  dragStart = {
    px: (t.clientX - rect.left) * (viewW / rect.width),
    py: (t.clientY - rect.top) * (viewH / rect.height),
    camX,
    camY
  };
}, { passive: true });

canvas.addEventListener('touchmove', (e) => {
  if (!dragging || !dragStart) return;
  const t = e.touches[0];
  const rect = canvas.getBoundingClientRect();
  const px = (t.clientX - rect.left) * (viewW / rect.width);
  const py = (t.clientY - rect.top) * (viewH / rect.height);
  camX = dragStart.camX - (px - dragStart.px) / PX;
  camY = dragStart.camY + (py - dragStart.py) / PX;
}, { passive: true });

canvas.addEventListener('touchend', () => {
  dragging = false;
  dragStart = null;
});

// ---------- Init ----------
updateStreakUI();
setupRound();
requestAnimationFrame(loop);
