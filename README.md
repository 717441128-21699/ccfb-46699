# 云雾岭茶厂 · 春茶收青称重结算系统

面向茶厂春茶季 200~300 名采茶工的「山上收青称重 → 品级判定 → 离线补传 → 厂里按日工价结算 → 采茶工手机查账申诉 → 核对改账留痕」全链路系统。

- **前端**：TypeScript + React 18 + Vite + React Router（四个核心页面 + 申诉核对/审计页），PWA Service Worker + IndexedDB 离线队列
- **后端**：Express 4 + TypeScript，SQLite（Node 24 内置 `node:sqlite`，无需原生编译），Multer 照片上传
- **数据**：自动播种 268 名采茶工、30 个采茶日、17,205 条过秤记录、590 筐退回（含生成的现场照片）、34 条重复筐场景、100 条申诉、114 条审计痕迹

## 快速开始

```bash
# 1. 安装依赖（Node >= 22，推荐 Node 24）
npm install

# 2. 构建前端 + 编译后端
npm run build

# 3. 启动（首次启动若库为空会自动播种演示数据）
npm start
# 打开 http://localhost:8787
```

开发模式（前后端热更新，Vite 5173 代理 /api 与 /uploads 到 8787）：

```bash
npm run dev          # 同时启动 tsx watch 后端 + Vite
# 或分别：npm run dev:server / npm run dev:web
```

重建演示数据：

```bash
npm run seed:reset   # 删除 server/data/tea.db 并重新播种
npm run seed         # 库为空时播种
```

> 端口可用环境变量 `TEA_PORT`（或 `PORT`）覆盖；数据库路径可用 `TEA_DB` 覆盖。

## 演示账号

| 角色 | 账号 | 密码 | 入口 |
|---|---|---|---|
| 厂部管理员（周建国） | `admin` | `admin123` | 工价设置、结算封批、申诉处理、审计 |
| 收青员（云雾岭点） | `clerk1` | `123456` | 收青称重页（绑定 ST-YWL 收青点） |
| 收青员（九龙岗/白水洞） | `clerk2` / `clerk3` | `123456` | 各自收青点 |
| 采茶工（演示账号，数据最全） | `CG-0001`（登录名小写 `cg-0001` 也可） | `123456` | 手机查账页 `/picker` |

登录页有三个演示账号的一键填充按钮。

## 四个核心页面

1. **收青称重页 `/collect`（平板横屏，大触控目标）**
   - 扫/输采茶工工牌（USB 扫码枪即键盘输入，回车识别），显示档案、茶园、高山/低山、当日已交筐数斤数
   - 电子秤：Web Serial 连接串口秤（默认 9600 8N1，自动解析 kg 读数并换算斤）；无硬件时可用「模拟秤」；也支持手动输入/步进按钮；USB-HID 键盘口秤可直接把读数录入重量框
   - 抽一把数芽叶：分别点记**一芽一叶 / 一芽两叶 / 对夹叶**个数，实时占比条与规则建议级；四级定价：`特级`（一芽一叶占比 ≥ 阈值，默认 60%，可在工价页调整）、`一芽一叶`、`一芽两叶`、`对夹叶`；收青员可人工改判（记录 `overridden`）
   - 整筐退回：原因（发热发红/混有异物/雨水过重/品质不达标）+ 说明 + **必传现场照片**（相机/相册，自动压缩）；退回不计酬，采茶工可见原因与照片
   - 每筐可填筐号；同采茶工/日期/站点、重量差 ≤0.1 斤且筐号相同或 25 分钟内的记录自动标记**疑似重复**，提交时弹窗可当场「剔除/保留」，列表与厂部核对页均可处理
   - **离线**：断网时提交写入 IndexedDB 队列（含照片），工牌目录与元数据已缓存到 localStorage，离线也能完成称重；恢复在线/上线事件/每 20 秒自动补传，`clientUuid` 幂等保证重试不重复入账；队列面板可看待传/异常项
   - 当日本点记录流：品级色块、重量、金额、抽样计数、离线补传/已更正/退回/重复状态，重复条可直接核对

