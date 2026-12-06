# 星语飞船 · Starship Message

一封写给对方的话，不直接说出口——做成一个小游戏，让对方自己决定要不要“听”。

创建者写下收件人、一段话和作者（收件人、作者可选）、选好难度，生成一个 6 位邀请码发给对方；
对方输入邀请码，驾驶卡通飞船躲开陨石飞向目标星球，通关后才能读到那封信。

## 线上与本地：两个后端

- **线上（GitHub Pages，https://unclezyx.github.io/starship-message/）走 Supabase 云数据库**：免费项目 `starship-message`（新加坡 ap-southeast-1），项目 URL `https://zjtdvaqgpskpexygvbkn.supabase.co`；数据在表 `public.games`，前端只调三个 RPC 函数 `create_game / get_game / increment_clears`（RLS 开启、无宽松表策略，只能走 RPC）。anon key 是按 Supabase 设计嵌在前端代码里的公开客户端密钥。邀请码生成与防重复在客户端做：调 `create_game` 返回 `code_exists` 就重新生成再调，最多 20 次。
- **本地（localhost / 127.0.0.1 / file 协议）继续走 `server.py`**：调试数据存在脚本目录下的 `.local-data/games.json`，该目录和数据文件不会作为静态文件对外暴露；脚本默认只绑定 `127.0.0.1`。
- 试玩模式（0000）不走任何后端。通关计数：真实邀请码通关时前端调 `increment_clears` 恰好一次，试玩不调、未知码不调；进入页面显示的通关次数从 `get_game` 返回的 `clears` 读。
- 免费项目注意：**Supabase 免费项目 7 天无活动会暂停**，暂停后线上邀请码会读不到，需在控制台手动恢复，或加保活定时任务（待定）。
- 后端选择逻辑在 `adapters.js` 的 Net 层：按当前域名判断（github.io → Supabase，本地 → server.py）。

## 试玩

```bash
cd ~/workspace/meteor-game
python3 server.py            # 默认端口 8000
PORT=9000 python3 server.py  # 换端口
```

浏览器打开 http://localhost:8000/

- 点「创建游戏」：写信、选难度 → 得到邀请码和链接。
- 点「输入邀请码」或直接打开链接 `http://localhost:8000/?code=XXXXXX`：玩同一局游戏。
- 语言切换：右上角 `English / 中文`，选择会记住（localStorage）。

## 玩法

