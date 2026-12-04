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
 *     width: 420, height: 640, difficulty: 'medium',
 *     callbacks: { onWin: fn, onGameOver: fn, onHud: fn, onHit: fn }
 *   });
 *   game.start();
 *   // each animation frame (driven by the UI layer):
 *   game.update(dtSeconds);
 *   game.render(ctx);   // ctx is a 2d context pre-scaled to logical coords
 */
(function (global) {
  'use strict';

  /* Difficulty table: spawn rate, meteor speed, ship speed, trip length.
   * Higher difficulty = more/faster meteors, slightly slower ship, longer trip.
   */
  var DIFFICULTY = {
    easy:      { spawnMs: 950, speedMin: 60,  speedMax: 115, shipSpeed: 350, sizeMin: 16, sizeMax: 30, duration: 45 },
    medium:    { spawnMs: 680, speedMin: 90,  speedMax: 155, shipSpeed: 330, sizeMin: 16, sizeMax: 34, duration: 55 },
    hard:      { spawnMs: 470, speedMin: 125, speedMax: 205, shipSpeed: 310, sizeMin: 15, sizeMax: 38, duration: 65 },
    challenge: { spawnMs: 320, speedMin: 165, speedMax: 265, shipSpeed: 285, sizeMin: 14, sizeMax: 42, duration: 75 }
  };

  var MAX_LIVES = 3;
  var INVULN_SECONDS = 1.6;

  function rand(min, max) { return min + Math.random() * (max - min); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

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

  function createGame(opts) {
    opts = opts || {};
    var W = opts.width || 420;
    var H = opts.height || 640;
    var cfg = DIFFICULTY[opts.difficulty] || DIFFICULTY.medium;
    var cb = opts.callbacks || {};

    var state = 'idle'; // idle | playing | won | over
    var elapsed = 0;
    var progress = 0;   // 0..100, distance to the target planet
    var score = 0;
    var dodged = 0;
    var lives = MAX_LIVES;
    var spawnTimer = 0;
    var invulnUntil = 0;
    var shake = 0;

    var ship = { x: W / 2, y: H - 90, r: 20, tilt: 0, flame: 0 };
    var move = { x: 0, y: 0 };       // keyboard velocity -1..1
    var target = null;               // drag target {x, y} or null
    var meteors = [];
    var particles = [];
    var stars = [];
    for (var i = 0; i < 70; i++) {
      stars.push({ x: Math.random() * W, y: Math.random() * H, r: rand(0.6, 2.0), tw: rand(0, Math.PI * 2) });
    }

    function emitHud() {
      if (cb.onHud) cb.onHud({ lives: lives, score: score, progress: progress, dodged: dodged });
    }

    function spawnMeteor() {
      var r = rand(cfg.sizeMin, cfg.sizeMax);
      meteors.push({
        x: rand(r, W - r),
        y: -r - 10,
        vx: rand(-45, 45),
        vy: rand(cfg.speedMin, cfg.speedMax),
        r: r,
        rot: rand(0, Math.PI * 2),
        vr: rand(-1.6, 1.6),
        pts: makeRockPoints(r),
        face: Math.floor(Math.random() * 3), // 0 grumpy, 1 sleepy, 2 surprised
        hue: Math.floor(rand(0, 3))
      });
    }

    function burst(x, y, color) {
      for (var i = 0; i < 14; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = rand(40, 180);
        particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.3, 0.7), max: 0.7, color: color });
      }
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
      lives = MAX_LIVES;
      spawnTimer = 0.4;
      invulnUntil = 0;
      shake = 0;
      meteors = [];
      particles = [];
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

    function update(dt) {
      if (state !== 'playing') return;
      dt = Math.min(dt, 0.05);
      elapsed += dt;
      if (shake > 0) shake -= dt;

      // --- progress: the trip to the planet ---
      progress += (dt / cfg.duration) * 100;
      if (progress >= 100) {
        progress = 100;
        score = Math.floor(progress * 10) + dodged * 5;
        state = 'won';
        emitHud();
        if (cb.onWin) cb.onWin({ score: score, dodged: dodged });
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

      // --- move meteors, cull, collide ---
      var invuln = elapsed < invulnUntil;
      for (var i = meteors.length - 1; i >= 0; i--) {
        var m = meteors[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.rot += m.vr * dt;
        if (m.y - m.r > H + 20 || m.x < -80 || m.x > W + 80) {
          if (m.y - m.r > H + 20) dodged += 1;
          meteors.splice(i, 1);
          continue;
        }
        if (!invuln) {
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

      // --- particles ---
      for (var j = particles.length - 1; j >= 0; j--) {
        var p = particles[j];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.life <= 0) particles.splice(j, 1);
      }

      score = Math.floor(progress * 10) + dodged * 5;
      emitHud();
    }

    /* ---------------- drawing ---------------- */
    function drawBackground(ctx) {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#1b1040');
      g.addColorStop(0.55, '#2a1a5e');
      g.addColorStop(1, '#0d2b4d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var a = 0.35 + 0.65 * Math.abs(Math.sin(elapsed * 1.5 + s.tw));
        ctx.globalAlpha = a;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function drawPlanet(ctx) {
      // The destination grows closer as progress rises.
      var pr = progress / 100;
      var r = 24 + pr * 44;
      var px = W / 2;
      var py = 62 + pr * 26;
      var g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.1, px, py, r);
      g.addColorStop(0, '#b8f3c8');
      g.addColorStop(0.5, '#4ecb7d');
      g.addColorStop(1, '#1d8a4c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      // Ring.
      ctx.strokeStyle = 'rgba(255, 214, 120, 0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.55, r * 0.38, -0.25, 0, Math.PI * 2);
      ctx.stroke();
      // Little flag on the planet.
      ctx.fillStyle = '#ffd678';
      ctx.fillRect(px + r * 0.45, py - r * 0.9, 3, 14);
      ctx.beginPath();
      ctx.moveTo(px + r * 0.45 + 3, py - r * 0.9);
      ctx.lineTo(px + r * 0.45 + 16, py - r * 0.9 + 4);
      ctx.lineTo(px + r * 0.45 + 3, py - r * 0.9 + 9);
      ctx.closePath();
      ctx.fill();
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

    function drawMeteor(ctx, m) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.rot);
      var shades = ['#b08954', '#a07a4e', '#8f6b42'];
      ctx.fillStyle = shades[m.hue % 3];
      ctx.beginPath();
      ctx.moveTo(m.pts[0][0], m.pts[0][1]);
      for (var i = 1; i < m.pts.length; i++) ctx.lineTo(m.pts[i][0], m.pts[i][1]);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(60, 35, 15, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Craters.
      ctx.fillStyle = 'rgba(70, 45, 20, 0.4)';
      ctx.beginPath(); ctx.arc(-m.r * 0.35, -m.r * 0.2, m.r * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(m.r * 0.3, m.r * 0.35, m.r * 0.16, 0, Math.PI * 2); ctx.fill();
      // Face — meteors have personality.
      var ex = -m.r * 0.28, ex2 = m.r * 0.28, ey = -m.r * 0.05;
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
      ctx.restore();
    }

    function render(ctx) {
      ctx.save();
      if (shake > 0) {
        ctx.translate(rand(-4, 4), rand(-4, 4));
      }
      drawBackground(ctx);
      drawPlanet(ctx);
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
      if (state === 'playing' || state === 'won') drawShip(ctx);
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
      // Test/debug hook: read-only snapshot of ship + meteor positions.
      getDebug: function () {
        return {
          ship: { x: ship.x, y: ship.y },
          meteors: meteors.map(function (m) { return { x: m.x, y: m.y, r: m.r, vy: m.vy }; })
        };
      }
    };
  }

  var api = { createGame: createGame, DIFFICULTY: DIFFICULTY };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api; // Node / CommonJS (also how Mini Program modules load)
  }
  global.StarshipGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