2. **工价设置页 `/pricing`（管理员）**
   - 按日期设置四个品级的采摘工价（元/斤，精确到 0.5/0.01），带调整原因，保存即写 `audit_logs`（前后值 JSON）
   - 判级阈值设置（特级一芽一叶比例、一芽一叶/一芽两叶主导比例）
   - 最近工价/设置变更痕迹列表，可展开前后值
   - 结算与采茶工查账按**所选日期的现行工价**实时核算；收青员只读（接口 403）

3. **结算页 `/settlement`（管理员/收青员查看，管理员封批）**
   - 日期条覆盖整个赛季 30 个采茶日，显示当日工钱与疑似重复数
   - 总览卡片：工钱总额、计酬斤数、筐数、采茶工人数、待核对重复、退回筐数
   - 各品级总重/工价/工钱表；**制茶批次**（每天高山 `PCYYYYMMDD-H`、低山 `PCYYYYMMDD-L` 各一批，含品级明细与封批状态）；**茶园 × 高山/低山**分组汇总
   - 采茶工当日工资表（工牌号/姓名/茶园片区/四级斤数/总斤数/工钱，可搜索、可展开全部）
   - 一键导出带 BOM 的 CSV（Excel 直接打开）；「确认当日结算/封批」写审计；有待处理重复/申诉时横幅引导到核对页

4. **采茶工查账页 `/picker`（手机网页，移动端布局 + 底部三标签）**
   - 登录后显示累计工钱、累计斤数、有效筐数、退回筐数、待处理申诉、疑似重复暂计提示
   - 日期横滑选择：当天四级鲜叶斤数、单价、工钱条形明细与合计
   - 当天每一筐卡片：时间、筐号、品级、重量、工钱、抽样计数、更正/重复状态；退回筐红色卡片显示原因与**现场照片（可放大）**
   - 退回记录标签页集中查看所有被退筐与照片
   - 申诉标签页：对任意筐发起重量/品级/退回/重复/其他申诉，可填主张值与照片凭证；查看工单状态与厂里回复

5. **申诉核对页 `/review`（收青员 + 管理员）**：待处理/已处理工单，弹窗查看申诉内容、关联记录与照片；可直接改重量、改品级、撤销退回，填写回复后提交（有改账则工单状态为 `adjusted`）；所有改账走统一 `correctRecord`，前后值进审计。另有「重复筐核对」标签页集中处理系统标记。

6. **改账痕迹页 `/audit`**：按动作筛选、分页、展开任意记录的修改前/后 JSON。

## 业务规则与口径

- **判级**（前后端同一套实现：`server/src/grading.ts` 与 `web/src/grading.ts`）：
  1. 一芽一叶占比 ≥ `special_threshold`（默认 0.60）→ 特级
  2. 否则一芽一叶占比 ≥ `bud1_min_ratio`（默认 0.35）且为三者最多 → 一芽一叶
  3. 否则一芽两叶占比 ≥ `bud2_min_ratio`（默认 0.40）或为最多 → 一芽两叶
  4. 其余 → 对夹叶
- **计酬口径**：`status='normal'` 且未被判 `exclude`、且不是「疑似重复待核对」（`dup_flag=1 AND dup_resolution IS NULL`）的记录；金额 = 重量 × 当日该级现行工价（结算/查账实时 JOIN `price_rules`）。
- **重复筐**：提交幂等键 `client_uuid` 防重传；服务端相似度检测标记 `dup_flag/dup_of_id`；核对结论 `keep`（两条有效）或 `exclude`（第二条置 `excluded` 不计酬），均写审计。
- **退回**：`weigh_records.status='rejected'`，金额为 0，保留原因/说明/照片；申诉成立可撤销退回恢复计酬（审计保留）。
- **审计**：`audit_logs` 只追加；覆盖记录更正、重复核对、申诉处理、工价调整、设置变更、结算封批、系统初始化。

## 目录结构