- 飞船：虚拟摇杆——鼠标或手指按住屏幕任意位置，半透明的摇杆就出现在按住的地方（约一个手指大小），飞船跟着手指走：手指挪多远，飞船就挪多远，指哪打哪，零延迟、没有加速度也没有惯性，手指一停飞船立刻停住；松手摇杆消失，换个地方按，摇杆就出现在新的点位。摇杆是半透明的，手指不会挡住飞船和视野。也可以用方向键 / WASD 移动。首页有「摇杆灵敏度」拉条（0–100，默认 50）：灵敏度只表示摇杆推动幅度与飞船移动幅度的比值，50 = 1:1（手指挪多远飞船就挪多远），100 = 2:1，0 = 飞船不动；调好后会记住。
- 背景是三层视差星空 + 远景星云，不断向下滚动，模拟飞船向前飞；越接近目标星球滚动越快，着陆时慢慢停下。
- 每局固定 30 秒：所有难度都一样，进度条按时间走（已玩时间 / 30 秒），30 秒一到就按一镜到底的方式着陆（着陆动画不计入 30 秒）。难度只影响陨石密度、速度和命数。
- 命数按难度：简单 4 下、中等 3 下、困难 2 下、挑战 1 下（碰到一下就死）。被撞后有 1.6 秒护盾闪烁无敌，防止一颗陨石连续扣多条命。
- 陨石从上方落下，带自转；陨石有三种：土陨石（坑洼 + 表情）、火陨石（橙红火焰 + 拖尾，速度 ×1.25）、冰陨石（淡蓝结晶 + 闪光，速度 ×0.85、个头稍大）。生成权重约土 55% / 火 25% / 冰 20%。
- 大陨石（半径 ≥ 26）互相撞上会碎成 2–3 颗小陨石，碎块继续往下落、能撞飞船；但飞船周围 120px 是安全区，范围内的碰撞不会碎裂（陨石直接穿过）。大陨石刷多少按难度走：简单少、困难/挑战多，同时场上最多 5 颗。
- 挑战模式几乎不可能通关：陨石生成比困难密一倍还多、速度更快、间隙更小，配合 1 下就死；技术上仍留一线可能，不是必死。
- 道具（挑战模式不出现）：每局爱心和闪电各只出现 1 次，时间错开——爱心在 8–14 秒之间随机、闪电在 16–24 秒之间随机，至少间隔 5 秒。爱心（粉色）碰到后清掉屏幕上所有陨石并回满所有体力；闪电（黄色）碰到后无敌 5 秒，飞船周围出现金色护罩，期间撞上陨石不掉命。
- 自定义外观：创建时点“自定义外观”，火箭 / 背景 / 星球各有 3 种可选——火箭：经典火箭 / 卡通飞船 / 未来星舰；背景：深空星云 / 极光夜空 / 梦幻彩云；星球：蓝色地球 / 粉色梦幻 / 冰蓝水晶。默认是现在的样子。
- 导弹护航：点“自定义外观”打开面板后，面板里有一行“导弹护航”，下面两个按钮“否 / 是”，默认选“否”，点“是”才开。飞船旁边始终有一颗小导弹绕着飞；陨石靠近飞船到约 90px 时，小导弹快速飞过去把它击碎（带尾迹），再飞回来继续绕；两次拦截之间有 0.4 秒冷却。挑战和导弹护航可以同时选，互不限制，创建者自己决定。
- 音乐跟着背景走：创建表单里不再选音乐风格，音乐由背景类型决定——深空星云→史诗、极光夜空→浪漫、梦幻彩云→轻快；创建时按背景算出 musicStyle 存进配置，玩的时候也按背景算。每套背景对应两首音乐：一首游戏音乐，一首打开信时候的音乐（读信屏按同一背景换曲，不是三套共用一首）。试玩默认深空星云→史诗。
- 通关次数：每个邀请码都记录通关次数；输入邀请码后，在输入页面会显示“当前通关次数：X”，任何人输这个码进来都能看到；通关一次加一次，试玩不计。
- 目标星球由远及近：开局只是一个约 4px 的微光小点，前半程基本还是个点，越往后长得越快（指数型生长），快到终点时才明显变大，到 100% 时约 120px，位置也略微下降。游戏进行中，星球旁边有一行小字“躲开陨石，坚持 30 秒就能抵达”，着陆时淡出。星球画了两层淡淡的光晕，看着像在远处背景里、不是能碰到的东西；飞船碰到星球不触发任何事（星球只是背景，不做碰撞判定）。进度条旁边有“还有 X 秒抵达”的倒计时，每秒更新，0 秒时显示“已抵达”。进度条满后进入着陆：停止刷陨石、已有陨石淡出，星球沿同一条曲线继续变大、地平线升起，飞船稳稳下降、带尾焰，全程一镜到底、没有切换；落地后两边出现两个欢迎的小人，其中一人手里的星星飘出来、慢慢变大，最后变成一封信，再打开进入读信屏。
- 进度条 = 飞向目标星球的距离，到 100% 着陆通关；分数 = 距离分 + 躲过的陨石分 + 道具奖励分。
- 难度：简单 Easy / 中等 Medium / 困难 Hard / 挑战 Challenge，影响陨石生成密度、陨石速度、飞船速度、命数和大陨石比例。
- 信件是三段式：顶部“致 收件人”、中间是内容、底部署名“—— 作者”；收件人或作者空着时那一行直接省略。老游戏（只有内容）照常只显示内容。试玩通关的信也用同一版式（收件人“勇敢的旅人”、署名“星语飞船”）。
- 分享链接：创建成功后会给一条完整链接（当前页面地址 + ?code=邀请码），可复制发给对方；对方点开后邀请码自动填好，点“确认”加载，确认后按钮变成“开始游戏”，再点就开玩（码不对会提示可重新输入）。邀请码页还有「分享到微信」按钮：点开会显示邀请链接的二维码和步骤——在微信里打开页面后，点右上角 … → 发送给朋友，就会发一张卡片（标题、描述和封面图来自页面的分享标签 `share-cover.jpg`）；不在微信里时，用微信扫一扫二维码打开，再分享。网页本身不能直接往微信里推卡片，分享一定要走微信自己的菜单。复制链接仍在下面保留。二维码用项目自带的 `qrcode.min.js`（qrcode-generator 1.4.4，MIT，开源库，仅在本地生成二维码，不联网）。
- 输入邀请码后会先在输入页面显示通关次数和一句钩子（有收件人时是“有一封写给 XX 的信在等你，坚持 30 秒抵达星球就能读到”，没收件人时是“有一封信在等你，坚持 30 秒抵达星球就能读到”），按钮此时已变成“开始游戏”，点它启程。文案特意不说“飞到”，避免玩家以为要自己开飞船去碰星球——玩法是躲陨石坚持 30 秒，时间到了自动着陆。
- 试玩（输入 0000）：选难度直接玩，通关后同样走着陆动画，然后打开一封信，告诉你“可以建一颗星、发给你想给的人”，并有“创建我的游戏”按钮。
- 音乐：WebAudio 合成，无音频文件。三套背景的音乐刻意拉开差距（速度、波形、低音、打击都不同）：深空星云=史诗（约 120 BPM，锯齿波低音 + 每拍一个低沉鼓点，D 小调）；极光夜空=浪漫（约 60 BPM，慢速柔和正弦琶音 + 长音暖垫）；梦幻彩云=轻快（约 160 BPM，明亮方波 chiptune + 弹跳低音 + 高音点缀）。读信屏每套背景也各有一首：轻快明亮稍快、浪漫最慢最暖、史诗庄重缓慢。右上角可静音。音乐只在用户点击/触摸后才开始（浏览器自动播放策略）。

