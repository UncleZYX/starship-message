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
  var motionPreference = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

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
      recipient: '收件人（可选）',
      recipientPh: '写给谁……',
      author: '作者（可选）',
      authorPh: '落款写谁……',
      toPrefix: '致 ',
      signPrefix: '—— ',
      trialRecipient: '勇敢的旅人',
      trialAuthor: '星语飞船',
      difficulty: '通关难度',
      easy: '简单', medium: '中等', hard: '困难', challenge: '挑战',
      customize: '自定义外观',
      rocketLabel: '火箭类型',
      rocketClassic: '经典火箭', rocketCartoon: '卡通飞船', rocketFuture: '未来星舰',
      bgLabel: '背景类型',
      bgNebula: '深空星云', bgAurora: '极光夜空', bgCloud: '梦幻彩云',
      planetLabel: '星球类型',
      planetEarth: '蓝色地球', planetPink: '粉色梦幻', planetCrystal: '冰蓝水晶',
      assistLabel: '导弹护航',
      assistNo: '否', assistYes: '是',
      remainBefore: '还有 ', remainAfter: ' 秒抵达', arrived: '已抵达',
      clearCountPrefix: '当前通关次数：',
      clearCountSuffix: '',
      letterHookWith: '有一封写给 {name} 的信在等你，坚持 30 秒抵达星球就能读到',
      letterHookNoName: '有一封信在等你，坚持 30 秒抵达星球就能读到',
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
      codeLengthHint: '邀请码为 6 位字符。没有邀请码？输入 0000 可直接选难度试玩。',
      trialTitle: '选择难度试玩',
      trialHint: '试玩模式：通关后没有信件，想写信就创建一个自己的游戏吧。',
      trialLetter: '恭喜你抵达了目标星球！\n\n这只是一次试玩，没有信件等着你。\n\n但你可以建一颗星、发给你想给的人：写下一段话，生成一个邀请码，对方通关后就能读到你的信。',
      createYourOwn: '创建我的游戏',
      startBtn: '开始游戏',
      confirmBtn: '确认',
      codeNotFound: '邀请码不存在，请检查后重试。',
      loadFailed: '加载失败，请检查网络后重试。',
      lives: '生命',
      score: '分数',
      gameOver: '飞船坠毁了……',
      yourScore: '你的分数',
      localBestScore: '本场最高分：',
      globalBestScore: '全网最高分：',
      bestScoreLoading: '本场最高分：查询中…',
      retry: '再飞一次',
      winTitle: '你抵达了目标星球！',
      letterFrom: '来自创建者的一封信',
      playAgain: '再玩一次',
      musicOn: '音乐：开',
      musicOff: '音乐：关',
      howTo: '按住屏幕任意位置拖动虚拟摇杆，飞船跟着你的手指走；或用方向键 / WASD 移动，躲开陨石！',
      sensLabel: '摇杆灵敏度',
      shareWechat: '分享到微信',
      wechatShareTitle: '分享到微信',
      wechatShareTipIn: '点右上角 … → 发送给朋友，就会发一张卡片出去。',
      wechatShareTipOut: '用微信扫一扫上面的二维码，在微信里打开，再点右上角 … → 发送给朋友，就能发一张卡片。',
      close: '关闭',
      codeLabel: '邀请码'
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
      recipient: 'To (optional)',
      recipientPh: 'Who is this for…',
      author: 'From (optional)',
      authorPh: 'Sign off as…',
      toPrefix: 'To: ',
      signPrefix: '— ',
      trialRecipient: 'Brave Traveler',
      trialAuthor: 'Starship Message',
      difficulty: 'Difficulty',
      easy: 'Easy', medium: 'Medium', hard: 'Hard', challenge: 'Challenge',
      customize: 'Customise Look',
      rocketLabel: 'Rocket',
      rocketClassic: 'Classic Rocket', rocketCartoon: 'Cartoon Ship', rocketFuture: 'Future Starship',
      bgLabel: 'Background',
      bgNebula: 'Deep Nebula', bgAurora: 'Aurora Night', bgCloud: 'Dreamy Clouds',
      planetLabel: 'Planet',
      planetEarth: 'Blue Earth', planetPink: 'Pink Dream', planetCrystal: 'Ice Crystal',
      assistLabel: 'Missile Escort',
      assistNo: 'No', assistYes: 'Yes',
      remainBefore: 'Arriving in ', remainAfter: 's', arrived: 'Arrived',
      clearCountPrefix: 'Cleared ',
      clearCountSuffix: ' times',
      letterHookWith: 'A letter for {name} is waiting — survive 30 seconds to reach the planet and read it',
      letterHookNoName: 'A letter is waiting for you — survive 30 seconds to reach the planet and read it',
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
      codeLengthHint: 'Codes are 6 characters. No code? Enter 0000 to pick a difficulty and try it out.',
      trialTitle: 'Pick a Difficulty to Try',
      trialHint: 'Trial mode: no letter at the end — create your own game to write one.',
      trialLetter: 'You made it to the target planet!\n\nThis was just a trial run — no letter was waiting for you.\n\nBut you can build a star of your own and send it to someone: write a message, get an invite code, and they will read your letter when they win.',
      createYourOwn: 'Create My Game',
      startBtn: 'Start Game',
      confirmBtn: 'Confirm',
      codeNotFound: 'Code not found. Please check and try again.',
      loadFailed: 'Could not load the game. Please check your connection.',
      lives: 'Lives',
      score: 'Score',
      gameOver: 'Your ship was destroyed…',
      yourScore: 'Your score',
      localBestScore: 'This game best: ',
      globalBestScore: 'All players best: ',
      bestScoreLoading: 'This game best: loading…',
      retry: 'Fly Again',
      winTitle: 'You reached the target planet!',
      letterFrom: 'A letter from the creator',
      playAgain: 'Play Again',
      musicOn: 'Music: On',
      musicOff: 'Music: Off',
      howTo: 'Hold anywhere on the screen to drag the virtual joystick — the ship follows your finger exactly; or use arrow keys / WASD to move. Dodge the meteors!',
      sensLabel: 'Joystick Sensitivity',
      shareWechat: 'Share to WeChat',
      wechatShareTitle: 'Share to WeChat',
      wechatShareTipIn: 'Tap … at the top right, then "Send to Friends" — it goes out as a card.',
      wechatShareTipOut: 'Scan the QR code with WeChat to open it there, then tap … at the top right and "Send to Friends" to share it as a card.',
      close: 'Close',
      codeLabel: 'Code'
    }
  };

  var lang = A.Storage.get('sm_lang', 'zh');
  if (!I18N[lang]) lang = 'zh';
  // True when the page is open inside WeChat's built-in browser.
  var inWeChat = /MicroMessenger/i.test(navigator.userAgent || '');
  // Joystick sensitivity 0-100, 50 = 1:1 (the ship moves exactly as far
  // as the finger). Saved so the slider remembers where the player left it.
  var sens = clampSens(A.Storage.get('sm_sens', 50));
  function clampSens(v) {
    var n = Math.round(Number(v));
    if (isNaN(n)) return 50;
    return Math.max(0, Math.min(100, n));
  }
  function applySens(v) {
    sens = clampSens(v);
    var controls = [
      { slider: $('sensSlider'), value: $('sensValue') },
      { slider: $('sensSliderTrial'), value: $('sensValueTrial') }
    ];
    controls.forEach(function (pair) {
      if (pair.slider) pair.slider.value = String(sens);
      if (pair.value) pair.value.textContent = String(sens);
    });
    A.Storage.set('sm_sens', sens);
    if (game) game.setSensitivity(sens);
  }
  function t(key) {
    // NOTE: a translation may legitimately be '' (e.g. zh clearCountSuffix),
    // so check key presence instead of truthiness — '' || fallback would
    // wrongly return the key itself.
    if (I18N[lang] && key in I18N[lang]) return I18N[lang][key];
    if (key in I18N.zh) return I18N.zh[key];
    return key;
  }

  function applyLang() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('title');
    $('langBtn').textContent = t('langBtn');
    var els = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = t(els[i].getAttribute('data-i18n'));
    }
    var phs = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < phs.length; j++) {
      phs[j].setAttribute('placeholder', t(phs[j].getAttribute('data-i18n-ph')));
    }
    updateMusicBtn();
    updateEnterBtn();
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
  var currentConfig = null; // {message, difficulty, code}
  var rafId = null;
  var lastTs = 0;
  var lastRemainText = null; // countdown text, so the DOM updates once per second
  var keys = {};
  var dragging = false;
  var pendingConfig = null; // config loaded by code, waiting for the player to tap 开始游戏
  var pendingCodeRequest = null; // in-flight getGame promise, prevents duplicate code loads
  var cachedCodeBest = null; // best score for the loaded invite code, cached before the round starts
  var custom = { rocket: 'classic', background: 'nebula', planet: 'earth' };
  var assistMode = false;

  // Music follows the background (no separate music picker any more):
  // deep nebula -> epic, aurora night -> romantic, dreamy clouds -> lively.
  var BG_MUSIC = { nebula: 'epic', aurora: 'romantic', cloud: 'lively' };
  function musicForBackground(bg) { return BG_MUSIC[bg] || 'lively'; }

  // Enter-page info (v4), shown after a code loads its config: how many
  // times this code has been cleared and the letter hook.
  // The enter-form button has two states: before a code is confirmed
  // it says 确认 (load the code); once a code is loaded and the info
  // is shown, it becomes 开始游戏 (set off).
  function updateEnterBtn() {
    var btn = $('enterBtn');
    if (btn) btn.textContent = pendingConfig ? t('startBtn') : t('confirmBtn');
  }

  function showEnterInfo(cfg) {
    var cc = $('clearCountHint');
    cc.textContent = t('clearCountPrefix') + (cfg.clears || 0) + t('clearCountSuffix');
    cc.style.display = '';
    var hook = $('letterHookHint');
    hook.textContent = cfg.recipient
      ? t('letterHookWith').replace('{name}', cfg.recipient)
      : t('letterHookNoName');
    hook.style.display = '';
    updateEnterBtn();
  }

  function hideEnterInfo() {
    var ids = ['clearCountHint', 'letterHookHint'];
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      el.textContent = '';
      el.style.display = 'none';
    }
    pendingConfig = null;
    cachedCodeBest = null;
    updateEnterBtn();
  }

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
    $('screen-play').classList.toggle('has-arrived', h.progress >= 100);
    // Countdown next to the progress bar: the goal is surviving the
    // clock, not steering the ship onto the planet.
    var rem = $('remainVal');
    if (rem) {
      var secs = (typeof h.remaining === 'number') ? h.remaining : null;
      var text = secs === null ? '' : (secs > 0 ? t('remainBefore') + secs + t('remainAfter') : t('arrived'));
      if (text !== lastRemainText) { rem.textContent = text; lastRemainText = text; }
    }
  }

  // Three-part letter: "To: <recipient>" on top, the message in the
  // middle, "— <author>" at the bottom. Empty recipient/author lines
  // are omitted entirely (no blank line, no default text).
  function renderLetter(recipient, message, author) {
    var toEl = $('letterTo');
    if (recipient) {
      toEl.textContent = t('toPrefix') + recipient;
      toEl.style.display = '';
    } else {
      toEl.textContent = '';
      toEl.style.display = 'none';
    }
    $('letterText').textContent = message;
    var signEl = $('letterSign');
    if (author) {
      signEl.textContent = t('signPrefix') + author;
      signEl.style.display = '';
    } else {
      signEl.textContent = '';
      signEl.style.display = 'none';
    }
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
      difficulty: currentConfig.difficulty || 'medium',
      lang: lang,
      rocketType: currentConfig.rocketType || 'classic',
      backgroundType: currentConfig.backgroundType || 'nebula',
      planetType: currentConfig.planetType || 'earth',
      assistMode: currentConfig.assistMode === true,
      reducedMotion: function () { return motionPreference && motionPreference.matches; },
      callbacks: {
        onHud: updateHud,
        onHit: function () { A.Audio.sfx('hit'); },
        onClear: function () { A.Audio.sfx('win'); },
        onWin: function (r) {
          cancelAnimationFrame(rafId);
          A.Audio.sfx('win');
          A.Audio.startMusic('letter', musicForBackground(currentConfig.backgroundType || 'nebula'));
          $('finalScore').textContent = String(r.score);
          $('globalBestScore').textContent = '';
          if (!currentConfig.trial && currentConfig.code) {
            var scorePayload = {
              code: currentConfig.code,
              difficulty: r.difficulty || currentConfig.difficulty || 'medium',
              score: Math.floor(r.score || 0),
              duration: Number(r.elapsed || 0),
              distance: Number(r.distance || 0),
              hits: Number(r.hits || 0),
              cleared: true
            };
            A.Net.postScore(scorePayload).then(function (result) {
              var value = result.globalBest && Number(result.globalBest.score);
              $('globalBestScore').textContent = value > 0 ? t('globalBestScore') + String(value) : '';
            }).catch(function () { $('globalBestScore').textContent = ''; });
          }
          if (currentConfig.trial) {
            // Trial win: open a letter that guides the player to create
            // their own game instead of a plain congratulations screen.
            renderLetter(t('trialRecipient'), t('trialLetter'), t('trialAuthor'));
            $('letterCreateBtn').style.display = '';
            showScreen('screen-letter');
          } else {
            renderLetter(currentConfig.recipient || '', currentConfig.message, currentConfig.author || '');
            $('letterCreateBtn').style.display = 'none';
            showScreen('screen-letter');
          }
        },
        onGameOver: function (r) {
          cancelAnimationFrame(rafId);
          A.Audio.stopMusic();
          $('overScore').textContent = String(r.score);
          $('overBestScore').textContent = '';
          if (!currentConfig.trial && currentConfig.code) {
            var scorePayload = {
              code: currentConfig.code,
              difficulty: r.difficulty || currentConfig.difficulty || 'medium',
              score: Math.floor(r.score || 0),
              duration: Number(r.elapsed || 0),
              distance: Number(r.distance || 0),
              hits: Number(r.hits || 0)
            };
            var cachedScore = cachedCodeBest && Number(cachedCodeBest.score);
            $('overBestScore').textContent = cachedScore > 0 ? t('localBestScore') + String(cachedScore) : t('localBestScore') + '—';
            A.Net.postScore(scorePayload).then(function (result) {
              var fresh = result.best && Number(result.best.score);
              if (fresh > 0) $('overBestScore').textContent = t('localBestScore') + String(fresh);
            }).catch(function () {});
          }
          showScreen('screen-over');
        }
      }
    });
    game.start();
    game.setSensitivity(sens);
    A.Audio.resume();
    // Music is decided by the background, not by a separate picker.
    A.Audio.startMusic('play', musicForBackground(currentConfig.backgroundType || 'nebula'));
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  }

  function enterGame(cfg) {
    currentConfig = cfg;
    if (cfg && cfg.best) cachedCodeBest = cfg.best;
    startGame();
  }

  function loadByCode(code, errEl) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    if (code === '0000' || code === '00000') {
      // Trial mode: no invite needed, pick a difficulty and play.
      pendingCodeRequest = null;
      errEl.textContent = '';
      hideEnterInfo();
      showScreen('screen-trial');
      return;
    }
    errEl.textContent = '';
    if (pendingCodeRequest) return;

    var btn = $('enterBtn');
    if (btn) btn.disabled = true;
    pendingCodeRequest = A.Net.getGame(code).then(function (cfg) {
      cfg.code = code;
      // Cache this code's stored best before the round starts so the
      // failure page can render it even if the score submission cannot
      // return an up-to-date summary.
      cachedCodeBest = cfg.best && Number(cfg.best.score) > 0 ? cfg.best : null;
      // Show the enter-page info (clear count, letter hook) and wait
      // for the player to tap 开始游戏 to set off.
      pendingConfig = cfg;
      showEnterInfo(cfg);
      return cfg;
    }).catch(function (e) {
      pendingConfig = null;
      errEl.textContent = e.message === 'not_found' ? t('codeNotFound') : t('loadFailed');
      throw e;
    }).finally(function () {
      pendingCodeRequest = null;
      if (btn) btn.disabled = false;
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
    // Joystick sensitivity slider on the invite-code and trial screens.
    var sensControls = [
      { slider: $('sensSlider') },
      { slider: $('sensSliderTrial') }
    ];
    sensControls.forEach(function (pair) {
      if (pair.slider) pair.slider.addEventListener('input', function () { applySens(this.value); });
    });
    applySens(sens);
    $('musicBtn').addEventListener('click', function () {
      A.Audio.setMuted(!A.Audio.isMuted());
      updateMusicBtn();
    });

    // Home.
    $('goCreateBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      $('createError').textContent = '';
      hideEnterInfo();
      showScreen('screen-create');
    });
    $('goEnterBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      $('enterError').textContent = '';
      $('codeInput').value = '';
      hideEnterInfo();
      showScreen('screen-enter');
    });

    // Create form.
    $('customToggle').addEventListener('click', function () {
      var panel = $('customPanel');
      panel.style.display = panel.style.display === 'none' ? '' : 'none';
      A.Audio.sfx('click');
    });
    var optBtns = document.querySelectorAll('.opt-btn');
    for (var oi = 0; oi < optBtns.length; oi++) {
      optBtns[oi].addEventListener('click', function () {
        var group = this.getAttribute('data-group');
        var value = this.getAttribute('data-value');
        if (group === 'assist') {
          assistMode = (value === 'yes');
        } else {
          custom[group] = value;
        }
        var sibs = document.querySelectorAll('.opt-btn[data-group="' + group + '"]');
        for (var si = 0; si < sibs.length; si++) {
          sibs[si].classList.toggle('selected', sibs[si] === this);
        }
        A.Audio.sfx('click');
      });
    }
    $('createForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var submitBtn = document.querySelector('#createForm button[type="submit"]');
      if (submitBtn && submitBtn.disabled) return;
      var message = $('msgInput').value.trim();
      var recipient = $('recipientInput').value.trim();
      var author = $('authorInput').value.trim();
      var errEl = $('createError');
      if (!message) { errEl.textContent = t('messageRequired'); return; }
      errEl.textContent = '';
      if (submitBtn) submitBtn.disabled = true;
      A.Net.createGame({
        message: message,
        recipient: recipient,
        author: author,
        difficulty: $('diffSelect').value,
        musicStyle: musicForBackground(custom.background),
        rocketType: custom.rocket,
        backgroundType: custom.background,
        planetType: custom.planet,
        assistMode: assistMode
      }).then(function (res) {
        var link = window.location.origin + window.location.pathname + '?code=' + res.code;
        $('codeBig').textContent = res.code;
        $('shareLink').textContent = link;
        $('shareLink').href = link;
        currentConfig = { message: message, recipient: recipient, author: author, difficulty: $('diffSelect').value, musicStyle: musicForBackground(custom.background), rocketType: custom.rocket, backgroundType: custom.background, planetType: custom.planet, assistMode: assistMode, code: res.code };
        showScreen('screen-code');
      }).catch(function () {
        errEl.textContent = t('createFailed');
      }).finally(function () {
        if (submitBtn) submitBtn.disabled = false;
      });
    });

  function currentShareLink() {
    var a = $('shareLink');
    return (a && a.href) || (window.location.origin + window.location.pathname);
  }
  function showWechatShare() {
    var link = currentShareLink();
    $('wechatShareLink').textContent = link;
    $('wechatShareTip').textContent = inWeChat ? t('wechatShareTipIn') : t('wechatShareTipOut');
    var box = $('shareQr');
    box.innerHTML = '';
    if (typeof qrcode !== 'undefined') {
      var qr = qrcode(0, 'M');
      qr.addData(link);
      qr.make();
      box.innerHTML = qr.createImgTag(4, 8);
    }
    $('wechatSharePanel').style.display = '';
  }

    // Code screen.
    $('copyCodeBtn').addEventListener('click', function () { copyText($('codeBig').textContent, this); });
    $('copyLinkBtn').addEventListener('click', function () {
      copyText($('shareLink').textContent, this);
    });
    // Share to WeChat. A web page cannot push a card into WeChat
    // directly — the card is built by WeChat from this page's Open
    // Graph tags when the link is shared through WeChat's own menu.
    // So the button shows a QR code of the invite link plus the exact
    // steps, instead of pretending to send it.
    $('shareWechatBtn').addEventListener('click', function () { showWechatShare(); });
    $('wechatCloseBtn').addEventListener('click', function () {
      $('wechatSharePanel').style.display = 'none';
    });
    $('wechatCopyBtn').addEventListener('click', function () {
      copyText(currentShareLink(), this);
    });
    $('playMineBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      if (currentConfig) enterGame(currentConfig);
    });

    // Enter-code form.
    $('enterForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = $('codeInput').value;
      var clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (clean === '0000' || clean === '00000') clean = '0000';
      // Config already loaded (clear count / letter hook shown):
      // same code + tap again = set off.
      if (pendingConfig && clean === pendingConfig.code) {
        var cfg = pendingConfig;
        pendingConfig = null;
        updateEnterBtn();
        enterGame(cfg);
        return;
      }
      hideEnterInfo();
      loadByCode(clean, $('enterError'));
    });

    // Trial mode: pick a difficulty and play right away.
    var trialBtns = document.querySelectorAll('.trial-diff');
    for (var ti = 0; ti < trialBtns.length; ti++) {
      trialBtns[ti].addEventListener('click', function () {
        A.Audio.sfx('click');
        currentConfig = { message: '', difficulty: this.getAttribute('data-diff'), code: '0000', trial: true };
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
        hideEnterInfo();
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

    // Pointer (mouse / touch): a floating virtual joystick. Wherever
    // the finger (or mouse) lands, a semi-transparent joystick appears
    // there; drag to steer, lift to dismiss — it reappears at the next
    // touch point, so the finger never covers the ship or the view.
    // One joystick at a time (a second finger is ignored while the
    // first is down). WASD / arrows still work.
    var joyPointer = null; // pointerId of the active joystick, or null
    var joyOrigin = null;  // raw touch point the joystick was born at
    function pointerPos(e) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (LOGICAL_W / rect.width),
        y: (e.clientY - rect.top) * (LOGICAL_H / rect.height)
      };
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (!game || game.getState().state !== 'playing') return;
      if (joyPointer !== null) return;
      joyPointer = e.pointerId;
      dragging = true;
      joyOrigin = pointerPos(e);
      game.setJoystick(joyOrigin.x, joyOrigin.y, joyOrigin.x, joyOrigin.y);
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!dragging || !game || e.pointerId !== joyPointer) return;
      var p = pointerPos(e);
      game.setJoystick(joyOrigin.x, joyOrigin.y, p.x, p.y);
      e.preventDefault();
    });
    function endDrag(e) {
      if (e && joyPointer !== null && e.pointerId !== joyPointer) return;
      dragging = false; joyPointer = null; joyOrigin = null;
      if (game) game.clearJoystick();
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    // Deep link: ?code=XXXX loads that game straight away.
    var params = new URLSearchParams(window.location.search);
    var codeParam = params.get('code');
    if (codeParam) {
      var errEl = $('enterError');
      var cleanCode = codeParam.toUpperCase().replace(/[^A-Z0-9]/g, '');
      showScreen('screen-enter');
      $('codeInput').value = cleanCode;
      if (cleanCode === '0000' || cleanCode === '00000') {
        // Trial code: straight to the difficulty picker without any database call.
        loadByCode('0000', errEl);
      }
      // Any other code stays pre-filled here until the player taps
      // 开始游戏 — the enter form submit below loads it.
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
