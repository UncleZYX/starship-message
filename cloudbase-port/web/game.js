/* game.js — Starship Message game CORE.
 *
 * Pure logic + canvas drawing calls. NO DOM/BOM access: no document,
 * window, localStorage, fetch, or requestAnimationFrame in this file.
 * The UI layer (ui.js) owns the loop, input events and platform calls,
 * and drives this core through createGame(). That is what makes this
 * file portable to a WeChat Mini Program canvas later — same file,
 * different driver.
 *
 * Usage (browser):
 *   var game = StarshipGame.createGame({
 *     width: 420, height: 640, difficulty: 'medium', lang: 'zh',
 *     callbacks: { onWin: fn, onGameOver: fn, onHud: fn, onHit: fn, onClear: fn }
 *   });
 *   game.start();
 *   // each animation frame (driven by the UI layer):
 *   game.update(dtSeconds);
 *   game.render(ctx);   // ctx is a 2d context pre-scaled to logical coords
 *
 * Gameplay (v4):
 *   - Parallax scrolling starfield: 3 star layers + drifting nebulae,
 *     scrolling down as the ship flies forward, faster near the end.
 *   - Three meteor kinds: rock (craters), fire (flame, x1.25 speed),
 *     ice (crystal, x0.85 speed, slightly bigger). Big meteors (>= 26)
 *     that hit each other outside the ship's safety radius shatter
 *     into 2-3 small meteors that keep falling and can hit the ship.
 *   - Every difficulty lasts 30s; lives by difficulty (easy 4,
 *     medium 3, hard 2, challenge 1). Challenge is far denser and
 *     faster — almost impossible to clear, but not quite.
 *   - Powerups (never in challenge): one heart + one lightning per
 *     game, at staggered times. Heart clears the screen and restores
 *     full HP; lightning gives 5s of invincibility (gold shield).
 *   - The target planet starts as a ~4px glowing dot and grows
 *     exponentially (slow first, fast late) to 120px at the trip's end;
 *     the landing is one continuous shot on the same curve — the planet
 *     keeps growing into the horizon, the ship glides down and lands,
 *     two greeters welcome it, a star grows into an envelope, then the
 *     letter screen.
 *   - Custom looks (v4): rocket / background / planet, 3 options each,
 *     chosen when the game is created. Assist mode adds a mini-missile
 *     that orbits the ship and dashes out to shatter nearby meteors.
 *   - Controls (v11): a floating virtual joystick — touch/click anywhere
 *     and a semi-transparent, finger-sized joystick appears there. The
 *     ship mirrors the finger's displacement exactly (position control,
 *     no velocity, no acceleration, no inertia): ship = anchor +
 *     (finger - origin) * (sensitivity / 50). Sensitivity 50 = 1:1.
 *     Lift to dismiss; it reappears at the next touch point, so the
 *     finger never covers the ship. WASD / arrows still work.
 */