```
workspace/
├── package.json            # 脚本与依赖
├── scripts/
│   ├── dev.mjs             # 并行启动前后端
│   ├── check-db.mjs        # 种子数据校验
│   └── smoke-api.mjs       # 35 项端到端 API 冒烟
├── server/
│   ├── tsconfig.json
│   ├── data/tea.db         # SQLite（播种生成，WAL）
│   ├── uploads/photos/     # 退回/申诉照片（种子 PNG + 上传）
│   └── src/
│       ├── index.ts        # Express 入口、静态托管、SPA 回退
│       ├── db.ts           # node:sqlite 连接、schema、审计/哈希
│       ├── grading.ts      # 判级规则
│       ├── auth.ts         # HMAC 无状态 token + 角色中间件
│       ├── services.ts     # 工价/批次/照片/记录塑形/计酬口径
│       ├── corrections.ts  # 统一改账/重复核对（留痕）
│       ├── upload.ts       # multer 照片上传
│       ├── seed.ts         # 演示数据生成（确定性随机）
│       ├── seed-cli.ts     # npm run seed[:reset]
│       ├── seed-photos.ts  # 纯 Node 生成 PNG 证据图
│       └── routes/         # auth meta prices records appeals settlement picker
└── web/
    ├── vite.config.ts  tsconfig.json  index.html
    ├── public/         # sw.js（离线缓存）manifest.webmanifest favicon.svg
    └── src/
        ├── main.tsx  App.tsx  styles.css  api.ts  auth-context.tsx  grading.ts
        ├── components/ui.tsx
        ├── offline/queue.ts   # IndexedDB 队列 + 同步引擎
        ├── scale/useScale.ts  # Web Serial + 模拟秤
        └── pages/             # Login Collect Pricing Settlement Review Audit Picker
```

## API 一览（均为 `/api` 前缀，除登录/健康检查外需 `Authorization: Bearer <token>`）

- `POST /auth/login`、`GET /auth/me`
- `GET /meta`、`GET /pickers/directory`、`GET /pickers/by-badge/:badge?date=`、`GET /pickers?q=`
- `GET/PUT /prices?date=`、`PUT /prices/:date`、`GET/PUT /settings`、`GET /audit`
- `POST /records`（幂等建账/退回）、`POST /records/dup-check`、`POST /records/upload/photo`、`GET /records`、`GET /records/:id`、`POST /records/:id/correct`、`POST /records/:id/resolve-dup`
- `GET /appeals`、`GET /appeals/mine`、`POST /appeals`、`GET /appeals/:id`、`POST /appeals/:id/handle`
- `GET /settlement/dates`、`GET /settlement?date=`、`GET /settlement/export.csv?date=`、`POST /settlement/confirm`
- `GET /picker/overview`
- `GET /health`；照片静态路径 `/uploads/photos/...`

## 离线使用说明（山上收青点平板）

1. 首次在有网环境用 `clerk1 / 123456` 登录 `/collect`，浏览器会缓存应用外壳（Service Worker）、268 人工牌目录、元数据与工价阈值。
2. 山上信号中断时照常称重/判级/退回拍照，记录进本机 IndexedDB，页面顶部显示「离线 · 待传 N」。
3. 回到有信号处（或点击「立即同步」）自动按顺序补传；服务端按 `clientUuid` 去重，弱网重试不会产生重复账。
4. 推荐平板使用 Chrome/Edge 并以「添加到主屏幕」方式打开（manifest +  standalone）；串口电子秤需 Chromium 内核浏览器与 HTTPS 或 localhost 环境（本机 `http://127.0.0.1:8787` 视为安全上下文）。

## 验证

- `npm run typecheck:web` 与 `npx tsc -p server/tsconfig.json --noEmit` 均 0 错误；`npm run build` 通过。
- `node scripts/smoke-api.mjs`（对运行中的服务，`BASE` 可指定）覆盖登录权限、元数据、查账、结算、CSV、申诉、离线幂等、重复标记、改账、调价权限等 35 项断言。