## API

线上（Supabase）与本地（server.py）两套后端，接口语义一致。

### 线上：Supabase RPC

项目 `starship-message`（`https://zjtdvaqgpskpexygvbkn.supabase.co`），`POST /rest/v1/rpc/<函数名>`，请求头 `apikey` + `Authorization: Bearer <anon key>` + `Content-Type: application/json`。

| 函数 | 参数 | 返回 |
| --- | --- | --- |
| `create_game` | `p_code, p_recipient, p_message, p_author, p_difficulty, p_rocket_type, p_background_type, p_planet_type, p_music_style, p_assist_mode` | 整行；邀请码已存在返回 `{"error": "code_exists"}`（客户端重新生成再调，最多 20 次） |
| `get_game` | `p_code` | 整行；不存在返回 null |
| `increment_clears` | `p_code` | 新的通关次数；不存在返回 null |

### 本地：server.py REST

数据存在 `server.py` 同级的 `.local-data/games.json` 里（首次创建时自动生成）；该路径不通过静态文件接口提供访问。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/create` | 请求 JSON `{message, recipient, author, difficulty, musicStyle, rocketType, backgroundType, planetType, assistMode}`，返回 `{code}`。`difficulty` 为 `easy / medium / hard / challenge`；`musicStyle` 由客户端按背景算出（nebula→epic、aurora→romantic、cloud→lively），创建表单里不再让用户选；`rocketType / backgroundType / planetType` 各 3 选 1；`assistMode` 为布尔值；邀请码为 6 位大写字母+数字（去掉易混淆的 0/O/1/I）。 |
| GET | `/api/game?code=XXXXXX` | 返回 `{message, recipient, author, difficulty, musicStyle, rocketType, backgroundType, planetType, assistMode, clears}`；邀请码不存在返回 404 `{error: "not_found"}`。老游戏缺字段时按默认处理（`clears` 为 0），老字段 `unlockAt` / `easyAfter` 会被忽略。 |
| POST | `/api/clear` | 请求 JSON `{code}`，该邀请码的通关次数 +1，返回 `{clears}`；邀请码不存在返回 404。通关时由前端调一次，试玩不调。 |
| GET | `/` 与其他路径 | 静态文件（`index.html`、`game.js`、`ui.js`、`adapters.js`）。 |

## 文件

| 文件 | 作用 |
| --- | --- |
| `index.html` | 页面骨架 + 全部样式（内联 CSS），竖屏优先，手机端优先。 |
| `game.js` | 游戏核心：循环、飞船/陨石运动、碰撞、进度、难度参数、状态机（含着陆 `landing` 阶段）。**不访问 DOM**，可直接搬进小游戏。 |
| `ui.js` | DOM 界面层：各界面、表单、中英文切换、输入事件、HUD、信件页。只通过小接口驱动 `game.js`。 |
| `adapters.js` | 平台适配层：存储（localStorage）、音频（WebAudio 合成音乐/音效）、网络（后端选择 + Supabase RPC 客户端 + 本地 server.py 客户端）。移植时只换这一个文件。 |
| `server.py` | 纯 Python 标准库本地调试服务器：静态文件 + JSON API，数据存 `.local-data/games.json`。 |
| `.local-data/games.json` | 邀请码游戏数据（运行时生成，不用手动建；不对外暴露）。 |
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

- 线上邀请码存在 Supabase 云数据库里，不设密码，知道邀请码的人都能玩；没有防刷、没有创建者账号体系。**免费项目 7 天无活动会暂停**，暂停后线上邀请码读不到，需手动恢复或加保活。
- 本地邀请码存在本机 `games.json` 里，同样不设密码。
- 音乐是合成旋律，没有真实乐器音色；手机浏览器切后台后音乐可能停掉。
- 画布按 420×640 逻辑尺寸设计，大屏上会居中留边。