(function (global) {
  'use strict';

  /* Difficulty table: spawn rate, extra-spawn chance, meteor speed,
   * ship speed, lives, and how often a spawned meteor is big
   * (radius >= 26, can shatter). Higher difficulty = more/faster
   * meteors, slightly slower ship, fewer lives, more big meteors.
   * v4: every difficulty lasts GAME_DURATION (30s); challenge is
   * cranked far above hard on density and speed, with 1 life.
   */
  var DIFFICULTY = {
    easy:      { spawnMs: 700, extraChance: 0.15, speedMin: 60,  speedMax: 115, shipSpeed: 350, sizeMin: 16, sizeMax: 30, lives: 4, bigChance: 0.12, scoreMultiplier: 1.0 },
    medium:    { spawnMs: 480, extraChance: 0.25, speedMin: 90,  speedMax: 155, shipSpeed: 330, sizeMin: 16, sizeMax: 34, lives: 3, bigChance: 0.20, scoreMultiplier: 1.1 },
    hard:      { spawnMs: 330, extraChance: 0.35, speedMin: 125, speedMax: 205, shipSpeed: 310, sizeMin: 15, sizeMax: 38, lives: 2, bigChance: 0.32, scoreMultiplier: 1.3 },
    challenge: { spawnMs: 170, extraChance: 0.55, speedMin: 200, speedMax: 330, shipSpeed: 270, sizeMin: 14, sizeMax: 42, lives: 1, bigChance: 0.50, scoreMultiplier: 1.5 }
  };

  var GAME_DURATION = 30;    // every difficulty: 30s of dodging, then landing
  var INVULN_SECONDS = 1.6;
  var SHATTER_MIN_R = 26;    // only meteors this big can shatter
  var SAFE_RADIUS = 120;     // no shattering within this of the ship
  var MAX_BIG_ALIVE = 5;     // cap on big meteors alive at once
  var MAX_PARTICLES = 300;
  var DISTANCE_PIXEL_BASE = 10000;
  var TIME_WEIGHT = 0.80;
  var DISTANCE_WEIGHT = 0.20;
  var BOLT_SECONDS = 5;      // lightning invincibility
  var HEART_T_MIN = 8;       // heart appears once, 8-14s into the game
  var HEART_T_MAX = 14;
  var BOLT_T_MIN = 16;       // lightning appears once, 16-24s
  var BOLT_T_MAX = 24;
  // Assist-mode missile (v4): orbits the ship, dashes out to shatter
  // meteors that come close, then flies back. Fast, with a trail.
  var MISSILE_ORBIT_R = 34;
  var MISSILE_ORBIT_SPEED = 3.6; // rad/s around the ship
  var MISSILE_RANGE = 90;    // only intercepts meteors this close to the ship
  var MISSILE_SPEED = 900;   // px/s dash speed
  var MISSILE_COOLDOWN = 0.4; // seconds between intercepts
  var LAND_ZOOM = 1.5;       // approach + horizon, ship descends
  var LAND_SETTLE = 0.6;     // ship on the ground, dust settles
  var LAND_WELCOME = 2.4;    // greeters + star grows into envelope
  var LAND_GROUND_OFFSET = 74; // ground line sits at H - 74
  // Planet approach curve (v3): one exponential for the whole trip
  // and the landing — r(a) = PLANET_R0 * PLANET_BASE^a. At a = 0 the
  // planet is a ~4px dot; at a = 1 (trip end) it is 120px; landing
  // carries a to LAND_A_MAX, where the top edge becomes the horizon.
  var PLANET_R0 = 4;
  var PLANET_BASE = 30;
  var LAND_A_MAX = 1.35;

  // Custom looks (v4): rocket / background / planet, 3 options each.
  // Unknown values fall back to the first option (the classic look).
  var ROCKET_TYPES = ['classic', 'cartoon', 'future'];
  var BG_TYPES = ['nebula', 'aurora', 'cloud'];
  var PLANET_TYPES = ['earth', 'pink', 'crystal'];
  var BG_PALETTES = {
    nebula: { stops: [[0, '#10162d'], [0.55, '#151733'], [1, '#081b2c']], starAlpha: 1 },
    aurora: { stops: [[0, '#071525'], [0.55, '#0e2935'], [1, '#0b1a35']], starAlpha: 0.9 },
    cloud:  { stops: [[0, '#211a3b'], [0.55, '#442c51'], [1, '#663b59']], starAlpha: 0.55 }
  };
  var PLANET_PALETTES = {
    earth:   { c0: '#9af0e8', c1: '#267eae', c2: '#193563', patch: '#90e6b4', ring: 'rgba(220,245,222,0.82)', flag: '#ffd678', halo: '118,225,255' },
    pink:    { c0: '#ffe2dc', c1: '#d980b2', c2: '#5a326e', patch: '#ffd6df', ring: 'rgba(255,223,235,0.82)', flag: '#ffb3d9', halo: '255,180,220' },
    crystal: { c0: '#e9fdff', c1: '#649cd4', c2: '#2a407a', patch: '#aee8f6', ring: 'rgba(204,239,255,0.82)', flag: '#cfe9ff', halo: '165,218,255' }
  };
  var STAR_INKS = ['#c0cee9', '#b5e6f4', '#fff1da'];

  function rand(min, max) { return min + Math.random() * (max - min); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  // A jagged rock outline, precomputed per meteor so it keeps its shape.
  function makeRockPoints(radius) {
    var pts = [];
    var n = 9;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2;
      var r = radius * rand(0.78, 1.12);
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return pts;
  }

  // 5-point star path centred on (0, 0), outer radius r.
  function starPath(ctx, r) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5;
      var rr = i % 2 === 0 ? r : r * 0.45;
      var x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  // Heart path centred on (0, 0), roughly s wide.
  function heartPath(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(0, s * 0.9);
    ctx.bezierCurveTo(-s * 1.2, -s * 0.1, -s * 0.6, -s * 0.9, 0, -s * 0.3);
    ctx.bezierCurveTo(s * 0.6, -s * 0.9, s * 1.2, -s * 0.1, 0, s * 0.9);
    ctx.closePath();
  }

  // Lightning bolt path centred on (0, 0), roughly s wide, s tall.
  function boltPath(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(s * 0.25, -s);
    ctx.lineTo(-s * 0.55, s * 0.15);
    ctx.lineTo(-s * 0.05, s * 0.15);
    ctx.lineTo(-s * 0.25, s);
    ctx.lineTo(s * 0.55, -s * 0.15);
    ctx.lineTo(s * 0.05, -s * 0.15);
    ctx.closePath();
  }

  function createGame(opts) {
    opts = opts || {};
    var W = opts.width || 420;
    var H = opts.height || 640;
    var difficultyName = DIFFICULTY[opts.difficulty] ? opts.difficulty : 'medium';
    var cfg = DIFFICULTY[difficultyName];
    var lang = opts.lang === 'en' ? 'en' : 'zh';
    var cb = opts.callbacks || {};
    var reduceMotion = typeof opts.reducedMotion === 'function' ? opts.reducedMotion : null;
    // Custom looks (v4), unknown values fall back to the classic look.
    var rocketType = ROCKET_TYPES.indexOf(opts.rocketType) >= 0 ? opts.rocketType : 'classic';
    var backgroundType = BG_TYPES.indexOf(opts.backgroundType) >= 0 ? opts.backgroundType : 'nebula';
    var planetType = PLANET_TYPES.indexOf(opts.planetType) >= 0 ? opts.planetType : 'earth';
    var assistMode = !!opts.assistMode;

    var state = 'idle'; // idle | playing | landing | won | over
    var elapsed = 0;
    var progress = 0;   // 0..100, distance to the target planet
    var score = 0;
    var dodged = 0;
    var hitCount = 0;
    var shipDistance = 0;
    var spawned = 0;    // meteors spawned (debug stats)
    var spawnedBig = 0; // big meteors spawned (debug stats)
    var lives = cfg.lives;
    var maxLives = cfg.lives;
    var spawnTimer = 0;
    var invulnUntil = 0;
    var boltUntil = 0;      // lightning invincibility ends here (elapsed time)
    var shake = 0;
    var scrollY = 0;    // total background scroll distance (test hook)

    var ship = { x: W / 2, y: H - 90, r: 20, tilt: 0, flame: 0 };
    var move = { x: 0, y: 0 };       // keyboard velocity -1..1
    var target = null;               // drag target {x, y} or null
    var joy = null;                  // floating virtual joystick {ox, oy, kx, ky} or null
    var JOY_R = 40;                  // max knob travel from the origin (logical px)
    var JOY_BASE_R = 55;             // base circle radius — about one finger wide
    var JOY_KNOB_R = 22;             // knob radius — about one finger wide
    var joySensitivity = 50;         // 0..100, 50 = 1:1 (see setJoystick)
    var joyAnchor = null;            // ship position when the joystick was pressed
    var joyOrigin = null;            // raw touch point the joystick was born at
    var meteors = [];
    var particles = [];
    var powerup = null;              // {type:'heart'|'bolt', x, y, ...}
    // One heart + one bolt per game (never in challenge), at staggered
    // times: heart in 8-14s, bolt in 16-24s, at least 5s apart.
    var powerupPlan = null;          // {heart: seconds, bolt: seconds} or null
    var powerupSpawned = { heart: 0, bolt: 0 };   // spawn counts (test hook)
    var powerupCollected = { heart: 0, bolt: 0 };
    var flash = 0;                   // full-screen flash 0..1 (powerup clear)
    var banner = null;               // {text, life, max} floating notice
    var landingT = 0;
    var landedDust = false;
    var approach = 0; // 0..1 while flying, 1..LAND_A_MAX while landing

    // Assist-mode missile (v4): orbits the ship; when a meteor comes
    // within MISSILE_RANGE of the ship it dashes out, shatters it,
    // and flies back. {angle, x, y, mode, target, cooldown, heading, trail}
    var missile = null;

    // Parallax starfield: 3 layers, each with its own scroll speed.
    var starLayers = [
      { speed: 14, alpha: 0.5, stars: [] },
      { speed: 30, alpha: 0.75, stars: [] },
      { speed: 58, alpha: 1.0, stars: [] }
    ];
    var starCounts = [34, 26, 18];
    var starSizes = [[0.6, 1.2], [0.9, 1.7], [1.3, 2.4]];
    function scatterStars() {
      for (var l = 0; l < starLayers.length; l++) {
        var layer = starLayers[l];
        layer.stars = [];
        for (var i = 0; i < starCounts[l]; i++) {
          layer.stars.push({
            x: Math.random() * W, y: Math.random() * H,
            r: rand(starSizes[l][0], starSizes[l][1]),
            tw: rand(0, Math.PI * 2)
          });
          var star = layer.stars[i];
          star.baseX = star.x;
          star.baseY = star.y;
        }
      }
    }
    scatterStars();
    // Distant nebula blobs, drifting slowly with the starfield.
    var nebulae = [
      { x: 90, y: 120, rx: 110, ry: 60, color: '190,120,255', speed: 6 },
      { x: 330, y: 380, rx: 130, ry: 70, color: '80,180,255', speed: 9 },
      { x: 200, y: 540, rx: 100, ry: 55, color: '255,140,180', speed: 7 }
    ];
    // Aurora ribbons (aurora background): slow wavy translucent bands.
    var ribbons = [
      { y: 140, speed: 5, color: 'rgba(110,231,160,0.13)', phase: 0, amp: 22 },
      { y: 300, speed: 7, color: 'rgba(80,200,255,0.12)', phase: 1.7, amp: 28 },
      { y: 470, speed: 6, color: 'rgba(190,140,255,0.11)', phase: 3.1, amp: 20 }
    ];
    // Dreamy clouds (cloud background): big soft pastel blobs.
    var clouds = [
      { x: 90, y: 110, rx: 120, ry: 46, color: '255,179,217', speed: 5 },
      { x: 320, y: 260, rx: 130, ry: 52, color: '201,179,255', speed: 7 },
      { x: 170, y: 430, rx: 110, ry: 44, color: '255,217,160', speed: 6 },
      { x: 350, y: 560, rx: 120, ry: 48, color: '160,216,255', speed: 5 }
    ];

    function emitHud() {
      if (cb.onHud) cb.onHud({ lives: lives, score: score, progress: progress, dodged: dodged, remaining: Math.max(0, Math.ceil(GAME_DURATION - elapsed)) });
    }

    function pickKind() {
      var roll = Math.random();
      if (roll < 0.55) return 'rock';
      if (roll < 0.80) return 'fire';
      return 'ice';
    }

    function bigAlive() {
      var n = 0;
      for (var i = 0; i < meteors.length; i++) {
        if (meteors[i].r >= SHATTER_MIN_R) n++;
      }
      return n;
    }

    function makeMeteor(x, y, vx, vy, r, kind, frag) {
      return {
        x: x, y: y, vx: vx, vy: vy, r: r,
        rot: rand(0, Math.PI * 2),
        vr: frag ? rand(-4, 4) : rand(-1.6, 1.6),
        pts: makeRockPoints(r),
        face: Math.floor(Math.random() * 3), // 0 grumpy, 1 sleepy, 2 surprised
        hue: Math.floor(rand(0, 3)),
        kind: kind,
        frag: !!frag,
        grace: frag ? 0.5 : 0, // fragments can't hit the ship right away
        fade: 1,
        trail: 0,
        tw: rand(0, Math.PI * 2)
      };
    }

    function spawnMeteor() {
      var big = Math.random() < cfg.bigChance && bigAlive() < MAX_BIG_ALIVE;
      spawned++;
      if (big) spawnedBig++;
      var r = big
        ? rand(SHATTER_MIN_R, cfg.sizeMax)
        : rand(cfg.sizeMin, Math.min(SHATTER_MIN_R - 1, cfg.sizeMax));
      var kind = pickKind();
      var vy = rand(cfg.speedMin, cfg.speedMax);
      if (kind === 'fire') vy *= 1.25;
      if (kind === 'ice') { vy *= 0.85; r *= 1.15; }
      meteors.push(makeMeteor(
        rand(r, W - r), -r - 10, rand(-45, 45), vy, r, kind, false
      ));
    }

    // A shattered parent splits into 2-3 small meteors that keep falling
    // and can hit the ship (after a short grace so they never spawn on it).
    function spawnFragments(parent, cx, cy) {
      var n = 2 + (Math.random() < 0.5 ? 1 : 0);
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = rand(60, 170);
        var fr = parent.r * rand(0.30, 0.45);
        meteors.push(makeMeteor(
          cx + Math.cos(a) * parent.r * 0.3,
          cy + Math.sin(a) * parent.r * 0.3,
          Math.cos(a) * sp,
          parent.vy * 0.55 + Math.abs(Math.sin(a)) * sp * 0.4 + 30,
          fr, parent.kind, true
        ));
      }
    }

    function burst(x, y, color) {
      for (var i = 0; i < 14; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = rand(40, 180);
        particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.3, 0.7), max: 0.7, color: color });
      }
    }

    // Two big meteors that touch outside the ship's safety radius shatter.
    // Inside the radius they just pass through each other — no cheap kills.
    function checkMeteorCollisions() {
      var consumed = {};
      var events = [];
      for (var i = 0; i < meteors.length; i++) {
        if (consumed[i]) continue;
        var a = meteors[i];
        if (a.r < SHATTER_MIN_R || a.fade < 1) continue;
        for (var j = i + 1; j < meteors.length; j++) {
          if (consumed[j]) continue;
          var b = meteors[j];
          if (b.r < SHATTER_MIN_R || b.fade < 1) continue;
          var dx = b.x - a.x, dy = b.y - a.y;
          var rr = (a.r + b.r) * 0.9;
          if (dx * dx + dy * dy >= rr * rr) continue;
          var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          var sdx = mx - ship.x, sdy = my - ship.y;
          if (sdx * sdx + sdy * sdy < SAFE_RADIUS * SAFE_RADIUS) continue;
          consumed[i] = true;
          consumed[j] = true;
          events.push({ x: mx, y: my, a: a, b: b });
          break;
        }
      }
      if (!events.length) return;
      var idxs = Object.keys(consumed).map(function (k) { return Number(k); });
      idxs.sort(function (x, y) { return y - x; });
      for (var k = 0; k < idxs.length; k++) meteors.splice(idxs[k], 1);
      for (var e = 0; e < events.length; e++) {
        var ev = events[e];
        if (meteors.length < 48) {
          spawnFragments(ev.a, ev.x, ev.y);
          spawnFragments(ev.b, ev.x, ev.y);
        }
        burst(ev.x, ev.y, ev.a.kind === 'fire' ? '#ff9a3d' : ev.a.kind === 'ice' ? '#bfe6ff' : '#c9a06a');
        burst(ev.x, ev.y, '#ffffff');
      }
    }

    function spawnPowerup(type) {
      var x = rand(50, W - 50);
      powerup = { type: type, x: x, baseX: x, y: -24, phase: rand(0, Math.PI * 2), r: 17, vy: 46 };
      powerupSpawned[type]++;
    }

    // One heart + one bolt per game (never in challenge), at staggered
    // times: heart in 8-14s, bolt in 16-24s, at least 5s apart.
    function planPowerups() {
      if (difficultyName === 'challenge') return null;
      var heartT = rand(HEART_T_MIN, HEART_T_MAX);
      var boltT = rand(Math.max(BOLT_T_MIN, heartT + 5), BOLT_T_MAX);
      return { heart: heartT, bolt: boltT };
    }

    function collectPowerup() {
      if (!powerup) return;
      if (powerup.type === 'heart') {
        // Heart: clear every meteor on screen + restore full HP.
        var cleared = meteors.length;
        for (var i = 0; i < meteors.length; i++) {
          var m = meteors[i];
          burst(m.x, m.y, m.kind === 'fire' ? '#ff9a3d' : m.kind === 'ice' ? '#bfe6ff' : '#c9a06a');
        }
        meteors = [];
        lives = maxLives;
        flash = 1;
        banner = { text: lang === 'en' ? 'Clear! HP restored' : '全清！体力回满', life: 1.4, max: 1.4 };
        powerupCollected.heart++;
        if (cb.onClear) cb.onClear({ cleared: cleared });
      } else {
        // Lightning: invincible for 5 seconds (gold shield).
        boltUntil = elapsed + BOLT_SECONDS;
        banner = { text: lang === 'en' ? 'Invincible 5s!' : '无敌 5 秒！', life: 1.4, max: 1.4 };
        powerupCollected.bolt++;
        if (cb.onClear) cb.onClear({ cleared: 0 });
      }
      powerup = null;
      emitHud();
    }

    // Assist-mode missile (v4): orbits the ship; when a meteor comes
    // within MISSILE_RANGE of the ship it dashes out fast, shatters
    // it, and flies back. 0.4s between intercepts; only guards the
    // ship, never chases meteors across the screen.
    function missileOrbitPos(a) {
      return { x: ship.x + Math.cos(a) * MISSILE_ORBIT_R, y: ship.y + Math.sin(a) * MISSILE_ORBIT_R };
    }
    function updateMissile(dt) {
      if (!assistMode || state !== 'playing') return;
      if (!missile) {
        missile = { angle: -Math.PI / 2, x: ship.x, y: ship.y - MISSILE_ORBIT_R, mode: 'orbit', target: null, cooldown: 0, heading: -Math.PI / 2, trail: [] };
      }
      if (missile.cooldown > 0) missile.cooldown -= dt;
      if (missile.mode === 'orbit') {
        missile.angle += MISSILE_ORBIT_SPEED * dt;
        var op = missileOrbitPos(missile.angle);
        missile.x = op.x;
        missile.y = op.y;
        missile.heading = missile.angle + Math.PI / 2;
        // Nearest meteor within range of the ship?
        if (missile.cooldown <= 0) {
          var best = null, bestD = MISSILE_RANGE * MISSILE_RANGE;
          for (var i = 0; i < meteors.length; i++) {
            var mm = meteors[i];
            if (mm.fade < 1) continue;
            var dx = mm.x - ship.x, dy = mm.y - ship.y;
            var d2 = dx * dx + dy * dy;
            if (d2 < bestD) { bestD = d2; best = mm; }
          }
          if (best) { missile.mode = 'attack'; missile.target = best; }
        }
      } else if (missile.mode === 'attack') {
        var tgt = missile.target;
        if (!tgt || meteors.indexOf(tgt) < 0) {
          missile.mode = 'return';
          missile.target = null;
        } else {
          var dx2 = tgt.x - missile.x, dy2 = tgt.y - missile.y;
          var dist = Math.sqrt(dx2 * dx2 + dy2 * dy2);
          var step = MISSILE_SPEED * dt;
          missile.heading = Math.atan2(dy2, dx2);
          if (dist <= step + tgt.r * 0.5) {
            burst(tgt.x, tgt.y, '#ffd23d');
            burst(tgt.x, tgt.y, '#ff9a3d');
            var idx = meteors.indexOf(tgt);
            if (idx >= 0) meteors.splice(idx, 1);
            missile.mode = 'return';
            missile.target = null;
            missile.cooldown = MISSILE_COOLDOWN;
          } else {
            missile.x += dx2 / dist * step;
            missile.y += dy2 / dist * step;
          }
          // Clip anything we brush past on the way there.
          for (var j = meteors.length - 1; j >= 0; j--) {
            var m2 = meteors[j];
            var ddx = m2.x - missile.x, ddy = m2.y - missile.y;
            var rr = m2.r + 8;
            if (ddx * ddx + ddy * ddy < rr * rr) {
              burst(m2.x, m2.y, '#ffd23d');
              meteors.splice(j, 1);
              missile.mode = 'return';
              missile.target = null;
              missile.cooldown = MISSILE_COOLDOWN;
              break;
            }
          }
        }
      } else { // return: fly back to the orbit slot
        var rp = missileOrbitPos(missile.angle);
        var rdx = rp.x - missile.x, rdy = rp.y - missile.y;
        var rdist = Math.sqrt(rdx * rdx + rdy * rdy);
        var rstep = MISSILE_SPEED * 0.8 * dt;
        missile.heading = Math.atan2(rdy, rdx);
        if (rdist <= rstep) { missile.mode = 'orbit'; }
        else { missile.x += rdx / rdist * rstep; missile.y += rdy / rdist * rstep; }
      }
      missile.trail.push({ x: missile.x, y: missile.y });
      if (missile.trail.length > 10) missile.trail.shift();
    }

    function hitMeteor(m) {
      lives -= 1;
      hitCount += 1;
      invulnUntil = elapsed + INVULN_SECONDS;
      shake = 0.35;
      burst(ship.x, ship.y, '#ffb347');
      burst(m.x, m.y, '#c9a06a');
      if (cb.onHit) cb.onHit(lives);
      if (lives <= 0) {
        state = 'over';
        burst(ship.x, ship.y, '#ff6b6b');
        score = computeScore();
        if (cb.onGameOver) cb.onGameOver({ score: score, dodged: dodged, elapsed: elapsed, distance: Math.round(shipDistance), difficulty: difficultyName, hits: hitCount });
      }
    }

    function start() {
      state = 'playing';
      elapsed = 0;
      progress = 0;
      score = 0;
      dodged = 0;
      hitCount = 0;
      shipDistance = 0;
      spawned = 0;
      spawnedBig = 0;
      lives = cfg.lives;
      maxLives = cfg.lives;
      spawnTimer = 0.4;
      invulnUntil = 0;
      boltUntil = 0;
      shake = 0;
      scrollY = 0;
      meteors = [];
      particles = [];
      powerup = null;
      powerupPlan = planPowerups();
      powerupSpawned = { heart: 0, bolt: 0 };
      powerupCollected = { heart: 0, bolt: 0 };
      flash = 0;
      banner = null;
      landingT = 0;
      landedDust = false;
      approach = 0;
      missile = null;
      scatterStars();
      ship.x = W / 2;
      ship.y = H - 90;
      ship.tilt = 0;
      target = null;
      joy = null;
      joyAnchor = null; joyOrigin = null;
      move.x = 0; move.y = 0;
      emitHud();
    }

    function stop() { state = 'idle'; }

    function addShipDistance(oldX, oldY) {
      var dx = ship.x - oldX;
      var dy = ship.y - oldY;
      shipDistance += Math.sqrt(dx * dx + dy * dy);
    }

    function setMove(x, y) { move.x = clamp(x, -1, 1); move.y = clamp(y, -1, 1); }
    function setTarget(x, y) { target = { x: clamp(x, 20, W - 20), y: clamp(y, 40, H - 30) }; }
    function clearTarget() { target = null; }

    // Floating virtual joystick (v11): DIRECT position control — no
    // velocity, no acceleration, no inertia. 指哪打哪: the ship mirrors
    // the finger's displacement exactly:
    //   ship = anchor + (finger - origin) * (sensitivity / 50)
    // Sensitivity is ONLY this amplitude ratio (50 = 1:1, the ship moves
    // exactly as far as the finger; 100 = 2:1; 0 = the ship does not
    // move). The origin is the RAW touch point, never clamped, so the
    // displacement is exact even near the screen edge. The ship stops
    // the instant the finger stops — there is no velocity state to
    // decay, and the position is set here, on the pointer event, not
    // in the next frame. The knob (drawn) is still clamped to JOY_R
    // around the origin so it looks like a joystick; the ship follows
    // the finger's full displacement, not the knob's.
    function setJoystick(ox, oy, px, py) {
      if (state !== 'playing') return;
      if (!joy) {
        joyAnchor = { x: ship.x, y: ship.y };
        joyOrigin = { x: ox, y: oy };
      }
      var dx = px - joyOrigin.x, dy = py - joyOrigin.y;
      var kd = Math.sqrt(dx * dx + dy * dy);
      var kx = dx, ky = dy;
      if (kd > JOY_R) { kx = dx / kd * JOY_R; ky = dy / kd * JOY_R; }
      joy = { ox: joyOrigin.x, oy: joyOrigin.y, kx: joyOrigin.x + kx, ky: joyOrigin.y + ky };
      var k = joySensitivity / 50;
      var oldX = ship.x;
      var oldY = ship.y;
      ship.x = clamp(joyAnchor.x + dx * k, 22, W - 22);
      ship.y = clamp(joyAnchor.y + dy * k, 50, H - 30);
      addShipDistance(oldX, oldY);
      ship.tilt = clamp(dx * k * 0.004, -0.3, 0.3);
      move.x = 0; move.y = 0;
    }
    function clearJoystick() { joy = null; joyAnchor = null; joyOrigin = null; move.x = 0; move.y = 0; }
    // Sensitivity is the amplitude ratio between the finger's push and
    // the ship's movement (50 = 1:1, 100 = 2:1, 0 = the ship does not
    // move). Keyboard is unaffected.
    function setSensitivity(v) { joySensitivity = clamp(Math.round(Number(v) || 0), 0, 100); }
    function getState() {
      return { state: state, lives: lives, score: score, progress: progress, dodged: dodged };
    }

    // One continuous planet curve for the trip and the landing.
    // r(a) is exponential (slow start, fast finish); the centre drifts
    // down a little while flying, then sweeps down on the same curve so
    // the planet's top edge becomes the horizon — no teleport, no cut.
    function planetGeom() {
      var a = approach;
      var r = PLANET_R0 * Math.pow(PLANET_BASE, a);
      var groundY = H - LAND_GROUND_OFFSET;
      var y = 56 + 44 * a;
      if (a > 1) {
        var rMax = PLANET_R0 * Math.pow(PLANET_BASE, LAND_A_MAX);
        y += (groundY + rMax - (56 + 44 * LAND_A_MAX)) * smooth((a - 1) / (LAND_A_MAX - 1));
      }
      // Ring + flag fade in only once the planet is big enough to read,
      // and fade out as it becomes the horizon.
      var ring = clamp((r - 12) / 30, 0, 1) * (1 - smooth((a - 1.08) / 0.18));
      // Ground patches fade in once the horizon starts forming.
      var ground = smooth((a - 1.02) / 0.2);
      return { r: r, x: W / 2, y: y, ring: ring, flag: ring, ground: ground };
    }

    function updateBackground(dt, factor) {
      // factor: 1 while flying, eases toward ~0.3 as we touch down.
      var speedMul = (1 + (progress / 100) * 0.6) * factor;
      scrollY += 30 * speedMul * dt;
      for (var l = 0; l < starLayers.length; l++) {
        var layer = starLayers[l];
        for (var i = 0; i < layer.stars.length; i++) {
          var s = layer.stars[i];
          s.y += layer.speed * speedMul * dt;
          if (s.y > H + 4) { s.y -= H + 8; s.x = Math.random() * W; }
        }
      }
      for (var n = 0; n < nebulae.length; n++) {
        var nb = nebulae[n];
        nb.y += nb.speed * speedMul * dt;
        if (nb.y - nb.ry > H) { nb.y = -nb.ry; nb.x = rand(40, W - 40); }
      }
      for (var rb = 0; rb < ribbons.length; rb++) {
        var rbb = ribbons[rb];
        rbb.y += rbb.speed * speedMul * dt;
        if (rbb.y - 60 > H) rbb.y = -60;
      }
      for (var c = 0; c < clouds.length; c++) {
        var cl = clouds[c];
        cl.y += cl.speed * speedMul * dt;
        if (cl.y - cl.ry > H) { cl.y = -cl.ry; cl.x = rand(40, W - 40); }
      }
    }

    function computeScore() {
      var timeComponent = Math.min(elapsed / GAME_DURATION, 1) * 1000;
      var distanceComponent = Math.min(shipDistance / DISTANCE_PIXEL_BASE, 1) * 1000;
      var baseScore = TIME_WEIGHT * timeComponent + DISTANCE_WEIGHT * distanceComponent;
      var difficultyScore = baseScore * (cfg.scoreMultiplier || 1);
      var hitPenalty = Math.pow(0.9, hitCount);
      var assistPenalty = assistMode ? 0.5 : 1;
      return Math.max(0, Math.floor(difficultyScore * hitPenalty * assistPenalty));
    }

    function updateParticles(dt) {
      for (var j = particles.length - 1; j >= 0; j--) {
        var p = particles[j];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.life <= 0) particles.splice(j, 1);
      }
      if (flash > 0) flash = Math.max(0, flash - dt * 2.2);
      if (banner) {
        banner.life -= dt;
        if (banner.life <= 0) banner = null;
      }
    }

    function updatePlaying(dt) {
      dt = Math.min(dt, 0.05);
      elapsed += dt;
      if (shake > 0) shake -= dt;
      updateBackground(dt, 1);

      // --- progress: the trip to the planet (30s for every difficulty) ---
      progress += (dt / GAME_DURATION) * 100;
      if (progress >= 100) {
        progress = 100;
        approach = 1;
        state = 'landing';
        landingT = 0;
        landedDust = false;
        powerup = null;
        emitHud();
        return;
      }
      approach = progress / 100;

      // --- ship movement: drag target wins, else keyboard velocity ---
      var prevShipX = ship.x;
      var prevShipY = ship.y;
      if (target) {
        var dx = target.x - ship.x;
        var dy = target.y - ship.y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        var step = cfg.shipSpeed * 1.15 * dt;
        if (dist <= step) { ship.x = target.x; ship.y = target.y; }
        else { ship.x += dx / dist * step; ship.y += dy / dist * step; }
        ship.tilt = clamp(dx * 0.002, -0.3, 0.3);
      } else {
        ship.x += move.x * cfg.shipSpeed * dt;
        ship.y += move.y * cfg.shipSpeed * dt;
        ship.tilt = clamp(move.x * 0.25, -0.3, 0.3);
      }
      ship.x = clamp(ship.x, 22, W - 22);
      ship.y = clamp(ship.y, 50, H - 30);
      addShipDistance(prevShipX, prevShipY);
      ship.flame = 0.6 + Math.random() * 0.4;

      // --- spawn meteors (v3: shorter interval + a chance of a
      // second meteor in the same wave, so the sky feels denser) ---
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnMeteor();
        if (Math.random() < cfg.extraChance) spawnMeteor();
        spawnTimer = cfg.spawnMs / 1000 * rand(0.75, 1.25);
      }

      // --- powerups: one heart + one bolt per game, at planned times
      // (never in challenge); one at a time on screen ---
      if (powerupPlan) {
        if (!powerupSpawned.heart && elapsed >= powerupPlan.heart && !powerup) {
          spawnPowerup('heart');
        } else if (!powerupSpawned.bolt && elapsed >= powerupPlan.bolt && !powerup) {
          spawnPowerup('bolt');
        }
      }
      if (powerup) {
        powerup.y += powerup.vy * dt;
        powerup.x = powerup.baseX + Math.sin(elapsed * 1.8 + powerup.phase) * 26;
        if (powerup.y > H + 30) {
          powerup = null; // missed it: it was the only one of its kind
        } else {
          var pdx = powerup.x - ship.x;
          var pdy = powerup.y - ship.y;
          var prr = powerup.r + ship.r;
          if (pdx * pdx + pdy * pdy < prr * prr) collectPowerup();
        }
      }

      // --- move meteors, cull, collide ---
      var hitInvuln = elapsed < invulnUntil;
      var boltInvuln = elapsed < boltUntil;
      var invuln = hitInvuln || boltInvuln;
      for (var i = meteors.length - 1; i >= 0; i--) {
        var m = meteors[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.rot += m.vr * dt;
        if (m.grace > 0) m.grace -= dt;
        if (m.kind === 'fire') {
          m.trail -= dt;
          if (m.trail <= 0 && particles.length < MAX_PARTICLES) {
            m.trail = 0.06;
            particles.push({
              x: m.x + rand(-m.r * 0.4, m.r * 0.4),
              y: m.y - m.r * 0.5,
              vx: rand(-15, 15), vy: -rand(10, 40),
              life: 0.35, max: 0.35,
              color: Math.random() < 0.5 ? '#ff9a3d' : '#ffd23d'
            });
          }
        }
        if (m.y - m.r > H + 20 || m.x < -80 || m.x > W + 80) {
          if (m.y - m.r > H + 20) dodged += 1;
          meteors.splice(i, 1);
          continue;
        }
        if (m.grace <= 0) {
          var ddx = m.x - ship.x;
          var ddy = m.y - ship.y;
          var rr = m.r * 0.85 + ship.r * 0.8;
          if (ddx * ddx + ddy * ddy < rr * rr) {
            if (!invuln) {
              meteors.splice(i, 1);
              hitMeteor(m);
              break; // one hit per frame: the shield covers the rest
            } else if (boltInvuln) {
              // Lightning shield: the meteor shatters on the shield,
              // no damage.
              meteors.splice(i, 1);
              burst(m.x, m.y, '#ffd23d');
            }
            // (Post-hit shield: the meteor just passes through.)
          }
        }
      }
      if (state !== 'playing') return;

      // --- big meteors shatter each other (outside the safety radius) ---
      checkMeteorCollisions();

      // --- assist-mode missile guards the ship ---
      updateMissile(dt);

      updateParticles(dt);
      score = computeScore();
      emitHud();
    }

    function updateLanding(dt) {
      dt = Math.min(dt, 0.05);
      elapsed += dt;
      if (shake > 0) shake -= dt;
      landingT += dt;
      // Approach continues on the SAME curve as the trip: a cubic
      // Hermite from a = 1 (rate matched to the trip's end rate) to
      // LAND_A_MAX (at rest on the horizon). No jump in radius,
      // position, or speed at the seam — one continuous shot.
      var s = clamp(landingT / LAND_ZOOM, 0, 1);
      var v0 = 1 / GAME_DURATION;
      var h00 = 2 * s * s * s - 3 * s * s + 1;
      var h10 = s * s * s - 2 * s * s + s;
      var h01 = -2 * s * s * s + 3 * s * s;
      approach = h00 * 1 + h10 * (v0 * LAND_ZOOM) + h01 * LAND_A_MAX;
      var lp = smooth(s);
      updateBackground(dt, 1 - lp * 0.7);

      // Ship glides down to its landing spot.
      var tx = W / 2, ty = H - 90;
      var k = 1 - Math.pow(0.0015, dt);
      ship.x += (tx - ship.x) * k;
      ship.y += (ty - ship.y) * k;
      ship.tilt *= (1 - Math.min(1, dt * 4));
      ship.flame = 0.6 + Math.random() * 0.4;
      if (landingT < LAND_ZOOM + LAND_SETTLE && Math.random() < 0.6 && particles.length < MAX_PARTICLES) {
        particles.push({
          x: ship.x + rand(-6, 6), y: ship.y + 18,
          vx: rand(-20, 20), vy: rand(60, 120),
          life: rand(0.2, 0.35), max: 0.35,
          color: Math.random() < 0.5 ? '#ffb347' : '#ffe27a'
        });
      }

      // Remaining meteors fade out; the ship can't be hit while landing.
      for (var i = meteors.length - 1; i >= 0; i--) {
        var m = meteors[i];
        m.y += m.vy * 0.5 * dt;
        m.rot += m.vr * dt;
        m.fade -= dt * 1.4;
        if (m.fade <= 0) meteors.splice(i, 1);
      }

      // Touchdown dust.
      if (!landedDust && landingT >= LAND_ZOOM) {
        landedDust = true;
        for (var d = 0; d < 12; d++) {
          particles.push({
            x: ship.x + rand(-14, 14), y: H - LAND_GROUND_OFFSET,
            vx: rand(-90, 90), vy: -rand(20, 70),
            life: rand(0.3, 0.6), max: 0.6, color: '#d8c9a8'
          });
        }
      }

      updateParticles(dt);
      if (landingT >= LAND_ZOOM + LAND_SETTLE + LAND_WELCOME) {
        state = 'won';
        score = computeScore();
        emitHud();
        if (cb.onWin) cb.onWin({ score: score, dodged: dodged, elapsed: elapsed, distance: Math.round(shipDistance), difficulty: difficultyName, hits: hitCount });
      }
    }

    function update(dt) {
      if (state === 'playing') updatePlaying(dt);
      else if (state === 'landing') updateLanding(dt);
    }

    /* ---------------- drawing ---------------- */
    var paintContext = null;
    var paint;

    function stops(gradient, colors) {
      for (var index = 0; index < colors.length; index += 2) gradient.addColorStop(colors[index], colors[index + 1]);
      return gradient;
    }

    function glow(ctx, inner, outer, color, alpha) {
      return stops(ctx.createRadialGradient(0, 0, inner, 0, 0, outer), [
        0, 'rgba(' + color + ',' + alpha + ')', 1, 'rgba(' + color + ',0)'
      ]);
    }

    function makePaint(ctx) {
      var palette = BG_PALETTES[backgroundType];
      var planet = PLANET_PALETTES[planetType];
      var sky = ctx.createLinearGradient(0, 0, W * 0.35, H);
      for (var index = 0; index < palette.stops.length; index++) sky.addColorStop(palette.stops[index][0], palette.stops[index][1]);
      var wisps = backgroundType === 'cloud' ? clouds : nebulae;
      return {
        sky: sky,
        wisps: wisps.map(function (wisp) { return glow(ctx, 0, 1, wisp.color, backgroundType === 'cloud' ? 0.27 : 0.23); }),
        horizon: glow(ctx, 1, 1.28, planet.halo, 0.28),
        beacon: glow(ctx, 0.4, 1, planet.halo, 0.68),
        planet: stops(ctx.createRadialGradient(-0.48, -0.52, 0.06, 0.14, 0.13, 1.18), [0, planet.c0, 0.52, planet.c1, 1, planet.c2]),
        terminator: stops(ctx.createLinearGradient(-0.74, -0.6, 0.82, 0.82), [0, 'rgba(9,19,48,0)', 0.46, 'rgba(9,19,48,0)', 1, 'rgba(9,19,48,0.64)']),
        comet: stops(ctx.createLinearGradient(-90, -43, 0, 0), [0, 'rgba(132,193,252,0)', 0.75, 'rgba(137,221,255,0.38)', 1, '#e3faff']),
        warmFlame: stops(ctx.createLinearGradient(0, 0, 0, 1), [0, '#fff8d8', 0.26, '#ffdb8b', 0.6, '#ef8a65', 1, 'rgba(226,90,114,0)']),
        coolFlame: stops(ctx.createLinearGradient(0, 0, 0, 1), [0, '#f3ffff', 0.26, '#acfff2', 0.6, '#54c9f0', 1, 'rgba(102,106,246,0)']),
        classicHull: stops(ctx.createLinearGradient(-14, -20, 15, 7), [0, '#fff9ef', 0.46, '#e4effb', 0.81, '#94b8d8', 1, '#567ea9']),
        classicFin: stops(ctx.createLinearGradient(0, 5, 0, 18), [0, '#ffa398', 0.62, '#e47785', 1, '#8e405b']),
        window: stops(ctx.createRadialGradient(-3, -10, 0, 0, -6, 10), [0, '#daffff', 0.4, '#76d4e5', 1, '#2f568e']),
        cartoonHull: stops(ctx.createRadialGradient(-6, -13, 1, 0, 1, 22), [0, '#fff1be', 0.46, '#ffcf7d', 0.78, '#ef975d', 1, '#b85d52']),
        futureHull: stops(ctx.createLinearGradient(-10, -10, 10, 8), [0, '#9db9e4', 0.36, '#4d6c98', 0.6, '#334c76', 1, '#182842']),
        meteor: {
          rock: stops(ctx.createLinearGradient(-0.8, -0.8, 0.84, 0.88), [0, '#f0cb9c', 0.47, '#bb916d', 1, '#61435a']),
          fire: stops(ctx.createLinearGradient(-0.8, -0.8, 0.84, 0.88), [0, '#ffd29e', 0.45, '#e67350', 1, '#7b304b']),
          ice: stops(ctx.createLinearGradient(-0.8, -0.8, 0.84, 0.88), [0, '#e6fcff', 0.48, '#a3ddf5', 1, '#4b77ad'])
        },
        fireHalo: glow(ctx, 0.4, 1.5, '255,139,79', 0.38),
        heartHalo: glow(ctx, 4, 34, '255,150,180', 0.55),
        boltHalo: glow(ctx, 4, 34, '255,214,60', 0.55),
        missileHalo: glow(ctx, 2, 14, '255,210,60', 0.5),
        missileHull: stops(ctx.createLinearGradient(0, -9, 0, 7), [0, '#ffffff', 1, '#ffb347']),
        hit: stops(ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.6), [0, 'rgba(255,102,118,0)', 1, 'rgba(255,102,118,0.52)']),
        pickup: stops(ctx.createRadialGradient(W / 2, H / 2, H * 0.21, W / 2, H / 2, H * 0.6), [0, 'rgba(255,241,187,0)', 1, 'rgba(255,241,187,0.46)'])
      };
    }

    function drawBackground(ctx, reduced) {
      var pal = BG_PALETTES[backgroundType];
      ctx.fillStyle = paint.sky;
      ctx.fillRect(0, 0, W, H);
      if (backgroundType === 'aurora') {
        // Aurora ribbons: slow wavy translucent bands.
        for (var n = 0; n < ribbons.length; n++) {
          var rb = ribbons[n];
          ctx.strokeStyle = rb.color;
          ctx.lineWidth = 30;
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (var x = -20; x <= W + 20; x += 20) {
            var y = (reduced ? H * (0.22 + n * 0.25) : rb.y) + Math.sin(x * 0.02 + rb.phase + (reduced ? 0 : elapsed * 0.4)) * rb.amp;
            if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.lineWidth = 13;
          ctx.stroke();
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else {
        var wisps = backgroundType === 'cloud' ? clouds : nebulae;
        for (var index = 0; index < wisps.length; index++) {
          var wisp = wisps[index];
          ctx.save();
          ctx.translate(reduced ? W * (index % 2 ? 0.78 : 0.26) : wisp.x, reduced ? H * (index + 0.5) / wisps.length : wisp.y);
          ctx.rotate(-0.43);
          ctx.scale(wisp.rx * 1.9, wisp.ry * 1.65);
          ctx.fillStyle = paint.wisps[index];
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        }
      }
      // Parallax stars.
      for (var l = 0; l < starLayers.length; l++) {
        var layer = starLayers[l];
        ctx.fillStyle = STAR_INKS[l];
        for (var i = 0; i < layer.stars.length; i++) {
          var s2 = layer.stars[i];
          var a = (reduced ? 0.65 : 0.35 + 0.65 * Math.abs(Math.sin(elapsed * 1.5 + s2.tw))) * layer.alpha * pal.starAlpha;
          var starX = reduced ? s2.baseX : s2.x;
          var starY = reduced ? s2.baseY : s2.y;
          ctx.globalAlpha = a;
          if (l === 0) {
            ctx.fillRect(starX - s2.r / 2, starY - s2.r / 2, s2.r, s2.r);
          } else {
            ctx.beginPath();
            ctx.arc(starX, starY, s2.r, 0, Math.PI * 2);
            ctx.fill();
          }
          if (l === 2 && i % 6 === 0) {
            ctx.globalAlpha = a * 0.53;
            drawGlint(ctx, starX, starY, s2.r * 2.7);
          }
        }
      }
      ctx.globalAlpha = 1;
      if (!reduced) drawComet(ctx);
    }

    function drawGlint(ctx, x, y, size) {
      ctx.beginPath();
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size * 0.2, y - size * 0.2);
      ctx.lineTo(x + size, y);
      ctx.lineTo(x + size * 0.2, y + size * 0.2);
      ctx.lineTo(x, y + size);
      ctx.lineTo(x - size * 0.2, y + size * 0.2);
      ctx.lineTo(x - size, y);
      ctx.lineTo(x - size * 0.2, y - size * 0.2);
      ctx.closePath();
      ctx.fill();
    }

    function drawComet(ctx) {
      var cycle = Math.floor((elapsed + 4) / 8);
      var streak = ((elapsed + 4) % 8) / 0.85;
      if (streak > 1) return;
      ctx.save();
      ctx.translate(W * (0.12 + 0.64 * streak), H * (0.14 + (cycle % 3) * 0.15) + W * 0.31 * streak);
      ctx.globalAlpha = Math.sin(streak * Math.PI) * 0.84;
      ctx.fillStyle = paint.comet;
      ctx.beginPath();
      ctx.moveTo(-90, -43); ctx.lineTo(0, -1.4); ctx.lineTo(1.4, 0.7); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#dff9ff';
      drawGlint(ctx, 0, 0, 2.8);
      ctx.restore();
    }

    function drawPlanet(ctx, geo, reduced) {
      var px = geo.x, py = geo.y, r = geo.r;
      var ppal = PLANET_PALETTES[planetType];
      ctx.save();
      ctx.translate(px, py);
      if (r < 32) {
        var beacon = r * 3 + 18;
        ctx.save();
        ctx.scale(beacon, beacon);
        ctx.globalAlpha = 1 - r / 32;
        ctx.fillStyle = paint.beacon;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
      ctx.scale(r, r);
      ctx.fillStyle = paint.horizon;
      ctx.fillRect(-1.28, -1.28, 2.56, 2.56);
      if (geo.ring > 0.02) drawPlanetRing(ctx, geo, ppal, false);
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fillStyle = paint.planet;
      ctx.fill();
      ctx.save();
      ctx.clip();
      if (r > 18 && geo.ground < 1) {
        ctx.globalAlpha = (1 - geo.ground) * clamp((r - 18) / 22, 0, 1);
        drawPlanetSurface(ctx, ppal);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = paint.terminator;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.strokeStyle = ppal.ring;
      ctx.globalAlpha = 0.59;
      ctx.lineWidth = Math.min(0.11, 1.65 / r);
      ctx.beginPath(); ctx.arc(0, 0, 1, Math.PI * 0.98, Math.PI * 1.88); ctx.stroke();
      if (planetType === 'crystal' && r > 18 && geo.ground < 0.7) {
        ctx.globalAlpha = (1 - geo.ground) * (reduced ? 0.65 : 0.52 + 0.34 * Math.sin(elapsed * 3));
        ctx.fillStyle = '#f3ffff';
        drawGlint(ctx, -0.3, -0.35, Math.min(0.08, 4 / r));
        drawGlint(ctx, 0.35, 0.1, Math.min(0.07, 3 / r));
      }
      if (geo.ring > 0.02) drawPlanetRing(ctx, geo, ppal, true);
      ctx.restore();
      // Ground patches, visible as the planet fills the bottom of the screen.
      if (geo.ground > 0) {
        ctx.globalAlpha = 0.22 * geo.ground;
        ctx.fillStyle = ppal.patch;
        ctx.beginPath(); ctx.ellipse(px - 110, py - r + 46, 46, 14, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(px + 120, py - r + 70, 60, 18, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(px + 10, py - r + 96, 34, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (geo.flag > 0.02) {
        ctx.globalAlpha = geo.flag;
        ctx.fillStyle = ppal.flag;
        ctx.fillRect(px + r * 0.45, py - r * 0.9, 3, 14);
        ctx.beginPath();
        ctx.moveTo(px + r * 0.45 + 3, py - r * 0.9);
        ctx.lineTo(px + r * 0.45 + 16, py - r * 0.9 + 4);
        ctx.lineTo(px + r * 0.45 + 3, py - r * 0.9 + 9);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    function drawPlanetRing(ctx, geo, palette, front) {
      var start = front ? 0 : Math.PI;
      ctx.globalAlpha = geo.ring * (front ? 0.82 : 0.46);
      ctx.strokeStyle = palette.ring;
      ctx.lineWidth = 2.6 / geo.r;
      ctx.beginPath(); ctx.ellipse(0, 0, 1.55, 0.38, -0.25, start, start + Math.PI); ctx.stroke();
      ctx.globalAlpha *= 0.45;
      ctx.lineWidth = 1 / geo.r;
      ctx.beginPath(); ctx.ellipse(0, 0, 1.62, 0.42, -0.25, start, start + Math.PI); ctx.stroke();
      ctx.globalAlpha = 1;
    }

    function drawPlanetSurface(ctx, palette) {
      ctx.fillStyle = palette.patch;
      if (planetType === 'earth') {
        ctx.globalAlpha *= 0.56;
        ctx.beginPath();
        ctx.moveTo(-0.91, -0.3);
        ctx.bezierCurveTo(-0.64, -0.68, -0.42, -0.56, -0.18, -0.64);
        ctx.bezierCurveTo(-0.02, -0.54, -0.33, -0.46, -0.24, -0.34);
        ctx.bezierCurveTo(-0.11, -0.25, -0.29, -0.14, -0.17, -0.08);
        ctx.bezierCurveTo(0.03, 0.05, -0.37, 0.26, -0.36, 0.54);
        ctx.bezierCurveTo(-0.62, 0.4, -0.56, 0.13, -0.7, 0.06);
        ctx.bezierCurveTo(-0.88, 0.01, -0.76, -0.21, -0.91, -0.3);
        ctx.moveTo(0.22, -0.62);
        ctx.bezierCurveTo(0.49, -0.75, 0.71, -0.38, 0.96, -0.33);
        ctx.bezierCurveTo(0.89, -0.07, 0.59, -0.3, 0.56, -0.06);
        ctx.bezierCurveTo(0.47, 0.27, 0.19, 0.21, 0.26, -0.04);
        ctx.bezierCurveTo(0.05, -0.17, 0.04, -0.39, 0.22, -0.62);
        ctx.fill();
        ctx.fillStyle = 'rgba(222,254,255,0.62)';
      } else if (planetType === 'crystal') {
        ctx.globalAlpha *= 0.74;
        ctx.beginPath();
        ctx.moveTo(-0.63, -0.44); ctx.lineTo(-0.16, -0.87); ctx.lineTo(0.14, -0.17);
        ctx.lineTo(-0.36, 0.36); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(226,253,255,0.37)';
        ctx.beginPath();
        ctx.moveTo(0.14, -0.17); ctx.lineTo(0.41, -0.64); ctx.lineTo(0.94, 0.02);
        ctx.lineTo(0.39, 0.53); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(226,253,255,0.59)';
        ctx.lineWidth = 0.013;
        ctx.beginPath();
        ctx.moveTo(-0.16, -0.87); ctx.lineTo(0.14, -0.17); ctx.lineTo(0.39, 0.53); ctx.lineTo(0.02, 0.83);
        ctx.moveTo(-0.72, 0.12); ctx.lineTo(-0.36, 0.36); ctx.lineTo(0.14, -0.17); ctx.lineTo(0.87, 0.01);
        ctx.stroke();
        return;
      } else {
        ctx.globalAlpha *= 0.47;
      }
      for (var band = 0; band < 3; band++) {
        var y = -0.55 + band * 0.43;
        ctx.beginPath();
        ctx.moveTo(-1.05, y + 0.24);
        ctx.bezierCurveTo(-0.37, y + 0.34, 0.23, y - 0.25, 1.05, y - 0.24);
        ctx.bezierCurveTo(0.24, y - 0.1, -0.12, y + 0.43, -1.05, y + 0.28);
        ctx.fill();
      }
    }

    function drawExhaust(ctx, x, y, width, length, cool, reduced) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(width, length);
      ctx.fillStyle = cool ? paint.coolFlame : paint.warmFlame;
      ctx.beginPath();
      ctx.moveTo(-1, 0); ctx.quadraticCurveTo(-1.04, 0.52, 0, 1);
      ctx.quadraticCurveTo(1.04, 0.52, 1, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = cool ? '#e8ffff' : '#fff6d2';
      ctx.globalAlpha *= 0.88;
      ctx.beginPath();
      ctx.moveTo(-0.52, 0); ctx.quadraticCurveTo(-0.53, 0.28, 0, 0.55);
      ctx.quadraticCurveTo(0.53, 0.28, 0.52, 0); ctx.closePath(); ctx.fill();
      if (!reduced) {
        ctx.fillStyle = cool ? '#9df4ff' : '#ffc590';
        for (var spark = 0; spark < 4; spark++) {
          var phase = (elapsed * 2.4 + spark * 0.27 + x * 0.03 + 1) % 1;
          var drift = Math.sin(spark * 2.4 + phase * 3) * phase;
          ctx.globalAlpha = (1 - phase) * 0.65;
          ctx.fillRect(drift, 0.52 + phase, 0.19, 0.08);
        }
      }
      ctx.restore();
    }

    function drawRocketClassic(ctx) {
      // Fins.
      ctx.fillStyle = paint.classicFin;
      ctx.beginPath();
      ctx.moveTo(-13, 6);
      ctx.lineTo(-22, 18);
      ctx.lineTo(-12, 18);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(13, 6);
      ctx.lineTo(22, 18);
      ctx.lineTo(12, 18);
      ctx.closePath();
      ctx.fill();
      // Body.
      ctx.fillStyle = paint.classicHull;
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.bezierCurveTo(12, -14, 14, 2, 11, 16);
      ctx.lineTo(-11, 16);
      ctx.bezierCurveTo(-14, 2, -12, -14, 0, -26);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c7e7ff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(68,111,155,0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-11, 10); ctx.quadraticCurveTo(0, 14, 11, 10); ctx.stroke();
      ctx.fillStyle = '#235571';
      ctx.fillRect(-4, 13, 8, 2);
      // Window.
      ctx.fillStyle = paint.window;
      ctx.beginPath();
      ctx.arc(0, -6, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5477a6';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.ellipse(-2.5, -8.5, 2.2, 1.3, -0.55, 0, Math.PI * 2);
      ctx.fill();
      // Nose stripe.
      ctx.fillStyle = '#ff6b81';
      ctx.beginPath();
      ctx.arc(0, -24, 3.2, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Cartoon ship: chunky round orange body, big window, antenna.
    function drawRocketCartoon(ctx) {
      // Side pods.
      ctx.fillStyle = paint.classicFin;
      ctx.beginPath(); ctx.arc(-16, 6, 6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(16, 6, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe4b7';
      ctx.fillRect(-19, 4, 3, 2); ctx.fillRect(16, 4, 3, 2);
      // Round body.
      ctx.fillStyle = paint.cartoonHull;
      ctx.beginPath();
      ctx.ellipse(0, -2, 15, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd79b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Big window with two cute eyes.
      ctx.fillStyle = paint.window;
      ctx.beginPath(); ctx.arc(0, -6, 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5b8fd6';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#2b2b3a';
      ctx.beginPath(); ctx.arc(-3, -6, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(3, -6, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.arc(-3, -9, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff0ca';
      ctx.beginPath(); ctx.ellipse(0, 10, 4, 1.8, 0, 0, Math.PI * 2); ctx.fill();
      // Antenna.
      ctx.strokeStyle = '#d2691e';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(0, -28); ctx.stroke();
      ctx.fillStyle = '#ff6b81';
      ctx.beginPath(); ctx.arc(0, -30, 3.5, 0, Math.PI * 2); ctx.fill();
    }

    // Future starship: sleek dark delta with cyan glow accents.
    function drawRocketFuture(ctx) {
      // Swept wings.
      ctx.fillStyle = paint.futureHull;
      ctx.beginPath(); ctx.moveTo(-8, -2); ctx.lineTo(-24, 16); ctx.lineTo(-10, 16); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(24, 16); ctx.lineTo(10, 16); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#59e3ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-8, -2); ctx.lineTo(-24, 16); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(24, 16); ctx.stroke();
      // Delta body.
      ctx.fillStyle = paint.futureHull;
      ctx.beginPath();
      ctx.moveTo(0, -28);
      ctx.lineTo(11, 4);
      ctx.lineTo(9, 16);
      ctx.lineTo(-9, 16);
      ctx.lineTo(-11, 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#59e3ff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Cyan core stripe.
      ctx.fillStyle = '#8ff6ff';
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(3, -6);
      ctx.lineTo(-3, -6);
      ctx.closePath();
      ctx.fill();
      // Slit window.
      ctx.fillStyle = '#d8fbff';
      ctx.beginPath(); ctx.ellipse(0, 2, 4.5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#69c6e2';
      ctx.fillRect(-7, 10, 3, 2); ctx.fillRect(4, 10, 3, 2);
    }

    function drawShip(ctx, reduced) {
      var hitInvuln = elapsed < invulnUntil;
      var boltInvuln = elapsed < boltUntil;
      // Blink while shielded after a hit (not during lightning).
      if (!reduced && hitInvuln && !boltInvuln && Math.floor(elapsed * 12) % 2 === 0) ctx.globalAlpha = 0.64;
      ctx.save();
      ctx.translate(ship.x, ship.y);
      ctx.rotate(ship.tilt);
      var flame = reduced ? 0.8 : ship.flame;
      if (rocketType === 'cartoon') {
        drawExhaust(ctx, 0, 14, 6, 12 + flame * 10, false, reduced);
        drawRocketCartoon(ctx);
      } else if (rocketType === 'future') {
        drawExhaust(ctx, -4, 12, 3, 14 + flame * 12, true, reduced);
        drawExhaust(ctx, 4, 12, 3, 14 + flame * 12, true, reduced);
        drawRocketFuture(ctx);
      } else {
        drawExhaust(ctx, 0, 16, 8, 16 + flame * 14, false, reduced);
        drawRocketClassic(ctx);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      // Shield ring while invulnerable after a hit.
      if (hitInvuln) {
        ctx.strokeStyle = 'rgba(120, 220, 255, 0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, 32, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Golden shield while lightning-invincible.
      if (boltInvuln) {
        ctx.globalAlpha = reduced ? 0.76 : 0.76 + 0.14 * Math.sin(elapsed * 10);
        ctx.strokeStyle = '#ffd23c';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255,240,160,0.5)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, 40, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    function drawRockBody(ctx, m) {
      ctx.fillStyle = paint.meteor[m.kind] || paint.meteor.ice;
      ctx.beginPath();
      ctx.moveTo(m.pts[0][0] / m.r, m.pts[0][1] / m.r);
      for (var i = 1; i < m.pts.length; i++) ctx.lineTo(m.pts[i][0] / m.r, m.pts[i][1] / m.r);
      ctx.closePath();
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(30,20,47,0.7)';
      ctx.lineWidth = 2 / m.r;
      ctx.stroke();
      ctx.strokeStyle = m.kind === 'ice' ? 'rgba(224,252,255,0.84)' : 'rgba(255,225,187,0.7)';
      ctx.lineWidth = 1.25 / m.r;
      ctx.beginPath();
      for (var edge = 0; edge < m.pts.length; edge++) {
        var from = m.pts[edge];
        var to = m.pts[(edge + 1) % m.pts.length];
        if (from[0] + from[1] + to[0] + to[1] < 0) {
          ctx.moveTo(from[0] / m.r, from[1] / m.r);
          ctx.lineTo(to[0] / m.r, to[1] / m.r);
        }
      }
      ctx.stroke();
    }

    function drawEyes(ctx, m, kind) {
      var ex = -m.r * 0.28, ex2 = m.r * 0.28, ey = -m.r * 0.05;
      if (kind === 'fire') {
        // Angry brows.
        ctx.strokeStyle = '#2b1a08';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ex - 4, ey - 6); ctx.lineTo(ex + 4, ey - 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ex2 + 4, ey - 6); ctx.lineTo(ex2 - 4, ey - 2); ctx.stroke();
        ctx.fillStyle = '#2b1a08';
        ctx.beginPath(); ctx.arc(ex, ey + 2, m.r * 0.09, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex2, ey + 2, m.r * 0.09, 0, Math.PI * 2); ctx.fill();
        return;
      }
      if (kind === 'ice') {
        ctx.fillStyle = '#1d4e7a';
        ctx.beginPath(); ctx.arc(ex, ey, m.r * 0.09, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex2, ey, m.r * 0.09, 0, Math.PI * 2); ctx.fill();
        return;
      }
      // Rock: the usual three faces.
      ctx.fillStyle = '#2b1a08';
      if (m.face === 0) { // grumpy
        ctx.beginPath(); ctx.arc(ex, ey, m.r * 0.11, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex2, ey, m.r * 0.11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2b1a08'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ex - 4, ey - 6); ctx.lineTo(ex + 4, ey - 3); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ex2 - 4, ey - 3); ctx.lineTo(ex2 + 4, ey - 6); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, m.r * 0.35, m.r * 0.16, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      } else if (m.face === 1) { // sleepy
        ctx.strokeStyle = '#2b1a08'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ex - 4, ey); ctx.lineTo(ex + 4, ey); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ex2 - 4, ey); ctx.lineTo(ex2 + 4, ey); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, m.r * 0.28, m.r * 0.12, 0, Math.PI); ctx.stroke();
      } else { // surprised
        ctx.beginPath(); ctx.arc(ex, ey, m.r * 0.13, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex2, ey, m.r * 0.13, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(0, m.r * 0.3, m.r * 0.14, 0, Math.PI * 2); ctx.fill();
      }
    }

    function drawCrater(ctx, x, y, radius) {
      ctx.fillStyle = 'rgba(74,44,55,0.37)';
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,223,174,0.38)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, radius, Math.PI * 0.01, Math.PI * 0.73); ctx.stroke();
    }

    function drawMeteor(ctx, m, reduced) {
      ctx.save();
      ctx.translate(m.x, m.y);
      if (m.fade < 1) ctx.globalAlpha = Math.max(0, m.fade);
      ctx.rotate(m.rot);
      ctx.save();
      ctx.scale(m.r, m.r);
      if (m.kind === 'fire') {
        ctx.fillStyle = paint.fireHalo;
        ctx.fillRect(-1.5, -1.5, 3, 3);
      }
      drawRockBody(ctx, m);
      ctx.restore();
      if (m.kind === 'rock') {
        drawCrater(ctx, -m.r * 0.35, -m.r * 0.2, m.r * 0.22);
        drawCrater(ctx, m.r * 0.3, m.r * 0.35, m.r * 0.16);
        ctx.strokeStyle = 'rgba(90,61,77,0.54)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(m.r * 0.12, -m.r * 0.63);
        ctx.lineTo(m.r * 0.35, -m.r * 0.45); ctx.lineTo(m.r * 0.29, -m.r * 0.3);
        ctx.stroke();
      } else if (m.kind === 'fire') {
        // Flame tongues licking off the rock.
        ctx.fillStyle = '#ffd895';
        for (var f = 0; f < 3; f++) {
          var fx = (f - 1) * m.r * 0.45;
          var fh = m.r * (reduced ? 0.5 : 0.5 + 0.25 * Math.sin(elapsed * 9 + f * 2 + m.tw));
          ctx.beginPath();
          ctx.moveTo(fx - m.r * 0.22, -m.r * 0.55);
          ctx.quadraticCurveTo(fx, -m.r * 0.55 - fh, fx + m.r * 0.22, -m.r * 0.55);
          ctx.closePath();
          ctx.fill();
        }
      } else { // ice
        // Crystal facets.
        ctx.fillStyle = 'rgba(229,252,255,0.32)';
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, -m.r * 0.5); ctx.lineTo(-m.r * 0.45, m.r * 0.35);
        ctx.lineTo(m.r * 0.5, m.r * 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
        // Twinkling glints.
        var alpha = ctx.globalAlpha;
        ctx.globalAlpha *= reduced ? 0.68 : 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 3 + m.tw));
        ctx.fillStyle = '#ffffff';
        drawGlint(ctx, -m.r * 0.3, -m.r * 0.35, 2.2);
        ctx.globalAlpha = alpha;
      }
      drawEyes(ctx, m, m.kind);
      ctx.restore();
    }

    function drawPowerup(ctx, reduced) {
      if (!powerup) return;
      var bob = reduced ? 0 : Math.sin(elapsed * 3 + powerup.phase) * 3;
      var pulse = reduced ? 1 : 1 + 0.12 * Math.sin(elapsed * 4 + powerup.phase);
      ctx.save();
      ctx.translate(powerup.x, powerup.y + bob);
      // Glow halo.
      ctx.fillStyle = powerup.type === 'heart' ? paint.heartHalo : paint.boltHalo;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.scale(pulse, pulse);
      if (powerup.type === 'heart') {
        ctx.fillStyle = '#ff7fa5';
        heartPath(ctx, 15);
        ctx.fill();
        ctx.strokeStyle = '#d14e75';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(-5, -5, 3, 0, Math.PI * 2);
        ctx.fill();
      } else { // lightning bolt
        ctx.rotate(Math.sin(elapsed * 1.5 + powerup.phase) * 0.2);
        ctx.fillStyle = '#ffd23d';
        boltPath(ctx, 16);
        ctx.fill();
        ctx.strokeStyle = '#d18a1f';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff3c4';
        boltPath(ctx, 8);
        ctx.fill();
      }
      ctx.restore();
    }

    // Assist-mode missile: golden glow, trail, little rocket body.
    function drawMissile(ctx, reduced) {
      if (!assistMode || !missile || state !== 'playing') return;
      for (var i = 0; !reduced && i < missile.trail.length; i++) {
        var tp = missile.trail[i];
        ctx.globalAlpha = (i + 1) / missile.trail.length * 0.5;
        ctx.fillStyle = '#ffd23d';
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(missile.x, missile.y);
      ctx.rotate(missile.heading + Math.PI / 2); // missile drawn pointing up
      ctx.fillStyle = paint.missileHalo;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = paint.missileHull;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.quadraticCurveTo(4.5, -2, 3.5, 6);
      ctx.lineTo(-3.5, 6);
      ctx.quadraticCurveTo(-4.5, -2, 0, -10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff6b81';
      ctx.beginPath(); ctx.moveTo(-3.5, 2); ctx.lineTo(-7, 7); ctx.lineTo(-3.5, 7); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(3.5, 2); ctx.lineTo(7, 7); ctx.lineTo(3.5, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff9a3d';
      ctx.beginPath();
      ctx.moveTo(-2.5, 7);
      var flame = Math.random() * 4;
      ctx.lineTo(0, 7 + 7 + (reduced ? 2 : flame));
      ctx.lineTo(2.5, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Hint next to the planet: the goal is surviving the clock, not
    // steering the ship onto the planet — the planet is scenery, the
    // ship can never touch it. Small, fades out as we land. Trial too.
    function drawPlanetHint(ctx, geo) {
      if (state !== 'playing' && state !== 'landing') return;
      var fade = state === 'landing' ? Math.max(0, 1 - landingT / LAND_ZOOM) : 1;
      if (fade <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,10,40,0.7)';
      var tx = lang === 'en' ? 'Dodge the meteors — survive 30 seconds to arrive' : '躲开陨石，坚持 30 秒就能抵达';
      ctx.strokeText(tx, W / 2, geo.y + geo.r + 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tx, W / 2, geo.y + geo.r + 8);
      ctx.restore();
    }

    // Landing welcome: two greeters, a star that floats up and grows
    // into an envelope. Simple flat silhouettes, same cute style.
    function drawPerson(ctx, x, groundY, color, armUp, scale, bob) {
      ctx.save();
      ctx.translate(x, groundY + bob);
      ctx.scale(scale, scale);
      // Body: rounded capsule.
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, -13, 13, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      // Head.
      ctx.beginPath();
      ctx.arc(0, -36, 11, 0, Math.PI * 2);
      ctx.fill();
      // Face: two dot eyes + smile.
      ctx.fillStyle = '#3a2a1a';
      ctx.beginPath(); ctx.arc(-4, -37, 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(4, -37, 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3a2a1a';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, -33, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      // Arms.
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-11, -20); ctx.lineTo(-20, -28); ctx.stroke();
      if (armUp) {
        ctx.beginPath(); ctx.moveTo(11, -20); ctx.lineTo(20, -44); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(11, -20); ctx.lineTo(20, -28); ctx.stroke();
      }
      ctx.restore();
    }

    function drawWelcome(ctx, reduced) {
      if (state !== 'landing') return;
      var wt = landingT - (LAND_ZOOM + LAND_SETTLE);
      if (wt <= 0) return;
      var groundY = H - LAND_GROUND_OFFSET;
      var bobL = reduced ? 0 : Math.sin(elapsed * 3) * 2;
      var bobR = reduced ? 0 : Math.sin(elapsed * 3 + 1.2) * 2;
      var pop = reduced ? 1 : clamp(wt / 0.4, 0, 1);
      drawPerson(ctx, 66, groundY, '#ffd678', false, pop, bobL);
      drawPerson(ctx, W - 66, groundY, '#ff9fb0', true, pop, bobR);
      // The star floats out of the right greeter's raised hand.
      var st = smooth((wt - 0.5) / 1.4);
      var et = smooth((wt - 1.9) / 0.5);
      if (st > 0) {
        var hx = W - 66 + 20, hy = groundY - 44 + bobR;
        var sx = hx + (W / 2 - hx) * st;
        var sy = hy + (300 - hy) * st;
        var sr = 7 + 13 * st;
        ctx.save();
        ctx.translate(sx, sy);
        if (!reduced) ctx.rotate(elapsed * 1.2);
        ctx.globalAlpha = 1 - et;
        ctx.fillStyle = '#ffd23d';
        starPath(ctx, sr);
        ctx.fill();
        ctx.strokeStyle = '#d18a1f';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
      // ...and grows into an envelope.
      if (et > 0) {
        ctx.save();
        ctx.translate(W / 2, 300);
        if (!reduced) ctx.scale(0.6 + 0.4 * et, 0.6 + 0.4 * et);
        ctx.globalAlpha = et;
        ctx.fillStyle = '#fff8e7';
        ctx.beginPath();
        ctx.moveTo(-60, -42);
        ctx.lineTo(60, -42);
        ctx.lineTo(60, 42);
        ctx.lineTo(-60, 42);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#d9b878';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Flap.
        ctx.fillStyle = '#f3ddab';
        ctx.beginPath();
        ctx.moveTo(-60, -42);
        ctx.lineTo(60, -42);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        // Heart seal at the flap tip.
        ctx.fillStyle = '#ff6b81';
        ctx.save();
        ctx.translate(0, 2);
        ctx.scale(0.7, 0.7);
        heartPath(ctx, 13);
        ctx.fill();
        ctx.restore();
        ctx.restore();
      }
    }

    // Floating virtual joystick (v8): semi-transparent, about one
    // finger wide. Only drawn while playing — never during the landing.
    function drawJoystick(ctx) {
      if (!joy || state !== 'playing') return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(joy.ox, joy.oy, JOY_BASE_R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(joy.kx, joy.ky, JOY_KNOB_R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.30)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.stroke();
      ctx.restore();
    }

    function drawParticles(ctx, reduced) {
      ctx.lineCap = 'round';
      for (var j = 0; j < particles.length; j++) {
        var p = particles[j];
        var alpha = clamp(p.life / p.max, 0, 1);
        if (!reduced && alpha > 0.22) {
          ctx.globalAlpha = alpha * 0.55;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1 + alpha * 1.3;
          ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.lineTo(p.x, p.y); ctx.stroke();
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = !reduced && j % 4 === 0 && alpha > 0.35 ? '#fff0d7' : p.color;
        var size = 0.65 + 1.75 * alpha;
        ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
    }

    function drawFeedback(ctx, reduced) {
      if (reduced) return;
      if (shake > 0) {
        ctx.globalAlpha = clamp(shake / 0.35, 0, 1);
        ctx.fillStyle = paint.hit;
        ctx.fillRect(0, 0, W, H);
      }
      var boltFlash = boltUntil > elapsed ? clamp(1 - (elapsed + BOLT_SECONDS - boltUntil) / 0.38, 0, 1) : 0;
      var collected = Math.max(flash, boltFlash);
      if (collected > 0) {
        ctx.globalAlpha = collected;
        ctx.fillStyle = paint.pickup;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.globalAlpha = 1;
    }

    function render(ctx) {
      if (paintContext !== ctx) {
        paint = makePaint(ctx);
        paintContext = ctx;
      }
      var reduced = reduceMotion && reduceMotion();
      var geo = planetGeom();
      ctx.save();
      drawBackground(ctx, reduced);
      ctx.save();
      if (shake > 0) {
        var offsetX = rand(-4, 4);
        var offsetY = rand(-4, 4);
        var strength = clamp(shake / 0.35, 0, 1) * 0.72;
        if (!reduced) ctx.translate(offsetX * strength, offsetY * strength);
      }
      drawPlanet(ctx, geo, reduced);
      drawPlanetHint(ctx, geo);
      drawPowerup(ctx, reduced);
      for (var i = 0; i < meteors.length; i++) drawMeteor(ctx, meteors[i], reduced);
      drawParticles(ctx, reduced);
      drawWelcome(ctx, reduced);
      if (state === 'playing' || state === 'landing' || state === 'won') drawShip(ctx, reduced);
      drawMissile(ctx, reduced);
      ctx.restore();
      drawJoystick(ctx);
      drawFeedback(ctx, reduced);
      // Floating "Clear!" banner.
      if (banner) {
        var ba = clamp(banner.life / 0.5, 0, 1);
        ctx.globalAlpha = ba;
        ctx.font = 'bold 30px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(60,30,0,0.8)';
        var bannerY = H * 0.38 - (reduced ? 0 : (1.4 - banner.life) * 12);
        ctx.strokeText(banner.text, W / 2, bannerY);
        ctx.fillStyle = '#ffe27a';
        ctx.fillText(banner.text, W / 2, bannerY);
        ctx.globalAlpha = 1;
      }
      if (state === 'over') {
        ctx.fillStyle = 'rgba(10, 8, 30, 0.45)';
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }

    return {
      start: start,
      stop: stop,
      update: update,
      render: render,
      setMove: setMove,
      setTarget: setTarget,
      clearTarget: clearTarget,
      setJoystick: setJoystick,
      clearJoystick: clearJoystick,
      setSensitivity: setSensitivity,
      getState: getState,
      // Test/debug hook: read-only snapshot of the core state.
      getDebug: function () {
        return {
          state: state,
          difficulty: difficultyName,
          duration: GAME_DURATION,
          elapsed: elapsed,
          progress: progress,
          scrollY: scrollY,
          landingT: landingT,
          flash: flash,
          banner: banner ? banner.text : null,
          planetR: planetGeom().r,
          score: score,
          difficulty: difficultyName,
          elapsed: elapsed,
          distance: Math.round(shipDistance),
          spawned: spawned,
          spawnedBig: spawnedBig,
          lives: lives,
          maxLives: maxLives,
          boltUntil: boltUntil,
          powerupPlan: powerupPlan ? { heart: powerupPlan.heart, bolt: powerupPlan.bolt } : null,
          powerupSpawned: { heart: powerupSpawned.heart, bolt: powerupSpawned.bolt },
          powerupCollected: { heart: powerupCollected.heart, bolt: powerupCollected.bolt },
          assistMode: assistMode,
          missile: missile ? { x: missile.x, y: missile.y, mode: missile.mode, angle: missile.angle } : null,
          appearance: {
            rocket: rocketType,
            background: backgroundType,
            planet: planetType,
            bgStops: BG_PALETTES[backgroundType].stops,
            planetColors: PLANET_PALETTES[planetType]
          },
          ship: { x: ship.x, y: ship.y },
          joy: joy ? { ox: joy.ox, oy: joy.oy, kx: joy.kx, ky: joy.ky } : null,
          joySensitivity: joySensitivity,
          meteors: meteors.map(function (m) {
            return { x: m.x, y: m.y, r: m.r, vy: m.vy, rot: m.rot, kind: m.kind, frag: !!m.frag, grace: m.grace };
          }),
          powerup: powerup ? { type: powerup.type, x: powerup.x, y: powerup.y } : null
        };
      },
      // Test/debug hooks: force-spawn entities and jump progress.
      debugSetInvuln: function (seconds) {
        invulnUntil = elapsed + seconds;
      },
      // Test/debug hooks: force-spawn entities and jump progress.
      debugSpawnMeteor: function (props) {
        props = props || {};
        var r = props.r || 30;
        var m = makeMeteor(
          props.x === undefined ? W / 2 : props.x,
          props.y === undefined ? 100 : props.y,
          props.vx || 0, props.vy || 80, r,
          props.kind || 'rock', !!props.frag
        );
        if (props.grace !== undefined) m.grace = props.grace;
        meteors.push(m);
        return m;
      },
      debugSpawnPowerup: function (type, x, y) {
        powerup = {
          type: type || 'heart',
          x: x === undefined ? W / 2 : x,
          baseX: x === undefined ? W / 2 : x,
          y: y === undefined ? 200 : y,
          phase: 0, r: 17, vy: 46
        };
        return powerup;
      },
      debugSetProgress: function (p) {
        progress = clamp(p, 0, 100);
        approach = progress / 100;
      }
    };
  }

  var api = { createGame: createGame, DIFFICULTY: DIFFICULTY };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api; // Node / CommonJS (also how Mini Program modules load)
  }
  global.StarshipGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
