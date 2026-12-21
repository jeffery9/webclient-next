# WebClient Next

**面向 Odoo 20 的后端 Web 客户端外壳替换（shell replacement）**：以 OWL 3 组件替换 Odoo 原生 webclient 的可视外壳、路由、动作管理与视图容器，同时复用 Odoo 的服务/插件栈、注册表、ORM、RPC 与 QWeb 编译器，使业务模块的注册与扩展继续生效。

| 项目 | 值 |
|---|---|
| Odoo 版本 | 20.0 |
| 模块名 | `webclient_next` |
| 版本 | `20.0.1.0.0` |
| 依赖 | `base`、`web`、`bus` |
| 技术栈 | Odoo 20 / Python / OWL 3 / QWeb / SCSS |
| 许可证 | `LGPL-3`（模块清单声明） |

> **状态声明（请先阅读）**：本项目**尚未宣称「完全兼容 Odoo 模块的 web 定制」**。静态契约与离线门禁已收口，真实 Odoo 20 实例上的基础流程抽样可用；但全量实机验收（B-W1…B-W17）未执行，7 条扩展契约仍为显式 L3 边界，视觉样式未达到 Odoo 像素级 UX。详见[当前状态](#当前状态)与[已知边界与限制](#已知边界与限制)。

---

## 目录

- [项目定位](#项目定位)
- [当前状态](#当前状态)
- [核心能力](#核心能力)
- [架构分层](#架构分层)
- [SSR 研究（提案）](#ssr-研究提案)
- [WASM 研究（提案）](#wasm-研究提案)
- [目录结构](#目录结构)
- [安装与启用](#安装与启用)
- [测试与门禁](#测试与门禁)
- [扩展方式](#扩展方式)
- [已知边界与限制](#已知边界与限制)
- [文档索引](#文档索引)
- [相关项目](#相关项目)
- [许可证](#许可证)

---

## 项目定位

Odoo 的后端 SPA 由 `web` 模块承载。第三方与标准业务模块通过注册表、`patch()`、模板 `t-inherit`、资产束、服务名与动作描述符扩展它。直接在 `web` 上做 UI 改造会与原生实现耦合，而完全重写客户端又会破坏这些扩展面。

`webclient_next` 的取舍是 **shell 替换**：

1. **替换外壳**：页面模板、资产束、路由入口、启动链、全局导航（应用菜单、公司切换、用户菜单、systray、命令面板）、动作服务与控制器/视图容器均由本模块接管。
2. **保留运行时契约**：继续依赖 Odoo 的 `mountComponent`、OWL 3、服务/插件栈、registry 分类与 `useRegistry`、`patch` 工具、QWeb 编译器、ORM plugin、`rpc` 与 `/web/action/load` 等数据端点。
3. **不拷贝原生实现**：不复制 Odoo/EE 源码、图标或模板原文；不复刻独立客户端运行时、QWeb→IR 编译器与 JSON-2 wire。
4. **失败显式化**：模块扩展面按 L1（直接消费）/ L2（有界适配）/ L3（声明边界并给出替代通道）三级处理，不存在「静默丢弃」。

---

## 当前状态

以下状态以 `doc/webclient-next-spec.md` 与本次仓库快照为准（2026-12-20）：

| 维度 | 结果 | 说明 |
|---|---|---|
| 离线纯函数向量（Node 10 套） | **3567 / 3567 PASS** | 11 个无框架导入纯模块，普通 Node 即可回放 |
| Python 离线向量（`test_web_vectors.py`） | **587 PASS** | 声明门禁 29、菜单/设置 74、动作 104、引导 wire 100、shell 接线 280 |
| Hoot 浏览器测试 | **18 / 18 PASS**（135 assertions） | 经 Odoo `web.assets_unit_tests` 束在 `/web/tests` 执行 |
| 真实 Odoo 20 实例抽样 | 部分通过 | 2026-12-18/19 完成资产束编译、登录、菜单、form/list/kanban、深链恢复、bus 多标签通知、`/odoo` Service Worker、mail/discuss 挂载等 |
| B-W1…B-W17 全量实机验收 | **未执行** | 见规格书 §13.3 |
| 扩展契约分级 | 40 条：L1 27 / L2 6 / L3 7 | 详细分级与替代通道见规格书 §9、§14 |
| 「完全兼容 Odoo 模块」 | **未达成** | 结论与达成条件见规格书 §13.4、§13.7 |

**已验证可用的主要流程**（实机抽样，非全量保证）：登录与 `/web`、`/odoo` 引导；应用菜单与导航；自有 `ActionManager` 下的表单、列表、看板视图；搜索筛选/分组/收藏；`switchView` 与 `doAction`；深链恢复（如 `/odoo/customer-invoices/1`）；`/odoo/discuss` 挂载与消息发送；`<chatter/>` 挂载 mail 原生 Chatter；`target: "new"` 动作对话框与 My Preferences 弹窗；bus 多标签通知；Service Worker 注册。

---

## 核心能力

### 外壳与启动

- **硬禁用原生 WebClient**：`web_start.js` 在 `boot()` 前调用 `disableNativeWebclient()`，并从 shell 束中移除原生 `webclient.xml` 根模板，确保 Odoo 自带 `WebClient` 不会挂载；禁用证据发布到 `odoo.__WCN_NATIVE_DISABLED__`（8 个驱动键全为 `false` 时 `valid === true`）。
- **唯一启动入口**：`boot()` 负责挂载点准备、引导 JSON 准入、配色方案、登录/门户/内部三分支选择与启动失败兜底（`StatusPage`）。
- **拒绝注入**：引导 payload 超限或公司上下文不闭合时降级为 `{"wire_major":0}` 状态页，不产出畸形 JSON 或服务端 500。

### 路由、响应与安全边界

- 覆写原生 SPA 路由（`/web`、`/odoo`、`/odoo/<path>` 等）、登录页与门户落地页，不新增路由别名；认证、验证码与注册仍由 Odoo 负责。
- 每个 shell 响应统一安装 `X-Frame-Options: DENY` 与 `Cache-Control: no-store`。
- 有界输入：引导 JSON ≤ 65536 字节、公司 ≤ 64、门户动作 ≤ 64、重定向经 `safe_redirect` 同源校验；HTML 字段经白名单清洗；动作/注册表/搜索收藏均有准入上限。

### 动作、注册表与扩展面

- 自有动作服务与动作栈（`doAction` / `switchView` / `restore` / `loadState` / `loadAction` / `doActionButton`），支持 `target: "new"` 对话框、`ir.actions.act_window_close` 与深链恢复。
- 注册表准入与具名宿主覆盖 `actions`、`views`、`fields`、`view_widgets`、`cogMenu`、`user_menuitems`、`systray` 等类别，并对第三方条目的非法形状与异常做隔离降级。
- 提供 `webclient_next.assets_custom` 空资产束，供其他 addon 追加 JS/XML/CSS/模板。
- 服务端模型 `web.webclient_next.action` 校验客户端动作 tag（`<addon>.<name>`，≤ 64 字节、唯一、门户上限 32）；`views/webclient_actions.xml` 预置 13 个客户端动作声明。

### 视图与字段

| 能力 | 说明 |
|---|---|
| 表单 | 分组/页面/notebook、`<app>` / `<block>` / `<setting>` 设置布局、读写模式切换（含 `edit_mode="read"` 读优先）、onchange、Discard/Reload、必填校验、x2many 内联与行对话框、`<chatter/>` 挂载 mail 原生 Chatter、HTML 字段白名单渲染与编辑、图片/二进制字段上传预览、状态栏按钮 |
| 列表 | 搜索栏、筛选/分组/收藏、列排序、内联行编辑（`editable="top"|"bottom"`）、分页与归档过滤 |
| 看板 | `default_group_by` 分组列、未分组自适应网格、`js_class` 描述符约定、进度条、QWeb `<templates>` 卡片、sample 图与卡片字段挂载 |
| 其他视图 | pivot、graph、gantt、calendar、hierarchy、activity、period_grid、tree_editor、QWeb 模板视图（Source / sandboxed Preview） |
| 搜索与收藏 | 通过 `ir.filters` 的 `app_get_favorites` / `create_or_replace` 持久化收藏，支持默认、共享、删除与列表状态恢复 |

### 会话与实时

- 复用 Odoo `bus` 服务做实时失效与多标签通知；会话过期回登录页；安全上下文下注册 `/odoo` Service Worker；支持 `RPCCache` 离线缓存（失败不阻断启动）。
- 资源加载、网络异常与重同步状态由纯函数判定（有界退避、面板恢复、订阅裁剪）。

---

## 架构分层

```
浏览器请求 /web · /odoo · /web/login
  └─ controllers/home.py           覆写原生路由、安装响应头、切换 shell 模板
       └─ models/web_bootstrap_pure.py   无 Odoo 依赖的 wire 判定与有界编码
            └─ views/webclient_bootstrap.xml   webclient_next.webclient_shell
                 └─ static/src/js/web_start.js   唯一 boot 入口（先硬禁用原生 WebClient）
                      └─ web_app.js   boot() → 登录 / 门户 / 内部 App
                           └─ web_action_manager.js   自有动作服务、动作栈与控制器派发
                                └─ web_views.js / web_form.js / web_search.js
                                     └─ web_*_pure.js（纯判定） → QWeb 模板（xml/）
```

- **纯判定层与编排层分离**：所有准入、状态机与有界校验落在 Python `*_pure.py`（无 Odoo 导入）与 JS `web_*_pure.js`（无 `@odoo/`/`@web/` 导入），可由离线向量回放；OWL 组件只负责编排与渲染。
- **资产束**：
  - `webclient_next.assets_web`：shell 专用束。包含 `web.assets_backend`，加载 `web.css`，用三条 `remove` 指令物理剔除原生 `webclient`、`views`、`search` 三棵树，注入 SCSS 变量桥、`assets_custom` 与 shell-only 契约模块（`web_file_handler`、`web_relational_utils`、`web_formatters`、`web_standard_field_props`、`web_native_view_contracts`），最后加载 `web_start.js`。
  - `webclient_next.assets_custom`：供其他 addon 追加资源的空通道。
  - `web.assets_backend`：追加纯判定模块、编排 JS 与模板，保证注册副作用在 `boot()` 前完成。
- **样式隔离**：`web.css` 与 SCSS 变量桥只进入 shell 束，不泄漏到 Odoo 后端与测试束；被移除原生 SCSS 带走的变量由 `scss/variables.scss` 以 `!default` 闭合恢复。

---

## SSR 研究（提案）

> **状态**：仅研究提案，**仓库尚未实现 SSR**。当前为纯客户端渲染：`views/webclient_bootstrap.xml` 输出空 `#app-root` 与引导 JSON，页面脚本加载后由 `boot()` 挂载 OWL 组件树。完整评估见 [`docs/ssr-research.md`](docs/ssr-research.md)。

- **结论**：优先推进低风险的 **SSR-lite**——（A）服务端 QWeb 预渲染可见外壳骨架与加载态；（B）服务端以现有纯判定层生成菜单、动作描述符与公司/locale 上下文并作为首屏初始数据内联，减少首屏 RPC 瀑布。二者不要求 OWL 组件在服务端执行，也不要求 hydration，可由现有 CSR 安静接管。
- **暂缓项**：完整同构 HTML SSR（服务端执行 OWL 渲染 + 客户端 hydration）需先满足三个前提——所用 `@odoo/owl` 版本提供 hydration 契约、编译后资产束可在服务端加载、以及 `patch()` / `t-inherit` / `assets_custom` 等运行时扩展具备服务端可观测或降级策略；条件不满足时预渲染 HTML 会与客户端首帧不一致。
- **中期 PoC**：只读列表行、看板卡片或表单只读区的「片段岛屿」（方案 D），检测到第三方扩展覆盖时该区域退回 CSR。
- **可用基础**：JS/Python 纯判定层无框架依赖且可离线回放；引导 wire 已在服务端有界生成；shell 页面本由 QWeb 服务端渲染；现有 3567 条 Node 向量、587 条 Python 向量与 Hoot 18 用例可作为不退化门禁。
- **主要障碍**：服务端 QWeb 与前端 OWL QWeb 模板双栈；第三方注册/覆盖在服务端不可观测；认证页面不可跨用户缓存；CSP、内联数据转义与预取数据 ACL 一致性需重新评审。
- **研究计划**：Phase 0 基线与限制实测 → Phase 1 SSR-lite（A + B，失败自动回退 CSR）→ Phase 2 片段岛屿 PoC → Phase 3 同构 SSR 立项或否决。度量指标、验收清单与待决问题见 [`docs/ssr-research.md`](docs/ssr-research.md)。

---

## WASM 研究（提案）

> **状态**：仅研究提案，**仓库当前未引入任何 WASM 产物、构建目标或加载代码**。完整评估见 [`docs/wasm-research.md`](docs/wasm-research.md)。

- **定位**：WASM 只作为纯判定层背后的可选实现与加速手段，不替代 OWL 组件、registry、`patch()`、服务栈或 QWeb 模板；JS 实现在任何情况下都保留为回退路径与对拍基准。
- **优先方向**：① **共享判定内核**——将已从 Rust 侧移植的规则收敛为 Rust → WASM 单一实现，消除 Python/JS 双份手工移植的漂移；② **重计算热点**——大表单 arch 解析、万级列表搜索/过滤/排序、x2many diff、看板分组，须先经 profiling 证明瓶颈再替换。
- **暂缓/单独立项**：离线 SQLite WASM + OPFS 缓存（配额、加密、多标签锁、权限一致性成本高）；WASM 表达式沙箱（QWeb/域语义对齐成本高）。
- **集成约束**：CSP 需允许 `'wasm-unsafe-eval'`；`.wasm` 需以 `application/wasm` 提供并带版本化 URL；Odoo 资产束不打包 `.wasm`，需按需异步加载，不进入 `boot()` 关键路径；跨边界调用须批量传参；首期不依赖线程/SIMD。
- **验证与门禁**：每个迁移函数保留 JS 实现，离线向量双路径对拍输出须完全一致；加载失败、MIME 错误、超时、CSP 拒绝四类场景无感回退；`.wasm` 体积设 CI 上限；既有 3567 条 Node 向量、587 条 Python 向量与 Hoot 18 用例保持 PASS。
- **研究方向**：Phase 0 基线与约束确认 → Phase 1 最小 PoC（共享内核或热点模块，双路径对拍）→ Phase 2 热点扩展/文件处理 → Phase 3 离线层或服务端复用的立项或否决。详见研究文档第 4–8 节。

---

## 目录结构

```
.
├── README.md
├── docs/                            研究提案与随仓库提供的规范基线
│   ├── ssr-research.md             SSR 研究提案
│   ├── wasm-research.md            WASM 研究提案
│   └── owcs/                       OWCS 规范正文与形式化模型
│       ├── SPECIFICATION.md        规范性正文（§11/§12/§13 verbatim 嵌入基线）
│       └── 10-formal-models/       形式化语法、类型系统与模型（6 份）
└── webclient_next/                  Odoo 模块根目录
    ├── __manifest__.py              资产束、依赖与模块元数据
    ├── __init__.py
    ├── controllers/                 路由覆写与引导注入
    │   ├── home.py                  web_client / web_login / 门户落地页
    │   └── session.py               继承原生会话控制器（无别名路由）
    ├── models/                      服务端模型与纯判定
    │   ├── web_action.py            web.webclient_next.action 声明门禁
    │   ├── web_action_gate.py       动作请求/结果/注册表纯判定
    │   ├── web_bootstrap_pure.py    引导/登录 wire 判定与有界编码
    │   ├── web_menu.py              菜单加载适配
    │   ├── web_menu_pure.py         菜单树翻译与准入
    │   ├── web_qweb.py              QWeb 模板查寻与沙箱预览
    │   └── ir_filters.py            收藏（favorites）RPC 扩展
    ├── views/
    │   ├── webclient_bootstrap.xml  webclient_shell 页面模板
    │   └── webclient_actions.xml    13 个客户端动作声明
    ├── security/ir.access.csv       模型访问权限（用户读 / 管理员 CRUD）
    ├── static/
    │   ├── src/css/web.css          shell 设计系统与组件样式
    │   ├── src/scss/variables.scss  SCSS 变量桥（闭合恢复被移除变量）
    │   ├── src/img/                 标识资源
    │   ├── src/js/
    │   │   ├── web_start.js         唯一启动入口
    │   │   ├── web_app.js           外壳、启动、导航、状态页、登录、门户
    │   │   ├── web_action_container.js 动作容器、动作栈、动作对话框
    │   │   ├── web_views.js         视图容器与各类视图
    │   │   ├── web_view_form.js     表单、字段控件、布局块、Chatter 挂载
    │   │   ├── web_view_layout.js   表单布局块与 ViewWidget
    │   │   ├── web_search.js        搜索栏、筛选/分组/收藏 UI
    │   │   ├── web_session.js       会话与实时
    │   │   ├── web_*_pure.js        无框架导入的纯判定模块
    │   │   ├── web_native_stubs.js  单一原生 JS stub（合并 5 个旧 stub）
    │   │   └── web_native_compat_pure.js  framework-free 兼容判定（不入 stub）
    │   ├── src/xml/                 6 份 QWeb 模板（共 118 个模板）
    │   └── tests/                   Hoot 浏览器测试（18 用例）
    ├── tests/                       离线向量与规格校验脚本
    │   ├── test_web_*.mjs           10 套 Node 纯函数向量（3567 条）
    │   ├── test_web_vectors.py      Python 离线向量与接线断言（587 条）
    │   └── verify_ows_spec_dsl.py   规范 DSL 校验（形式化基线见 docs/owcs）
    └── doc/                         规格、契约、审计与架构文档
```

---

## 安装与启用

### 前置条件

- Odoo **20.0** 源码或发行版（含 `base`、`web`、`bus` 模块）
- PostgreSQL
- 运行离线测试另需 Node.js（已在 v22 验证）与 Python 3.10+（仅标准库）

### 安装步骤

1. 将模块目录放入 Odoo 的 addons 搜索路径，或建立符号链接：

   ```bash
   ln -s /path/to/repo/webclient_next /path/to/odoo/addons/webclient_next
   # 或启动时追加：--addons-path=/path/to/odoo/addons,/path/to/repo
   ```

2. 安装模块并停止：

   ```bash
   odoo-bin -d <database> -i webclient_next --stop-after-init
   ```

   也可在 Odoo 后台「应用」中更新应用列表后安装 **WebClient Next**。

3. 启动服务并访问 `http://<host>:8069/web` 或 `http://<host>:8069/odoo`。

### 注意事项

- 安装后，**所有内部用户的 `/web`、`/odoo` 后端页面都会切换到本模块的 shell**；这是全局外壳替换，不是按用户启用的主题。
- 升级或修改样式/模板后，如页面仍使用旧资产，请升级模块（`-u webclient_next`）或移除 `ir.attachment` 中的资产缓存附件以触发重新编译。
- 卸载模块后，原生资产束恢复；建议卸载后重启服务并清理资产缓存。
- QWeb 模板视图依赖 `ir.ui.view` 的 `qweb` 类型预览；原生 `ir.actions.act_window.view` 的 `view_mode` 选择集不含 `qweb`，数据库层面无法直接建立 `qweb` 动作视图。

---

## 测试与门禁

在仓库根目录执行。所有离线测试不依赖 Odoo 运行时。

### 1. Node 纯函数向量（10 套，3567 条）

```bash
for f in webclient_next/tests/test_*.mjs; do
  node "$f" || break
done
```

| 套件 | 条数 | 覆盖 |
|---|---:|---|
| `test_web_client_pure.mjs` | 532 | 启动、路由、导航、地址恢复、注册表准入 |
| `test_web_views_pure.mjs` | 452 | 视图描述符、列表/看板/图表等纯判定 |
| `test_web_forms_pure.mjs` | 852 | 表单状态机、字段、布局、HTML/图片、widget |
| `test_web_form_meta.mjs` | 336 | 表单/列表/看板 arch 解析 |
| `test_web_search_pure.mjs` | 588 | 搜索、筛选、分组、收藏状态 |
| `test_web_session_pure.mjs` | 364 | 会话、重同步、实时帧 |
| `test_web_extensions_pure.mjs` | 173 | 扩展契约准入与分级 |
| `test_web_action_manager_pure.mjs` | 86 | 动作管理、对话框、搜索查询准入 |
| `test_web_replacement_pure.mjs` | 43 | 替换链纯判定 |
| `test_web_pure.mjs` | 141 | 路由编解码、菜单、看板折叠、仪表盘等基础纯函数 |

### 2. Python 离线向量（587 条）

```bash
python3 webclient_next/tests/test_web_vectors.py
```

覆盖：客户端动作声明门禁（29）、菜单翻译与设置（74）、动作翻译（104）、引导 wire（100）、shell 接线静态断言（280，含物理移除、SCSS 契约、硬禁用开关、样式隔离与反向门禁、原生 stub 单文件合并）。

### 3. 语法与结构检查

```bash
for f in webclient_next/static/src/js/*.js; do node --check "$f" || exit 1; done
python3 -m compileall -q webclient_next/models webclient_next/controllers webclient_next/tests
```

### 4. Hoot 浏览器测试

`static/tests/**/*` 已通过 `__manifest__.py` 的 `web.assets_unit_tests` 束收录（18 个用例 / 135 条断言）。在已安装本模块的 Odoo 实例中打开 `/web/tests`（Hoot 测试页），筛选 `webclient_next` 标签或对应测试文件即可运行；测试环境需能加载 `web.assets_backend` 与 `web.assets_unit_tests`。

### 5. 规格 DSL 校验（随仓库全绿）

```bash
python3 webclient_next/tests/verify_ows_spec_dsl.py
```

该脚本校验 `doc/odoo-webclient-spec.bnf` 与 `doc/odoo-webclient-grammar.bnf` 的结构不变量。所需基线全部随仓库提供：规范正文 `docs/owcs/SPECIFICATION.md`（§11/§12/§13 的 verbatim 嵌入基准），以及 `docs/owcs/10-formal-models/` 下的 `01-grammar.ebnf`、`02-types.ts`、三份模型（状态机、序列图、结构模型）与目录说明。脚本从仓库根 `docs/owcs/` 读取，不再依赖仓库外层路径；独立检出即可全绿（763 PASS / 0 FAIL）。

---

## 扩展方式

1. **追加资产**：在自有 addon 的 manifest 中向 `webclient_next.assets_custom` 追加 JS/XML/CSS；该束在模板之后、`web_start.js` 之前加载，注册副作用早于 `boot()`。
2. **注册客户端动作**：向 Odoo `registry.category("actions")` 注册组件，并在 `ir.actions.client` 中使用对应 tag；若需服务端声明门禁，在 `web.webclient_next.action` 中登记 tag（`<addon>.<name>`，≤ 64 字节，全局唯一）。
3. **视图与字段扩展**：注册 `views` / `fields` / `view_widgets` 条目，遵循描述符键形状与 `extractProps` 约定；通过 `js_class` 绑定视图专用解析器与字段类。
4. **自有替代通道**：原生的 `patch()` 与 `t-inherit web.*` 扩展方式不在本 shell 中生效，可改用 `view_extensions`、`component_overrides` 或 `assets_custom` 通道（均为 L3 显式替代，详见规格书 §9.4、§14.5）。

---

## 已知边界与限制

- **物理移除原生三棵树**：`webclient_next.assets_web` 通过三条 `remove` 指令移除 `web/static/src/{webclient,views,search}/**/*`。这保证原生外壳不会残留，但也导致依赖这些模块或 `t-inherit` 父模板的第三方代码无法执行；控制台会出现三类已登记基线错误（缺失父模板、缺失 `@web/...` 模块名、二次未加载 job）。被移除原生类的 `patch()` 站点（51 处业务模块）失效。
- **7 条 L3 契约**：`K16/K17/K18/K19/K21/K37/K39`（`form_compilers`、`debug`/`command_provider`、`mail.*`/`discuss.*` 注册类别、测试/公开页类别、`patch()`、资产/模板规模、模块内部与测试类别），均已有替代通道或文档声明，但不等同于原生扩展兼容。
- **实机验收未完成**：B-W1…B-W17 全量实机项未执行；静态门禁 PASS 仅证明源码级一致性与纯函数行为，不构成运行时兼容证据。
- **视觉差异**：自有 `web.css` 为独立设计系统，未达到 Odoo 像素级 UX；`o_web_client` body 类、部分 head 元信息、`o_view_controller` 等差异已登记在规格书 §14.5。
- **已知功能边界**：看板拖拽排序/跨列移动/快速创建未实现；设置页不提供原生 `SettingsPage` 的搜索高亮与 URL 路由；`DropdownItem` 与 `<chatter/>` 的 `form_compilers` 编译补丁未接线；`?debug=assets` 查询参数被路由契约拒绝（仅接受 `debug=1`）；门户落地分支仅保留现状，不在兼容目标内。
- **工作区与文档引用**：部分规格仍引用本仓库之外的外部验收记录（B-W 实机项定义）；OWCS 规范正文与形式化模型（`docs/owcs/`）已随仓库提供，独立检出可完成规格 DSL 校验。

---

## 文档索引

规格、契约、审计与架构文档位于 `webclient_next/doc/`；进展中的研究提案位于仓库根目录 `docs/`。

| 文档 | 角色 |
|---|---|
| [`webclient-next-spec.md`](webclient_next/doc/webclient-next-spec.md) | **总规格书**（§1–15）：定位与验收判据、替换链、兼容面、扩展矩阵、门禁与边界台账 |
| [`odoo-webclient-spec.bnf`](webclient_next/doc/odoo-webclient-spec.bnf) | **规范性规格基准**：LAYER 1–4 数据契约 + LAYER 5 换壳边界 + LAYER 6 runtime 契约 + LAYER 7 可替换中段 |
| [`odoo-webclient-native-spec.md`](webclient_next/doc/odoo-webclient-native-spec.md) | 文档族入口：Odoo 20 原生 webclient 可观察规格基准 |
| [`odoo-webclient-shell-spec.md`](webclient_next/doc/odoo-webclient-shell-spec.md) | LAYER 5 可替换外壳表面、边界与挂载约束 |
| [`odoo-webclient-runtime-spec.md`](webclient_next/doc/odoo-webclient-runtime-spec.md) | LAYER 7 可替换 runtime 中段逐面规格、K01–K39 与验收面 |
| [`odoo-webclient-modular-spec.md`](webclient_next/doc/odoo-webclient-modular-spec.md) | 必须复用的模块化底座寻址点与生命周期 |
| [`odoo-webclient-contract.md`](webclient_next/doc/odoo-webclient-contract.md) | C1–C10 契约索引与门禁矩阵 |
| [`odoo-webclient-contract-audit.md`](webclient_next/doc/odoo-webclient-contract-audit.md) | 143 条逐契约审计底稿（证据、结论分级、GAP 清单） |
| [`odoo-webclient-grammar.bnf`](webclient_next/doc/odoo-webclient-grammar.bnf) | 规范 DSL 语法 |
| [`odoo-client-layered-architecture.svg`](webclient_next/doc/odoo-client-layered-architecture.svg) | 分层架构、双挂载路径与合取门禁示意图 |
| [`ssr-research.md`](docs/ssr-research.md) | SSR 研究提案：现状基线、候选方案对比、难点、分阶段计划、度量与待决问题 |
| [`wasm-research.md`](docs/wasm-research.md) | WASM 研究提案：集成面与约束、候选落点对比、设计要求、分阶段计划、度量与待决问题 |
| [`ssr-wasm-vision.md`](docs/ssr-wasm-vision.md) | SSR 与 WASM 协同演进设想：共同底座、协同关系、统一阶段划分与决策门 |

---

## 相关项目

同属 Odoo 客户端技术路线的两个上游/并行探索仓库：

| 项目 | 链接 | 说明 |
|---|---|---|
| **Odoo Web Client Vue** | [jeffery9/odoo-webclient-vue](https://github.com/jeffery9/odoo-webclient-vue) | 仅替换 Odoo webclient **shell** 的可行性验证工程：以 Vue 生态组件（Element Plus、ECharts、frappe-gantt、Leaflet 等）包装 chrome、布局、主题与对话框外框；原生 OWL runtime 保持为身份稳定的基底，未实现的视图/路由渐进回退到原生 Web Client。定位为 feasibility harness，**不宣称 shell conformance**。 |
| **Odoo View DSL** | [jeffery9/odoo-view-dsl](https://github.com/jeffery9/odoo-view-dsl) | Odoo Unified View DSL 的中心仓库：视图 DSL 设计规范（Element → View → ViewTypeBinding → Composition）、双后端生成器（标准视图 → `ir.ui.view`；自定义视图 → OWL 三元组）、Odoo 视图反向转换为 DSL、JSON Schema 结构契约与静态校验器。 |

两者的取舍与本项目互补：本项目是 OWL 3 路线的 shell 实现，`odoo-webclient-vue` 验证非 OWL 框架实现同一 shell 契约的可行性，`odoo-view-dsl` 面向视图描述层的声明式建模与生成。

---

## 许可证

模块元数据（`webclient_next/__manifest__.py`）声明为 `LGPL-3`；源文件头部带有 `SPDX-License-Identifier: MIT OR Apache-2.0` 标注。再分发前请以项目所有者确认的许可条款为准。
