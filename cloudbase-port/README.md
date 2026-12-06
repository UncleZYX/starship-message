# CloudBase 移植版：星语飞船

本目录是 `starship-message` 小游戏的 CloudBase PostgreSQL 移植副本。仓库根目录的原始 Supabase 版本和 GitHub Pages 链接保持不动；CloudBase 前端、云函数、迁移 SQL 和配置都放在本目录内。

## 当前状态

- CloudBase 环境：`doubao-base01-d5gnw3pljae742898`，地域 `ap-shanghai`。
- PostgreSQL 表：`public.games`，版本化迁移已在云端应用成功。
- 五个 Event 云函数：`createGame`、`getGame`、`incrementClears`、`postScore`、`getBestScore`。
- 浏览器端已完成创建、按邀请码读取、通关计数三条链路复测。
- CloudBase 静态托管试玩地址：

  https://doubao-base01-d5gnw3pljae742898-1551886799.tcloudbaseapp.com/starship-cloudbase/

- 原始 GitHub Pages 地址未改动：

  https://unclezyx.github.io/starship-message/

## 目录结构

```text
cloudbase-port/
├── web/                         # CloudBase 静态前端副本
│   ├── index.html                # 页面骨架，加载 CloudBase Web SDK CDN
│   ├── adapters.js              # 存储、音频和云函数网络适配层
│   ├── game.js / ui.js          # 游戏核心与界面层
│   └── qrcode.min.js / share-cover.jpg
├── functions/
│   ├── createGame/               # 创建邀请信件
│   ├── getGame/                  # 按邀请码读取信件
│   ├── incrementClears/          # 通关次数 +1
│   ├── postScore/               # 保存通关分数
│   └── getBestScore/            # 查询全网最高分或指定邀请码最高分
├── cloudbase/migrations/         # PostgreSQL 版本化迁移 SQL
├── schema/games.schema.json      # PG 表字段、枚举和约束说明
├── cloudbaserc.json              # CLI 环境、迁移目录和函数配置
└── .gitignore
```

## 云函数映射

| 前端接口 | CloudBase 云函数 | 入参 | 返回 |
| --- | --- | --- | --- |
| `Net.createGame` | `createGame` | `message`, `recipient`, `author`, `difficulty`, `rocketType`, `backgroundType`, `planetType`, `musicStyle`, `assistMode` | `{ code }`；失败返回 `{ error }` |
| `Net.getGame` | `getGame` | `code` | 标准化信件对象；不存在返回 `{ error: 'not_found' }` |
| `Net.postClear` | `incrementClears` | `code` | `{ clears }`；不存在返回 `{ error: 'not_found' }` |
| `Net.postScore` | `postScore` | `code`, `difficulty`, `score`, `duration`, `distance`, `hits` | 保存本场分数；非法分数返回 `{ error }` |
| `Net.getBestScore` | `getBestScore` | `code`；空字符串表示全网 | 全网最高分或指定邀请码最高分；无记录返回 `record: null` |

## 数据库字段

前端使用 camelCase，PG 表使用 snake_case。函数内部完成字段映射。

| PG 列 | 前端字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `code` | `code` | varchar(6) | 必填 | 6 位邀请码，主键，排除易混淆字符 `0/O/1/I` |
| `message` | `message` | text | 必填 | 信件正文，1–2000 字 |
| `recipient` | `recipient` | text | `''` | 收信人昵称，最多 32 字 |
| `author` | `author` | text | `''` | 寄信人昵称，最多 32 字 |
| `difficulty` | `difficulty` | enum | `medium` | `easy / medium / hard / challenge` |
| `rocket_type` | `rocketType` | enum | `classic` | `classic / cartoon / future` |
| `background_type` | `backgroundType` | enum | `nebula` | `nebula / aurora / cloud` |
| `planet_type` | `planetType` | enum | `earth` | `earth / pink / crystal` |
| `music_style` | `musicStyle` | enum | `lively` | `lively / romantic / epic` |
| `assist_mode` | `assistMode` | boolean | `false` | 辅助模式开关 |
| `clears` | `clears` | integer | `0` | 通关次数，非负 |
| `created_at` / `updated_at` | 不暴露给表单 | timestamptz | `now()` | 记录创建和更新时间 |

## 凭证边界

- 后端服务端凭证只保存在云端函数环境变量 `CLOUDBASE_APIKEY`，用于函数访问 PostgreSQL；不写入仓库、前端、日志或最终回复。
- 前端 `adapters.js` 中的 CloudBase publishable key 是浏览器公开客户端凭证，只用于匿名会话和云函数调用，不等同于后端 `service_role` 服务端 Key。
- 浏览器不直连 `public.games` 或 `public.score_records`；所有读写都经过云函数。

## 安全加固清单

1. **域名校验**：函数检查 Origin / Referer，只允许配置的托管域名和原始 GitHub Pages 域名。
2. **邀请码约束**：6 位格式由函数正则校验，PG 主键保证唯一；无效字符和重复码在服务端处理。
3. **输入长度与枚举白名单**：正文、昵称长度受限；难度、外观、星球、音乐风格只接受白名单值，无效值回退默认。
4. **服务端限流**：按浏览器指纹使用 PostgreSQL 计数器做分布式限流；创建、读取、通关分别限制频率。
5. **数据库约束**：PG CHECK 约束覆盖长度、枚举、非负通关次数和邀请码格式；RLS 已启用，未向 `anon` / `authenticated` 开放业务表 GRANT。
6. **查询方式**：函数使用 CloudBase PG 查询构造器读写表，不拼接原始 SQL 字符串。
7. **凭证隔离**：服务端 Key 只存在云端函数环境变量；前端只持有公开 publishable key。
8. **最小函数暴露**：OPA 策略放行客户端调用云函数；当前环境只有本项目三个函数。后续新增私有函数时，需要复核 OPA 策略和函数访问规则。

## 本地部署与复测

```bash
# 1. 登录 CloudBase CLI
tcb login

# 2. 在 cloudbase-port 目录应用 PostgreSQL 迁移
tcb db pg migration up -e doubao-base01-d5gnw3pljae742898

# 3. 部署云函数
tcb fn deploy createGame getGame incrementClears postScore getBestScore

# 4. 部署静态前端到独立托管路径
tcb hosting deploy ./web /starship-cloudbase
```

函数环境变量中的 `CLOUDBASE_APIKEY` 在云端控制台或 CLI 函数配置中维护；`cloudbaserc.json` 只保存非敏感的 `ALLOWED_HOSTS`。

## 已知限制

- 限流当前使用 PostgreSQL 计数器；指纹基于请求 IP 与域名，未做浏览器设备去重，正式开放前可按需叠加登录态或验证码。
- 通关计数已由数据库 RPC `increment_game_clear` 原子递增，并同步刷新 `updated_at`。
- 计分：难度倍率为简单 1.0、中等 1.1、困难 1.3、挑战 1.5；基础分按存活时长 80%、飞船移动轨迹像素距离 20% 计算，距离累计上限为 10000 像素；每次被陨石击中扣当前结算分 10%；开启导弹护航辅助模式后总分按 50% 计算。失败页显示当前邀请码下最高分；胜利页显示所有玩家全网最高分。
- 后端 Event 云函数按官方迁移说明使用 `@cloudbase/js-sdk` v3；该 SDK 同时兼容 Node 服务端和 Web 浏览器调用。
- 旧 Supabase 数据按要求不迁移；本目录只承载 CloudBase 新链路。
