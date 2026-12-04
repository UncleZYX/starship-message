/* ui.js — DOM UI layer for 星语飞船 (Starship Message).
 *
 * Owns everything the browser DOM touches: screens, forms, i18n,
 * input events, the animation loop driver, and HUD updates. It talks
 * to the game core (game.js) only through createGame()'s small
 * interface, and to the platform only through StarshipAdapters.
 * For a future WeChat Mini Program port this file is replaced by
 * Mini Program pages (WXML/WXSS) driving the same game.js core.
 */
(function () {
  'use strict';

  var A = window.StarshipAdapters;
  var LOGICAL_W = 420;
  var LOGICAL_H = 640;

  /* ---------------- i18n ---------------- */
  var I18N = {
    zh: {
      title: '星语飞船',
      subtitle: '躲开陨石，飞向目标星球，读出那封写给你的信。',
      createGame: '创建游戏',
      enterCode: '输入邀请码',
      langBtn: 'English',
      createTitle: '创建你的星语飞船',
      yourMessage: '想说的话（通关后对方会看到）',
      messagePh: '在这里写下你想说的话……',
      difficulty: '通关难度',
      easy: '简单', medium: '中等', hard: '困难', challenge: '挑战',
      unlockAt: '解锁时间（可选，留空=马上可玩）',
      createBtn: '生成邀请码',
      messageRequired: '请先写下想说的话。',
      createFailed: '创建失败，请稍后再试。',
      yourCode: '你的邀请码',
      codeHint: '把邀请码或链接发给对方，对方通关后就能看到你的信。',
      copyCode: '复制邀请码',
      copyLink: '复制链接',
      copied: '已复制！',
      playMine: '试玩我的游戏',
      backHome: '返回首页',
      enterTitle: '输入邀请码',
      codePh: '例如：K7M2Q9',
      codeLengthHint: '邀请码为 6 位字符。没有邀请码？输入 000000 可直接选难度试玩。',
      trialTitle: '选择难度试玩',
      trialHint: '试玩模式：通关后没有信件，想写信就创建一个自己的游戏吧。',
      trialLetter: '恭喜你抵达了目标星球！\n\n这只是一次试玩，没有信件等着你。\n\n但你可以建一颗星、发给你想给的人：写下一段话，生成一个邀请码，对方通关后就能读到你的信。',
      createYourOwn: '创建我的游戏',
      startBtn: '开始游戏',
      codeNotFound: '邀请码不存在，请检查后重试。',
      loadFailed: '加载失败，请检查网络后重试。',
      lockedTitle: '这封信还没到解锁时间',
      lockedHint: '对方设定了这封信的解锁时间，倒计时结束后才能启程。',
      unlockIn: '距离解锁还有',
      playNow: '现在启程',
      lives: '生命',
      score: '分数',
      progress: '前往目标星球',
      gameOver: '飞船坠毁了……',
      yourScore: '你的分数',
      retry: '再飞一次',
      winTitle: '你抵达了目标星球！',
      letterFrom: '来自创建者的一封信',
      fromCreator: '—— 来自创建者',
      playAgain: '再玩一次',
      musicOn: '音乐：开',
      musicOff: '音乐：关',
      howTo: '拖动飞船或用方向键 / WASD 移动，躲开陨石！',
      codeLabel: '邀请码',
      days: '天', hours: '时', minutes: '分', seconds: '秒'
    },
    en: {
      title: 'Starship Message',
      subtitle: 'Dodge the meteors, reach the target planet, and read the letter written for you.',
      createGame: 'Create a Game',
      enterCode: 'Enter Invite Code',
      langBtn: '中文',
      createTitle: 'Create your Starship Message',
      yourMessage: 'Your message (shown when they win)',
      messagePh: 'Write what you want to say…',
      difficulty: 'Difficulty',
      easy: 'Easy', medium: 'Medium', hard: 'Hard', challenge: 'Challenge',
      unlockAt: 'Unlock time (optional — leave empty to play now)',
      createBtn: 'Generate Invite Code',
      messageRequired: 'Please write your message first.',
      createFailed: 'Could not create the game. Please try again.',
      yourCode: 'Your Invite Code',
      codeHint: 'Send the code or link to them — after they win, they will see your letter.',
      copyCode: 'Copy Code',
      copyLink: 'Copy Link',
      copied: 'Copied!',
      playMine: 'Play My Game',
      backHome: 'Back to Home',
      enterTitle: 'Enter Invite Code',
      codePh: 'e.g. K7M2Q9',
      codeLengthHint: 'Codes are 6 characters. No code? Enter 000000 to pick a difficulty and try it out.',
      trialTitle: 'Pick a Difficulty to Try',
      trialHint: 'Trial mode: no letter at the end — create your own game to write one.',
      trialLetter: 'You made it to the target planet!\n\nThis was just a trial run — no letter was waiting for you.\n\nBut you can build a star of your own and send it to someone: write a message, get an invite code, and they will read your letter when they win.',
      createYourOwn: 'Create My Game',
      startBtn: 'Start Game',
      codeNotFound: 'Code not found. Please check and try again.',
      loadFailed: 'Could not load the game. Please check your connection.',
      lockedTitle: 'This letter is not unlocked yet',
      lockedHint: 'The creator set an unlock time. You can set off once the countdown ends.',
      unlockIn: 'Unlocks in',
      playNow: 'Set Off Now',
      lives: 'Lives',
      score: 'Score',
      progress: 'To the target planet',
      gameOver: 'Your ship was destroyed…',
      yourScore: 'Your score',
      retry: 'Fly Again',
      winTitle: 'You reached the target planet!',
      letterFrom: 'A letter from the creator',
      fromCreator: '— From the creator',
      playAgain: 'Play Again',
      musicOn: 'Music: On',
      musicOff: 'Music: Off',
      howTo: 'Drag the ship or use arrow keys / WASD to move. Dodge the meteors!',
      codeLabel: 'Code',
      days: 'd', hours: 'h', minutes: 'm', seconds: 's'
    }
  };

  var lang = A.Storage.get('sm_lang', 'zh');
  if (!I18N[lang]) lang = 'zh';
  function t(key) { return (I18N[lang] && I18N[lang][key]) || I18N.zh[key] || key; }

  function applyLang() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('title');
    var els = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = t(els[i].getAttribute('data-i18n'));
    }
    var phs = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < phs.length; j++) {
      phs[j].setAttribute('placeholder', t(phs[j].getAttribute('data-i18n-ph')));
    }
    updateMusicBtn();
    A.Storage.set('sm_lang', lang);
  }

  /* ---------------- helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function showScreen(id) {
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) screens[i].classList.remove('active');
    $(id).classList.add('active');
  }
  function copyText(text, btn) {
    function done() {
      var old = btn.textContent;
      btn.textContent = t('copied');
      setTimeout(function () { btn.textContent = old; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  /* ---------------- music ---------------- */
  function updateMusicBtn() {
    var btn = $('musicBtn');
    if (btn) btn.textContent = '♪ ' + (A.Audio.isMuted() ? t('musicOff') : t('musicOn'));
  }

  /* ---------------- game wiring ---------------- */
  var canvas = $('gameCanvas');
  var ctx = canvas.getContext('2d');
  var game = null;
  var currentConfig = null; // {message, difficulty, unlockAt, code}
  var rafId = null;
  var lastTs = 0;
  var keys = {};
  var dragging = false;
  var countdownTimer = null;

  function sizeCanvas() {
    var dpr = window.devicePixelRatio || 1;
    canvas.width = LOGICAL_W * dpr;
    canvas.height = LOGICAL_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function updateHud(h) {
    $('livesVal').textContent = '♥'.repeat(Math.max(0, h.lives)) || '—';
    $('scoreVal').textContent = String(h.score);
    $('progressFill').style.width = Math.min(100, h.progress) + '%';
    $('progressPct').textContent = Math.floor(Math.min(100, h.progress)) + '%';
  }

  function loop(ts) {
    if (!game) return;
    var dt = lastTs ? (ts - lastTs) / 1000 : 0.016;
    lastTs = ts;
    // Keyboard velocity.
    var mx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    var my = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
    if (!dragging) game.setMove(mx, my);
    game.update(dt);
    game.render(ctx);
    var st = game.getState().state;
    if (st === 'playing' || st === 'landing') {
      rafId = requestAnimationFrame(loop);
    }
  }

  function startGame() {
    if (!currentConfig) return;
    sizeCanvas();
    showScreen('screen-play');
    game = window.StarshipGame.createGame({
      width: LOGICAL_W,
      height: LOGICAL_H,
      difficulty: currentConfig.difficulty,
      lang: lang,
      callbacks: {
        onHud: updateHud,
        onHit: function () { A.Audio.sfx('hit'); },
        onClear: function () { A.Audio.sfx('win'); },
        onWin: function (r) {
          cancelAnimationFrame(rafId);
          A.Audio.sfx('win');
          A.Audio.startMusic('letter');
          $('finalScore').textContent = String(r.score);
          if (currentConfig.trial) {
            // Trial win: open a letter that guides the player to create
            // their own game instead of a plain congratulations screen.
            $('letterText').textContent = t('trialLetter');
            $('letterSign').style.display = 'none';
            $('letterCreateBtn').style.display = '';
            showScreen('screen-letter');
          } else {
            $('letterText').textContent = currentConfig.message;
            $('letterSign').style.display = '';
            $('letterCreateBtn').style.display = 'none';
            showScreen('screen-letter');
          }
        },
        onGameOver: function (r) {
          cancelAnimationFrame(rafId);
          A.Audio.stopMusic();
          $('overScore').textContent = String(r.score);
          showScreen('screen-over');
        }
      }
    });
    game.start();
    A.Audio.resume();
    A.Audio.startMusic('play');
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  }

  function stopCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  function fmtCountdown(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); var sec = s - m * 60;
    var parts = [];
    if (d > 0) parts.push(d + t('days'));
    parts.push(String(h).padStart(2, '0') + t('hours'));
    parts.push(String(m).padStart(2, '0') + t('minutes'));
    parts.push(String(sec).padStart(2, '0') + t('seconds'));
    return parts.join(' ');
  }

  function showLocked(cfg) {
    showScreen('screen-locked');
    $('lockCode').textContent = cfg.code || '';
    var unlockMs = new Date(cfg.unlockAt).getTime();
    $('lockTime').textContent = new Date(cfg.unlockAt).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US');
    var playBtn = $('lockedPlayBtn');
    function tick() {
      var remain = unlockMs - Date.now();
      if (remain <= 0) {
        stopCountdown();
        $('countdownVal').textContent = '0' + t('seconds');
        playBtn.disabled = false;
        playBtn.textContent = t('playNow');
        return;
      }
      $('countdownVal').textContent = fmtCountdown(remain);
      playBtn.disabled = true;
      playBtn.textContent = t('unlockIn') + ' ' + fmtCountdown(remain);
    }
    stopCountdown();
    tick();
    countdownTimer = setInterval(tick, 1000);
    playBtn.onclick = function () { stopCountdown(); startGame(); };
  }

  function enterGame(cfg) {
    currentConfig = cfg;
    if (cfg.unlockAt) {
      var unlockMs = new Date(cfg.unlockAt).getTime();
      if (!isNaN(unlockMs) && unlockMs > Date.now()) {
        showLocked(cfg);
        return;
      }
    }
    startGame();
  }

  function loadByCode(code, errEl) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    if (code === '000000') {
      // Trial mode: no invite needed, pick a difficulty and play.
      errEl.textContent = '';
      showScreen('screen-trial');
      return;
    }
    errEl.textContent = '';
    A.Net.getGame(code).then(function (cfg) {
      cfg.code = code;
      enterGame(cfg);
    }).catch(function (e) {
      errEl.textContent = e.message === 'not_found' ? t('codeNotFound') : t('loadFailed');
    });
  }

  /* ---------------- init ---------------- */
  function init() {
    sizeCanvas();
    window.addEventListener('resize', sizeCanvas);
    applyLang();

    // Music starts only after a user gesture (autoplay policy).
    function firstGesture() {
      A.Audio.resume();
      document.removeEventListener('pointerdown', firstGesture);
      document.removeEventListener('keydown', firstGesture);
    }
    document.addEventListener('pointerdown', firstGesture);
    document.addEventListener('keydown', firstGesture);

    $('langBtn').addEventListener('click', function () {
      lang = lang === 'zh' ? 'en' : 'zh';
      applyLang();
      A.Audio.sfx('click');
    });
    $('musicBtn').addEventListener('click', function () {
      A.Audio.setMuted(!A.Audio.isMuted());
      updateMusicBtn();
    });

    // Home.
    $('goCreateBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      $('createError').textContent = '';
      showScreen('screen-create');
    });
    $('goEnterBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      $('enterError').textContent = '';
      $('codeInput').value = '';
      showScreen('screen-enter');
    });

    // Create form.
    $('createForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var message = $('msgInput').value.trim();
      var errEl = $('createError');
      if (!message) { errEl.textContent = t('messageRequired'); return; }
      errEl.textContent = '';
      A.Net.createGame({
        message: message,
        difficulty: $('diffSelect').value,
        unlockAt: $('unlockInput').value || ''
      }).then(function (res) {
        var link = window.location.origin + window.location.pathname + '?code=' + res.code;
        $('codeBig').textContent = res.code;
        $('shareLink').textContent = link;
        $('shareLink').href = link;
        currentConfig = { message: message, difficulty: $('diffSelect').value, unlockAt: $('unlockInput').value || '', code: res.code };
        showScreen('screen-code');
      }).catch(function () {
        errEl.textContent = t('createFailed');
      });
    });

    // Code screen.
    $('copyCodeBtn').addEventListener('click', function () { copyText($('codeBig').textContent, this); });
    $('copyLinkBtn').addEventListener('click', function () {
      copyText($('shareLink').textContent, this);
    });
    $('playMineBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      if (currentConfig) enterGame(currentConfig);
    });

    // Enter-code form.
    $('enterForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      loadByCode($('codeInput').value, $('enterError'));
    });

    // Trial mode: pick a difficulty and play right away.
    var trialBtns = document.querySelectorAll('.trial-diff');
    for (var ti = 0; ti < trialBtns.length; ti++) {
      trialBtns[ti].addEventListener('click', function () {
        A.Audio.sfx('click');
        currentConfig = { message: '', difficulty: this.getAttribute('data-diff'), unlockAt: '', code: '000000', trial: true };
        startGame();
      });
    }
    // Letter screen: create-your-own-game (shown for trial wins).
    $('letterCreateBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      if (game) { game.stop(); game = null; }
      cancelAnimationFrame(rafId);
      A.Audio.stopMusic();
      $('createError').textContent = '';
      showScreen('screen-create');
    });

    // Back buttons.
    var backs = document.querySelectorAll('[data-back]');
    for (var i = 0; i < backs.length; i++) {
      backs[i].addEventListener('click', function () {
        stopCountdown();
        if (game) { game.stop(); game = null; }
        cancelAnimationFrame(rafId);
        A.Audio.stopMusic();
        showScreen('screen-home');
      });
    }

    // Game over / win buttons.
    $('retryBtn').addEventListener('click', function () { A.Audio.sfx('click'); startGame(); });
    $('againBtn').addEventListener('click', function () { A.Audio.sfx('click'); startGame(); });
    $('overHomeBtn').addEventListener('click', function () {
      if (game) { game.stop(); game = null; }
      cancelAnimationFrame(rafId);
      A.Audio.stopMusic();
      showScreen('screen-home');
    });
    $('letterHomeBtn').addEventListener('click', function () {
      if (game) { game.stop(); game = null; }
      cancelAnimationFrame(rafId);
      A.Audio.stopMusic();
      showScreen('screen-home');
    });

    // Keyboard input.
    window.addEventListener('keydown', function (e) {
      keys[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });

    // Pointer (mouse / touch) drag on the canvas.
    function pointerPos(e) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (LOGICAL_W / rect.width),
        y: (e.clientY - rect.top) * (LOGICAL_H / rect.height)
      };
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (!game || game.getState().state !== 'playing') return;
      dragging = true;
      var p = pointerPos(e);
      game.setTarget(p.x, p.y);
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!dragging || !game) return;
      var p = pointerPos(e);
      game.setTarget(p.x, p.y);
      e.preventDefault();
    });
    function endDrag() { dragging = false; if (game) game.clearTarget(); }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    // Deep link: ?code=XXXX loads that game straight away.
    var params = new URLSearchParams(window.location.search);
    var codeParam = params.get('code');
    if (codeParam) {
      var errEl = $('enterError');
      showScreen('screen-enter');
      $('codeInput').value = codeParam.toUpperCase();
      loadByCode(codeParam, errEl);
    } else {
      showScreen('screen-home');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
