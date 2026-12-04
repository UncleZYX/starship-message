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
 * Gameplay (v2):
 *   - Parallax scrolling starfield: 3 star layers + drifting nebulae,
 *     scrolling down as the ship flies forward, faster near the end.
 *   - Three meteor kinds: rock (craters), fire (flame, x1.25 speed),
 *     ice (crystal, x0.85 speed, slightly bigger). Big meteors (>= 26)
 *     that hit each other outside the ship's safety radius shatter
 *     into 2-3 small meteors that keep falling and can hit the ship.
 *   - Lucky star / heart powerups: clear every meteor on screen.
 *   - The target planet grows from far away (18px) to near (120px),
 *     then a landing sequence: zoom in, touchdown, two greeters,
 *     a star that grows into an envelope, then the letter screen.
 */
(function (global) {
  'use strict';

  /* Difficulty table: spawn rate, meteor speed, ship speed, trip length,
   * and how often a spawned meteor is big (radius >= 26, can shatter).
   * Higher difficulty = more/faster meteors, slightly slower ship,
   * longer trip, more big meteors.
   */
  var DIFFICULTY = {
    easy:      { spawnMs: 950, speedMin: 60,  speedMax: 115, shipSpeed: 350, sizeMin: 16, sizeMax: 30, duration: 45, bigChance: 0.10 },
    medium:    { spawnMs: 680, speedMin: 90,  speedMax: 155, shipSpeed: 330, sizeMin: 16, sizeMax: 34, duration: 55, bigChance: 0.18 },
    hard:      { spawnMs: 470, speedMin: 125, speedMax: 205, shipSpeed: 310, sizeMin: 15, sizeMax: 38, duration: 65, bigChance: 0.28 },
    challenge: { spawnMs: 320, speedMin: 165, speedMax: 265, shipSpeed: 285, sizeMin: 14, sizeMax: 42, duration: 75, bigChance: 0.38 }
  };

  var MAX_LIVES = 3;
  var INVULN_SECONDS = 1.6;
  var SHATTER_MIN_R = 26;    // only meteors this big can shatter
  var SAFE_RADIUS = 120;     // no shattering within this of the ship
  var MAX_BIG_ALIVE = 5;     // cap on big meteors alive at once
  var MAX_PARTICLES = 300;
  var POWERUP_MIN_S = 18;    // lucky item spawn interval range
  var POWERUP_MAX_S = 30;
  var POWERUP_BONUS = 150;
  var LAND_ZOOM = 1.5;       // planet grows, ship descends
  var LAND_SETTLE = 0.6;     // ship on the ground, dust settles
  var LAND_WELCOME = 2.4;    // greeters + star grows into envelope
  var LAND_GROUND_OFFSET = 74; // ground line sits at H - 74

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

  function createGame(opts) {
    opts = opts || {};
    var W = opts.width || 420;
    var H = opts.height || 640;
    var cfg = DIFFICULTY[opts.difficulty] || DIFFICULTY.medium;
    var lang = opts.lang === 'en' ? 'en' : 'zh';
    var cb = opts.callbacks || {};

    var state = 'idle'; // idle | playing | landing | won | over
    var elapsed = 0;
    var progress = 0;   // 0..100, distance to the target planet
    var score = 0;
    var dodged = 0;
    var bonus = 0;
    var spawned = 0;    // meteors spawned (debug stats)
    var spawnedBig = 0; // big meteors spawned (debug stats)
    var lives = MAX_LIVES;
    var spawnTimer = 0;
    var invulnUntil = 0;
    var shake = 0;
    var scrollY = 0;    // total background scroll distance (test hook)

    var ship = { x: W / 2, y: H - 90, r: 20, tilt: 0, flame: 0 };
    var move = { x: 0, y: 0 };       // keyboard velocity -1..1
    var target = null;               // drag target {x, y} or null
    var meteors = [];
    var particles = [];
    var powerup = null;              // {type:'star'|'heart', x, y, ...}
    var powerupTimer = rand(POWERUP_MIN_S, POWERUP_MAX_S);
    var flash = 0;                   // full-screen flash 0..1 (powerup clear)
    var banner = null;               // {text, life, max} floating notice
    var landingT = 0;
    var landedDust = false;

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

    function emitHud() {
      if (cb.onHud) cb.onHud({ lives: lives, score: score, progress: progress, dodged: dodged });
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

    function spawnPowerup() {
      var type = Math.random() < 0.6 ? 'star' : 'heart';
      var x = rand(50, W - 50);
      powerup = { type: type, x: x, baseX: x, y: -24, phase: rand(0, Math.PI * 2), r: 17, vy: 46 };
    }

    function collectPowerup() {
      var cleared = meteors.length;
      for (var i = 0; i < meteors.length; i++) {
        var m = meteors[i];
        burst(m.x, m.y, m.kind === 'fire' ? '#ff9a3d' : m.kind === 'ice' ? '#bfe6ff' : '#c9a06a');
      }
      meteors = [];
      bonus += POWERUP_BONUS;
      flash = 1;
      banner = { text: lang === 'en' ? 'Clear!' : '全清！', life: 1.4, max: 1.4 };
      powerup = null;
      powerupTimer = rand(POWERUP_MIN_S, POWERUP_MAX_S);
      if (cb.onClear) cb.onClear({ cleared: cleared, bonus: POWERUP_BONUS });
      emitHud();
    }

    function hitMeteor(m) {
      lives -= 1;
      invulnUntil = elapsed + INVULN_SECONDS;
      shake = 0.35;
      burst(ship.x, ship.y, '#ffb347');
      burst(m.x, m.y, '#c9a06a');
      if (cb.onHit) cb.onHit(lives);
      if (lives <= 0) {
        state = 'over';
        burst(ship.x, ship.y, '#ff6b6b');
        if (cb.onGameOver) cb.onGameOver({ score: score, dodged: dodged });
      }
    }

    function start() {
      state = 'playing';
      elapsed = 0;
      progress = 0;
      score = 0;
      dodged = 0;
      bonus = 0;
      spawned = 0;
      spawnedBig = 0;
      lives = MAX_LIVES;
      spawnTimer = 0.4;
      invulnUntil = 0;
      shake = 0;
      scrollY = 0;
      meteors = [];
      particles = [];
      powerup = null;
      powerupTimer = rand(POWERUP_MIN_S, POWERUP_MAX_S);
      flash = 0;
      banner = null;
      landingT = 0;
      landedDust = false;
      scatterStars();
      ship.x = W / 2;
      ship.y = H - 90;
      ship.tilt = 0;
      target = null;
      move.x = 0; move.y = 0;
      emitHud();
    }

    function stop() { state = 'idle'; }

    function setMove(x, y) { move.x = clamp(x, -1, 1); move.y = clamp(y, -1, 1); }
    function setTarget(x, y) { target = { x: clamp(x, 20, W - 20), y: clamp(y, 40, H - 30) }; }
    function clearTarget() { target = null; }
    function getState() {
      return { state: state, lives: lives, score: score, progress: progress, dodged: dodged };
    }

    function planetGeom() {
      if (state === 'landing' || state === 'won') {
        var lp = smooth(landingT / LAND_ZOOM);
        var r = 120 + (380 - 120) * lp;
        var groundY = H - LAND_GROUND_OFFSET;
        return { r: r, x: W / 2, y: groundY + r, ring: 1 - lp, flag: 1 - lp, ground: lp };
      }
      var pr = progress / 100;
      return { r: 18 + 102 * pr, x: W / 2, y: 56 + 44 * pr, ring: 1, flag: 1, ground: 0 };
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

      // --- progress: the trip to the planet ---
      progress += (dt / cfg.duration) * 100;
      if (progress >= 100) {
        progress = 100;
        state = 'landing';
        landingT = 0;
        landedDust = false;
        powerup = null;
        emitHud();
        return;
      }

      // --- ship movement: drag target wins, else keyboard velocity ---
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
      ship.flame = 0.6 + Math.random() * 0.4;

      // --- spawn meteors ---
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnMeteor();
        spawnTimer = cfg.spawnMs / 1000 * rand(0.75, 1.25);
      }

      // --- lucky item: one at a time, every 18-30s ---
      powerupTimer -= dt;
      if (powerupTimer <= 0 && !powerup) {
        spawnPowerup();
        powerupTimer = rand(POWERUP_MIN_S, POWERUP_MAX_S);
      }
      if (powerup) {
        powerup.y += powerup.vy * dt;
        powerup.x = powerup.baseX + Math.sin(elapsed * 1.8 + powerup.phase) * 26;
        if (powerup.y > H + 30) {
          powerup = null;
          powerupTimer = rand(POWERUP_MIN_S, POWERUP_MAX_S);
        } else {
          var pdx = powerup.x - ship.x;
          var pdy = powerup.y - ship.y;
          var prr = powerup.r + ship.r;
          if (pdx * pdx + pdy * pdy < prr * prr) collectPowerup();
        }
      }

      // --- move meteors, cull, collide ---
      var invuln = elapsed < invulnUntil;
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
        if (!invuln && m.grace <= 0) {
          var ddx = m.x - ship.x;
          var ddy = m.y - ship.y;
          var rr = m.r * 0.85 + ship.r * 0.8;
          if (ddx * ddx + ddy * ddy < rr * rr) {
            meteors.splice(i, 1);
            hitMeteor(m);
            if (state !== 'playing') break;
          }
        }
      }
      if (state !== 'playing') return;

      // --- big meteors shatter each other (outside the safety radius) ---
      checkMeteorCollisions();

      updateParticles(dt);
      score = Math.floor(progress * 10) + dodged * 5 + bonus;
      emitHud();
    }

    function updateLanding(dt) {
      dt = Math.min(dt, 0.05);
      elapsed += dt;
      if (shake > 0) shake -= dt;
      landingT += dt;
      var lp = smooth(landingT / LAND_ZOOM);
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
        score = Math.floor(progress * 10) + dodged * 5 + bonus;
        emitHud();
        if (cb.onWin) cb.onWin({ score: score, dodged: dodged });
      }
    }

    function update(dt) {
      if (state === 'playing') updatePlaying(dt);
      else if (state === 'landing') updateLanding(dt);
    }

    /* ---------------- drawing ---------------- */
    function drawBackground(ctx) {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#1b1040');
      g.addColorStop(0.55, '#2a1a5e');
      g.addColorStop(1, '#0d2b4d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // Nebulae: soft distant clouds.
      for (var n = 0; n < nebulae.length; n++) {
        var nb = nebulae[n];
        ctx.globalAlpha = 0.10;
        ctx.fillStyle = 'rgb(' + nb.color + ')';
        ctx.beginPath();
        ctx.ellipse(nb.x, nb.y, nb.rx, nb.ry, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      // Parallax stars.
      for (var l = 0; l < starLayers.length; l++) {
        var layer = starLayers[l];
        for (var i = 0; i < layer.stars.length; i++) {
          var s = layer.stars[i];
          var a = (0.35 + 0.65 * Math.abs(Math.sin(elapsed * 1.5 + s.tw))) * layer.alpha;
          ctx.globalAlpha = a;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawPlanet(ctx) {
      var geo = planetGeom();
      var px = geo.x, py = geo.y, r = geo.r;
      var g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.1, px, py, r);
      g.addColorStop(0, '#b8f3c8');
      g.addColorStop(0.5, '#4ecb7d');
      g.addColorStop(1, '#1d8a4c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      // Ground patches, visible as the planet fills the bottom of the screen.
      if (geo.ground > 0) {
        ctx.globalAlpha = 0.22 * geo.ground;
        ctx.fillStyle = '#14663a';
        ctx.beginPath(); ctx.ellipse(px - 110, py - r + 46, 46, 14, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(px + 120, py - r + 70, 60, 18, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(px + 10, py - r + 96, 34, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      // Ring + flag fade away as we land.
      if (geo.ring > 0.02) {
        ctx.globalAlpha = geo.ring;
        ctx.strokeStyle = 'rgba(255, 214, 120, 0.9)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(px, py, r * 1.55, r * 0.38, -0.25, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (geo.flag > 0.02) {
        ctx.globalAlpha = geo.flag;
        ctx.fillStyle = '#ffd678';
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

    function drawShip(ctx) {
      var invuln = elapsed < invulnUntil;
      // Blink while shielded.
      if (invuln && Math.floor(elapsed * 12) % 2 === 0) return;
      ctx.save();
      ctx.translate(ship.x, ship.y);
      ctx.rotate(ship.tilt);
      // Engine flame.
      var fl = 16 + ship.flame * 14;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-8, 16);
      ctx.lineTo(0, 16 + fl);
      ctx.lineTo(8, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath();
      ctx.moveTo(-4.5, 16);
      ctx.lineTo(0, 16 + fl * 0.55);
      ctx.lineTo(4.5, 16);
      ctx.closePath();
      ctx.fill();
      // Fins.
      ctx.fillStyle = '#ff6b81';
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
      var bg = ctx.createLinearGradient(0, -24, 0, 18);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#cfe8ff');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.bezierCurveTo(12, -14, 14, 2, 11, 16);
      ctx.lineTo(-11, 16);
      ctx.bezierCurveTo(-14, 2, -12, -14, 0, -26);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#7fb6e8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Window.
      ctx.fillStyle = '#9fd8ff';
      ctx.beginPath();
      ctx.arc(0, -6, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5b8fd6';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(-2.5, -8.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
      // Nose stripe.
      ctx.fillStyle = '#ff6b81';
      ctx.beginPath();
      ctx.arc(0, -24, 3.2, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // Shield ring while invulnerable.
      if (invuln) {
        ctx.strokeStyle = 'rgba(120, 220, 255, 0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, 32, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    function drawRockBody(ctx, m, fill) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(m.pts[0][0], m.pts[0][1]);
      for (var i = 1; i < m.pts.length; i++) ctx.lineTo(m.pts[i][0], m.pts[i][1]);
      ctx.closePath();
      ctx.fill();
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

    function drawMeteor(ctx, m) {
      ctx.save();
      ctx.translate(m.x, m.y);
      if (m.fade < 1) ctx.globalAlpha = Math.max(0, m.fade);
      if (m.kind === 'fire') {
        // Warm glow halo.
        var halo = ctx.createRadialGradient(0, 0, m.r * 0.4, 0, 0, m.r * 1.5);
        halo.addColorStop(0, 'rgba(255,140,50,0.45)');
        halo.addColorStop(1, 'rgba(255,140,50,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, m.r * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.rotate(m.rot);
      if (m.kind === 'rock') {
        var shades = ['#b08954', '#a07a4e', '#8f6b42'];
        drawRockBody(ctx, m, shades[m.hue % 3]);
        ctx.strokeStyle = 'rgba(60, 35, 15, 0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Craters.
        ctx.fillStyle = 'rgba(70, 45, 20, 0.4)';
        ctx.beginPath(); ctx.arc(-m.r * 0.35, -m.r * 0.2, m.r * 0.22, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(m.r * 0.3, m.r * 0.35, m.r * 0.16, 0, Math.PI * 2); ctx.fill();
      } else if (m.kind === 'fire') {
        var fg = ctx.createLinearGradient(-m.r, -m.r, m.r, m.r);
        fg.addColorStop(0, '#ff7a2f');
        fg.addColorStop(0.6, '#e8442e');
        fg.addColorStop(1, '#8f1d12');
        drawRockBody(ctx, m, fg);
        ctx.strokeStyle = 'rgba(90, 15, 5, 0.6)';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Flame tongues licking off the rock.
        ctx.fillStyle = '#ffd23d';
        for (var f = 0; f < 3; f++) {
          var fx = (f - 1) * m.r * 0.45;
          var fh = m.r * (0.5 + 0.25 * Math.sin(elapsed * 9 + f * 2 + m.tw));
          ctx.beginPath();
          ctx.moveTo(fx - m.r * 0.22, -m.r * 0.55);
          ctx.quadraticCurveTo(fx, -m.r * 0.55 - fh, fx + m.r * 0.22, -m.r * 0.55);
          ctx.closePath();
          ctx.fill();
        }
      } else { // ice
        var ig = ctx.createLinearGradient(-m.r, -m.r, m.r, m.r);
        ig.addColorStop(0, '#eaf7ff');
        ig.addColorStop(0.55, '#a8d4f0');
        ig.addColorStop(1, '#5f9fd0');
        drawRockBody(ctx, m, ig);
        ctx.strokeStyle = 'rgba(30, 80, 140, 0.6)';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Crystal facets.
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, -m.r * 0.5); ctx.lineTo(-m.r * 0.45, m.r * 0.35); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -m.r * 0.5); ctx.lineTo(m.r * 0.5, m.r * 0.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-m.r * 0.45, m.r * 0.35); ctx.lineTo(m.r * 0.5, m.r * 0.2); ctx.stroke();
        // Twinkling glints.
        var tw = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 3 + m.tw));
        ctx.globalAlpha = tw * (m.fade < 1 ? m.fade : 1);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(-m.r * 0.3, -m.r * 0.35, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(m.r * 0.35, m.r * 0.1, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = m.fade < 1 ? m.fade : 1;
      }
      drawEyes(ctx, m, m.kind);
      ctx.restore();
    }

    function drawPowerup(ctx) {
      if (!powerup) return;
      var bob = Math.sin(elapsed * 3 + powerup.phase) * 3;
      var pulse = 1 + 0.12 * Math.sin(elapsed * 4 + powerup.phase);
      ctx.save();
      ctx.translate(powerup.x, powerup.y + bob);
      // Glow halo.
      var halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
      halo.addColorStop(0, powerup.type === 'star' ? 'rgba(255,214,120,0.55)' : 'rgba(255,150,180,0.55)');
      halo.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.scale(pulse, pulse);
      if (powerup.type === 'star') {
        ctx.rotate(Math.sin(elapsed * 1.5 + powerup.phase) * 0.35);
        ctx.fillStyle = '#ffd23d';
        starPath(ctx, 16);
        ctx.fill();
        ctx.strokeStyle = '#d18a1f';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff3c4';
        starPath(ctx, 7);
        ctx.fill();
      } else {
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
      }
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

    function drawWelcome(ctx) {
      if (state !== 'landing') return;
      var wt = landingT - (LAND_ZOOM + LAND_SETTLE);
      if (wt <= 0) return;
      var groundY = H - LAND_GROUND_OFFSET;
      var bobL = Math.sin(elapsed * 3) * 2;
      var bobR = Math.sin(elapsed * 3 + 1.2) * 2;
      var pop = clamp(wt / 0.4, 0, 1);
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
        ctx.rotate(elapsed * 1.2);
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
        ctx.scale(0.6 + 0.4 * et, 0.6 + 0.4 * et);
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

    function render(ctx) {
      ctx.save();
      if (shake > 0) {
        ctx.translate(rand(-4, 4), rand(-4, 4));
      }
      drawBackground(ctx);
      drawPlanet(ctx);
      drawPowerup(ctx);
      for (var i = 0; i < meteors.length; i++) drawMeteor(ctx, meteors[i]);
      for (var j = 0; j < particles.length; j++) {
        var p = particles[j];
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      drawWelcome(ctx);
      if (state === 'playing' || state === 'landing' || state === 'won') drawShip(ctx);
      // Powerup clear flash.
      if (flash > 0) {
        ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.5) + ')';
        ctx.fillRect(0, 0, W, H);
      }
      // Floating "Clear!" banner.
      if (banner) {
        var ba = clamp(banner.life / 0.5, 0, 1);
        ctx.globalAlpha = ba;
        ctx.font = 'bold 30px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(60,30,0,0.8)';
        ctx.strokeText(banner.text, W / 2, H * 0.38 - (1.4 - banner.life) * 12);
        ctx.fillStyle = '#ffe27a';
        ctx.fillText(banner.text, W / 2, H * 0.38 - (1.4 - banner.life) * 12);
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
      getState: getState,
      // Test/debug hook: read-only snapshot of the core state.
      getDebug: function () {
        return {
          state: state,
          progress: progress,
          scrollY: scrollY,
          landingT: landingT,
          flash: flash,
          banner: banner ? banner.text : null,
          planetR: planetGeom().r,
          score: score,
          spawned: spawned,
          spawnedBig: spawnedBig,
          ship: { x: ship.x, y: ship.y },
          meteors: meteors.map(function (m) {
            return { x: m.x, y: m.y, r: m.r, vy: m.vy, rot: m.rot, kind: m.kind, frag: !!m.frag, grace: m.grace };
          }),
          powerup: powerup ? { type: powerup.type, x: powerup.x, y: powerup.y } : null
        };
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
          type: type || 'star',
          x: x === undefined ? W / 2 : x,
          baseX: x === undefined ? W / 2 : x,
          y: y === undefined ? 200 : y,
          phase: 0, r: 17, vy: 46
        };
        return powerup;
      },
      debugSetProgress: function (p) {
        progress = clamp(p, 0, 100);
      }
    };
  }

  var api = { createGame: createGame, DIFFICULTY: DIFFICULTY };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api; // Node / CommonJS (also how Mini Program modules load)
  }
  global.StarshipGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
