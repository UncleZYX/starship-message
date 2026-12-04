# 星语飞船 · Starship Message

一封写给对方的话，不直接说出口——做成一个小游戏，让对方自己决定要不要“听”。

创建者写下一段话、选好难度和解锁时间，生成一个 6 位邀请码发给对方；
对方输入邀请码，驾驶卡通飞船躲开陨石飞向目标星球，通关后才能读到那封信。

## 试玩

```bash
cd ~/workspace/meteor-game
python3 server.py            # 默认端口 8000
PORT=9000 python3 server.py  # 换端口
```

浏览器打开 http://localhost:8000/

- 点「创建游戏」：写信、选难度、（可选）设解锁时间 → 得到邀请码和链接。
- 点「输入邀请码」或直接打开链接 `http://localhost:8000/?code=XXXXXX`：玩同一局游戏。
- 语言切换：右上角 `English / 中文`，选择会记住（localStorage）。

## 玩法

- 飞船：鼠标/手指拖动，或方向键 / WASD 移动。
- 陨石从上方落下，带角度漂移；撞上扣 1 条命（共 3 条），被撞后有 1.6 秒护盾闪烁无敌。
- 进度条 = 飞向目标星球的距离，到 100% 通关；分数 = 距离分 + 躲过的陨石分。
- 难度：简单 Easy / 中等 Medium / 困难 Hard / 挑战 Challenge，影响陨石生成速度、陨石速度、飞船速度和全程时长。
- 解锁时间：到达解锁时间前进入会看到倒计时锁屏，时间到了才能启程。
- 音乐：WebAudio 合成，无音频文件。游戏中是 140 BPM 电子风 chiptune（方波主旋律 + 三角波贝斯），通关信件页转为温柔抒情的正弦琶音。右上角可静音。音乐只在用户点击/触摸后才开始（浏览器自动播放策略）。

## API

数据存在 `server.py` 同目录的 `games.json` 里（首次创建时自动生成）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/create` | 请求 JSON `{message, difficulty, unlockAt}`，返回 `{code}`。`difficulty` 为 `easy / medium / hard / challenge`；`unlockAt` 为 `datetime-local` 字符串，空字符串表示立即可以玩；邀请码为 6 位大写字母+数字（去掉易混淆的 0/O/1/I）。 |
| GET | `/api/game?code=XXXXXX` | 返回 `{message, difficulty, unlockAt}`；邀请码不存在返回 404 `{error: "not_found"}`。 |
| GET | `/` 与其他路径 | 静态文件（`index.html`、`game.js`、`ui.js`、`adapters.js`）。 |

## 文件

| 文件 | 作用 |
| --- | --- |
| `index.html` | 页面骨架 + 全部样式（内联 CSS），竖屏优先，手机端优先。 |
| `game.js` | 游戏核心：循环、飞船/陨石运动、碰撞、进度、难度参数、状态机。**不访问 DOM**，可直接搬进小游戏。 |
| `ui.js` | DOM 界面层：各界面、表单、中英文切换、输入事件、HUD、倒计时、信件页。只通过小接口驱动 `game.js`。 |
| `adapters.js` | 平台适配层：存储（localStorage）、音频（WebAudio 合成音乐/音效）、网络（fetch 调 API）。移植时只换这一个文件。 |
| `server.py` | 纯 Python 标准库服务器：静态文件 + JSON API，数据存 `games.json`。 |
| `games.json` | 邀请码游戏数据（运行时生成，不用手动建）。 |
| `README.md` | 本文件。 |

## 参考的 GitHub 项目（只借鉴架构与模式，没有复制代码）

1. **wechat-miniprogram/minigame-demo**（微信官方小游戏示例）— https://github.com/wechat-miniprogram/minigame-demo
   小游戏官方 API 集合：渲染、网络（`wx.request`）、媒体、分享（`wx.shareAppMessage`）、登录。本项目 `adapters.js` 的分层思路和移植映射就是按它的 API 分类来设计的。
2. **Dranein/activities（canvas/plane，飞机大战）** — https://github.com/Dranein/activities-
   纯 Canvas 飞机射击游戏：requestAnimationFrame 循环 + delta time、精灵式实体（飞机/敌机各有 update/draw）、圆形碰撞检测、按分数升级难度。本项目 `game.js` 的循环、生成器、碰撞写法参考了这套经典结构。
   另作参考：iSpring/GamePlane（仿微信打飞机，`Sprite` 精灵类 + `STATUS_GAME_STARTED/PAUSED/OVER` 状态机）。

## 未来移植到微信小游戏（Mini Program）的映射

v1 是网页版，但代码已经按小游戏的结构分好层，移植时改动集中在以下几处：

| 现在（网页版） | 小游戏版 | 说明 |
| --- | --- | --- |
| `game.js`（核心） | 小游戏 `game.js` / 逻辑模块 | 直接复用：不含 DOM，只收 canvas context 和 `update(dt)/render(ctx)` 驱动；小游戏里用 `wx.createCanvas()` 拿到 context 即可。 |
| `adapters.js` Storage | `wx.getStorageSync` / `wx.setStorageSync` | 只改 `Storage` 两个方法。 |
| `adapters.js` Audio | `wx.createInnerAudioContext` 或 `wx.createWebAudioContext` | 音乐仍是合成旋律：把音符序列喂给小游戏音频 API 即可；注意小游戏不支持自动播放，同样需手势触发。 |
| `adapters.js` Net | `wx.request` | `createGame` / `getGame` 改成 `wx.request`，接口不变。 |
| `index.html` + `ui.js`（界面） | 小游戏 pages（WXML/WXSS + Page 逻辑） | 首页/创建页/信件页改成小游戏页面；画布页保留 canvas；输入事件改成 `wx.onTouchStart/Move` 与键盘事件缺省（小游戏主要用触屏）。 |
| `server.py` + `games.json` | 云开发云函数 + 云数据库（或自有服务器） | 邀请码存取改走云函数；`?code=` 深链改成小游戏启动参数（`wx.getLaunchOptionsSync().query`）。 |
| 邀请码分享 | `wx.shareAppMessage` | 创建后调分享接口，把邀请码/链接做成卡片发给好友。 |
| 账号 | `wx.login` | 如需防刷或绑定创建者身份，用 `wx.login` 换 openid 再建码。 |

**移植时仍需改的清单：** WXML/WXSS 重写界面层；`wx.request` 域名需在小程序后台配置合法域名；音频改用小游戏音频上下文；分享与启动参数按小游戏方式接；`server.py` 换成云函数或保留自有服务器并配好 HTTPS 域名。

## 已知限制（v1）

- 邀请码存在本机 `games.json` 里，不设密码，知道邀请码的人都能玩；没有防刷、没有创建者账号体系。
- 解锁时间只在前端校验“能不能开始玩”，信件内容在通关前不会发给前端，但懂行的人仍可直接调 API 看到信件内容——v1 不做防偷看。
- 音乐是合成旋律，没有真实乐器音色；手机浏览器切后台后音乐可能停掉。
- 画布按 420×640 逻辑尺寸设计，大屏上会居中留边。
