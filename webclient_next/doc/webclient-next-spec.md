# WebClient Next 规格书：替换 Odoo webclient 外壳（shell）并保留 client runtime

> **定位**：本文件是 `webclient_next` 的**规范性规格书**。本项目要做的事情，是 **shell 替换**——替换 Odoo 20 web client 的可视外壳（chrome、导航、布局、主题、对话框外框），而**不是**重写 client runtime，也**不是**替换 Odoo 自带的 view/field 类。shell 替换的规范契约由 `doc/odoo-webclient-spec.bnf` 的 LAYER 5（SHELL REPLACEMENT CONTRACT，定"换什么、留什么"）与 LAYER 6（CLIENT RUNTIME CONTRACT，定"留下的 runtime 须暴露什么接口、保持什么身份"）承载，架构总览见 `doc/odoo-client-layered-architecture.svg`；本文件规定实现这一替换所需的入口、契约、宿主、边界与门禁，并如实记录当前实现与契约目标之间的差距。全文按**替换链（§3–§5）→ 兼容基座（§6）→ 兼容面（§7–§9）→ 实现约束（§10–§12）→ 验收与边界（§13–§15）**编排：替换链保证原生入口不再生效，兼容面保证模块注册的东西仍被消费。
> **规格目标（2026-12-20，框架中立）**：`doc/odoo-webclient-spec.bnf` 的 LAYER 5 / LAYER 6 与 `doc/odoo-webclient-native-spec.md` 的两部编排，只规定**可观察契约**（shell 表面、runtime 接口/身份/生命周期、双挂载点、合取门禁），不规定实现框架；因此**使用非 OWL 技术也可以实现 runtime 与 shell**（判据见 BNF `specification_goal`、`framework_neutral_goal`、`no_framework_mandate`、`non_owl_conformance`）。本文件与 §10 记录的 OWL 3 组件/模板是当前 `webclient_next` 实现的事实与门禁落点，不构成契约对 OWL 的强制；上文「不是重写 client runtime」是本 addon 的实现范围陈述，不排除其它框架实现同一 runtime 契约，也不排除依 LAYER 7 逐面规格替换可替换中段。BNF **LAYER 7** 进一步把 runtime 细分为「模块化底座（复用）/ 可替换中段」，逐面完整规格与合取门禁见 `doc/odoo-webclient-runtime-spec.md`；「完全兼容 Odoo 模块」的判定以其 `gate_replaceable_runtime_conformance` 为准。
> **配套文档**：四份文档族以 `doc/odoo-webclient-native-spec.md` 为**入口**（Odoo 20 原生 web client 的被替换方规格基准；§0 给出文档族、阅读顺序与维护约定，BNF `spec.document_family` / `spec.document_entrance` 登记同一口径），并由入口 §0 路由三份层规格：`doc/odoo-webclient-modular-spec.md`（模块化底座，寻址点身份必须复用）、`doc/odoo-webclient-runtime-spec.md`（LAYER 7 可替换 runtime 中段的逐面完整规格、patch 目标身份契约与门禁清单）、`doc/odoo-webclient-shell-spec.md`（LAYER 5 四类可替换表面、边界与 `[S]` 条目索引）；`doc/odoo-webclient-spec.bnf` LAYER 1–7 为规范性规格基准。另有既有编号域文档：`doc/odoo-webclient-contract.md`（C1–C10 契约索引）、`doc/odoo-webclient-runtime-spec.md` §11（K01–K39）/入口 §13.1（全模块清单）（K01–K39 扩展面分级、全社区/EE 清单与全模块验收面）、`doc/odoo-webclient-contract-audit.md`（A–J/L/M 143 条逐条审计底稿）；本文件把上述三个编号域（C/K/审计）合并为可验收的整体规格，并给出每条契约的落点与门禁，原生侧可观察事实以原生规格为准，不在本文件重写。
> **取证口径**：Odoo 20 源码树（`/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD）、Odoo Enterprise 源码树只读；本 addon 内实现文件可读。所有行号为当前 HEAD 的静态证据；类别调用点计数口径见 `doc/odoo-webclient-native-spec.md` §13.1.4。
> **路径约定**：`addons/web/...`、`addons/mail/...`、`addons/account/...`、`odoo/addons/base/...` 指 Odoo 源码树；`static/...`、`controllers/...`、`models/...`、`views/...`、`tests/...`、`doc/...` 相对本 addon 根目录；`docs/...` 相对仓库根。证据中的 Odoo 短路径（如 `views/view.js:94-101`、`core/services.js:7`）相对 `addons/web/static/src/`。
> **规范动词与状态标记**：「必须」= 静态门禁或实机验收项；「应当」= 允许适配但需记录差异；「不得」= 明确禁止。`已落地` 表示第 2/3 步已有代码、消费者与门禁；`规格定义` 表示第 1 步已有 ID、目标消费者与门禁要求但无代码；`需决策` 表示「实现有界宿主」或「显式 L3 边界」二选一；`边界` 表示明确不支持但有替代通道。
> **验证口径**：静态门禁 = 源码取证 + 离线向量 + 静态接线断言 + 临时组件桩；实机证据 = 2026-12-18 在 `docker compose`（Odoo 20.0 + PostgreSQL 16）上编译资产束并做浏览器/DOM/ORM 往返/bus 推送抽样，范围与结论见 §13.6。**实机抽样通过不等于 全量实机验收通过，也不改变「完全兼容尚未达成」的结论**。
> **本次更新摘要（2026-12-20，文档族口径统一）**：按规范性规格基准 `odoo-webclient-spec.bnf` 统一 doc/* 口径——data 65 / semantic 60 / behavior 55 / polymorph 9 块、45 WCR 不变；六组新增契约面落位：EE 版本标识与 `version_info_payload`、error 分发（N3）、Resource/Plugin 机制（N6）、全局事件总线（N7）、用户反馈服务（N8），分别写入 native-spec §6/§11/§15、runtime-spec §4.1/§4.8/§10、modular-spec §7、shell-spec §7/§8；§9 事件名「闭集」补层面澄清（实现准入策略 vs 原生开放集契约）。本文件主题、实现记录与门禁计数不变。
> **本次更新摘要（2026-12-19，定位重构）**：按用户明确「我们要干的事情，是 shell 替换」，把全文主线从「完全替换 webclient」重定位为 **shell 替换**：更新标题与 §1.1 目标；新增 §1.8 声明 shell 替换的边界与契约基准（BNF LAYER 5/6 + 架构图）；明确当前实现路径（物理移除 views/search 三棵树）与 LAYER 5/6 契约目标之间的差距，见 §1.8 与 §13.7。其余实现、门禁与计数记录保留原样。
> **上一次更新摘要（2026-12-19）**：评审并同步当前实现（v5.291–v5.309 与 HEAD `23e73d1` 表单布局改进）——§2.2/§3.1 更新 shell 束与 `web.assets_backend` 条目（11 个纯判定模块、6 个编排 JS、6 份 XML，`webclient_next.assets_web` 另含 `web.css`、SCSS 变量桥与 5 个 shell-only 契约模块）；§6.1 更新服务使用计数并补 `dialog` 服务；§7.2 补 `target: "new"` 动作对话框、用户菜单偏好与 `reload_context`；§8.2 补看板 sample/卡片字段挂载、搜索筛选/分组/收藏、表单 Discard/onchange、`<chatter/>` 原生挂载、设置 `<setting>` 块；§11 补 `ir.filters` 收藏 RPC 与 `res.users.settings` 契约；§12 补搜索/收藏边界；§13.1 更新门禁计数（mjs 3567、shell 221/221、118 模板 / 115 编排导出类 / 全 23 JS 141 个 `export class`）；§13.4/§13.6 同步状态与计数并追加 v5.297、v5.304–v5.309 与 `23e73d1` 记录，核对 §14.1/§14.5 与新记录一致。

---

## 1. 目标、兼容性定义与验收判据

### 1.1 目标

**总目标：shell 替换。** 替换 Odoo 20 web client 的可视外壳（shell），保留 client runtime 身份稳定，使 Odoo 业务模块对 UX 的扩展继续生效。shell 替换的规范边界由 `doc/odoo-webclient-spec.bnf` 的 LAYER 5/6 定义（见 §1.8），架构见 §2.2.1 与 `doc/odoo-client-layered-architecture.svg`。

1. **替换 shell 表面**：原生 WebClient 外壳、引导页/路由、启动链与页面 UI 由本 addon 独占；自有 shell 接管 chrome、导航、布局、主题与对话框外框。当前实现路径下，路由器（`web_pure.js`/`web_client_pure.js`）、动作管理器/动作栈与控制器/视图容器（`web_action_manager.js`）也由本 addon 实现，`services.delete(ActionPlugin)` 移除原生动作插件，原生路由与 `ACTION_MANAGER:UPDATE`/原生控制器栈不再驱动 UI。**此路径属实现选择，其"替换 view/field 类"的部分与 LAYER 5/6 的 identity-stable 目标存在差距，按 §1.8 与 §13.7 如实登记，不把物理移除视作 shell 替换契约的达成。**
2. **保留 client runtime（identity-stable）**：底层继续复用 `mountComponent`、OWL 3 组件模型、服务/插件栈、registry 分类、`patch` 工具、QWeb 编译器、ORM plugin、`orm`/`rpc`/browser、数据端点与 Odoo `View` 视图包装层；registry 键、类对象身份与服务实例保持可解析，使模块的 `registry.add`（append）与 `patch`（modify）两条挂载点继续生效（LAYER 6）。不重写 `web` 模块。
3. **完全兼容 Odoo 模块（不限于 `account`、`mail`）**：第三方或标准业务 addon 无需为替代外壳改写，就能通过注册表、事件、描述符、props、资产束、服务名与 URL 状态扩展后端客户端行为。兼容门槛是三条件合取：数据契约对齐 + runtime substrate 身份保真 + 双挂载点保真（LAYER 5 gate_shell_conformance）；**不以「能实例化 Odoo `WebClient`」为条件**，也不复制 Odoo/EE 源码、图标或模板原文。

### 1.2 「完全兼容 Odoo 模块」的定义

| 兼容面 | 模块可稳定依赖的东西 | 替代客户端必须具备 |
|---|---|---|
| 注册表面 | `registry.category(...)` 的 `add`/`get`/`getEntries`/`contains`/`useRegistry`、`sequence` 与响应性 | 有界准入函数 + 具名宿主 + 接线静态断言 |
| 事件面 | `env.bus` 的事件名与 detail 形状（动作、脏字段、缓存、对话框、就绪） | 闭集准入 + 消费者，或逐项登记的 L3 边界 |
| 描述符面 | `views`/`fields`/`actions` 描述符键、`extractProps`、`props()` 三参调用与 `archInfo` | 键形状准入 + 挂载宿主 + 通用 props 构造或显式边界 |
| 资产面 | 束名、`ir.asset` include/append 顺序、注册副作用早于 `boot()` | 资产束声明与顺序门禁、CSS-only 调用 |
| 服务名面 | `useService("orm"/"action"/"ui"/"dialog"/...)` 的名称与返回形状 | 单一 `mountComponent` 服务栈，不得另起第二套 |
| URL 面 | client action 的 `tag`/`path`、状态往返与 `params: state` | `contains`/`getEntries` 反查与构造，或有界边界声明 |
| 模板/原型面 | `t-inherit web.*` 模板扩展、`patch()` 原型改写 | 明确 L3 证据、原因与自有替代通道 |

**兼容判据**：对每一个模块可见面，替代客户端或者按 L1 直接消费并保持可观察行为，或者按 L2 用自有宿主适配并记录差异，或者按 L3 明确声明不支持且给出替代通道；**不存在第 4 种「静默丢弃」**。任何一个有 `web` 核心消费者且有业务模块注册的类别，若既无宿主又无边界声明，即判定兼容未完成（审计 §9 发现 16）。

### 1.3 三级兼容规则

| 级别 | 含义 | 门禁 |
|---|---|---|
| **L1** | 模块可见契约，替换客户端必须直接消费 | 纯准入 + 离线向量 + 具名消费者 + 接线静态断言 |
| **L2** | 语义等价/适配契约，允许用自有组件承载 | 适配函数或宿主 + 向量 + 写明与 Odoo 原生行为的差异 |
| **L3** | 明确不支持，或经声明式通道替代 | 规格书写明证据、原因与替代通道；静态断言保证不误称已实现 |

### 1.4 验收定义

- **替换完成**：`NATIVE_CLIENT_ENTRYPOINTS` 的五个标记均不进入 shell 页面；`replacement_route_coverage(covered) == []`；每个 shell 响应带两个安全头；`boot()` 是本页唯一组件挂载入口；`odoo.info`/`odoo.isReady`/RPC cache/chrome meta/body class 由自有启动链安装；`NATIVE_ACTION_DRIVERS` 的五个原生驱动标记不出现在 `web_app.js`/`web_action_manager.js`/`web_start.js`，且自有 `action` 服务满足 `ACTION_SERVICE_METHODS` 全量契约（反向门禁 `no native action drivers`）。**硬禁用边界**：`web_start.js` 在 `boot()` 前调用 `disableNativeWebclient()`，资产束用 `("remove", "web/static/src/webclient/webclient.xml")` 摘除原生 `WebClient` 根模板，自有捕获期监听接管 `/odoo` 内部链接与 `popstate`；实机以 `odoo.__WCN_NATIVE_DISABLED__.valid === true` 为判据，即 `NATIVE_WEBCLIENT_DRIVER_KEYS` 八项证据全为 `false`（门禁 `hard disable switch`）。原生动作插件与原生控制器栈仍属 Odoo 侧工程细节，不得重新接回 UI。
- **模块兼容完成**：K01–K39 全部按 §1.3 收口（L1 具名消费者且有界准入、L2 适配宿主并写明差异、L3 有声明与替代通道），A–J/L/M 143 条审计底稿中的 `GAP` 或已处置或已登记为 L3，且 §9.5 全模块验收面通过。**当前未达成**，见 §1.5、§9.3、§14.4。
- **第 1 步文档完成**：143 条契约逐条编号、取证、分级判定并写入审计底稿；24 条发现按严重度登记且给出处置建议；K22–K39 在`doc/odoo-webclient-runtime-spec.md` §11.8 给出级别、目标消费者与门禁要求；配套文档（含后续补出的原生侧规格）的计数、编号域与版本口径一致。
- **崩溃安全**：敌意输入走 `Result`/降级路径，不得产生未捕获异常、畸形 JSON 或服务端错误页替代 shell。
- **静态与实机分离**：门禁 PASS 只证明源码级一致性；全量实机验收仍未执行。

### 1.5 当前兼容状态与目标差距

| 面 | 已落地 | 规格定义 / 剩余边界 | 结论 |
|---|---|---|---|
| 替换链（§3–§5） | 页面、束顺序、路由/wire、启动链、硬禁用开关 | 三条 `remove` 物理移除内建树（§13.5）；登录页响应头等已实现未声明差异（A06/B08/B09） | 静态验收通过；实机抽样通过（`/web`/`/odoo`、自有 `ActionManager`、硬禁用开关，见 §13.6） |
| 已编号扩展契约 | K01–K39（40 行 `EXTENSION_CONTRACTS`：L1 27 / L2 6 / L3 7） | K30（L1）与 K29（L2）已更正 K17/K19 的分级证据 | 准入宿主与渲染容器已静态接线，实机验收仍待 |
| 全模块契约面 | K22–K39 的准入函数、173/173 向量与具名消费者（K32 L1 / K36 L2） | 剩余边界：`useSubEnv({config})`/`ArchParser`、原生 Renderer 投递链 | 第 2/3 步完成，接线由 222/222 静态断言覆盖，实机待验 |
| 原生 Controller / Renderer / `props` 链 | K32 有界宿主：`AppView.viewControllerContract()` + 10 个 `ViewControllerHost` 挂载 | 显式边界：`useSubEnv({config})`/`ArchParser`/原生 `useProps` 校验、原生 Renderer 投递链（H01/H02/H05/H07、I01/I03–I25/I27、L01–L04/L06） | 准入与接线已静态收口，实机挂载未验（审计 §9 发现 1–4、22） |
| 事件与 URL 面 | 自有动作栈与自有 `action` 服务（`doAction`/`switchView`/`restore`/`loadState`/`loadAction`/`doActionButton`）、`BUS_EVENT_NAMES` 闭集内 5 个事件的订阅宿主、K36 有界 URL 往返、`nativeActionAddress` + 自有 `loadState()` 的深链恢复、`wcnActionStack` 有界历史状态 | 原生虚拟控制器栈的完整往返仍属显式边界；`ACTION_MANAGER:UPDATE` 仅作为准入层历史契约保留，不再有消费者 | 自有动作链已静态收口，深链/邮件/账务 UI 已实机抽样，全模块待验 |

七面的逐项评估、落地层次、L3 替代通道与达成条件统一列在 §13.4；本表只给断面结论。

**当前里程碑（小目标，2026-12-18 达成）**：三条 `remove` glob 物理移除 `web/static/src/{webclient,views,search}/**/*` 后，自有 shell/路由/动作管理器/视图容器接管 UI，硬禁用开关验证通过，SCSS 编译错误由自有桥接消除，`/web`、`/odoo` 基础流程（登录、菜单、自有 form/list/kanban、`switchView`/`doAction`、bus 通知、SW）在真实 Odoo 20 实例上可工作。**样式尚未达到 Odoo UX 标准，全量实机验收与「完全兼容」结论均未达成，详见 §13.6。** 此后（v5.291–v5.309 与 HEAD `23e73d1`）继续补齐 QWeb 模板视图/code 字段、HTML/图片字段、`<widget>`、编辑/只读模式、看板未分组/QWeb `<templates>`/sample 图与卡片字段、搜索筛选/分组/收藏、表单 Discard/onchange、`<chatter/>` 原生挂载、`target: "new"` 动作对话框、My Preferences 偏好弹窗与设置 `<setting>` 块，逐项记录见 §13.6；以上均不改变 全量实机验收未执行与「完全兼容尚未达成」的结论。

### 1.6 范围内 / 范围外

| 范围内 | 范围外 |
|---|---|
| 后端 SPA 页面、资产束声明与调用顺序、控制器覆写、引导 JSON wire、`boot()` 启动链、OWL 3 组件与 QWeb 模板、扩展契约宿主、自有服务端端点与 ACL | Odoo core / `web` 模块源码、业务模块（`mail`/`account` 等）、`ir.asset` 与 `assetsbundle.py`、QWeb→IR 编译器、Elang 运行时、JSON-2 wire、Odoo `WebClient`/`Dialog`/form compiler 的实现 |

### 1.7 契约与工程细节

| 判定 | 定义 | 例子 |
|---|---|---|
| 契约 | 模块可稳定依赖的入口、事件、描述符形状、props、资产束名与顺序 | C1–C10、K01–K39 的 L1/L2 |
| 工程细节 | Odoo 内部状态组织与渲染，替换实现可不同但对外行为等价 | `controllerStack`、`_makeController`、`_updateUI`、`_computeStackIndex`、`WebClient` 组件本体、`FormCompiler` 编译过程 |

### 1.8 shell 替换：边界、契约基准与当前差距

**要做的事**：本 addon 的既有实现范围是替换 webclient 的 shell 表面；按 BNF LAYER 7 的细分，规范化口径是可替换 **shell 表面 + 模块化底座与 shell 之间的可替换 runtime 中段**，而**模块化底座的寻址点身份必须复用**。「保留 client runtime」指保留其契约身份与可观察面，不限定实现框架、也不排除依 `doc/odoo-webclient-runtime-spec.md` 逐面规格替换中段。边界不是视觉判断，而是按"模块代码是否 import/patch 该身份"判定（BNF LAYER 5 `shell_replacement_boundary`、LAYER 7 `runtime_subdivision_boundary`）。

| 面 | 可替换（shell surface / 可替换 runtime 中段） | 必须保留（runtime substrate，identity-stable 的**契约身份/寻址点**，非 OWL 框架强制） |
|---|---|---|
| 内容 | chrome/nav、layout、dialog framing、theming；LAYER 7 `replaceable_runtime_middle` 的 env/action/router/view/field/search/模板/dialog/ORM/菜单各面（须逐面成文并过门禁） | OWL 组件模型契约符号、registry 分类与校验、`patch` 工具、services（`useService`/Resource/Plugin）、QWeb→OWL 编译器、ORM plugin、Odoo 自带 view/field 类身份（按 `patch_target_identity` 提供同一寻址点，其它框架可给出兼容实现） |
| 模块扩展 | 自有外壳不改模块可见键 | `registry.add`（append）与 `patch(Class.prototype)`（modify）两条挂载点继续生效；被 patch 的类必须是实际渲染的同一对象 |

**契约基准（规范性）**：

- `doc/odoo-webclient-spec.bnf` **LAYER 5 — SHELL REPLACEMENT CONTRACT**：`shell_surface`/`runtime_substrate`/`extension_mount` 三块定"换什么、留什么、扩展如何挂"，`gate_shell_conformance` 定合取门槛（数据契约对齐 + substrate 身份保真 + 双挂载点保真）。
- 同文件 **LAYER 6 — CLIENT RUNTIME CONTRACT**：`runtime_interface`/`runtime_identity`/`runtime_lifecycle` 定"留下的 runtime 必须暴露的接口、身份与时序"，`gate_runtime_conformance` 定三层合取。
- 同文件 **LAYER 7 — REPLACEABLE RUNTIME CONTRACT**：`module_substrate`（模块化底座，复用）、`replaceable_runtime_middle`（可替换中段）、`patch_target_identity`（patch 目标身份）与 `gate_replaceable_runtime_conformance`（完全兼容的合取门槛）；逐面规格见 `doc/odoo-webclient-runtime-spec.md`。
- 同文件 **LAYER 1–4**：后端数据 → 语义 → 行为 → 多态，是 shell 必须忠实解读的数据契约。
- 架构图 `doc/odoo-client-layered-architecture.svg`（见 §2.2.1）：文档族入口 → 模块物理结构 → 双挂载路径 → runtime（LAYER 7 底座复用 / 中段可替换 / patch 目标身份）→ shell → 宿主 → 数据契约与七项合取门禁的分层可视化。

**当前实现与契约目标的差距（如实登记）**：本文件 §3.1 的既有路径用三条 `("remove", ...)` 物理移除 `web/static/src/{webclient,views,search}/**/*` 三棵树，并以自有 form/list/kanban 与 shell-only 契约模块替代。这在 LAYER 5 口径下属于"换 shell 的同时也换了 view/field 类"：append 挂载点经 `ownViewInfo`/shell-only 基类基本保真，但 modify 挂载点中"被 patch 的原生 view/field 类"身份已不存在，只能靠 `component_overrides`/`view_extensions` 等 L3 替代通道承接（见 §9.4、§14.5 表 1 K21）。因此：

- **当前状态**：shell 替换的"换外壳"部分（§3–§5）与数据契约对齐部分（§6–§9）已静态收口；"view/field 类身份保真"部分未采用 LAYER 5 的 identity-stable 路径，而采用了物理移除 + 自有替代路径，代价是 patch 型原生扩展失效，已登记为 L3 边界（§13.4、§14.2）。
- **判定**：不要以"能编译资产束、能跑起模块 bundle"推定 shell 替换契约达成——LAYER 5 `substrate_fidelity_not_executability` 与 LAYER 6 `runtime_identity_by_reference` 明确可执行不等于兼容。完整 shell 替换的判定以 §13.7 的合取门槛为准。
- **非目标**：desktop 用 webview 宿主不改变上述边界（`desktop_host_neutral`）；门户落地分支仍为非目标（§14.1 第 6 条）。

## 2. 标识、分层与依赖

### 2.1 编号域与状态

- **标识**：C1–C10 为页面/启动/路由/注册表/动作/视图/扩展/OWL 契约；K01–K21 为已落地的业务模块扩展面，K22–K39 为全模块取证后补齐、并已在第 2 步落地为契约代码与门禁的 ID（合计 40 行：L1 27 / L2 6 / L3 7；K32 定为 L1、K36 定为 L2、K33/K34 定为 L1）；A–J/L/M 为审计底稿的 143 条编号域。
- **状态优先级**：`已落地` > `规格定义` > `需决策` > `边界`。规格书只把 `已落地` 写成「实现」，其余一律写成目标或声明，不得当作已实现。

### 2.2 分层

Python 纯判定（`models/*_pure.py`，无 Odoo 导入）→ 控制器/模型编排（`controllers/home.py`、`controllers/session.py`、`models/web_*.py`、`models/ir_filters.py`）→ JS 纯判定（11 个无框架导入纯模块，含 `web_form_meta.js`/`web_qweb_pure.js`/`web_replacement_pure.js`）→ OWL 3 编排组件（`web_app.js`/`web_search.js`/`web_session.js`/`web_action_manager.js`）→ 共享字段控件内核 `web_field_kernel.js`（Registry/字段控件/FieldShell/WidgetHost/ORM 适配，被 form 与 views 共用）→ arch widget 层 `web_view_widget.js`（`<widget name="..."/>` 宿主 + 11 个内置 widget，段内局部 `viewWidgetComponents` 表避免与 form 循环）→ 表单布局块 `web_view_layout.js`（LayoutBlock/kind 分派、各容器块、SettingsLayout/ChatterSlot/FormLayout，仅依赖 pure 判定层）→ 表单层 `web_view_form.js`（记录生命周期/字段控件，再导出 kernel/widget/layout 符号兼容旧调用方）→ 按类型拆分的视图层 `web_view_base.js`（AppView 共享加载器/helpers）+ 8 个 `web_view_*.js`（pivot/graph/gantt/calendar/kanban/misc/list）+ `web_views.js`（ownViewInfo 聚合容器与 action 注册，再导出全部视图符号）→ QWeb 模板（6 份 XML：`web.assets_backend` 4 份 + shell 束恢复的 `web_file_handler.xml`/`web_relational_utils.xml`）→ 资产束与页面模板（`__manifest__.py`、`views/*.xml`）。另有仅入 `webclient_next.assets_web` 的 shell-only 契约模块 `web_native_stubs.js`（单一 JS stub：standard field props、formatters、relational utils、file uploader 与全部 `@web/views/**` / `@web/search/**` / `@web/webclient/**` import aliases）与 `web_start.js` 入口、`web.css`、SCSS 变量桥；框架无关的 `web_native_compat_pure.js` 仍独立作为离线可测的纯判定模块，不是 stub 资产。契约准入必须落在纯判定层，宿主落在编排组件层，二者由接线静态断言连接。

### 2.2.1 分层架构总览图

下图给出 Odoo client 的 shell / runtime 分层、模块物理结构的两条挂载路径，以及数据契约在兼容门槛中的位置。它是 `odoo-webclient-spec.bnf` 中 LAYER 5（SHELL REPLACEMENT CONTRACT）的**原生基线**可视化表达：图中「runtime 必须保持身份稳定」指契约身份与寻址点，不是 OWL 框架强制；按 LAYER 7 的细分，模块化底座复用、shell 与可替换 runtime 中段可用其它技术依 `doc/odoo-webclient-runtime-spec.md` 的逐面规格实现。模块通过 `registry.add`（追加）与 `patch`（修改）两条路径挂载，合取条件构成完整兼容门槛。

![Odoo Client 分层系统架构、模块挂载与合取门禁](odoo-client-layered-architecture.svg)

图中要点：

- **模块物理结构** → 两条挂载路径：`registry.add()`（append，不改既有类）与 `patch(Class.prototype)`（modify，要求被 patch 的类身份稳定且是被渲染的对象）。
- **runtime**（identity-stable 的契约身份/寻址点必须复用）：OWL 组件模型契约符号、registry、patch 工具、services、QWeb compiler、ORM plugin、view/field 类身份；图为原生基线实现，非框架强制。
- **shell**（可替换表面）：chrome/nav、dialog framing、theming、layout；按“是否被模块 import/patch 身份”判定，而非视觉显著性。
- **宿主**：Web browser 或 Electron/Tauri webview，在契约之外。
- **数据契约与合取门禁**：`odoo-webclient-spec.bnf` LAYER 1–4 向 runtime 提供 data → semantic → behavior → polymorph；完整兼容按 `gate_replaceable_runtime_conformance` 七项同时成立——数据契约对齐 ∧ 底座身份保真 ∧ 中段契约完整 ∧ patch 目标身份保真 ∧ 双挂载点保真 ∧ shell 边界 ∧ runtime 表面（LAYER 5 的三项与 LAYER 6 的接口/身份/时序为其中的子集条件）。

其中 shell 的可换边界与保留基质的判定见 LAYER 5（SHELL REPLACEMENT CONTRACT）；runtime 各组件的接口、身份与生命周期约定见 LAYER 6（CLIENT RUNTIME CONTRACT）；runtime 内部细分、可替换中段与 patch 目标身份见 LAYER 7 与 `doc/odoo-webclient-runtime-spec.md`——三层分别定“换什么、留什么”、“留下的 runtime 必须暴露什么接口、保持什么身份”与“哪部分 runtime 可替换、替换须满足哪些成文契约”。合取门禁以 `gate_replaceable_runtime_conformance` 为准。

### 2.3 依赖与禁止

- `depends: ["base", "web", "bus"]`；复用 `@odoo/owl`（OWL 3）、`@web/env` 的 `mountComponent`、`@web/core/registry` 与 `registry_hook`、`useService`、`orm`/`action`/`notification`/`menu`/`user` 服务、`dialog` 服务（`env.services.dialog`，v5.308 起）、`loadBundle`；props 契约为自有的 `ownActionServiceProps`/`ownWidgetProps`（纯模块以注入的 `t` 构造），不再引用 `standardActionServiceProps`/`standardWidgetProps`。
- **禁止**：纯 JS 模块不得 `import` `@odoo/`/`@web/`；Python 纯模块不得导入 Odoo；不得修改 Odoo core 与业务模块；不得复制 Odoo/EE 源码、图标或模板原文；不得用手工快照替代 `useRegistry` 的响应性（除非宿主明确一次性准入）。

## 3. 替换链一：页面与资产束（C1/C2/C9、K14/K20/K37）

### 3.1 资产束声明与顺序

`__manifest__.py` 必须声明：

| 束 | 内容 | 约束 |
|---|---|---|
| `webclient_next.assets_web` | `("include", "web.assets_backend")` → `webclient_next/static/src/css/web.css` → 三个 `("remove", ...)` 全局移除原生资产树 → `("after", "web/static/src/scss/secondary_variables.scss", "webclient_next/static/src/scss/variables.scss")` → `("include", "webclient_next.assets_custom")` → shell-only 契约资产（`web_file_handler.xml`、`web_relational_utils.xml`、`web_native_compat_pure.js`、`web_native_stubs.js`）→ `webclient_next/static/src/js/web_start.js` | include 顺序不得变；不得含 `web/static/src/main.js`/`start.js`，也不得含 `web/static/src/webclient/**/*`、`views/**/*`、`search/**/*`；`web.css` 与 SCSS 变量桥仅入 shell 束，避免基础样式泄漏进 Odoo 后端/测试束；原生 stub JS 只注册一次，XML 模板按宿主保持独立 |
| `webclient_next.assets_custom` | 空束 | 第三方以同名 bundle 追加 JS/XML/CSS/模板 |
| `web.assets_backend` | 追加 11 个纯判定模块、6 个编排 JS、4 份 XML（共 21 项，不含 CSS） | 纯判定模块在前，编排 JS 与模板在后 |

顺序保证：`odoo/tools/js_transpiler.py:98-106` 把每个 JS 包成非 lazy `odoo.define`，`module_loader.js:47-70,217-230` 按束内顺序同步执行工厂；`assetsbundle.py:426-465` 先输出 `registerTemplate` 再输出 `registerTemplateExtension`。因此**所有业务模块的注册副作用与 `t-inherit` 父模板必须在 `boot()` 前就位（K20）**：这是模块兼容的前置条件，不是样式细节。社区侧该束有 482 条指令 / 151 模块（J27），顺序门禁覆盖全部模块而非只覆盖 `mail`/`account`。

物理隔离（硬禁用边界）：`ir_asset.py:_get_paths/_process_path` 展开 glob 并由 `AssetPaths.remove` 剔除实际路径，故三条 `remove` 使 `web/static/src/webclient/**/*`、`web/static/src/views/**/*`、`web/static/src/search/**/*` 完全不进入 shell bundle。自有替代通道为 `ownViewInfo`（控制器 → 自有 `RecordForm`/`RecordListView`/10 个视图宿主组件）、`services.items()` 按类名剔除 `ActionPlugin`、`ownActionServiceProps`/`ownWidgetProps`，以及仅入 shell 束的 5 个 shell-only 契约模块（`@web/views/fields/file_handler`、`@web/views/fields/relational_utils`、`@web/views/fields/formatters`、`@web/views/fields/standard_field_props` 与 25 个 `@web/...` 基础基类/解析器契约）恢复业务模块依赖；`web.assets_backend` 保持不含这些恢复文件。有界损失：其他 addon 中仍引用被移除模块的工厂不会执行，其 `t-inherit` 父模板缺失由 `@web/core/templates` 显式报错，不静默吞掉；这是 L3 显式替换通道的代价，不构成「完全兼容」。

### 3.2 shell 页面结构

`views/webclient_bootstrap.xml` 的 `webclient_shell` 必须：

1. `t-call="web.layout"`，`head` 内含 viewport、`application-name`、`odoo.__session_info__` 的 `json.dumps(session_info)` 脚本；`html_data={'data-theme': color_scheme}`，`body_classname="app_web_client"`。
2. `<div id="app-root"/>` 唯一挂载点；`#app-login` 与 `#app-bootstrap` 两个 `application/json` 脚本由 `shell_login` 的 if/else 互斥产出。
3. 资产束调用：`web.assets_web_print`（`media="print" t-js="false"`）、`webclient_next.assets_web`（`t-css="false"` 一次）、dark 分支 `web.assets_web_dark`（`media="screen" t-js="false"`）、light 分支 `webclient_next.assets_web`（`media="screen" t-js="false"`）。
4. **不得**出现 `t-call-assets="web.assets_web"`、`web.webclient_bootstrap`、`web.conditional_assets_tests` 或任何会执行原生 `main.js` 的 JS 调用；dark/print 束为 CSS-only，`t-js="false"` 不得省略。`web.assets_web_dark`（`addons/web/__manifest__.py:334-336`）include `web.assets_web`，故该约束是替代入口的硬依赖（B06/B14），实机由 验收。

已实现但未声明的差异（K38）：`o_web_client` body 类被 `app_web_client` 取代（B09，第三方样式可能用 `.o_web_client` 作选择器）；原生 head 的 `theme-color`/`manifest`/`apple-touch-icon` 缺失（B08）；原生视图容器的 `o_view_controller` 类缺失（H03）。三者必须写入 §14 或补入 shell，不得留作静默差异。

### 3.3 束级契约与模块资产兼容面

- `shellStyleBundles(colorScheme)` 给出调用表：print 恒有；dark 用 `web.assets_web_dark` 替换 light 的 `webclient_next.assets_web` CSS 调用（对齐 `addons/web/views/webclient_templates.xml:298,302`）。
- `admitShellBundle(paths)` 对束路径做有界准入并报出原生启动标记；`NATIVE_CLIENT_ENTRYPOINTS` 五个标记构成闭集。
- `web.assets_backend_lazy` / `_lazy_dark` 与 dark/print 束是业务模块扩展的 L1 资产面（K13/K14）：`mail/__manifest__.py:216,219,229`、`account/__manifest__.py:123` 向它们追加 JS/SCSS，社区另有 `web.assets_backend_lazy` 30 / 13 模块、`web.assets_web_dark` 18 / 13 模块（J27）；EE 21 个 manifest 含 dark/print 指令。
- EE `web_enterprise/__manifest__.py:68` 对 `web.assets_web` 的 `main.js` `replace` 不进入自有束，属 K21/K37 边界（§14.3）。

## 4. 替换链二：路由、响应头与引导 wire（C3/C4）

### 4.1 控制器覆盖与新增路由

| 契约项 | 原生 | 替代（`controllers/home.py`） |
|---|---|---|
| SPA 路由 | `/web`、`/odoo`、`/odoo/<path:subpath>`、`/scoped_app/<path:subpath>`（`addons/web/controllers/home.py:49`） | `@route()` 覆写 `web_client`，继承四个原生路由；不新增自有前缀，默认跳转 `/web` |
| 登录页 | `/web/login`（`:110`） | `@route()` 覆写 `web_login`，不新增别名；登录表单直接提交原生 `/web/login`，认证/验证码/注册流程仍由 Odoo 负责 |
| 门户落地页 | `/web/login_successful`（`:175`） | 覆写 `login_successful_external_user`，`portal=True` 渲染自有 shell |
| 页面模板 | `web.webclient_bootstrap`（`:80`） | `_shell()` 把惰性 QWeb 响应的 `response.template` 换成 `webclient_next.webclient_shell` |
| 响应头 | `X-Frame-Options: DENY`、`Cache-Control: no-store`（`:81-82`） | `wire.shell_headers()` 对每个 shell 响应统一安装 |
| 登录页响应头（差异） | `Cache-Control: no-cache`、`X-Frame-Options: SAMEORIGIN`、`Content-Security-Policy: frame-ancestors 'self'`（`addons/web/controllers/home.py:170-172`） | `_shell()` 统一安装 `DENY`/`no-store`，CSP 沿用父类响应；更严格但非等价（A06，K38） |
| service worker | `/web/service-worker.js`、`register(..., {scope:"/odoo"})` | 复用原生 worker，安全上下文下由 `boot()` 注册（`updateViaCache: "none"`）；登出复用原生 `/web/session/logout`，`controllers/session.py` 不声明别名 |

`NATIVE_WEBCLIENT_METHODS = ("web_client", "web_login", "login_successful_external_user")`；`replacement_route_coverage(covered)` 必须返回空数组（接线静态断言实际计算）。

### 4.2 引导 wire

`models/web_bootstrap_pure.py` 是唯一 wire 判定来源（`BOOTSTRAP_WIRE_MAJOR = 1`）：

- `#app-bootstrap` 的 `bootstrap_payload`：`wire_major`、`registry_version`、`asset_version`、`identity{uid,name,internal}`、`companies`、`current_company_id`、`allowed_company_ids`、`active_company_ids`、`locale`（8 个 `LOCALE_KEYS`）、`csrf.logout`、可选 `thread_reconnect_ms`；门户分支必须带 `portal_actions`，内部分支禁止携带。
- `#app-login` 的 `login_payload`：`csrf`、`redirect`（经 `safe_redirect`）、可选 `error`、`external_label`、`can_link_external`。
- `encode_payload` 输出供 `Markup` 渲染的 JSON；`readBootPage`/`readLoginPage`/`isPortalBootstrap` 在前端按 `selectBootPage` 准入并决定三分支。
- 公司上下文必须闭合：当前公司属于 `companies`、`allowed_company_ids` 与 `active_company_ids`，且 active ⊆ allowed；否则拒绝 payload。
- `_shell()` 捕获 `ValueError` 降级为 `{"wire_major":0}`，由 `StatusPage` 承载，**不得**产出畸形 JSON 或服务端未处理异常。

### 4.3 有界输入

`MAX_JSON_BYTES=65536`、`MAX_COMPANIES=64`、`MAX_ACTIONS=64`、`MAX_NAME_BYTES=256`、`MAX_TOKEN_BYTES=512`、`MAX_VERSION_BYTES=128`、`MAX_REDIRECT_BYTES=2048`；`safe_redirect` 只接受同源绝对路径（拒 scheme/host、`//`、`..`、控制字符、反斜杠），`shell_path` 对原生 SPA 子路径做同类准入。

## 5. 替换链三：启动链与运行时全局量（C4/C5）

`static/src/js/web_start.js` 是唯一页面入口：`whenReady()` → `boot(document)`，不得调 `startWebClient`。

| 全局量 / 页面标记 | 原生 `addons/web/static/src/start.js` | 替代 |
|---|---|---|
| `odoo.info` | `:28-33`（`db`/`server_version`/`server_version_info`/`isEnterprise`） | `bootInfo`+`bootGlobals`，有界字符串与 16 个版本部件 |
| `odoo.isReady` | `:34` false、`:65` true | `bootGlobals` / `readyGlobals`，`boot()` 完成后 `Object.assign` |
| RPC 离线缓存 | `:37-39` 的 `RPCCache("rpc", registry_hash, browser_cache_secret)` | `web_start.js:24-29`，失败降级不阻断启动 |
| chrome meta | `:13-17` | `whenReady()` 后创建 `chrome`/`nointentdetection` meta |
| body class | `:55-64` | `bootBodyClasses({direction, userId, debug, hasTouch})`：`o_rtl`/`o_is_superuser`/`o_debug`/`o_touch_device` |
| `odoo.__WOWL_DEBUG__` | `addons/web/static/src/env.js:100-118` 的 `mountComponent` | 仍由 `@web/env` 的 `mountComponent` 设置 |
| 挂载 | `mountComponent(Webclient, document.body)` | `mountComponent(LoginPage\|PortalApp\|App, host)`，`host` 来自 `prepareClientMount()` 的 `#app-root` |

`boot()`：`applyColorScheme("system")`（页面未带 `data-theme` 时）→ `prepareClientMount` → `readBootPage(documentRoot, origin)` → 三分支挂载；安全上下文注册 no-op service worker（仅内部分支）；异常统一由 `showBootFailure`/`StatusPage` 承载，不抛未捕获异常。`App` 挂载后在 `env.bus` 触发 `WEB_CLIENT_READY`（原生 `webclient/webclient.js:61-66`）。**兼容含义**：`mountComponent` 是模块服务与注册表的唯一装配点，替换链不得绕开它自建 env（K02/C03/E03）。
## 6. 兼容基座：服务、注册表与就绪事件（C6；K02/K24/K33）

### 6.1 单一服务栈

- `mountComponent` 创建的 env 会启动 `services` 类别插件栈（`core/services.js:7`、`core/legacy_service_starter.js:150`）；社区 124 个类别调用点 / 32 模块、EE 41 / 22 模块（入口 §13.1.4 口径；审计 J20 的业务侧口径为 122 / 32 模块、EE 52）。`mail`(26) 与 `account`(2) 的注册项因此仍被启动，**不得自行实现第二个服务栈**。
- 本 addon 消费 `orm`(16)、`action`(10)、`notification`(7)、`menu`(1)，v5.308 起 `ActionManager` 还通过 `env.services.dialog` 使用复用栈的原生 `dialog` 服务挂载 `target: "new"` 动作对话框；`user`、`localization`、`rpc`、`session`、`hasTouch` 由入口直接使用。服务名是模块可见契约：`ui` 等未直接使用的服务仍由复用栈提供（J20）。

### 6.2 registry 契约

`add(key, value, {force, sequence})` 允许重复 key 的 UPDATE 与排序；`getEntries()` 返回有序 `[key, value]`；`useRegistry`（`registry_hook.js:3-25`）订阅 UPDATE 保持响应式。**不得**用手工快照替代 `useRegistry` 的响应性，除非宿主明确一次性准入。类别准入统一走 `EXTENSION_LIMIT=64` 与异常隔离（§12）。

### 6.3 事件面兼容矩阵

| 事件 / 链 | 契约 ID | 当前消费者 | 状态 |
|---|---|---|---|
| `ACTION_MANAGER:UPDATE` 的 `{id, Component, componentProps, fullscreen}` | K01/K34 | 准入层 `admitActionManagerUpdate` 与离线向量保留为历史契约；UI 改由 `ActionManager.containerInfo()` / `AppActionContainer` 从自有动作栈取控制器 | 原生事件不再有消费者；`o_fullscreen` 由自有 `containerInfo().fullscreen` 给出 |
| `ACTION_MANAGER:UI-UPDATED`、动作栈/breadcrumb 状态 | K01b | 无 | L2 差异声明 |
| `WEB_CLIENT_READY` | C06/K24 | `App.onMounted` 触发；`App.shareTargetItems()` 消费 `share_target_items` | 准入与接线已落地（J03/J22）；下游服务响应属实机 |
| `CLEAR-UNCOMMITTED-CHANGES` | K34 | `App.onNativeBusEvent` 的回调收集器、`App.clearUncommittedChanges()` 离开守卫 | 已落地（准入 + 具名宿主） |
| `CLEAR-CACHES`、`RPC:RESPONSE`、`FIELD_IS_DIRTY`、`NEED_LOCAL_CHANGES`、`FORM-CONTROLLER:FORM-IN-DIALOG:ADD`/`REMOVE` | K33 | `App.busEventSubscriptions` 经 `admitBusEvents` 订阅闭集内 5 个事件 | 已落地（L1：闭集准入 + 订阅接线断言） |

判据：事件名闭集必须在准入层可枚举，订阅必须在编排层可静态断言；`ACTION_MANAGER_UPDATE` 常量只保留在 `web_extensions_pure.js` 的准入层与 `EXTENSION_CONTRACTS`，`web_app.js`/`web_action_manager.js`/`web_start.js` 不得出现原生驱动标记（反向门禁），其余事件经 `admitBusEvents` 闭集订阅；原生 `ControllerComponent` 侧守卫与 `env.config` 子 env 仍按 §14.4 登记为显式边界。

**层面澄清**：这里的「闭集」是本替换方实现的**保守准入策略**（只订阅已登记、可静态断言的事件名），不是原生 webclient 的契约边界。原生 `GlobalBusPlugin.bus` 的事件名是**开放集**（`data.event_bus_payload` / `semantic.event_bus_dispatch`），业务模块可新增任意事件名；本 addon 的闭集准入属实现层选择，不改变原生契约的开放性，也不构成「原生只支持这些事件」的断言。

## 7. 兼容面一：client action 与动作派发（C7；K01/K03/K04/K05/K34/K35/K36）

### 7.1 `actions` 条目契约

`actions` 条目是 Component 或函数（`addons/web/static/src/@types/registries/registries.d.ts:15-19`）；`clientActionContract(entry, action, Component)` 产出 `kind`、`Component`/`invoke`、`extractProps(action)` 结果 + `action.params` 展开 + `action`/`actionId`、`displayName`/`path`/`target`；`CLIENT_ACTION_TARGETS` 为 `current/fullscreen/new/main/self`，`ACTION_PROP_KEYS` 限定 `action/actionId/className/globalState/state/resId/updateActionState`。`NativeActionScreen` 以 `t-component` 挂类形态，函数形态在 `onWillStart` 调用并把下一动作经 `doAction` 转发；`App.openNativeAction` 挂载 `mail.action_discuss` 等原生标签。社区 `actions` 43 / 22 模块、EE 73 / 42 模块（入口 §13.1.4 口径），`addons/*/views` 中 `ir.actions.client` 的 `tag` 有 18 个不同值（J17）。

### 7.2 派发顺序

1. `action_handlers` 按动作类型与 `*` 短路，必须在 `executeOdooAction()` 内置派发**之前**执行；原生 `action_plugin.js:1569-1574` 仅在未知类型的 default 分支按 `get(type)` 调用，该语义差异见 D03/K38。
2. `ir.actions.report handlers` 按序调用 `(action, options, env)`，首个真值短路报表 URL（对齐 `action_plugin.js:1422-1442`）；`close_on_report_download` 链式关闭未复刻（D04）。
3. 内置派发六类 `ODOO_ACTION_TYPES`：`ir.actions.act_window`/`client`/`act_url`/`report`/`server`/`act_window_close`；`odooActionPlan` 决定 window 路由、url/report 地址、server 链式、client 标签、close 关 tab，未知描述符交回 Odoo `action` 服务；`ODOO_ACTION_CHAIN_LIMIT = 8`。
4. `AppActionContainer`：由 `web_action_manager.js` 提供，`useService("action")` 取自有 `ActionManager`，`containerInfo(state.current)` 决定挂 `actions` 注册表的组件或 Odoo `View` 包装层；模板用 `t-component` + `t-props` + `t-key="info.id"`。动作栈、breadcrumb 与状态恢复由自有 `ActionManager` 与 `web_action_manager_pure.js` 的有界决策实现，不复刻原生 `controllerStack`/`_updateUI`（K01b）。
5. **`target: "new"` 动作对话框**：`ActionManager._execute` 的 `navigate`/`delegate`/`client` 分支在 `target === "new"` 时走 `_openActionDialog(controller, action, options)`，不压入主控制器栈、不改地址；纯模块 `actionDialogInfo(action, additionalContext)` 产出标题（`action.name` 数组取首项，缺省 `Odoo`）、`size`（`DIALOG_SIZES`：`extra-large→xl`/`large→lg`/`medium→md`/`small→sm`，非法回退 `lg`）、`header`/`footer` 与上下文（`additionalContext < action.context` 优先级，与原生 `_preprocessAction` 一致）。宿主为自有 `ActionDialog extends Component`（组合原生 `@web/core/dialog/dialog` 的 `Dialog`，props `withBodyPadding: false`、`bodyClass` 取 `o_act_window`），经 `env.services.dialog.add(...)` 挂载；替换已开对话框时旧 `onClose` 迁移到新对话框，`dialog` 服务不可用时回退 `_push`。`ir.actions.act_window_close` 经 `_closeAction` 在对话框打开时关闭并回传 `infos` 给 `onClose`，无对话框时优先 `options.onClose` 再回落 `_pop()`；`target:"new"` 时 `loadActionMenus` 关闭；`display.mode` 为 `"inDialog"`。未复刻原生 `ActionDialog` 的 `DebugMenu`/debug 上下文、`options.props`/`newWindow` 与对话框内 `switchView`。
6. **用户菜单偏好与 `reload_context`**：`App.openPreferences()` 调 `rpc.call("res.users", "action_get", [])`，补 `res_id = boot.userId` 后 `actionService.doAction(description)` 经上述对话框打开偏好表单；`RecordForm.onButton` 中 `special` 判定优先于 `type`/`name`（`save` 保存关闭、`cancel` 放弃关闭、其他 `special` 直接关闭；无文案的 `cancel` 按钮回退 `Discard`）；`web_client_pure.js` 的 `CLIENT_TAG_RE = /^(?:[a-z0-9_]+\.)*[a-z][a-z0-9_]*$/` 接受 `reload_context`/`reload`/`display_notification` 等无点 snake_case 原生 tag 并仍拒绝大写等非法形态；`ir.actions.client` 的 `tag === "reload_context"` 在 `_execute` 中走 `_reloadPage()`（`browser.location.reload()` 整页重载），未复刻原生 `reload` 的 `menu_id`/`action_id` 路由参数与 `soft_reload`；用户菜单仍为自有 `UserMenu` 按钮与仅 `type:"component"` 的 `user_menuitems` 准入（`DropdownItem` 未接线）。

### 7.3 URL 状态与动作栈边界

`addons/web/static/src/webclient/actions/action_plugin.js:566-578` 以 `contains(state.action)` 或 `getEntries().find(a => a[1].path === state.action)` 反查 `actions`，构造 `{context, params: state, tag, type: "ir.actions.client", path?}`，`:402-409` 还支持裸 tag 字符串入口；`makeState`（`:1906-1916`）以 `path`/`id`/`tag` 回写 URL。`odooActionRequest`（`web_client_pure.js:881-898`）只认数字 id/含点 xmlid，`portalStartAction` 只认 `/odoo/action-<id>`。K35 现由 `App.clientActionFromState` 在 `start()` 的 URL 状态路径接入；K36 现由 `App.clientActionStateUrl` 把 `path||id||tag` 与 params 写回有界 `history.state.clientAction`，刷新时经 `clientActionFromState` 恢复（M01–M05）。显式边界：地址栏由原生 `/web` 与 `/odoo[/<path>]` 拥有，`parseRoute` 只认 `/web`、`/odoo` 与保留前缀 `/odoo/action-<id>`；原生虚拟控制器栈的完整往返（D11）不接管。

## 8. 兼容面二：视图、字段、widget 与数据流（C8；K06/K07/K08/K12/K13/K15/K31/K32）

### 8.1 描述符与键准入

| 契约 | Odoo | 替代落点 |
|---|---|---|
| `views` 描述符 | `view.js:94-101`；`@types/registries/views_registry.d.ts:25-36` 的 `type/Controller/Renderer/Model/ArchParser/props/buttonTemplate/searchMenuTypes` | `VIEW_DESCRIPTOR_KEYS` + `admitViewDescriptor()` + `AppView.nativeViewDescriptor()`；`AppView.descriptorViewProps()` 组装 Odoo `loadView` `viewProps` 并调用描述符 `props(viewProps, descr, config)` |
| 子类型优先级 | arch `js_class` 优先（`view.js:358-368`） | `viewSubType(archAttrs, {jsClass, type})` / `AppView.viewDescriptorKey()`：`archAttrs.js_class > props.jsClass > props.type`；`KanbanView` 仅接受 `type === "kanban"` 的描述符并以 `ArchParser` 产出的 `archInfo`/`buttonTemplate` 驱动进度条与只读态 |
| 根类名 | `computeViewClassName` 仅对 `views` 注册表存在的 type/`js_class` 输出 `o_<name>_view`（`views/utils.js:50-73`） | `viewRootClasses(..., hasView)`，`AppView.hasViewClass()` = `views` 注册表或 shell 自有视图类型 |
| 惰性视图束 | 子类型未注册时按配色 `loadBundle`（`view.js:362-366`） | `lazyViewBundle()` + `AppView.loadLazyViewBundle()`，每实例一次、失败降级 |
| 字段键 | `field.js:115-136`：`js_class`、视图类型前缀、裸键；widget 跨前缀优先，再 type 跨前缀 | `fieldRegistryKeys()`（先 `[jsClass, viewType, ""]` 各查 widget，再同前缀查 type）+ `admitFieldComponent()`/`admitFieldEntry()`，支持直接组件与 `{ component }`；`RecordField.nativeComponent` 优先挂载，未命中回退 `WidgetHost` |
| 字段 props | `standard_field_props.js:11` 的 `{name, record, readonly?, id?}` | `standardFieldProps()` + `fieldExtractProps()` 由 `RecordField.nativeProps()` 适配；`record` 是 WebClient Next form 适配器，并附 `field/form/value/env` 兼容键；**不声称 Odoo `Record` 等价**（K15，L2） |
| view widget | `widgets/widget.js:5,18-32` 按 name 校验与查找 | `admitViewWidget()` + `AppView.nativeWidget()` |
| `cogMenu` | `getAll()` + `isDisplayed(env)` | `CogMenu.loadRegistryItems` 经 `cogRegistryDisplayed` 逐条容错（抛错/缺原生 searchModel 的条目隐藏）后由 `admitCogRegistry` 准入，`cogMenuItems` 分组 |

**键形状差距**：业务模块稳定使用 `SearchModel`/`SearchPanel`（`addons/lunch/static/src/views/list.js:43-48` 等）与 `ControlPanel`（`addons/project/static/src/views/project_task_analysis_graph_view/project_task_analysis_graph_view.js:7-11`），以及 `buttonDialogTemplate`；`VIEW_DESCRIPTOR_KEYS` 只有 9 键且不含它们，`admitViewDescriptor` 取到即丢（J15/L07–L09）。K31 现为 L2 `已落地`（`admitViewDescriptor` 的 4 键准入与覆盖优先级向量，见 §9.3）。版本口径：用户贴出的 `formView` 快照含 `readonly` 派生且无 `buttonDialogTemplate`，对应 `8c0f47a79997`–`fece8ab1f3c2` 之间的旧行为；HEAD `8738f2d4d99e` 已撤销，**不得**把旧行为写成现行契约。

### 8.2 数据流与容器

| 契约 | 替代落点 |
|---|---|
| `get_views` 返回组装后 arch 与 `fields_get` | `web_form_meta.js` 的 `describeViewResponse`/`describeFormResponse`（`parseXml`、`parseArchOptions`、typed builders、`viewFieldCatalogue`），`web_forms_pure.js` 的 `RecordState`/`attachSubviews`/`effectiveNodes`/`updatePolicy` |
| ORM 调用 | `makeRecordRpc(orm)` 走 `web_read`/`onchange`/`web_save`；`search_panel_select_range`/`_multi_range` 走 `orm.call` |
| 容器 | `ControlPanel` + `t-set-slot`/`t-call-slot` 组合 `SearchBar`/`CogMenu`/`Pager`/`ViewSwitcher` 与 `webclient_next.control_panel_extensions`；`FieldShell` 插槽 + `WidgetHost` 组合字段控件 |

字段控件按「类型 + 视图 + 字段元数据」多态解析：`web_forms_pure.js` 的 `fieldKind`/`fieldRequestedWidget`/`widgetAcceptsKind`/`fieldWidgetKeyCandidates`/`resolveFieldWidgetEntry` 决定候选顺序（`jsClass.*` → `<view>.*` → 显式 widget → 类型默认 `<view>.<kind>`/`<kind>` → `<view>.char` → `char`）并按 widget 声明的 `kinds` 校验字段类型；`web_view_form.js` 的 `resolveFieldWidgetFor(field, viewContext, jsClass)` 供 `RecordField`、`RecordListView` 与 `KanbanView` 共用，显式 widget 与字段类型不兼容或未知时回落到类型默认。`form` 渲染完整可编辑控件与标签（`field-view-form`），`list` 渲染只读紧凑单元格（`field-view-list`，布尔字形、带 `widget="badge"` 才显示徽章、html 纯文本、many2one 链接阻止冒泡、无输入控件），`card` 渲染无标签的只读卡片（`field-view-card`，selection 默认徽章、one2many 计数文本），x2many 未编辑行用 `list` 上下文、行内编辑单元格切到 `form` 上下文；解析结果写入 `FieldShell`/列表单元格/卡片字段容器的 `field-widget-resolved-*` 与 `data-view-context` 属性。

九类视图（pivot/graph/gantt/calendar/kanban/hierarchy/activity/period_grid/tree_editor）与 `command_palette`/`form`/`app`/`qweb` 共 13 条 `ir.actions.client` 声明（`views/webclient_actions.xml`）与 `registry.category("actions")` 注册一一对应；另有 4 个 `view_widgets` 注册项。`webclient_next.qweb`（`action_qweb`，2026-12-18 新增）是 QWeb 模板查看入口：`params.view_id` 或 `params.key` 经 `ir.ui.view.app_qweb_template` 取有界模板投影（arch 上限 262144），Source 页以文本转义呈现，Preview 页经 `ir.ui.view.app_qweb_preview` 调 `ir.qweb._render(record.id, {})` 并以 `sandbox=""` 的 `srcdoc` iframe 展示（错误与截断均显式显示）；`qweb` 同时作为 `ir.ui.view` 视图类型被 `VIEW_TYPES`、控制面板类型列表、`SWITCHABLE_VIEWS`、`ODOO_VIEW_TYPES` 与 `describeViewResponse` 的 `buildQwebView` 准入，但 `ir.actions.act_window.view.view_mode` 本体不支持 `qweb`（数据库无此类 action view）。字段控件新增 `code` 模式：`web_forms_pure.js` 的 `CODE_FIELD_MODES`（`text/javascript/xml/qweb/scss/python/json/bash/lua`）与 `codeFieldMode`（缺省 `qweb`、`xml→qweb`、非法回 `text`），`readFieldOptions` 只接受闭集内字符串 `mode`；`web_view_form.js` 的 `CodeControl` 注册 `code`/`code_ir_ui_view`/`ace` 与 `list.code`/`card.code`，只读 list/card 显示带 `data-code-mode` 的单行文本、只读 form 显示 `<pre>`、编辑态为带 `spellcheck="false"` 的 `<textarea>`。`QWebTemplateView` 与 `CodeControl` 的模板分别落在 `web_views.xml`（`webclient_next.QWebTemplateView`）与 `web_form.xml`（`webclient_next.CodeControl`）。

2026-12-19 补齐的兼容面（逐项细节与实机证据见 §13.6）：

- **看板 sample 图与卡片字段（v5.304）**：`web_native_view_contracts.js` 提供被移除的 `@web/views/fields/journal_dashboard_graph/journal_dashboard_graph_field` 通用基类契约（`JournalDashboardGraphField`、模板 `webclient_next.DashboardGraphField`、`standardFieldProps` + `graphType`/`className`），不注册 `picking_type_dashboard_graph`/`dashboard_graph` 等业务 key，也不内置业务图表配置或 stock 专用采样逻辑。`web_views.js` 的 `KanbanTemplateNode` 经 `KanbanView.cardNativeField` 按 `fieldRegistryKeys(kind, widget, "card", jsClass)` 与 `supportedTypes` 挂载业务 `fields` 条目，以 `cardRecordContract`（`id`/`resId`/`resIds`/`resModel`/`model`/`fields`/`data`/`context`/`evalContext` 等只读形状）与 `standardFieldProps`+`extractProps` 传参，不满足时回落 `WidgetHost`；`kanbanSampleGraphValue(raw)` 对含 `"sample"` 的 ≤65536 字节 JSON 字符串把 `type === "sample"` 数据点替换为 1..9，非 sample/非法原样返回；`KanbanView.kanbanCardClick`/`kanbanCardOpen` 对齐原生 `KanbanRecord.onGlobalClick`（忽略 `a/button/input/select/textarea/label/summary/.dropdown/.oe_kanban_action/[data-action-type]/[data-bs-toggle]/.appweb-kanban-menu` 内点击，`can_open="0"` 不打开表单，根 `action`+`type` 走 `doActionButton`/`kanbanAction`）。
- **搜索筛选、分组与收藏（v5.305）**：`web_search_pure.js` 的 `SearchState` 接入收藏与列表分组：`declareFavorites`/`loadFavorites`/`defaultFavorite`/`addFavoriteFacet`/`toggleFavorite`/`saveFavorite`/`deleteFavorite`/`setListState`/`getListState`/`clearListState`/`getGroupAggregates`（`MAX_FAVORITES=256`），收藏存储走 `ir.filters.app_get_favorites`/`create_or_replace`/`unlink`；`web_form_meta.js` 的 `buildSearchView` 输出 `groupByNodes`，`contextFields` 为 `Map`；`web_search.js` 的 `SearchBar` 在存在 action id 时请求 `get_views` 带 `options.action_id` 与 `options.load_filters = true`，应用 `search_default_*`、默认收藏（仅 `isDefault && isOwn`，共享收藏不自动应用）与地址状态；`web_action_manager_pure.js` 的 `SEARCH_QUERY_KEYS`（`search`/`search_facets`/`search_filters`/`search_groupby`，单值 ≤2048 字符）经 `admitSearchQuery` 挂在 controller 与 history state 的 `query` 上；`RecordListView` 用 `ListGroupModel` + `web_read_group`/`search_read` 呈现分组行（展开/折叠/加载更多/`listState`），`KanbanView` 用 `web_read_group` 呈现分组列与列折叠（服务端分组失败回落客户端分组；`kanban_columns_limit` ≤1000）；`web_views.js` 的 `initialSearchQuery`/`onSearchChange`/`writeSearchAddress`/`syncSearchAddressFromModel` 恢复与回写 `search_facets`/`search_filters`/`search_groupby` 地址。边界：`SearchBar` 不恢复 `search` 文本、`response.views.search.filters` 仅保存在 `AppView`、`get_views` 选项不传 `mobile`/`debug` 与 `_view_ref` 上下文。
- **表单 Discard 与挂起 onchange（v5.306）**：`RecordState` 新增 `operationBusy`（`pending && !pendingOnchange`，仅 load/save 阻塞表单）；`discard()` 递增 `draftVersion`/更换 `resetIdentity` 并清除 `pendingOnchange` 与 `pending`，旧 onchange 因 identity 不匹配不回填已放弃草稿；`onchange()` 的 `finally` 只在 `pendingOnchange === job` 时清理，避免被取消的旧任务误清新状态；`RecordForm.saveDisabled()` 改用 `operationBusy`（输入触发 onchange 期间 Save/Discard 保持可点），新增 `settleOnchange()` 让 `reload()`/`onButton()` 先等待挂起 onchange。
- **表单 `<chatter/>` 机制（v5.307）**：不实现 chatter 逻辑，只提供机制。`web_form_meta.js` 解析 `<chatter>`/`.oe_chatter` 的 `reload_on_post`/`reload_on_activity`/`reload_on_follower`/`reload_on_attachment`/`open_attachments`，并从 `response.models[model].has_activities` 写入 `hasActivities`；`web_view_form.js` 的 `resolveNativeChatter(env)` 仅在 `mail.store` 服务存在时从 `odoo.loader` 取已求值的原生 `Chatter` 与已打补丁的 `chatter_patch`（要求 `getTemplate("mail.Chatter")` 存在），不静态导入任何 `@mail/...` 模块；`ChatterSlot` 按原生 `form_compiler` props 形状传 `threadId`/`threadModel`/`has_activities`/五个 reload 标记/`open_attachments`/`isChatterAside`/`isInFormSheetBg` 与 `saveRecord`（`RecordForm.chatterSaveRecord()` 先保存新/脏记录再 reload；不传 `record` prop，因 `RecordState` 不是 Odoo relational `Record`）；`web_form.xml` 以 `o-mail-ChatterContainer o-mail-Form-chatter` 挂载 `<t t-component="this.chatterComponent">`，mail 不可用时保留 `appweb-chatter` 占位。`form_compilers` 的 `<chatter/>` 编译补丁仍未接线。
- **弹窗表单与偏好按钮（v5.308/v5.309）**：`RecordForm` 经 `env.inDialog`/`env.dialogData.close` 识别弹窗——隐藏自有工具栏、保留 arch `<footer>`（无 footer 时补默认 `Save`/`Discard` 对话框按钮，`hasFooterActions()` 判定）、`discard()` 先放弃编辑再关闭、`saveAndClose()` 保存后关闭；object 按钮在弹窗内先保存新/脏记录再走 `POST /web/dataset/call_button/<model>/<method>`（含按钮 `context` 表达式），返回动作描述符交给 `doAction`，返回空/非动作关闭对话框，`close="1"` 在动作后关闭；`special="save"` 保存关闭、`special="cancel"` 放弃关闭（无 label 回退 `Discard`）；`res.users.preference_save` 的 `reload_context` 由 ActionManager 整页重载。弹窗表单的 arch footer 仍在表单体内（未迁入 `.modal-footer`），默认按钮为自有 `dialog-form-footer`。
- **设置项 `<setting>` 与表单布局改进（HEAD `23e73d1`）**：`web_form_meta.js` 把 `<setting>` 解析为 `kind:"setting"` 节点（保留 `id`/`label`/`help`/`documentation`/`title`/`invisible` 与子节点，首个 boolean 字段成为左栏 `booleanField` 并从右栏内容剔除，`nolabel` 控制标签显示）；`web_view_form.js` 新增 `SettingBlock`（`LayoutBlock` 映射 `setting` → `SettingBlock`，模板 `webclient_next.SettingBlock` 输出 `.appweb-setting.o_setting_box`、左栏 `.o_setting_left_pane` 与右栏 `.o_setting_right_pane` 含标签/帮助/内容子布局）；`group` 节点保留 arch `class`/`style` 并由 `GroupBlock.sectionClass`/`groupStyle` 输出，`containerNode` 增 `icon`（`data-icon`）/`title` 属性，`ButtonControl.buttonClass` 对 `btn-*` 类补 `btn`，`ScalarControl.hideStructuredFallback` 在只读且显式非结构化 widget 时隐藏 `json`/`properties` 文本回落。

### 8.3 `props` 契约链（L 域）的落地与显式边界

`addons/web/static/src/views/view.js:439` 的 `descr.props(viewProps, descr, env.config)` 三参调用、`new ArchParser().parse` 产出的 `archInfo`、`standardViewProps`/`STANDARD_PROPS` 通用 props 与 Controller 端 `useProps` 必填 `Model/Renderer/buttonTemplate/archInfo`（form/kanban 另需 `Compiler`）构成**一条**契约链；147 个业务模块 JS 文件展开核心描述符继承 `props()`，3 个模块自定义 `props()`。当前由 `viewControllerContract()` 把 `descr.props(viewProps, descr, config)` 三参调用、有界 `archInfo`/`STANDARD_VIEW_PROPS`、闭集 `controllerConfig()` 与 `AppView.viewControllerContract()`/`nativeController()` 宿主接成一条链；`web_views.xml` 的 10 个视图模板经 `webclient_next.ViewControllerHost` 以 `t-component`/`t-props` 挂载模块描述符的 `Controller`，K32 因此升为 L1。显式边界：`useSubEnv({config})` 子 env 与原生 `ArchParser`/`useProps` 校验链未复刻（H05/H07），`config` 以闭集 props 传入而非 env 子环境。

## 9. 模块扩展兼容矩阵（C9；K01–K39）

### 9.1 分级规则

见 §1.3：L1 纯准入 + 离线向量 + 具名消费者 + 接线断言；L2 适配宿主 + 向量 + 差异说明；L3 证据、原因与替代通道，静态断言保证不误称已实现。

### 9.2 契约分级表（40 行 `EXTENSION_CONTRACTS`）

`EXTENSION_CONTRACTS`（40 条）把 K01–K39 的分级写成数据，`contractById`/`contractsForCategory`/`contractsByLevel` 可查询；L1 27 条、L2 6 条、L3 7 条。

- **L1**（27 条，以下列出主要宿主；K22–K36 的具名消费者见 §9.3）：`action` 服务替换通道(`ActionManager`/`AppActionContainer`)、`services`(`mountComponent`)、`actions`(`NativeActionScreen`)、`action_handlers`(`App.executeOdooAction`)、`ir.actions.report handlers`(`reportHandlerEntries`)、`views`(`AppView.nativeViewDescriptor`)、`fields`(`RecordField.nativeComponent`)、`view_widgets`(`AppView.nativeWidget`)、`main_components`(`RegistryComponents`)、`systray`(`Systray`)、`user_menuitems`(`UserMenu`)、`cogMenu`(`CogMenu`)、lazy 束(`loadLazyViewBundle`)、print/dark 束(`webclient_bootstrap.xml`)、`web.assets_backend` include 顺序(`__manifest__.py`)。
- **L2**（6 条）：`standardFieldProps`/`extractProps`(`RecordField.nativeProps`)、动作栈/breadcrumb 状态等价边界(`App`)、`public_components`(K29，`App.publicComponents`)、`views` 描述符键(K31，`admitViewDescriptor`)、client action URL 往返(K36，`App.clientActionStateUrl`)、已实现未声明差异登记(K38，本规格书 §14)。
- **L3**（7 条：K16/K17/K18/K19/K21/K37/K39）：`form_compilers`、`debug`/`command_provider`/`command_categories`/`command_setup`、`mail.*`/`discuss.*` 内部类别、`web_tour.tours` 等测试/公开页与模块内部类别、`patch()` 原型改写与 `t-inherit web.*` 模板扩展、EE `web.assets_web` 的 `main.js` 替换、资产/模板边界规模。`formatters` 已拆为 K30（L1）、`public_components` 已拆为 K29（L2），不属于 L3；mail `chatter_compiler` 仍属 `form_compilers` 边界。

**分级修正（已在第 2 步落地）**：`formatters` 有 14 处 `web` 核心消费者，从 K17 的 L3 拆为 K30（L1）；`public_components` 有 4 处核心消费者与 6 个业务模块注册，从 K19 拆为 K29（L2）；K20/K21 的边界规模按 K37 补记。

### 9.3 全模块契约面与 K22–K39 状态

取证面是社区全部模块与 EE，不是两个样本：`doc/odoo-webclient-native-spec.md` §13.1.4 给出社区 76 类别 / 1522 命中 / 137 模块、EE 48 类别 / 742 命中 / 159 模块的类别调用点盘点，入口 §13.1.5 给出「有 `web` 核心消费者且有业务模块注册 → L1/L2；无核心消费者 → L3」的判定规则，`doc/odoo-webclient-runtime-spec.md` §11.6 给出验收面，§11.8 给出 K22–K39 的级别、目标消费者与第 2 步门禁。

| 契约组 | 面 | 级别 / 状态 | 第 2 步门禁 |
|---|---|---|---|
| K22–K28 | `error_handlers`、`error_dialogs`、`share_target_items`、`group_config_items`、`kanban_examples`、`sample_server`、`lazy_components`（J01–J07） | L1 / `已落地` | 各自准入 + 顺序/getAll 向量 + 接线断言（173/173、222/222） |
| K29/K30 | `public_components`、`formatters`（J08/J09） | L2 / L1，`已落地` | 适配宿主与差异、格式化链向量 |
| K31/K32 | `views` 额外键与 `props` 契约链（J15/L01–L04/L06） | L2 / L1，`已落地` | 4 键准入 + 三参链/`archInfo`/`controllerConfig`/`Controller` 挂载向量，10 个视图模板共用有界宿主 |
| K33/K34 | 跨模块 bus 事件、`ACTION_MANAGER:UPDATE {}` 与 `CLEAR-UNCOMMITTED-CHANGES`（J21/J24/D08/D13） | L1，`已落地` | 事件名闭集准入 + 空 detail 向量 + 回调收集向量 |
| K35/K36 | client action URL 反查与往返（M01–M05） | L1 / L2，`已落地` | `contains`/`getEntries` 反查 + `params: state` 与 `path\|\|id\|\|tag` 往返向量；`start()` 恢复 + `openNativeAction` 有界状态写回 |
| K37–K39 | 资产/模板边界规模、已实现未声明差异、模块内部与测试边界（J25–J28/J12–J14） | L2/L3，`边界` | 规格书差异条目 + 不误称已实现的静态断言 |

第 2 步交付（已完成）：K22–K39 已写入 `web_extensions_pure.js` 的 `EXTENSION_CONTRACTS`（级别/消费者/证据，40 行），每条 L1 有纯准入函数与离线向量（173/173），L2 有适配说明，L3 有证据与替代通道；`tests/test_web_vectors.py` 的接线断言与分级计数已同步（222/222）。四条 `需决策` 已决并落地：K32 为 L1 有界宿主、K36 为 L2 URL 状态适配宿主、K33/K34 为 L1 有界宿主。第 3 步已按「目标消费者」列把准入宿主接成 OWL 3 渲染容器（`web_app.xml` 的扩展面/错误文本容器、`web_views.xml` 的 10 个 `ViewControllerHost` 与看板示例/示例数据入口，222/222 接线断言覆盖）；**实机验收仍待，在此之前 §1.4 的「模块兼容完成」仍不成立**。本节所有 `已落地` 只指「准入 + 接线」两层，行为层与实机层的分层判据见 §13.4，不得据此推定运行时兼容。

### 9.4 发布通道与自有类别

- `webclient_next.assets_custom`（空束，`assets_web` 在 backend 之后、`web_start.js` 之前 include）承载第三方 OWL JS/XML/CSS/模板与 `t-inherit`。
- `webclient_next.component_overrides`（命名组件替换，`mergeComponentTable` 只替换既有名字、按 sequence 最后胜出）、`webclient_next.view_extensions`（`viewType`/`jsClass`/`model`/`isDisplayed(env)`/`sequence` 扩展槽，`ViewExtensionSlots` 在 `<main>` 动态挂载）、`webclient_next.control_panel_extensions`。
- `admitActionHandlers`/`admitReportHandlers`/`admitViewExtensions`/`admitComponentOverrides`/`admitViewDescriptor`/`admitFieldComponent`/`admitViewWidget` 均有 `EXTENSION_LIMIT=64` 上界与异常隔离。这些通道是 L3 边界的**替代通道**，不是「已兼容原生扩展」的证明。

### 9.5 业务模块验收面

- `mail`：`fields` 32 / `services` 26 / `views` 10 / `actions` 3 / `main_components` 3 / `view_widgets` 2 / `form_compilers` 2 / `t-inherit web.*` 19；`services.add` 见 `upgrade_plugin.js:28`、`sound_effects_plugin.js:100`；lazy 束追加 `views/web/activity/**`，dark/print 束追加 `*.dark.scss` 与 `discuss_print.scss`。不验收 chatter arch 改写与 `patch(Thread` 等。
- `account`：`fields` 36 / `views` 10 / `view_widgets` 6 / `services` 2 / `cogMenu` 1 / `actions` 1 / `formatters` 1 / `public_components` 1 / `web_tour.tours` 1 / `t-inherit web.*` 20；`formatters`(`:434`) 只在自有列表控件内查表，dark 束追加 `account/static/src/**/*.dark.scss`。
- **全模块面（不限于 `mail`/`account`）**：入口 §13.1.4/§13.1.5 给出全社区 + EE 清单与边界判定规则，`doc/odoo-webclient-runtime-spec.md` §11.6 按证据族列出 `project`/`sale`/`hr_expense`/`point_of_sale`/`portal`/EE `web_studio` 等模块族的验收判据，§11.8 给出 K22–K39 补表。抽样通过不等于兼容完成；`EXTENSION_CONTRACTS` 已扩为 40 行（L1 27 / L2 6 / L3 7），第 2 步的准入、离线向量（173/173）与接线静态断言（222/222）已完成；第 3 步的渲染容器已静态接线，资产束编译与实机验收未完成，因此不声明全模块验收达成。
## 10. OWL 3 组件与模板约束（C10）

- 允许：`proxy`/`signal`/`useProps`/`useService`/`useRegistry`/`useBus`、`onWillStart`/`onMounted`/`onWillUnmount`、`t-component`/`t-props`/`t-key`、`t-set-slot`/`t-slot`/`t-call-slot`、`t-foreach`+`t-key`、`t-out`、`t-if`/`t-elif`/`t-else`。
- 禁止：`useState`/`useRef`、`t-esc`、模板内 HTML 注释与全局标识符裸用、命令式 DOM 挂载。
- 组件表 `clientComponents`/`viewComponents`/`formComponents` 经 `mergeComponentTable` 与 `component_overrides` 合并；当前 118 个 QWeb 模板（`web_views.xml` 14 + `web_search.xml` 8 + `web_form.xml` 72 + `web_app.xml` 19 + `web_file_handler.xml` 1 + `web_relational_utils.xml` 4）与 115 个编排导出类（四个含导出类的编排 JS 的 `export class`：`web_view_form.js` 76 + `web_views.js` 14 + `web_app.js` 17 + `web_search.js` 8；`web_action_manager.js` 另有 3 个导出类 `ActionManager`/`ActionDialog`/`AppActionContainer`）；全 23 个 JS 含纯模块与 shell-only 原生契约模块合计 141 个 `export class`（含 shell-only 原生契约类 `FileUploader`/`Many2XAutocomplete`/`X2ManyFieldDialog` 与 v5.308 新增的 `ActionDialog`）；历史模板审计快照的 103 模板 / 102 导出类为 v5.298 口径；模板表达式/成员由两套静态审计保证。
- **编排层结构重构（当前态，不改写上条历史快照）**：为消除 `web_view_form.js` 与 `web_views.js` 的职责混杂，共享字段控件设施（Registry/`fieldWidgets`、字段解析、`WidgetEnvironment`、`FieldShell`/`WidgetHost`、ORM 适配、save barrier 与全部字段控件）抽到 `web_field_kernel.js`，`web_view_form.js` 以 re-export 兼容旧调用方；`web_views.js` 的 10 种 view 按类型拆为 `web_view_base.js`（`AppView` 共享加载器 + helpers + `viewComponents`）+ `web_view_pivot.js`/`web_view_graph.js`/`web_view_gantt.js`/`web_view_calendar.js`/`web_view_kanban.js`/`web_view_misc.js`/`web_view_list.js`，`web_views.js` 收敛为 `ownViewInfo` 聚合容器与 action 注册并再导出全部视图符号。依赖方向为 kernel → form/base → 各 view → 聚合层，无循环。拆分后 JS 文件 23→32，`export class` 总数仍为 141（仅物理移动）：编排类分布 `web_view_form.js` 45 + `web_field_kernel.js` 31 + `web_view_base.js` 3 + 六个单类 view 各 1 + `web_view_misc.js` 5 + `web_app.js` 17 + `web_search.js` 8 + `web_action_manager.js` 3。QWeb 模板数与 45 条 WCR、证据分级、成熟度均不变；`test_web_vectors.py` 新增本地 import/export 图解析校验（模块移动导致符号缺失即失败）。
- **arch widget 分层（当前态，不改写上条历史快照）**：`web_view_form.js` 中的 `<widget name="..."/>` 宿主与 11 个内置 widget（`ViewWidget` + `Fallback`/`Ribbon`/`DocumentationLink`/`NotificationAlert`/`WeekDays`/`Signature`/`AttachDocument`/`ResConfigEdition`/`ResConfigDevTool`/`ResConfigInviteUsers`，约 670 行）抽到 `web_view_widget.js`；该模块仅依赖 pure 判定层，不再引用 `formComponents`，改用段内局部 `viewWidgetComponents` 表解析内置名，消除 `ViewWidget → formComponents → ViewWidget` 循环。`web_view_form.js` 从 widget 模块导入 11 类用于 `formComponents` 注册并再导出保持兼容；`web_view_base.js` 的 kanban/viewComponents 从 widget 模块直接取 `ViewWidget`。依赖方向为 widget → form → base → 各 view → 聚合层，无循环。JS 文件 32→33，`export class` 总数仍为 141（仅物理移动，编排类分布 `web_view_form.js` 34 + `web_view_widget.js` 11 + `web_field_kernel.js` 31 + 其余不变）；QWeb 模板、45 条 WCR、证据分级、成熟度均不变。`test_web_vectors.py` 新增 5 条架构断言（widget 独立、form re-export、base 直接依赖、无反向依赖、manifest 顺序），无循环约束已负向验证。
- **表单布局块分层（当前态，不改写上条历史快照）**：`web_view_form.js` 的表单布局块（L904–1554，28 个符号：`LayoutBlockComponent`/`LayoutChildren`/`LayoutBlock` 及各 `SheetBlock`/`PageBlock`/`GroupBlock`/`NotebookBlock`/`TitleBlock`/`AsideBlock`/`HeaderBlock`/`FooterBlock`/`ButtonControl`/`ButtonBoxBlock`/`ChatterSlot`/`DisplayWidget`/`FormLayout` 与 settings 专用 `SettingsLayout`/`SettingsBlock`/`SettingBlock`）抽到 `web_view_layout.js`。该模块仅依赖 `web_forms_pure.js`（布局块函数）与 OWL/registry/templates 核心，`case "field": return "RecordField"` 是经 `this.components` 运行时解析的字符串组件名、非代码依赖，故 layout 为叶子模块、无对 form/widget/base 的 import。`web_view_form.js` 从 layout 导入 28 符号用于 `formComponents` 表并再导出兼容；manifest 按 layout → form 顺序注册。依赖方向为 widget/layout → form → base → 各 view → 聚合层，无循环。JS 文件 33→34，`export class` 总数仍为 141（仅物理移动，编排类分布 `web_view_form.js` 34→7（移除 27 个布局类）、`web_view_layout.js` 新增 27、其余不变）；QWeb 模板、45 条 WCR、证据分级、成熟度均不变。`test_web_vectors.py` 新增 4 条 layout 架构断言与 1 条 `formComponents` 表符号可解析断言（后者针对本次抽取中「widget bridge 被误切入 layout、form 缺 import」的真实缺陷，已负向验证）。
- **QWeb 模板按职责拆分 XML（当前态，不改写上条及更早的历史快照）**：`web_form.xml`（72 个模板）按模板宿主职责拆为两份——11 个 `ViewWidget` 系列模板（`ViewWidget` + `Fallback`/`Ribbon`/`DocumentationLink`/`NotificationAlert`/`WeekDays`/`Signature`/`AttachDocument`/`ResConfigEdition`/`ResConfigDevTool`/`ResConfigInviteUsers`，对应 `web_view_widget.js`）移入新建 `web_widgets.xml`；其余 61 个模板（字段控件、表单视图 `RecordForm`/`RecordFormToolbar`/`RecordFormAlerts`、布局块 `FormLayout`/`SettingsLayout`/`Layout*`/`ChatterSlot`/`DisplayWidget`、关系控件、`One2ManyControl`/`X2ManyRow`/`X2ManyLineDialog`）并入 `web_views.xml`（14→75）。`web_form.xml` 删除，manifest 资产注册改为 `web_views.xml` → `web_widgets.xml` → `web_search.xml` → `web_app.xml`。模板总数仍为 118（6 份 XML 不变：`web_views.xml` 75 + `web_search.xml` 8 + `web_widgets.xml` 11 + `web_app.xml` 19 + `web_file_handler.xml` 1 + `web_relational_utils.xml` 4），118 个 `t-name` 无重复；`web_views.xml` 中 `ViewControllerHost` 宿主仍为 10 处。两份文件的模板归属互斥（`ViewWidget` 系列不在 `web_views.xml`、表单/字段/布局模板不在 `web_widgets.xml`），由 `test_web_vectors.py` 新增的归属断言保证；45 条 WCR、证据分级、成熟度、`export class` 数均不变。
- **QWeb 模板按 JS 宿主二次拆分 XML（当前态，不改写上条及更早快照）**：上条拆出的 `web_views.xml`（75 个模板）聚合 12 个 JS 宿主，职责边界实为兜底集合；本轮按宿主再拆为三份——`web_field_kernel.js` 的 28 个字段控件模板（`ScalarControl`/`HtmlControl`/`CodeControl`/各关系控件/`FieldShell`/`WidgetHost` 等）→ 新建 `web_fields.xml`；`web_view_layout.js` 的 26 个布局块模板（`FormLayout`/`SettingsLayout`/`Layout*`/各 `*Block`/`ChatterSlot`/`DisplayWidget`/`ButtonControl`）→ 新建 `web_view_layout.xml`；余下 21 个表单/各视图控制器模板（`RecordForm`/`RecordFormToolbar`/`RecordFormAlerts`/`RecordField`/`One2ManyControl`/`X2ManyRow`/`X2ManyLineDialog` 与 pivot/graph/gantt/calendar/kanban/list/misc/base/native_contracts 各宿主）留在 `web_views.xml`。至此 XML 与 JS 宿主一一对应：`web_fields.xml` 28 + `web_view_layout.xml` 26 + `web_views.xml` 21 + `web_widgets.xml` 11 + `web_search.xml` 8 + `web_app.xml` 19 + `web_relational_utils.xml` 4 + `web_file_handler.xml` 1 = 118 个模板，无重复、无遗漏、无孤儿（118 模板全部有 JS 宿主），XML 均 well-formed。manifest XML 资产顺序改为 `web_fields.xml` → `web_view_layout.xml` → `web_views.xml` → `web_widgets.xml` → `web_search.xml` → `web_app.xml`（`file_handler`/`relational_utils` 仍在 JS 契约段相邻注册）。`test_web_vectors.py` 的内容断言改为检查视图 XML 合集（三文件拼接），新增 8 条归属/注册断言（字段控件归 fields、布局块归 layout、表单/视图控制器归 views、widget 系列不出现在视图合集、三向互斥、两份新文件已注册），checks 249→255；字段归属断言已负向验证。模板总数、45 条 WCR、证据分级、成熟度、`export class` 数、`ViewControllerHost` 10 处宿主均不变。
- **表单视图组件改名 `RecordForm` → `FormView`（当前态，不改写上条及更早快照）**：`web_views.js` 的 `OWN_VIEW_COMPONENTS` 表 12 个视图组件中，11 个以 `View` 结尾（`RecordListView`/`PivotView`/`GraphView`/`KanbanView`/`CalendarView`/`GanttView`/`HierarchyView`/`ActivityView`/`PeriodGridView`/`TreeEditorView`/`QWebTemplateView`），唯 `form: RecordForm` 违反约定；按用户指认改为 `FormView`。同步落点：`web_view_form.js` 的类定义、`static template`、`formComponents` 表条目、`actions` 注册 `webclient_next.form`（action key 不变），`web_views.js` 的 import 与映射表，`web_views.xml` 的 `t-name`，`test_web_vectors.py` 的 3 条断言，两份 Hoot 测试（同时修复其自 `web_form.js` 改名轮次遗留的失效导入路径 `@webclient_next/js/web_form` → `@webclient_next/js/web_view_form`）。保留 `web_view_form.js:1557` 的 `same as source RecordForm` 注释（指 Odoo 原生源码类名，非本组件）。`RecordFormToolbar`/`RecordFormAlerts` 为表单内部零件、非视图组件，不改名。`test_web_vectors.py` 新增 2 条命名约定断言（OWN_VIEW_COMPONENTS 全部以 `View` 结尾、表含全部 12 项），checks 255→257；负向测试（改回 `RecordForm`）精确命中。模板总数、45 条 WCR、证据分级、成熟度、`export class` 数均不变。
- **列表视图组件改名 `RecordListView` → `ListView`（当前态，不改写上条及更早快照）**：继 `RecordForm` → `FormView` 后，按同一命名约定把 `OWN_VIEW_COMPONENTS` 表中唯一仍带 `Record` 前缀的 `list: RecordListView` 改为 `ListView`，12 个视图组件现全部为 `XxxView`。同步落点：`web_view_list.js` 的类定义与 `static template`（`webclient_next.ListView`）、`web_views.js` 的 import / 再导出 / 映射表（action key `webclient_next.list` 不变）、`web_views.xml` 的 `t-name`、`test_web_vectors.py` 的 4 条断言（视图控制器模板归属、自有视图容器、view 层拆分、list 模块类定义），两份 Hoot 测试（import 与 6 处 `mountWithCleanup(ListView, ...)`）。`test_web_vectors.py` 的命名约定注释同步记两次改名，并新增 1 条 `view components have no Record prefix` 断言（后缀断言无法捕捉 `RecordListView` 回退，因两者都以 `View` 结尾），已负向验证，checks 257→258。模板总数、45 条 WCR、证据分级、成熟度、`export class` 数均不变。
- **动作服务模块与类名改名 `web_action_manager` → `web_action_container`、`ActionManager` → `ActionContainer`（当前态，不改写上条及更早快照）**：按用户指认把动作栈服务模块族改名——`web_action_manager.js` → `web_action_container.js`、纯模块 `web_action_manager_pure.js` → `web_action_container_pure.js`、测试 `test_web_action_manager_pure.mjs` → `test_web_action_container_pure.mjs`。同步落点：`__manifest__.py` 两条资产注册、`web_start.js`/`web_app.js` 的 import、`web_app.js` 的注释、`test_web_vectors.py` 的 9 处路径断言。类定义、实例化与运行时自检字符串同步为 `ActionContainer`（`publishDisableEvidence` 的 `nativeActionService` 自检若不同步会把自有服务误判为原生，属真实缺陷风险点）。**保留**：`admitActionManagerUpdate`（绑定原生 `ACTION_MANAGER:UPDATE` 事件的历史契约）、`AppActionContainer`（容器组件，名字符合职责）、原生事件字符串与 `.o_action_manager` DOM 选择器——它们不随本次改名。`test_web_vectors.py` 命名断言同步；`web_action_container_pure.mjs` 86/86 PASS。模板总数、45 条 WCR、证据分级、成熟度、`export class` 数均不变。
- 所有 `t-component` 动态目标必须来自准入后的条目或合并表；`t-foreach` 必须带 `t-key`。**兼容含义**：新增的具名宿主（§9.3）必须用 `t-component` + 准入条目挂载，不得靠模板内全局标识符或命令式 DOM。

**当前态，不改写上条及更早快照（2026-12-20，account/sale section-and-note 兼容补齐）**：实机 Odoo 20 对照确认订单/发票行 `display_type = line_section / line_subsection / line_note` 会原样带入发票行。业务模块用 `t-inherit` 扩展被替换束移除的原生 list/x2many 模块与模板，链路为 `section_and_note_one2many` → `product_label_section_and_note_field_o2m` → `sol_o2m`（销售订单 `widget="sol_o2m"`、发票 `widget="product_label_section_and_note_field_o2m"`）。本轮补齐两处缺失宿主：`web_native_view_contracts.js` 增 `defineContract("@web/views/fields/x2many/x2many_field")` 与 `defineContract("@web/views/list/list_renderer")`，提供 `X2ManyField`/`x2ManyField`/`x2ManyFieldProps` 与 `ListRenderer`/`listRendererProps` 的 import 兼容基类（super 调用安全空实现；shell 仍以自有 `One2ManyControl` 渲染，不挂载这些基类）；新增 `static/src/xml/web_list_renderer_stubs.xml` 提供 `web.ListRenderer` / `web.ListRenderer.Rows` / `web.ListRenderer.RecordRow` 最小父模板存根（含 `<table>`、`td.o_list_record_remove`、`t-set isInvisible` 三个 xpath 落点），并在 manifest 中以 `("include", "web.assets_backend")` 之前的顺序注册，使 account/sale 的 `t-inherit` 继承链成立、字段描述符能进入 `registry.category("fields")`。这是 K15 宿主的具体实现补齐，不新增 K ID 或注册类别。门禁：`test_web_vectors.py` 增 3 条断言（shell wiring 259→262），负向验证移除别名即失败；ESM/XML/diff 全绿。状态为「父模板与 import 契约已补齐、静态断言 PASS」；这些模板不被 shell 挂载，section/note 的原生特殊 UI（折叠、段落菜单）未实机渲染验收，不声明等价。

**当前态，不改写上条及更早快照（2026-12-20，业务模块 OWL 组件本体挂载）**：用户明确口径为「不在替换 shell 里实现 section/note 语义，而是让 account/sale 模块自己的组件本体运行」。本轮按该口径完成宿主链，不新增 K ID、不改变 L1/L2/L3 分级：

- `RecordField.nativeFieldEntry()` 保留字段 registry 描述符，使模块自己的 `extractProps`（如 `sectionAndNoteFieldOne2Many.extractProps`）真正执行；`fieldExtractProps` 支持 `staticInfo`/`dynamicInfo` 双参数，`nativeProps()` 在提取前组装 `attrs`/`options`/`views`/`viewMode`/`relatedFields`/`string`/`widget`，字段描述符新增有界 `attrs` 副本。解决 `aggregatedFields` 缺失导致的 `is not iterable`。
- `web.X2ManyField` 模板使用 OWL 组件标签 `<ListRenderer/>`（而非 `t-component="this.ListRenderer"`）；`X2ManyField`/`ListRenderer` 提供 `static components` 与可挂载的 `Dropdown`/`DropdownItem`/`Field` 等子组件，slot 用 `t-call-slot` 渲染；`x2manyListModel()` 提供 `model.bus` 事件目标，满足模块 patch 中的 `useBus`。
- 行模板存根改用 `this.constructor.rowsTemplate` / `recordRowTemplate` 动态调用，使模块的 `account.SectionAndNoteListRenderer.RecordRow` 与 `sale.ListRenderer.RecordRow` 生效；扁平子视图列合成 `product_and_description` 列组，交由模块自己的 `getColumns`/`getSectionAndNoteColumns`/`getVisibleColumnGroupFields` 决定 section/note 行内容。

实机证据：报价单表单 `odoo.loader.failed` 为空；`.o_field_x2many`、`.o_list_table`、`.o_section_and_note_list_view` 与 `o_is_line_section`/`o_is_line_note` 行类出现；section/note 名称与 Add a line / Set Optional / Add a note / Save as Template / Duplicate 菜单由模块自身模板渲染；点击 Add a line 无新错误。仍未达成本文件 §1.1 的「完全兼容」：`onCommands` 未接 ORM 命令桥，新增行不落库也不刷新；关系模型仅最小投影，不承诺原生 List/DataPoint 全契约。静态门禁 197/197 pure、267 wiring、763 DSL、XML/ESM/compileall/diff 全绿。

**当前态，不改写上条及更早快照（2026-12-21，XML stub 合并）**：原生继承父模板统一收敛到单一 `static/src/xml/web_native_template_stubs.xml`；原 `web_list_renderer_stubs.xml` 的 7 个 list/x2many 父模板置于文件前段，原 `web_native_template_stubs.xml` 的 58 个字段/视图/搜索/日历父模板置于后段，共 65 个 `t-name`，集合与相对顺序完全保留，无重复、无新增。`__manifest__.py` 删除原 list stub 资产条目，只保留一次 stub XML 注册且仍在 `("include", "web.assets_backend")` 之前。`test_web_vectors.py` 以「单文件、单次注册、list 父模板先于字段父模板」三项结构断言取代原双文件注册断言，并检查旧 stub 资产路径不再出现。此变更只调整声明组织，不改变模板内容、加载顺序或兼容边界；实机回归通过：`action-373?id=6&view_type=form` 的 `odoo.loader.failed` 为 `{}`、控制台 error/warning 为 0，模块自身渲染的 `WCN Section Verify`/`WCN Note Verify` 行仍为 `o_is_line_section`/`o_is_line_note`；stock `action-487`、purchase `action-640`、project `action-684`、hr `action-402` 列表视图错误数均为 0。

**当前态，不改写上条及更早快照（2026-12-21，JS stub 合并）**：shell-only 原生 stub JS 统一收敛到单一 `static/src/js/web_native_stubs.js`；原 `web_standard_field_props.js`、`web_formatters.js`、`web_relational_utils.js`、`web_file_handler.js`、`web_native_view_contracts.js` 的顶层声明按依赖顺序并入（standard field props → formatters → relational utils → file handler → view contracts），删除 5 个旧资产路径，manifest 只注册一次 stub JS，且仍在 `web_native_compat_pure.js` 之后、`web_start.js` 之前。合并时移除重复的 `FileUploader` 存根，改由真实 file-upload 控件兑现 `@web/views/fields/file_handler` alias；`@web/views/fields/formatters` / `relational_utils` alias 由子集扩为完整导出对象，保持原转译 alias 的命名空间语义；补 `@web/views/fields/standard_field_props` alias。`web_native_compat_pure.js` 保留为独立 framework-free 纯判定模块，不并入 stub 资产，以免离线测试被 OWL 依赖污染。`test_web_vectors.py` 增加单 JS、单次注册、旧路径消失与四个 alias 的结构断言（shell wiring 279→280），负向验证旧路径写回即失败。本变更只调整声明组织，不改变 alias 集合、导出集合、加载顺序或兼容边界；合并后实机回归通过：报价单 `action-373?id=6&view_type=form` 的 `odoo.loader.failed` 为 `{}`、控制台 error/warning 为 0；stock `action-487`、purchase `action-640`、project `action-684`、hr `action-402`、products `action-194`、discuss `action-138`、stock dashboard `action-501`、crm kanban `action-567`、project kanban `action-677` 错误数均为 0。

## 11. 服务端模型与端点契约

| 端点 / 模型 | 契约 |
|---|---|
| `ir.actions.actions.app_load_web_action` | `parse_action_request` 准入 `action_id`/`xmlid`，`action_descriptor` 输出有界 wire；`odooActionRequest` 消费 |
| `ir.actions.client.app_load_web_client_action` | `parse_client_action_request`/`client_action_result` 供门户分支取动作 |
| `ir.ui.menu.app_load_web_menus` | `menu_tree` 把 Odoo `load_menus` 可见性翻译为 MenuTree wire；`admitMenuResponse` 前端准入 |
| `ir.ui.view.app_qweb_template` | `view_id`/`key` 有界查寻 `qweb` 模板（0/False 视为缺省，bool/≤0/≥2^63 拒；`key` ≤256；`.exists()`→`MissingError`；`check_access("read")`；非 qweb→`ValidationError("View is not a QWeb template.")`），返回 `{id,name,key,model,type,arch,truncated,inherit_id,inherit_key}`，`arch` 上限 262144；`QWebTemplateView` 消费 |
| `ir.ui.view.app_qweb_preview` | 同一查寻后调 `ir.qweb._render(record.id, {})`；异常封装为 `{ok:false,error}`（错误上限 2048），成功 `{ok:true,html,truncated}`（HTML 上限 262144）；前端仅以 `sandbox=""` iframe `srcdoc` 展示 |
| `res.users.settings.get/set_res_users_settings` | addon 在 `res.users.settings` 上新增 `homemenu_config`（`Char`，size 4096，`parse_homemenu_config`/`_check_homemenu_config` 校验有序 JSON 列表）；`get_res_users_settings`/`set_res_users_settings` 兼容原生调用形状与恢复客户端的单对象 `{new_settings}` 形状，无设置行时读返回 `{homemenu_config: False}`、写按需创建当前用户设置行 |
| `ir.filters.app_get_favorites`/`create_or_replace` | 复用 `ir.filters` 原生记录与 `get_filters` 访问规则/动作作用域，新增两个 `@api.model` 方法：`app_get_favorites(model, action_id=None)` 返回 `{id,name,is_default,shared,own,domain,group_by,sort}` 列表（`domain`/`context` 经 `safe_eval` 仅暴露 `uid`/`context` 并用 `_plain` 转纯 JSON，非法存储文本不抛错而给出 `problem`）；`create_or_replace(vals)` 校验名称/模型/域/分组/排序边界并按 `model`+`name`+`action_id`+`user_ids` 更新或创建当前用户自有收藏，`is_default` 时清除同作用域其他自有收藏默认标记；`unlink` 复用原生 ACL（纯判定收藏存储见 §8.2） |
| `web.webclient_next.action` | `check_tag`/`check_label`/`check_registry`/`portal_tags` 声明门禁；tag `<addon>.<name>` ≤64 字节、命名空间归属、重复拒绝、portal 上限 32；`UNIQUE(tag)` |
| `security/ir.access.csv` | 6 列；`base.group_user` 读、`base.group_system` CRUD |
| `controllers/session.py` | 不声明自有路由别名，登出复用原生 `/web/session/logout`；`_shell` 统一 `wire.shell_headers()` |

## 12. 敌意输入边界与崩溃安全

| 边界 | 值 | 位置 |
|---|---|---|
| JSON 读取 | `64MB / 64 层 / 64MB` 分配预算 | `RESPONSE_LIMITS`、`parseBoundedJson` |
| 引导 wire | 65536 字节、64 公司、64 门户动作、256 名称、512 token、128 版本、2048 redirect | `models/web_bootstrap_pure.py` |
| 注册表准入 | `EXTENSION_LIMIT=64`、`NATIVE_REGISTRY_LIMIT=64`、键正则 `^[A-Za-z][A-Za-z0-9_.-]{0,127}$` | `web_extensions_pure.js`、`web_client_pure.js` |
| UI 状态 | `NAV_TAB_LIMIT=16`；`action` 链上限 8 | `web_client_pure.js` |
| 动作/字段准入 | `clientActionContract`/`admitViewDescriptor`/`fieldRegistryKeys`/`fieldExtractProps`/`admitActionManagerUpdate` 拒绝非法形状并捕获 `extractProps` 异常 | `web_extensions_pure.js` |
| 搜索/收藏 | `MAX_FAVORITES=256`；收藏名 ≤256、domain ≤256 项且深度 ≤8、`group_by` ≤32 项、`sort` ≤32 项；`SEARCH_QUERY_KEYS` 4 键且单值 ≤2048 字符；收藏列表 ≤256 行 | `web_search_pure.js`、`web_action_manager_pure.js`、`models/ir_filters.py` |

失败语义：`extractProps` 抛错返回 `{}`；`loadBundle` 失败返回 false；`RPCCache` 安装失败不阻断启动；wire 拒绝降级为 `wire_major: 0` 的 `StatusPage`；`boot()` 捕获全部异常走 `showBootFailure`。不得引入 `unwrap`/`expect`/`panic`/`unsafe` 式未处理失败（对应仓库硬规则），输入按敌意处理。**兼容含义**：第三方注册的恶意或畸形条目必须在准入层被降级，不得污染服务栈或让整个客户端崩溃。

## 13. 门禁与验收矩阵

### 13.1 静态门禁（当前结果）

| 门禁 | 结果 |
|---|---|
| 10 套离线向量（11 个无框架导入纯模块） | `86/532/173/336/852/141/43/588/364/452`（合计 3567）PASS（v5.292 口径 3484；更早历史合计 3461/3418/3386、3344/3120） |
| `tests/test_web_vectors.py` | 声明门禁 29、菜单/设置 74、动作 104、引导 wire 100、shell 接线 222/222 PASS（含动作管理器反向门禁、物理移除门禁、SCSS 契约门禁、硬禁用开关、web tests 资产束与 shell 样式隔离门禁及已接受损失基线；第 3 步历史口径 154/154、184/184） |
| `node --check`（23 JS）、`compileall`（13 Python）、XML 良构（8） | PASS |
| Hoot 浏览器测试（Odoo `/web/tests`） | addon 18/18 PASS（135 assertions，含字段多态 form/list/kanban/x2many、settings `<app>` 块、code widget form/list、qweb Source/sandboxed Preview、key 查寻与 preview 错误、缺标识符用例）；Odoo `@web` 套件 6558 passed / 14 failed（剩余为原生 ace 撤销/日期/无头相机/拖拽/字体环境敏感用例，不涉及本 addon） |
| 模板表达式/成员审计（两套） | 118 模板 / 115 编排导出类（全 23 JS 141 个 `export class`），两处 `TEMPLATE_AUDIT_OK`（历史口径 103 模板 / 102 导出类） |
| 组件桩冒烟 | `42/20/28`（视图/表单/app）+ boot `7/7` + 契约消费者 `3/3` |
| 完整规格书断面 `doc/webclient-next-spec.md` | 15 节 + C1–C10 + K01/K21 + 门禁与边界关键字，由 shell 接线静态向量校验 |
| 跨语言 wire | `CROSS_LANG_BOOTSTRAP_OK 3`、`CROSS_LANG_CLIENT_RESULT_OK` |
| 逐契约审计 | `doc/odoo-webclient-contract-audit.md` 143 条（含 §5.1 H 8 条、§5.2 I 的 `Renderer`/具体 Controller 28 条、§5.3 J 全业务模块 JS 扩展面 28 条、§5.4 L 视图 `props` 契约链与描述符键 9 条、§5.5 M client action 与 URL 状态契约 5 条）+ §9 24 条发现（静态门禁不覆盖 GAP） |
| Mermaid、`verify_odoo_addon.py --doc`（5 份 addon 文档）、`consistency_scan.py`、`git diff --check` | 1 块（原生规格）/ 各 10 PASS / PASS（3 条既有 ADVISORY）/ PASS |

规格书自身由 `test_web_vectors.py` 的接线静态向量校验章节与关键字；契约表由 `test_web_extensions_pure.mjs` 校验分级与消费者（`173/173`）。

### 13.2 兼容性门禁缺口清单

上列第 1 步发现编号中，D08/D13、J01–J09/J15/J21/J24、L01–L04/L06 与 M01–M03/M05 的准入与接线已由 K22–K39 的门禁写入（173/173、222/222），渲染容器的静态接线已由 222/222 断言覆盖；静态门禁**仍不覆盖**的是实机行为：I01/I10–I25/I27 的原生 Renderer 投递、H01/H02/H05/H07 的 `env.config` 子 env 与 `ArchParser`/`useProps` 链、D03/B08/B09/A06 等已按 §14.5 表 3 登记的差异的运行时表现，以及真实 DOM 挂载、资产束编译与 bus 推送。因此门禁 PASS 不能推出「完全兼容」；§9.3 的 `边界` ID 只允许写成声明与替代通道，不得误称已实现。

### 13.3 实机验收项（小目标抽样已执行，全量未执行）

小目标抽样已覆盖引导与路由、`assets_custom`、mail 原生组件、扩展接口、完全替换启动链/路由/响应头、业务模块扩展面；其余仍按目录保持未验收。**静态门禁 PASS 不等于 Odoo 资产束编译、真实 DOM 挂载、ORM 往返与 bus 推送验收通过。**

2026-12-18 小目标在真实 Odoo 20 实例上完成了部分抽样（资产束编译、`/web` 与 `/odoo` 引导、登录、菜单、自有 form/list/kanban、`switchView`/`doAction`、深链恢复、bus 多标签 sticky 通知、`/odoo` Service Worker、硬禁用开关与控制台/网络检查，详见 §13.6）；其余条目仍按目录保持未验收。

### 13.4 兼容性评估结论与达成条件

**结论（当前可证明状态）**：按 §1.2 的 L1/L2/L3 三分与 §1.4 的验收定义，`webclient_next` **尚未达到「完全兼容 Odoo 模块实现的 web 定制」**。已达成的是静态契约收口：40 行 `EXTENSION_CONTRACTS`（L1 27 / L2 6 / L3 7）、每条 L1 的纯准入与离线向量（173/173）、具名消费者与渲染容器接线断言（222/222）、替换链与响应头的静态门禁。行为层的静默丢弃已消除（K30/K32/K34/K35/K36 与 `Controller` 挂载均有具名消费者）；仍未达成的是实机层、7 条 L3 契约所代表的原生定制不生效、以及 §13.3 的 实机验收项。静态门禁是字符串标记断言与纯函数向量，不构成运行时兼容证据；`doc/odoo-webclient-contract-audit.md` §10 明确「不校验本文件的逐条结论」。

**落地四层**（`已落地` 不得跨层解读）：

| 层 | 判据 | 当前结果 |
|---|---|---|
| 准入 | 纯函数有界准入 + 离线向量 | 40 行契约的 L1 面已完成（173/173） |
| 接线 | 具名消费者、渲染容器与静态断言 | 已完成（222/222），含 `web_app.xml` 扩展面容器、`web_views.xml` 的 10 个控制器宿主与看板示例/示例数据入口 |
| 行为 | 准入结果进入实际动作/渲染/守卫路径 | 静态已接通 K30/K32/K34/K35/K36 与 `Controller` 挂载；实机行为未验，剩余边界见下方清单 |
| 实机 | 资产束编译、真实 DOM、ORM 往返、bus 投递 | 小目标抽样已通过（§13.6：JS bundle `7231955`、CSS bundle `6bdf16f`，基础流程可工作）；全量实机验收仍待执行；样式未达 Odoo UX 标准 |

**按 §1.2 七面的评估**：

| 兼容面 | 当前证据 | 剩余差距 |
|---|---|---|
| 注册表面 | 27 条 L1 + 6 条 L2 有准入、具名消费者、序列与覆盖优先级向量 | 原生 `Controller` 的 `useSubEnv({config})` 子 env 与 `ArchParser` 未复刻（H01/H02/H05/H07）；`patch()` 51 处业务站点属 L3 |
| 事件面 | `BUS_EVENT_NAMES` 闭集订阅、`ACTION_MANAGER:UPDATE {}` 清场与离开守卫已接 | 原生 `ControllerComponent` 侧守卫与 `env.config` 子 env 仍属显式边界 |
| 描述符面 | K31 四键准入、K32 三参链/`archInfo`/标准 props/`Controller` 挂载宿主 | `useSubEnv({config})` 子 env 与原生 `ArchParser`/`useProps` 校验链未复刻 |
| 资产面 | `assets_custom`、CSS-only print/dark、束顺序门禁 | `t-inherit web.*` 198 处 / 47 模块、`web.assets_backend` 482 条 / 151 模块、EE `main.js` replace 为 L3；束编译未实机 |
| 服务名面 | 单一 `mountComponent` 服务栈复用 `orm`/`action`/`ui`/`dialog` | 无第二套栈；实机服务插件栈启动未验 |
| URL 面 | K35 反查接 `start()`、K36 有界 `history.state.clientAction` 往返接 `openNativeAction`，`nativeActionAddress` 有界准入 `/odoo/<path>[/<resId>]` 并交自有 `ActionManager.loadState()` 恢复；`wcnActionStack` 为自有动作栈状态，经 `/web/action/load` 端点重装 | 原生虚拟控制器栈的完整往返仍为边界；分享链接不含状态 |
| 模板/原型面 | L3 有证据、原因与替代通道 | 原生定制需改写为自有通道，与 §1.1「无需改写即可扩展」存在目标差距 |

**剩余行为边界**（静默丢弃已消除；以下为显式边界，不作为「运行时已兼容」证据）：

- `App.clearUncommittedChanges()` 在 `runOdooAction`/`openNativeAction`/`navigate` 前等待回调并支持否决（K34）；原生 `ControllerComponent` 侧守卫仍属边界。
- `App.clientActionFromState` 已接 `start()` 的 URL 状态解析，K36 写回有界 `history.state.clientAction`；原生虚拟控制器栈的完整往返未接管（K35/K36）；`/odoo/<path>` 深链已由原生 `loadState()` 恢复。
- `AppView.viewControllerContract()` 已接 `descr.props` 三参链并由 10 个模板挂载 `Controller`（K32）；`useSubEnv({config})`、`ArchParser` 与原生 `useProps` 校验未复刻。
- `formatValue` 由 `App.noticeText()`/`errorText()` 与 `FieldWidgetComponent.formattedValue()`/`ScalarControl.readText()` 消费（K30）；其余控件仍走 `displayText()`，原生格式化上下文按 §14.5 表 2 登记。
- `admitViewDescriptor` 的 `Renderer`/`Compiler` 随标准 props 传入宿主；原生 Renderer 投递链不作实现（H01/H02 显式边界）。

**L3 边界与替代通道**（§14.2 要求逐项可追溯）：

| 契约 | 边界 | 替代通道 |
|---|---|---|
| K16/K21/K37/K39 | `form_compilers`、`patch()`/`t-inherit web.*`、资产/模板规模、模块内部与测试类别 | `webclient_next.view_extensions`、`component_overrides`、`assets_custom` 或规格书声明 |
| K17/K18/K19 | `debug`/`command_provider`、`mail.*`/`discuss.*`、测试/公开页类别 | `CommandPalette`、自有实现或文档声明 |
| K32 已升 L1 / K36 已升 L2 | 不再是 L3；`config` 子 env、`ArchParser` 与动作栈恢复按 §14.4 逐项登记为边界 | `ViewControllerHost` 与 `clientActionStateUrl` 有界宿主，边界仍以 `view_extensions`/`component_overrides` 与 标注 |

L3 有替代通道符合 §1.2 三分规则，逐项证据、原因、替代通道与升级条件见 §14.5 表 1，但按 §9.4 不得把替代通道写成「已兼容原生扩展」；剩余 7 条 L3 为 K16/K17/K18/K19/K21/K37/K39（7/40，17.5%），社区取证面为 76 类别 / 1522 命中 / 137 模块，EE 为 48 / 742 / 159，不能只用 `mail`/`account` 抽样外推。

**达成条件**（全部满足后才可把 §1.4 的「模块兼容完成」改为达成）：

1. **静态已收口**：§14.4 的 I01/I03–I25/I27、H01/H02/H05/H07、L01–L04/L06 已逐项二选一 —— K32 实现有界宿主（`descr.props` 三参调用、`Controller`/`Renderer` 动态挂载、`archInfo`/标准 props/闭集 `config`），`useSubEnv({config})` 与 `ArchParser` 写成显式边界并给出替代通道；§1.2 禁止的「静默丢弃」已消除。实机挂载仍由条件 4 验收。
2. **静态已收口**：K34/K35/K30 与 H01/H02 已接到 `runOdooAction`/`start()`/`openNativeAction`/`formattedText`/`ViewControllerHost` 实际调用点，K30 另接 `FieldWidgetComponent.formattedValue()`/`ScalarControl.readText()` 字段只读渲染链，补了 173/173 离线向量与 222/222 接线静态断言；`D03`/`B08`/`B09`/`A06`/`H03` 已按 §14.5 表 3 逐条登记（K38 收口），差异的运行时表现仍待实机。
3. **静态已收口**：7 条 L3 契约的逐项替代通道映射见上表、§14.3 与 §14.5 表 1，分级与消费者由 `EXTENSION_CONTRACTS` + 173/173 向量断言；§9.5 全模块验收面按 `doc/odoo-webclient-runtime-spec.md` §11.6 的模块族逐族给出结论，实机逐族验收仍在条件 4。
4. 执行 §13.3 的全部实机项，特别是 `assets_custom` 束编译与注册副作用顺序、mail 原生组件与服务、第三方扩展接口与 `useRegistry` UPDATE、启动链/路由/响应头/EE `replace`、业务模块扩展面与 bus 投递；需真实 Odoo 安装、资产束编译、DOM 挂载、ORM 往返与 bus 推送证据。
5. 状态与计数已同步至 §1.4/§1.5/§9.3/§14.4/§15 与 §13.1（173/173、222/222、3567、L1 27 / L2 6 / L3 7；历史口径 3120）；只有条件 4 的实机证据齐备后才把本节结论改写为达成。

任何「完全兼容」表述都必须能追溯到某个 L1/L2 宿主或 L3 声明；静态门禁 PASS 单独不构成该追溯（§15）。

### 13.5 严格物理移除的验收决定（已同意）

前提：按 §3.1，`webclient_next.assets_web` 用三条 `("remove", ...)` 完全剔除 `web/static/src/webclient/**/*`、`web/static/src/views/**/*`、`web/static/src/search/**/*`。**已同意将下列三类 WebView/控制台错误作为该口径下的有界损失基线**，它们不是待修缺陷；不得通过重新引入原生资产或伪造被移除模块来消除：

1. `Missing (primary) parent templates` 与 `Missing (extension) parent templates`：业务模块 `t-inherit` 指向被移除的原生模板（31 个主模板、6 个扩展模板）。
2. `The following modules are needed by other modules but have not been defined`：80 个 `@web/views/*`、`@web/search/*`、`@web/webclient/*` 模块名。
3. `The following modules could not be loaded because they have unmet dependencies`：上述缺失引发的二次未加载 job（`odoo.loader.jobs.size = 308`，随 lazy bundle 载入波动）。

样式错误不属于该基线：用户随后指出「还是存在样式错误」，故原先第 4 类（`Style error. The style compilation failed` 与 `A css error occurred, using an old style to render this page`）被撤销接受，改由自有 SCSS 桥接修复，三条 remove glob 保持不变。根因链：`web/static/src/search/control_panel/control_panel.variables.scss` 等被移除文件带走 12 个变量（`$o-control-panel-background-color`、`$o-control-panel-border-bottom`、`$o-sheet-vpadding`、七项 `$o-kanban-*`、`$o-navbar-height`、`$o-navbar-background`；其中 `$o-sheet-vpadding` 原在已移除的 `web/static/src/views/form/form.variables.scss`，被 `stock/static/src/scss/stock_traceability_report.scss` 引用而报 `Undefined variable: "$o-sheet-vpadding"`）、`web/static/src/webclient/icons.scss` 带走 `@mixin material-icon-base` 与图标变量，最后 `mail/static/src/views/fields/statusbar_duration/statusbar_duration_field.scss` 的 `@extend .o_field_statusbar` 找不到原生 `statusbar_field.scss` 提供的目标。修复为 `__manifest__.py` 在 `web/static/src/scss/secondary_variables.scss` 之后注入 `webclient_next/static/src/scss/variables.scss`：仅以 `!default` 恢复闭合变量集、自有 mixin，并声明一个最小 `.o_field_statusbar` 布局桩作为扩展目标；不复制原生规则、不恢复任何被移除资产。`test_web_vectors.py` 的「scss contract」三项门禁固定注入位置、闭合集与扩展目标。

配套显式记录（不静默丢弃）：`odoo.__WCN_PRUNED_SERVICES__` 记录被裁剪的服务；v5.281 实机时为 `discuss.rtc`、`discuss.core.public.web`、`discuss.call_invitations`，v5.292 补齐三个被移除原生模块的 shell-only 自有契约模块（`@web/views/fields/file_handler`、`@web/views/fields/relational_utils`、`@web/views/fields/formatters`）后实机读数为 `[]`（这些服务依赖已可满足，不再裁剪）；`NATIVE_SERVICE_DEPENDENT_SYSTRAY` 仍作为 `discuss.CallMenu` 等 systray 条目的依赖可用性准入守卫。`/odoo/discuss` 自 v5.292 起正常挂载 `DiscussClientAction` 并渲染会话/频道/消息/附件（真实浏览器抽样见 §13.6）。

判据（JS bundle `7231955`、CSS bundle `6bdf16f` 实机证据）：仅上述三类错误（每标签 8 条 console error），无 `Style error` 通知、无 `A css error occurred` 底部红条、`body::before.content = none`，CSS bundle 内 `css_error_message` 为 0；无其他未捕获异常、无失败网络请求；`odoo.__WCN_NATIVE_DISABLED__.valid === true` 且 8 个驱动键全 false；自有 `App`/`ActionManager` 与 form/list/kanban 视图、`switchView`/`doAction`、bus 多标签推送、`/odoo` SW 均可用。本节只确认损失基线，不改变 §13.4 的「完全兼容尚未达成」结论，也不把 §13.3 的历史口径改写为达成；若后续要求恢复业务组件，属于新的资产决策，不在本决定范围内。

### 13.6 小目标达成记录：物理移除 + 硬禁用 + 样式修复 + 实机抽样（2026-12-18）

**目标**：在完全保留三条 `remove` glob 的前提下，让替代客户端在真实 Odoo 20 实例上基本工作且无样式编译错误。**已达成的是本小目标，不是「完全兼容」。**

**实现要点**
- 物理移除：`webclient_next.assets_web` 中的 `("remove", "web/static/src/webclient/**/*")`、`("remove", "web/static/src/views/**/*")`、`("remove", "web/static/src/search/**/*")` 保持不变；自有 `web_action_manager.js` 接管动作服务（`services.items()` 删除原生 `ActionPlugin`），自有 `RecordListView`/`ownViewInfo()` 接管视图容器，`pruneUnstartableServices()` 显式记录被裁剪服务（v5.281 实机为 `discuss.rtc`、`discuss.core.public.web`、`discuss.call_invitations`；v5.292 补齐 3 个 shell-only 原生契约模块后实机读数为 `[]`，裁剪机制保留）。
- 硬禁用：`odoo.__WCN_NATIVE_DISABLED__.valid === true`，8 个驱动键（`nativeActionContainer`/`nativeActionPlugin`/`nativeActionService`/`nativeBootBundle`/`nativeRouteInterceptor`/`nativeRouterState`/`nativeWebClientRoot`/`nativeWebClientTemplate`）全为 `false`；`.o_action_manager` 数量为 0。
- 样式桥接：`__manifest__.py` 在 `web/static/src/scss/secondary_variables.scss` 之后注入 `webclient_next/static/src/scss/variables.scss`，以 `!default` 恢复 12 个变量（含 `$o-sheet-vpadding`）、自有 `@mixin material-icon-base` 与图标变量，并声明最小 `.o_field_statusbar` 布局桩作为 `mail` 状态栏时长字段 `@extend` 的目标；不复制原生规则、不恢复被移除资产。
- 替代客户端缺陷修复：Kanban `fields()` 以 `Object.hasOwn(modelFields, group)` 门控 `stage_id`；`FieldWidgetComponent` 的 `env` 冲突改为 `widgetEnv`；`Registry.add` 键正则允许连字符；`context.get(...)` 修饰符支持有界求值；notebook 页面选择按稳定 `node.key` 保存；列表/Kanban 打开记录复用当前窗口动作（保留 `views` 与 `id`），描述符/表单控件/搜索栏/视图切换器按真实 `get_views` 数据工作。

**实机证据（`docker compose`，Odoo 20.0 + PostgreSQL 16，`odoo:20.0` 镜像）**
- 资产束：登录页只加载 `webclient_next.assets_web.min.css` 与 `webclient_next.assets_web.min.js`；CSS bundle `6bdf16f`（777,642 字节）中 `css_error_message` 与 `A css error occurred` 均为 0，`.o_field_statusbar, .o_field_statusbar_duration, .o_field_rotting_statusbar_duration` 扩展解析成功；JS bundle `7231955` 中 `odoo.loader.failed.size = 0`、jobs 308、modules 878、factories 1186。
- 浏览器：登录后 `/web`、`/odoo` 正常渲染；无 `Style error` 通知、无底部红条、`body::before.content = none`；深链 `/odoo/customer-invoices/1` 恢复为 `/odoo/action-275?id=1&view_type=form`；自有 `ActionManager` 下 form/chatter 渲染，`switchView('kanban')` 成功，`doAction(275,{viewType:'form',resId:1})` 成功；bus sticky 通知（`env.cr.commit()` 后）在多标签出现；`/odoo` Service Worker `activated`；失败网络请求 0；`/app`、`/app/foo` 为 404。
- 视图组件实机化（普通资产标签页）：列表搜索/筛选/chips/清除与行点击打开表单；Kanban 卡片打开表单写入 `?id=…&view_type=form` 且切换器完整；Activity 视图按模型实际字段请求无服务端错误；表单标签页切换、x2many 内联编辑/行对话框 Add/Remove/Delete、many2one 补全与 Search more、many2many 快速创建/移除、Discard 恢复、必填校验（`Name is required.`）与 Confirm/Cancel/Reset to Draft 均与数据库状态一致；控制台仅 §13.5 已接受的三类错误，失败网络请求 0。
- 控制台：每标签 8 条 error，仅为 §13.5 已接受的三类（缺失主/扩展父模板、缺失 `@web/views|search|webclient/*` 模块名、依赖未满足的二次未加载模块）；无其他未捕获异常。
- 静态门禁（v5.288 当时口径，当前值见 §13.1）：`tests/test_web_vectors.py` 29/74/102/100/180 PASS（含 3 项 SCSS 契约门禁）；10 套 mjs `63/523/157/241/738/136/43/546/364/417`（合计 3226）PASS；`node --check` 17 JS、`compileall` 12 Python、6 份 XML、`git diff --check`、`docker compose config --quiet` 全 PASS。

- QWeb 模板视图与 code 字段（v5.291，2026-12-18）：真实浏览器 `/odoo/action-28?id=276&view_type=form`（`ir.ui.view`）把 View Type 设为 QWeb 后 `View Architecture` 以 `CodeControl` 呈现且无 SCSS 样式错误通知；临时 client action（`params.view_id` 指向 `t-name="webclient_next.test_card"` 模板）Source 页显示元数据与转义源码，Preview 的 `iframe.appweb-qweb-preview` `srcdoc` 输出渲染后的 `<p>2</p>`；`params.view_id=276`（含 `t-call="web.frontend_layout"`）预览渲染完整前端布局；无 params 的 `action_qweb`（id 541）显示 “No QWeb template selected.” 错误而非崩溃；Hoot addon 套件 17/17（127 assertions）。服务端 shell 验证 `app_qweb_template(276/91)` 正常，`0/-1/True/2^63` → `ValidationError`、`99999999`/缺失 key → `MissingError`、非 qweb id 28 → `ValidationError`、内部用户调用两方法 → `AccessError`。已知边界：Odoo 原生 `ir.actions.act_window.view.view_mode` selection 不含 `qweb`，数据库无法建立 qweb action view；`base.contact_name` 预览 `_render` 返回 `ok:false` 错误文本并由 UI 显示；临时验证数据（actions 542–544、view 1439、`ir.model.data`）已清理。同步复跑 Odoo `@web` Hoot 套件 6558 passed / 14 failed（4m53s，失败为既有原生 ace/日期/拖拽/无头相机/字体环境敏感用例，不涉及本 addon）。

- mail discuss client action（v5.292，2026-12-18）：按用户「mail discuss 是 client action? 没有正确渲染，需要得到支持」修复 mail/discuss 在 shell 中无法渲染的根因链：`web/static/src/views/**/*` 被移除后缺失 `@web/views/fields/file_handler`（进而 `relational_utils`、`formatters`），以及原生 client action 容器高度塌陷和 `props.updateActionState` 缺失。新增三个 shell-only 自有契约模块 `web_file_handler.js/.xml`、`web_relational_utils.js/.xml`、`web_formatters.js`（只加入 `webclient_next.assets_web`，`web.assets_backend` 不变），`web_action_manager.js` 为原生 client action 标记 `nativeClientAction` 并在运行时补 `controller.props.updateActionState`，`web_app.xml`/`web.css` 补 `o_native_client_action` 满高布局。真实浏览器：`/odoo/discuss` → `/odoo/action-138`，侧栏/内容/composer 布局 `[0,94,1440,806]`/`[8,102,400,790]`/`[416,102,1016,790]`/`[416,832,1008,60]`，composer textarea 与隐藏 file input 存在，无未捕获异常，控制台仅 §13.5 三类基线错误；点击 General/OdooBot 切换 `?active_id=discuss.channel_1/3` 且无 dialog；发送消息后可见并清理（消息 851）；More Actions → Attach Files 文件选择器上传 `wcn_probe.txt` 成功并清理（附件 357）；`odoo.__WCN_PRUNED_SERVICES__ = []`；`/web`、`/odoo/action-28?id=276&view_type=form` 表单、`/odoo/action-28` 列表回归正常，`/web/login` 200。静态门禁：`test_web_vectors.py` 新增 5 项接线断言（193/193），10 套 mjs 3321 不变，`node --check` 20 JS、`compileall` 13 Python、XML 良构 8、`git diff --check` PASS，模板审计 99 模板。边界：本轮为 mail/discuss 主路径真实浏览器抽样，mail/discuss 其余子项未逐条宣告，不改变「完全兼容尚未达成」结论。

- cog menu 原生注册表条目容错（v5.293，2026-12-18）：用户报告 `Cannot read properties of undefined (reading 'resModel')`。根因：`CogMenu.loadRegistryItems` 用 `Promise.all` 一次性求值全部 `registry.category("cogMenu")` 条目的 `isDisplayed(this.env)`，已安装的 `hr_presence`、`hr_work_entry` 等原生条目读取 `env.searchModel.resModel`，而自有 shell 未提供原生 `SearchModel`/`RelationalModel` env，任一异常即让整个注册表加载失败并把错误文本显示在动作菜单里。修复：`web_search_pure.js` 新增 `cogRegistryDisplayed(entries, environment)`，逐条 `await isDisplayed(env)` 并隔离同步/异步异常（异常、非函数或需要缺失原生字段的条目返回 `false` 隐藏），`web_search.js` 的 `CogMenu.loadRegistryItems` 改用它，服务端 toolbar 动作/打印行不受影响。测试：`test_web_search_pure.mjs` 新增 4 条隔离向量（551/551）；`test_web_vectors.py` 新增 1 条 shell 接线断言（194/194）；10 套 mjs 合计 3321→3325。真实浏览器（清理缓存资产束后重新构建 `webclient_next.assets_web`）：`/odoo/action-551`（Contacts 列表）、`/odoo/action-707?id=1&view_type=form`（To-do 表单）、`/odoo/action-361`（Sales 列表）点击 `⋮` 动作菜单均不再出现 `reading 'resModel'`，菜单正常显示 Merge/Send email/Send SMS/Download (vCard)/Enrich/Grant portal access、Send SMS/Share Task/Convert to Task/Sub-Task/Convert to Template、Print/Quotation / Order/Cancel/Create invoice(s) 等服务端条目，控制台无 `TypeError`、无 `pageerror`；`/odoo/discuss` 回归仍 `MESSAGE_VISIBLE True`、`FILECHOOSER_OPENED True`、`PAGEERRORS []`、`UNEXPECTED_ERRORS 0`。

- settings 表单 `<app>` 支持（v5.294，2026-12-18）：按用户「实现 `addons/base_setup/views/res_config_settings_views.xml` 所要求的对 `<app />` 的支持」补齐设置表单 app 包装：`web_forms_pure.js` 新增 `appDisplay(attrs)`（`string` 优先、`data-string` 回退、缺省 logo 为 `/<name>/static/description/icon.png`、`notApp="1"` 跳过、logo 仅接受同源绝对路径、名称/标题/路径有界），`web_form_meta.js` 把 `<app>` 解析为 `kind:"app"` 节点（保留 `invisible` 条件，子字段照常进入 occurrences），`web_view_form.js` 新增 `AppBlock`（`LayoutBlock` 映射 `app` → `AppBlock`，`formComponents` 注册），`web_form.xml` 新增模板 `webclient_next.AppBlock`（`section.appweb-app[data-key][data-string]`、`.appweb-app-header` 内 `.appweb-app-logo`/`.appweb-app-title`、`.appweb-app-body` 子布局），`web.css` 补对应样式；`variables.scss` 同时补回 `project` 看板 SCSS 需要的 `$o-kanban-background` 与自有 `o-kanban-css-filter` mixin（其原生定义随 `web/static/src/views/kanban` 物理移除而消失，导致 CSS 包编译报错并回退旧样式）。测试：`test_web_forms_pure.mjs` 777→780、`test_web_form_meta.mjs` 276→280、`test_web_vectors.py` 194→196（新增 `settings app block support` 与 `scss kanban filter mixin`）、10 套 mjs 合计 3325→3344、模板 99→100、编排导出类 98→99（全 20 JS 123→124）；Hoot addon 套件 17→18（127→135 assertions）。真实浏览器（清理 `webclient_next.assets_web` 缓存附件后重建）：`/odoo/action-86?view_type=form`（Settings）渲染 10 个 `.appweb-app` 块（General Settings、CRM、Sales、Calendar、Purchase、Inventory、Invoicing、Project、Employees、Point of Sale），首个块 `data-key="general_settings"`、`data-string="General Settings"`、`h2.appweb-app-title` 文本 `General Settings`、`img.appweb-app-logo` 的 `src` 为 `/base/static/description/settings.png` 且 `naturalWidth=100`、块内 43 个表单控件；CSS 包无 `css_error_message` 且页面无底部红条；`/odoo/action-551`（Contacts 列表）、`/odoo/action-707?id=1&view_type=form`（To-do 表单）回归正常，无 `pageerror`、无未预期控制台错误。边界：仅实现 `<app>` 容器的标题/logo/子内容呈现，不实现原生 `SettingsPage` 的 app 侧边标签切换、设置搜索/高亮与 `<block>`/`<setting>` 专属渲染，不复制 Odoo 原生设置组件；三条 `("remove", ...)` 物理移除 glob 与「完全兼容尚未达成」结论不变。
- 调试模式根 props 修复与客户端动作 `updateActionState`（v5.295，2026-12-18）：修复 `?debug=assets` 下根组件 `App` 因铺开 `ownActionServiceProps(t)` 而要求缺失的必填 `action` 属性、触发 `Invalid component props (App) [missingKeys: ["action"]]` 导致整页无法挂载的问题：`App.props` 改为显式可选根属性（`action`/`host` 可选），控制器/动作组件才继续使用 `ownActionServiceProps`；`ActionManager._attachControllerProps` 不再跳过已有普通 `props` 的控制器，缺失时补齐 `updateActionState`/`action`/`actionId`；`containerInfo()` 为原生 client action 组件传入单参 `updateActionState(patchState)`（与 Odoo `ControllerComponent.componentProps` 语义一致），`NativeActionScreen.screenProps()` 同步提供同签名兜底，修复 `action.currentController.props.updateActionState` 与 `this.props.updateActionState` 读取报错（覆盖 Discuss 侧边栏 `selectTab` 与 `base_import`/`spreadsheet_dashboard`/`stock` 客户端动作调用）。测试：`test_web_vectors.py` 新增根属性与原生 `updateActionState` 接线断言，shell 接线 196→197；10 套 mjs 合计 3344 不变。真实浏览器（清理 `webclient_next.assets_web` 缓存附件后重建）：`/odoo/discuss?debug=assets` 正常挂载 Discuss，侧边栏 Chats/Channels/Meetings 标签切换无 `pageerror`/未预期控制台错误，URL 分别写入 `active_id=discuss.tab_chat`/`discuss.tab_channel`/`discuss.tab_meeting`；非 debug 模式回归通过。
- 视图 arch 根 `js_class` 支持（v5.296，2026-12-18）：按用户「实现 支持 js_class 属性，例如 `js_class="stock_dashboard_kanban"`」在 `web_extensions_pure.js` 新增 `viewJsClass(archAttrs, props)`（arch 根 `js_class` > props `jsClass` > null）与 `viewRootClasses(archAttrs, viewType, base, jsClass)`（按 Odoo `computeViewClassName` 契约输出基础类、`o_<type>_view`、`o_<jsClass>_view` 与 arch 根 `class`，有界去重）；`web_views.js` 的 `viewProps` 增 `archAttrs`/`jsClass`，`AppView` 增 `viewArchAttrs()`/`jsClass`/`viewRootClass()`，`viewDescriptorKey()` 与 `nativeField()` 改用解析后的 jsClass，card/cell 字段控件解析与 `widgetEnvironment` 传递 jsClass；`web_view_form.js` 的 `RecordForm`/`RecordField` 解析并传递 `jsClass`，`formActionProps` 增 `jsClass`；`web_views.xml` 10 个视图根节点与 `web_form.xml` 表单根节点改输出 `this.viewRootClass(...)` 与 `t-att-data-js-class`。遵循用户「不内置」纠正：不注册 `stock_dashboard_kanban` 专用图表/字段控件、不扩展 `graph_type` 选项、不做看板采样填充，`stock_dashboard_kanban` 按通用 `js_class` 处理。测试：`test_web_extensions_pure.mjs` 新增 4 条向量（160→164），`test_web_vectors.py` 新增 `js_class resolved from arch root and root classes`、`js_class prefixes field widget resolution` 并更新 `views js_class priority`（shell 接线 197→199），10 套 mjs 合计 3332→3344。真实浏览器（清理 `webclient_next.assets_web` 缓存附件后重建）：`/odoo/action-501` 根节点 `class="appweb-view appweb-kanban o_kanban_view o_stock_dashboard_kanban_view o_stock_kanban"`、`data-js-class="stock_dashboard_kanban"`、3 张卡片；`/odoo/action-86?view_type=form`（Settings）根节点含 `o_form_view o_base_settings_view oe_form_configuration` 与 `data-js-class="base_settings"`；`/odoo/action-707?id=1&view_type=form`（To-do）根节点含 `o_form_view o_todo_form_view` 与 `data-js-class="todo_form"`；`/odoo/discuss`、`/odoo/action-551`、`/odoo/action-428` 回归无 `pageerror`/未预期控制台错误/失败请求。既有边界观察：`?debug=assets` 查询参数被 `parseRoute`/`validateRoute` 只接受 `debug=1` 的既有契约拒绝，`/odoo/action-501?debug=assets` 因路由解析失败回落 HomeLauncher，与本轮 `js_class` 无关。三条 `("remove", ...)` 物理移除 glob 与「完全兼容尚未达成」结论不变。
- settings `<app>` 导航与 `<block>` 区块（v5.297，2026-12-18）：`web_forms_pure.js` 新增 `blockDisplay(attrs)`、`settingsAppNav(nodes)`、`settingsActiveApp(entries, selected)`（有界、容错、按 key/name 匹配并回退首个 app）；`web_form_meta.js` 把 `<block>` 解析为 `kind:"block"` 节点并保留 `name`/`label`/`invisible` 与子节点；`web_view_form.js` 新增 `SettingsLayout`（根节点含可见 `<app>` 时由 `LayoutBlock` 选用，导航按钮带 logo/标签、`role="tab"`、`aria-selected`、`data-app`，初始 app 读取 action context `module`，点击切换只渲染当前 app 的可见子节点）与 `SettingsBlock`（`section.appweb-setting-block` + 标题 + body 子布局）；`web_form.xml` 新增两套模板，`web.css` 补 `.appweb-settings*`/`.appweb-setting-block*` 样式与窄屏适配。测试：`test_web_forms_pure.mjs` 780→785、`test_web_form_meta.mjs` 280→283、shell 接线 199→200、10 套 mjs 合计 3336→3344；模板 100→102（`web_form.xml` 57→59），编排导出类 99→101（`web_view_form.js` 61→63）。实机：`/odoo/action-86?view_type=form`（Settings）显示 10 个 app 导航项，默认 General Settings 渲染 11 个 `.appweb-setting-block` 区块；点击 Inventory 激活 `stock` 并渲染 9 个区块；`/odoo/action-522`（context `module=stock`）初始激活 Inventory；回归页无 `pageerror`/未预期控制台错误/失败请求。边界：不实现原生 `SettingsPage` 的 app 切换 URL 路由、设置搜索/高亮；`<setting>` 此时仍为透明包裹节点（HEAD `23e73d1` 已补 `SettingBlock`，见本节末条）；三条 `("remove", ...)` 物理移除 glob 与「完全兼容尚未达成」结论不变。
- HTML 与图片字段支持（v5.298，2026-12-18）：按用户「完整支持 html 字段， image 字段」补齐 `html` 与 `image`/`binary` 字段：`web_forms_pure.js` 新增 `HTML_FIELD_LIMITS`、`sanitizeHtmlField(value, limits)`（纯函数白名单清洗：允许标题/段落/列表/表格/链接/图片等有界标签与白名单属性，剥离 `script`/`style`/`iframe` 等标签及内容、`on*`/`id`/`srcdoc`，`href` 仅允许 http(s)/mailto/tel/相对路径/`#` 并补 `target="_blank" rel="noopener noreferrer"`，`src` 仅允许 http(s)/同源路径/图片 data URI，`style` 仅允许白名单属性且过滤 `url(`/`expression`，图像无合法 `src` 丢弃）、`imageFieldSource(value, resource)`（data URI、http(s)、同源路径、裸 base64 魔数识别，以及 Odoo 20 二进制元数据 `{size, checksum, content?}` → `/web/image/<model>/<id>/<field>?unique=<checksum>`）与 `imageDataFromDataUrl`（20 MB 上限、MIME/字节校验）；`isBinarySize` 识别 Odoo 20 `{size, checksum, filename?}` 占位值以免写回；`OPTION_INTEGERS`/`OPTION_INT_KEYS` 增 `height`，`parsePythonLiteral` 兼容 Odoo 20 arch 中常见的 JSON 小写 `true/false/null`（65 个视图使用小写 options）。`web_view_form.js` 导入 OWL `markup`：新增 `HtmlControl`（只读视图用缓存 `markup` 输出清洗 HTML；表单可编辑时 contenteditable 富文本区 + 工具条 B/I/U/S/H2/列表/引用/清除与 HTML 源码切换，`height` 选项钳制 40..800；缓存 `Markup` 对象恒等避免重渲染重置光标）；`BinaryControl` 覆盖 `image`/`contact_image`/`background_image`/`attachment_image`/`image_with_media_dialog`/`image_url`，支持文件选择（扩展名/MIME/20 MB 校验与错误提示）、预览（`options.size`/`img_class`）、清除、`image_url` URL 校验与元数据 `/web/image` 预览。`web_form.xml` 新增 `webclient_next.HtmlControl` 模板并重写 `BinaryControl` 模板；`web.css` 补 `.appweb-html-field*`、`.field-html-*`、`.field-image*` 样式（含列表/卡片缩略与正常字重）。测试：`test_web_forms_pure.mjs` 785→822（新增清洗/图片源/上传准入/`height` 与二进制元数据向量），`test_web_form_meta.mjs` 283→288（`height` 与小写 JSON options），`test_web_vectors.py` 新增 `html field safe rendering and editor`、`image field preview upload and clear`（shell 接线 200→202）；10 套 mjs 合计 3344→3386；模板 102→103（`web_form.xml` 59→60），编排导出类 101→102（`web_view_form.js` 63→64），全 20 JS 127 个 `export class`。真实浏览器（清理 `webclient_next.assets_web` 缓存附件后重建，Odoo 20.0）：`/odoo/action-298?view_type=list`（Taxes）的 `description` html 列以 `.field-html-readonly.appweb-html-field.is-compact` 输出清洗后的 `<p>Hello <strong>bold</strong> <a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a></p>`，`<script>`/`onerror`/`x` 图被剥离、`window.__xss` 为空；`/odoo/action-194?id=1&view_type=form`（Products）源码模式输入同源 payload 提交后清洗一致，contenteditable 输入更新脏状态、工具条 Bold 生成 `<b>`，保存后数据库仅存清洗 HTML；图片字段错误文件显示 “Choose an image file.”、上传 1×1 PNG 显示 data URI 预览与 Replace/Clear、清除回到 “No image”、保存后更新为 `/web/image/product.template/1/image_1920?unique=…` 且 `naturalWidth=1`、刷新后仍显示；`/odoo/action-69?view_type=form` 的 `signature` 应用 `height=112`（`min-height: 112px`）；`/odoo/action-59?id=1&view_type=form` 的只读 `image_url` 预览 `/base/static/img/country_flags/ad.png`；全部页面 0 `pageerror`、0 未预期控制台错误、0 失败请求；测试数据已恢复。边界：不引入 Odoo `@html_editor` 完整工具栏、粘贴清理、媒体/图片对话框与裁剪，不实现 `image` 裁剪/媒体库；`image_url` 在已安装视图中仅见只读用法（编辑向 `commitImageUrl` 已接线并由测试覆盖）；三条 `("remove", ...)` 物理移除 glob、全量实机验收与「完全兼容尚未达成」结论不变。

- 视图 arch `<widget>` 支持（v5.299，2026-12-18）：按用户「需要实现 支持 `<widget>`」补齐表单/列表/看板卡片中 `<widget name="..."/>` 的解析、props、可见性、内置实现与 `view_widgets` 注册表挂载。`web_forms_pure.js` 新增 `VIEW_WIDGET_LIMITS`、`viewWidgetInfo(raw)`（有界 name/attrs/options/className，剔除 meta 与 `t-*` 属性）、`viewWidgetDependencies(info)`/`viewWidgetDependencyFields(info, fields)`（`week_days` 7 天与 `signature` 的 `full_name` 字段）、`widgetNodeVisible(node, fields, values, scope)`、`documentationLinkUrl(path, version)`（同源/绝对 http(s) 限定，相对路径指向 `www.odoo.com/documentation/<version>`）、`viewWidgetClassTokens`/`viewWidgetClassNames`、`viewWidgetRibbon(info)` 与 `parseUploadAttachments(raw)`；`effectiveNodes` 增加 widget 分支（`invisible`/`readonly` 求值与子节点递归），`asideContent`/`titleContent` 计入 widget 节点，`lineFields`/`lineLabel` 跳过 `isWidget` 列。`web_extensions_pure.js` 的 `admitViewWidget` 同时接受函数与 `{ component }` 注册项，新增 `viewWidgetEntryExtractProps(entry, widgetInfo, readonly)` 与 `viewWidgetEntryClasses(entry)`。`web_form_meta.js` 将表单 `<widget>` 解析为 `kind:"widget"` 节点（携带 `widgetInfo`/`label`/`invisible`/`readonly`/子节点；`web_ribbon` 仍为既有 `kind:"ribbon"` 节点；非法或缺失 name 跳过并告警），列表 `<widget>` 解析为 `isWidget:true` 的合成列（`widget:<name>:<n>`、attrs `label`/`string`、`options`、`class`、`invisible`/`readonly`/`column_invisible`、`optional`/`width`），看板卡片 main/aside/footer 均收集 widget 节点，并为三类视图补充隐藏只读依赖字段。`web_views_pure.js` 的 `kanbanLayout(view)` 增 `widgets`。`web_view_form.js` 新增 `ViewWidget` 与 `ViewWidgetFallback`/`ViewWidgetRibbon`/`ViewWidgetDocumentationLink`/`ViewWidgetNotificationAlert`/`ViewWidgetWeekDays`/`ViewWidgetSignature`/`ViewWidgetAttachDocument`/`ViewWidgetResConfigEdition`/`ViewWidgetResConfigDevTool`/`ViewWidgetResConfigInviteUsers`：按 `VIEW_WIDGET_BUILTINS`（9 个 web core 内置名）或 `registry.category("view_widgets")` 注册项解析，原生条目按 `extractProps`/`additionalClasses` 与 Odoo 风格 Record 适配器传参，`onError` 隔离渲染异常并回落 `span.o_widget_fallback`（未知/未注册 widget 不崩溃）；`WidgetBlock` 与 `X2ManyRow` 接线。按用户评估，`calendar_week_days`（`calendar` 模块）与 `account_file_uploader`（`account` 模块）属业务模块实现，不纳入本 addon 内置：移除其内置映射、组件、模板、CSS 与依赖特判，通用 widget 解析仍接受其名称并交由 `view_widgets` 注册表或 fallback 处理。`web_views.js` 的 `AppView` 增 `viewWidgetHost`/`cardWidgetNodes`/`cardViewWidgetProps`/`cellViewWidgetProps`，列表跳过 widget 合成列读取并保留空标签（修复 `columnObjects` 用合成名回退标签的问题），`RecordListView`/`KanbanView` 模板渲染 `ViewWidget`。`web_form.xml` 新增 11 个模板，`web_form.xml`/`web_views.xml` 接线，`web.css` 补 `.o_widget*`、`.ribbon*`、文档链接、week_days、签名画布、开发工具/邀请/版本/上传控件样式。测试：`test_web_forms_pure.mjs` 822→833、`test_web_form_meta.mjs` 288→303、`test_web_views_pure.mjs` 417→419、`test_web_extensions_pure.mjs` 164→168，10 套 mjs 合计 3386→3418；`test_web_vectors.py` 新增 `view arch widget descriptors and parsing` 与 `view arch widget rendering and registry`（shell 接线 202→205）；模板 103→114（`web_form.xml` 60→71），编排导出类 102→113（`web_view_form.js` 64→75），全 20 JS 138 个 `export class`。真实浏览器（清理 `webclient_next.assets_web` 缓存附件后重建，Odoo 20.0）：`/odoo/action-86?view_type=form`（Settings）渲染 6 个 `.o_widget`（`res_config_invite_users`、`documentation_link` 图标 `help` 与链接 `https://www.odoo.com/documentation/20.0-20261102/applications/general/users.html`、2 个未注册 `iap_buy_more_credits` 的 `.o_widget_fallback`、`res_config_dev_tool`、`res_config_edition`）；`/odoo/action-8?view_type=form&id=11` 切到 Help 页后 `documentation_link` 显示图标 `east` 与 “ORM API Documentation”；`/odoo/action-69?view_type=form`（Preferences）以 core 内置 `notification_alert` 渲染推送通知受限提示；`/odoo/action-53?view_type=form&id=4` 仍以 `form-ribbon` 显示 “Archived”；`/odoo/action-53?view_type=kanban` 正常卡片 0 错误（活跃记录的 ribbon `invisible` 生效）；临时创建并删除一条 `mail.activity` 后 `/odoo/action-142?view_type=list` 的 widget 列标题为空、行内渲染 1 个 `.o_widget` 与 1 个 `.o_widget_fallback`；`/odoo/action-707?id=1&view_type=form` 的未注册 `todo_chatter_panel` 显示 fallback；`/odoo/action-316?view_type=kanban`（account.journal 仪表盘）的 widget 位于命名 QWeb 模板经 `t-call` 调用，未收集；全部页面 0 `pageerror`、仅 2 条既有基线控制台错误；移除业务模块内置并清缓存复跑 settings/preferences/Server Action/Contacts/To-do 结果一致。边界：不跟随 kanban 卡片中的 `t-call` 命名模板（故 `account_file_uploader` 在 `account.journal` 仪表盘看板中不渲染）；未知/未注册 widget 以空 fallback 呈现而非复制模块控件；9 个 web core 内置名优先于 `view_widgets` 注册表；注册项的 `fieldDependencies`/`listViewWidth` 未动态合并，仅消费 `component`/`extractProps`/`additionalClasses`；`res_config_dev_tool` 的调试切换只支持现有路由接受的 `?debug=1`（`?debug=assets` 仍被既有 `parseRoute` 拒绝）；`documentation_link` 使用 `session.server_version` 原始值（`20.0-20261102`）；签名写回、附件上传与邀请用户流程已接线但未在浏览器中执行数据库写入验证；三条 `("remove", ...)` 物理移除 glob、全量实机验收与「完全兼容尚未达成」结论不变。

- 视图编辑与只读模式（v5.300，2026-12-18）：按用户「视图需要支持 编辑 模式，和 只读模式」补齐表单、列表与树编辑器的编辑/只读模式。`web_forms_pure.js` 新增 `FORM_EDIT_MODES`（`read`/`edit`）、`falsyContextValue`、`formEditMode(attrs, options)`（非法值报 `server` 错误，`edit_mode="read"` 要求可编辑 record form）、`viewReadonlyForced`、`formCanEdit`（props/params 强制只读、arch `edit` 与 context `edit`）、`formReadFirst`（`edit_mode="read"` 且可编辑的读优先表单）、`formInitialReadonly`（新记录直接编辑，已存记录按读优先/只读打开）、`formReadonlyAfterSave`（普通可编辑表单保存后保持编辑）与 `formCanSwitchToEdit`（仅正整数 id 且可编辑）；`web_views_pure.js` 新增 `viewContextFalsy`、`viewAttrEnabled`、`viewActiveActions(attrs)`（arch 根 `create`/`edit`/`delete`/`duplicate` 能力，缺省均 true）、`viewReadonly`（props/params `readonly`/`readOnly`/`mode`、context `edit`、arch `edit`）、`listEditableMode`（`editable="top"|"bottom"|true`，只读时不激活）、`listActionAllowed`/`listCanCreate`/`listCanDelete`/`listCanEdit`、`listColumnEditable`（仅单字段控件列可内联编辑）与 `listDraftWriteValues`（仅写回内联列改动的值、many2one 取 id、多字段列跳过）。`web_form_meta.js` 解析并校验表单 `edit_mode`，为 form/list/kanban 视图补充 `canCreate`/`canEdit`/`canDelete` 与 `activeActions`；`web_action_manager.js` 将动作 `params` 传入控制器并由 `params.readonly`/`readOnly`/`mode` 派生 `readonly`。`web_view_form.js` 的 `RecordForm` 新增 `mode()`/`canModify()`/`readFirst()`/`enableEdit()`（保存记录且获准切换时进入编辑并聚焦首个输入框，同步尝试 + 最多 16 次 16ms 重试）、`E` 快捷键（仅已存记录、非输入焦点且可编辑时切换）、`subscribeRecordEvent`/`emitRecordEvent`（`modeChanged`/`saved`/`saveFailed`/`discarded`），保存/放弃/重载按读优先规则返回模式，`params` 与 `action.params` 兼容；`widgetEnvironment` 暴露 `mode` 与 `onRecordEvent`；`web_form.xml` 根节点补 `t-ref`、`data-mode`、`record-form-read`，只读时隐藏 Save/Discard 并显示带 `title="Edit (E)"` 的 Edit，`BooleanControl` 在列表/卡片只读态保持显示字形。`web_views.js`/`web_views.xml`/`web.css` 为 `AppView` 增 `modeOptions`/`isReadonly`/`viewMode`/`viewModeClass`（`appweb-view-readonly`/`appweb-view-editable` 与 `data-mode`）/`canCreateView`/`canDeleteView`/`canEditView`，`viewProps` 增 `readonly`/`viewId` 并在加载视图时优先使用动作 `view_id`；`RecordListView` 实现 `editable` 行内编辑状态机（行 draft/baseline/dirty、`beginRowEdit`、`editListValue`、`saveRow` 经 `orm.create`/`orm.write`、`discardRow`、`addNewRow` 经 `default_get`、`deleteRow` 经 `orm.unlink`、many2one `name_search`/`name_create`，工具栏 New/Save/Discard、Actions 列 Open/删除，只读时隐藏且点击行打开表单）；`TreeEditorView` 只读时显示 `.appweb-tree-read` 并隐藏 Save；看板卡片宿主按视图只读态传递 `readonly`。测试：`test_web_forms_pure.mjs` 833→847、`test_web_form_meta.mjs` 303→312、`test_web_views_pure.mjs` 419→428，10 套 mjs 合计 3418→3450；`test_web_vectors.py` 新增 `view edit and read-only modes form`、`view edit and read-only modes list and views`（shell 接线 205→207）；模板 114、编排导出类 113 与全 20 JS 138 个 `export class` 不变。真实浏览器（Odoo 20.0，`?debug=assets` 调试束）：临时 `edit_mode="read"` 视图动作 `action-727?view_type=form&id=4` 打开 `data-mode="read"` 与 `.record-form-read`、0 个输入、Reload/Edit（`title="Edit (E)"`）、无 Save/Discard；点 Edit 或按 `e` 切 `data-mode="edit"`、4 个输入、焦点落在 `INPUT name="name"`、Save/Discard 出现；保存改名后 `res.partner.id=4` 更新并回到只读 0 输入；再次 Edit 改值后 Discard 恢复已存值且数据库不变；Reload 保持只读；无 id 的新记录直接以编辑态打开（4 输入、Save/Discard）。`action-728`（arch `edit="0"`）只读、0 输入、仅 Reload、无 Edit、按 `e` 无效；`action-729`（context `{'edit': False}`）表单只读（0 输入、无 Edit/Save）、列表 `appweb-view-readonly`、0 输入、无 New/Actions 列；`action-730`（`editable="bottom"` 列表，动作指定视图）点击行进入 `appweb-list-row-editing` 并有 4 个行内输入，改 email 后行 `appweb-list-row-dirty`、工具栏 New/Save/Discard，Save 后数据库 `res.partner.id=6 email` 更新并退出编辑，改 phone 未保存 Discard 恢复已存值且数据库为空；New 在底部新增 `appweb-list-row-new` 行并填名保存成功（id=11），删除后行消失；`action-731`（context `{'edit': False}` + `editable` 视图）只读列表无 Actions/New/行内输入；`action-732`（`editable="bottom" create="0" delete="0"`）行内输入存在但 New/Delete 隐藏；`action-734`（`webclient_next.tree_editor`，context `{'edit': False}`）只读状态类 `appweb-tree-readonly`、8 个 `.appweb-tree-read`、0 输入、无 Save，`action-733` 可编辑（8 输入、Save）；临时动作 727–734、视图 2054–2057、xmlid `wcn_test` 与 `res.partner` 变更均已清理。边界：列表 `editable` 单元格的 `cellForm` 仍以 `viewContext="list"` 传入（`displayOnly` 把 list 视为只读），字段控件按 `this.readonly` 分支渲染，实测行内输入可用；`E` 快捷键仅对已保存记录且焦点不在输入控件时生效，不提供原生多记录批量编辑与表单状态栏/保存提示；只读列表点击行仍打开表单；树编辑器只读只读展示，不改其他视图；三条 `("remove", ...)` 物理移除 glob、全量实机验收与「完全兼容尚未达成」结论不变。
- 看板未分组横向布局（v5.301，2026-12-18）：按用户「看板 布局 的规则，应该是 先横向摆满，然后才纵向 摆放」修复未设置分组字段的看板把卡片纵向堆叠在单个 `(empty)` 列的问题。`web_views_pure.js` 新增 `kanbanGroupField(view, options = {})`（动作/路由 `params.group_by` 字符串或数组首项优先于 arch `default_group_by.name`，仅保留逗号首项并经 `fields`/`hasField` 校验字段存在，无法分组返回 `""`）与 `kanbanGrouped(view, options = {})`；`web_views.js` 的 `KanbanView` 新增 `hasModelField(name)`、`isGrouped()`，`groupField()` 改为经 `kanbanGroupField` 判定、不再回退 `"stage_id"`，`fields()` 仅在分组字段非空时附加该字段，`columns()` 未分组时返回空数组；`web_views.xml` 分组列容器改为 `t-if="this.isGrouped()"`，新增 `t-else` 分支 `.appweb-kanban-grid[role=list]` 直接按 `state.records` 渲染卡片；`web.css` 新增 `.appweb-kanban-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); align-items: start; gap: 12px; }` 与 `.appweb-kanban-grid .appweb-kanban-card { min-width: 0; }`，并在 `max-width: 640px` 断点降为单列 `1fr`。测试：`test_web_views_pure.mjs` 新增 `kanbanGroupField`、`kanbanGroupField field availability` 与 `kanbanGrouped` 断言（428→430），10 套 mjs 合计 3450→3461；`test_web_vectors.py` 新增 `kanban ungrouped grid layout` 静态断言（shell 接线 207→208）；模板 114、编排导出类 113 与全 20 JS 138 个 `export class` 不变。真实浏览器（Odoo 20.0，清理 `webclient_next.assets_web` 缓存附件后重建）：`/odoo/action-194?view_type=kanban`（Products，8 条记录、无 `default_group_by`）渲染 `.appweb-kanban-grid`、8 张卡片按 3 列（各 340px）先横向排满再换行（首行 3 张同 y=224，次行 y=403，第三行 y=582）；600px 窄视口下 `grid-template-columns` 为单列 `576px`；`/odoo/action-567?view_type=kanban`（`crm.lead.kanban.lead`，`default_group_by="stage_id"`，临时创建 3 条线索验证后已删除）仍以列布局显示 `Qualified 2` 与 `New 1` 两列、列内卡片纵向排列，点击列头折叠为 `Qualified 2` 单条并再次点击恢复；`/odoo/action-135?view_type=kanban`（`discuss.channel`，`default_group_by`）保持单列布局；均无 `pageerror`。边界：未分组看板为卡片网格（按 260px 最小列宽自适应列数），不提供原生拖拽排序/跨列移动、列折叠与快速创建；`group_by` 仅经动作/视图 `params` 或 arch `default_group_by` 生效，不接受为路由查询参数（`?debug=assets` 仍被既有 `parseRoute` 拒绝）；三条 `("remove", ...)` 物理移除 glob、全量实机验收与「完全兼容尚未达成」结论不变。
- `js_class` 视图描述符约定（v5.302，2026-12-18）：按用户「kanban 的属性 js_class 还不能工作」「我们需要实现的是 js_class 规范/约定」「并不是哪个具体的，比如 JournalDashboardGraphField」补齐描述符契约。`web_views.js` 的 `AppView` 新增 `hasViewClass()`/`descriptorViewProps(descriptor)`（按 `view.js:355-441` 组装 `arch`/`fields`/`relatedModels`/`resModel`/`info`/`className`/`useSampleModel`/`readonly` 并调用 `descr.props(viewProps, descr, config)`），`KanbanView` 新增 `kanbanDescriptorProps()`（仅 `type === "kanban"`）、`kanbanArchInfo()`、`kanbanButtonTemplate()`、`isReadonly()`（`activeActions.edit === false`）；`web_views_pure.js` 新增 `kanbanProgressColors`/`kanbanProgressConfig`（优先描述符 `ArchParser` 的 `progressAttributes`，含 `sumField` 与 `*_sum_field` 扩展字段，否则回落 shell `<progressbar>` 节点）/`kanbanProgressBars`；`web_views.xml` 在分组列与未分组看板渲染 `.appweb-kanban-progress`（段条/聚合值）并输出 `data-button-template`/`data-kanban-view-type`，`web.css` 新增进度条配色；`viewRootClasses` 按 `views` 注册表成员输出根类、`fieldRegistryKeys` 改为 widget 跨前缀优先；`web_native_view_contracts.js`（25 个 `@web/...` shell-only 基类/解析器契约 + `drainJobs()` 驱动业务注册）与 `web_standard_field_props.js` 仅入 `webclient_next.assets_web`，`controllerMountable()` 仅挂载真实 OWL 模板组件；按用户纠正删除 `web_journal_dashboard_graph_field.js` 及模板，不内置 `JournalDashboardGraphField`/`picking_type_dashboard_graph`/任何业务字段控件。测试：`test_web_views_pure.mjs` 430→438、`test_web_extensions_pure.mjs` 168→172、10 套 mjs 合计 3464，`test_web_vectors.py` 新增 `js_class kanban descriptor binding`/`js_class kanban vectors`（shell 接线 208→210）；模板 114、编排导出类 113 不变，全 22 JS 138 个 `export class`。真实浏览器：`/odoo/action-567?view_type=kanban`（`crm_kanban`，`CrmKanbanArchParser` 解析出 `sumField` 与 `recurring_revenue_sum_field`、`data-button-template="crm.Kanban.Buttons"`）、`/odoo/action-677?view_type=kanban`（`project_task_kanban` 进度条 `state` 100%）、`/odoo/action-501?view_type=kanban`（`stock_dashboard_kanban` 3 卡片回落）、`/odoo/action-194?view_type=kanban`（无 `js_class`，`<progressbar>` 回落）及 `/odoo/discuss`、`/odoo/action-508?id=4&view_type=form` 回归均正常，`failed: []`、`views` 27 项、`fields` 43 项。边界：描述符 `Controller`/`Renderer`/`Model`/`Compiler` 为 shell 宿主类不挂载执行，业务 `fields` widget（如 `kanban_activity`）不挂载，不内置业务图表/字段控件；三条 `("remove", ...)` glob、与「完全兼容尚未达成」结论不变。
- 看板嵌入 QWeb `<templates>`（v5.303，2026-12-18）：按用户「需要支持 kanban 嵌入的 qweb `<templates>`」新增纯模块 `web_qweb_pure.js`：受限 JS 风格表达式解释器 `evaluateQwebExpression`（令牌/节点/步数预算、Python 布尔/成员别名、安全 `Math`/`JSON`/`Array` 等、拒绝原型键、无 `eval`/`new Function`）、`qwebKanbanScope`（`record.<field>.raw_value`/`.value`/`widget.*`/`context`/`selection_mode`）、`renderQwebTemplate`（`t-if`/`t-elif`/`t-else`/`t-foreach`/`t-set`/`t-out`/`t-call`/`t-att*`/`t-attf*`，标签与属性白名单、URL/style 清洗、节点/深度/循环/调用预算）与 `qwebTemplateNames`；`web_form_meta.js` 翻译 kanban `<templates>`/`highlight_color` 与模板 `record.<field>` 引用字段；`KanbanView` 渲染 QWeb 卡片与 `menu` 场景，新增 `KanbanTemplateNode` 递归组件与 `webclient_next.KanbanTemplateNode` 模板，object/action/open/edit/delete/archive/unarchive 按钮经 `orm.call`/`doAction` 派发并规范化返回动作（`res_id: 0`）；业务图表 widget 不在 addon 内实现，按 `ViewWidget` 降级；`test_web_form_meta.mjs` 312→320、`test_web_views_pure.mjs` 438→450、shell 接线 210→211（§4.31）。
- 看板 sample 图与卡片业务字段（v5.304，2026-12-18）：遵循「不内置任何业务 widget」边界，`web_native_view_contracts.js` 补被移除的 `@web/views/fields/journal_dashboard_graph/journal_dashboard_graph_field` 通用基类契约（`JournalDashboardGraphField`/`journalDashboardGraphField`，模板 `webclient_next.DashboardGraphField`、`.o_dashboard_graph` + `canvas`），不注册 `picking_type_dashboard_graph`/`dashboard_graph` 等业务 key；`web_extensions_pure.js` 的 `fieldExtractProps` 支持函数组件与 `{component, extractProps}` 条目；`web_views.js` 的 `KanbanTemplateNode` 经 `KanbanView.cardNativeField` 按 `fieldRegistryKeys(..., "card", jsClass)` 与 `supportedTypes` 挂载业务字段组件并以 `cardRecordContract`/`standardFieldProps` + `extractProps` 传参，否则回落 `WidgetHost`，字段元素加 `appweb-qweb-field-native o_field_widget o_field_<widget>`；`web_views_pure.js` 新增 `kanbanSampleGraphValue(raw)`（含 `"sample"` 的 ≤65536 字节 JSON 字符串把 `type === "sample"` 点替换为 1..9，其余/非法原样返回）；`KanbanArchParser` 与 `web_form_meta.js` 的 `buildKanbanElement` 解析 kanban 根 `action`+`type` 为 `openAction`；`KanbanView.kanbanCardClick`/`kanbanCardOpen` 对齐原生点击忽略规则、`can_open="0"` 与根 `action`+`type` 派发。测试：`test_web_views_pure.mjs` 450→452、`test_web_form_meta.mjs` 320→321、`test_web_extensions_pure.mjs` 172→173，10 套 mjs 合计 3484→3488，shell 接线保持 211；模板 115→116（`web_views.xml` 13→14，含 `DashboardGraphField`）。实机：`/odoo/action-501?view_type=kanban` 三张卡片渲染 `.o_dashboard_graph.o_graph_barchart` 与 `<canvas>` 及 sample 提示，Open 按钮调用 `get_action_picking_tree_ready` 并跳 `/odoo/action-488`，`can_open="0"` 点击空白不打开表单。边界：`supportedTypes` 缺失或依赖更强 `Record` 的业务字段（如 `kanban_activity`）回落 `WidgetHost`；不内置业务图表配置/采样；三条 `("remove", ...)` 物理移除 glob 与结论不变。
- 搜索筛选、分组与收藏（v5.305，2026-12-19）：`web_search_pure.js` 551→588：`SearchState` 增 `declareFavorites`/`hasFavorites`/`favoritesReady`/`loadFavorites`/`getFavorites`/`defaultFavorite`/`requireFavorite`/`addFavoriteFacet`/`toggleFavorite`/`saveFavorite`/`deleteFavorite`/`setListState`/`getListState`/`clearListState`/`getGroupAggregates`，`decodeListState`/`loadFromUrlParams`/`serializeToUrlParams` 支持 `search_groupby` 对象与 `listState`；`favoriteStore` 走 `ir.filters.app_get_favorites`/`create_or_replace`/`unlink`；新增 `models/ir_filters.py`（`_inherit="ir.filters"` 的两个 `@api.model` 方法，见 §11）；`web_form_meta.js` 的 `buildSearchView` 输出 `groupByNodes`、`contextFields` 改为 `Map`；`web_search.js` 的 `SearchBar` 由 `SearchState` 驱动，`get_views` 请求带 `options.action_id` 且置 `options.load_filters = true`，应用 `search_default_*`/默认收藏/地址状态，`emit()` 延迟到 `onMounted` 修复渲染循环；`web_action_manager.js`/`web_action_manager_pure.js` 增 `SEARCH_QUERY_KEYS`/`admitSearchQuery` 并把 `query` 挂到 controller 与 history state；`web_views.js`/`RecordListView`/`KanbanView` 用 `ListGroupModel` + `web_read_group`/`search_read` 呈现列表分组行与看板分组列/折叠。测试：`test_web_search_pure.mjs` 551→588、`test_web_form_meta.mjs` 321→325、`test_web_action_manager_pure.mjs` 66→76，10 套 mjs 合计 3488→3539，shell 接线 211→217。实机：自定义筛选/地址刷新、收藏保存/默认/共享/删除、列表分组展开与 `listState` 地址恢复、看板分组列切换、`search_default_*` 自动筛选/分组均通过并有 XML-RPC `ir.filters` 契约验证。边界：`SearchBar` 不恢复 `search` 文本；`response.views.search.filters` 仅保存在 `AppView`；`get_views` 选项不传 `mobile`/`debug` 与 `_view_ref` 上下文；`KanbanView` 无拖拽排序/跨列移动/快速创建，`kanban_columns_limit` ≤1000；三条 `("remove", ...)` 物理移除 glob 与结论不变。
- 表单编辑态 Discard 在 onchange 挂起时可点（v5.306，2026-12-19）：修复输入失焦触发 onchange 期间工具栏 Save/Discard 因 `record.busy` 被禁用、Discard 后残留 `Onchange was superseded by a record reset.` 错误的问题。`web_forms_pure.js` 的 `RecordState` 新增 `operationBusy`（`pending && !pendingOnchange`），`discard()` 递增 `draftVersion`/更换 `resetIdentity` 并清除 `pendingOnchange` 与 `pending`，`onchange()` 的 `finally` 仅清理当前 job；`web_view_form.js` 的 `RecordForm.saveDisabled()` 改用 `operationBusy`，`editField` 仅在未 reset/discard 时显示 onchange 异常，新增 `settleOnchange()` 供 `reload()`/`onButton()` 等待挂起 onchange。测试：`test_web_forms_pure.mjs` 847→852，10 套 mjs 合计 3539→3544，shell 接线 217→218。实机：Contacts 编辑态输入 City 失焦后 5ms Save/Discard 仍 enabled，挂起中 Discard/Reload 均恢复且无错误横幅；`edit_mode="read"` 临时视图回归后已清理。边界：仅修复表单工具栏与挂起 onchange 交互，不改变读优先模式、列表行内编辑与 `X2ManyLineDialog` 自身保存状态机；三条 `("remove", ...)` 物理移除 glob 与结论不变。
- 表单 `<chatter/>` 挂载 mail 原生 Chatter（v5.307，2026-12-19）：只提供机制，不实现 chatter。`web_form_meta.js` 解析 `<chatter>`/`.oe_chatter` 的 `reload_on_post`/`reload_on_activity`/`reload_on_follower`/`reload_on_attachment`/`open_attachments` 并从 `response.models[model].has_activities` 写入 `hasActivities`；`web_view_form.js` 的 `resolveNativeChatter(env)` 仅在 `mail.store` 存在且 `getTemplate("mail.Chatter")` 可解析时从 `odoo.loader` 取原生 `Chatter`/`chatter_patch`（不静态导入 `@mail/...`），`ChatterSlot` 按原生 `form_compiler` props 形状传递（不传 `record` prop），`web_form.xml` 以 `o-mail-ChatterContainer o-mail-Form-chatter` 挂载 `<t t-component="this.chatterComponent">`。测试：`test_web_form_meta.mjs` 325→331，10 套 mjs 合计 3544→3550，shell 接线 218→219。实机：`/odoo/action-551?id=1&view_type=form` 渲染 1 个 `.o-mail-Chatter`（占位 `.appweb-chatter` 0 个），发送消息 `POST /mail/message/post` 成功并清理，关注者下拉可用。边界：`record` prop 未传；`form_compilers` 的 `<chatter/>` 编译补丁未接线；三条 `("remove", ...)` 物理移除 glob 与结论不变。
- `target: "new"` 动作对话框（v5.308，2026-12-19）：`web_action_manager_pure.js` 新增 `DIALOG_SIZES` 与 `actionDialogInfo(action, additionalContext)`（见 §7.2 第 5 条）；`ActionManager` 新增 `withAdditionalContext`，`navigate`/`delegate`/`client` 在 `target === "new"` 时经 `_openActionDialog` 用 `env.services.dialog.add(ActionDialog, ...)` 挂载自有 `ActionDialog extends Component`（组合原生 `@web/core/dialog/dialog` 的 `Dialog`，`withBodyPadding:false`、`bodyClass:"o_act_window"`，模板 `webclient_next.ActionDialog`），不压主栈、不改地址；`_closeAction`/`ir.actions.act_window_close` 关闭对话框并向 `onClose` 回传 `infos`，替换弹窗迁移旧 `onClose`，`dialog` 服务缺失回退 `_push`；`loadActionMenus` 在 `target:"new"` 时关闭。表单侧 `web_form_meta.js` 解析按钮 `close` 与 `context`，`RecordForm` 经 `env.inDialog`/`env.dialogData.close` 隐藏工具栏、保留/补默认对话框 footer、`discard()`/`saveAndClose()` 关闭弹窗，object 按钮先保存新/脏记录再走 `/web/dataset/call_button/<model>/<method>`（含按钮 context 表达式），返回空/非动作关闭，`special` 优先于 `type`/`name`，`special="save"` 保存关闭、`special="cancel"` 放弃关闭（无 label 回退 `Discard`）。测试：`test_web_action_manager_pure.mjs` 76→86、`test_web_form_meta.mjs` 331→332，10 套 mjs 合计 3561，shell 接线 219→220。实机：Contacts 表单 chatter Activity 打开 `mail.activity.schedule` 原生模态框（`modal-md`/`o_act_window`/6 字段/Save/Mark Done/Discard），地址与 `history.state.wcnActionStack` 不变；Save 调用 `action_schedule_activities` 关闭并刷新活动。边界：复用原生 `Dialog`/`dialog` 服务/`OverlayPlugin`，不复制被移除的 `action_dialog.js`；arch footer 在表单体内渲染；未实现 `DebugMenu`/debug 上下文、`options.props`/`newWindow`、对话框内 `switchView`；`DropdownItem`/`<chatter/>` 编译补丁与三条 `("remove", ...)` 物理移除 glob 不变；与「完全兼容尚未达成」结论不变。
- 用户菜单 My Preferences 偏好弹窗（v5.309，2026-12-19）：`web_app.js` 新增 `openPreferences()`（`rpc.call("res.users", "action_get", [])` → 补 `res_id = boot.userId` → `actionService.doAction`），`UserMenu.onPreferences` 改调它；`web_view_form.js` 的 `RecordForm.onButton` 把 `special` 判定移到 `type`/`name` 之前（`save`/`cancel`/其他 `special` 分别保存关闭、放弃关闭、直接关闭）；`web_form_meta.js` 的 `buildButtonNode` 对 `special="cancel"` 且无 `string` 保留空 label，`ButtonControl` 回退 `Discard`；`web_action_manager.js` 在 `_execute` 的 `client` 分支对 `reload_context` 调 `_reloadPage()` 整页重载；`web_client_pure.js` 的 `CLIENT_TAG_RE` 放宽为 `^(?:[a-z0-9_]+\.)*[a-z][a-z0-9_]*$` 接受 `reload_context`/`reload`/`display_notification` 等无点 snake_case tag（仍拒大写等非法形态）。测试：`test_web_client_pure.mjs` 530→532，`test_web_form_meta.mjs` 332，10 套 mjs 合计 3561→3563，shell 接线 220→221。实机：`/odoo/action-551?id=1&view_type=form` 用户菜单 My Preferences 打开 `Change My Preferences` 原生模态框（`modal-lg`/`o_act_window`/7 字段/Update Preferences/Discard），地址与主栈 `["551"]` 不变；Discard 关闭；修改 phone 后 Update Preferences 调 `preference_save` 返回 `reload_context` 整页重载，XML-RPC 读回更新并还原测试值。边界：用户菜单仍用自有 `UserMenu` 与仅 `type:"component"` 的 `user_menuitems` 准入（`DropdownItem` 未接线）；`reload_context` 用整页重载，未复刻 `reload` 的 `menu_id`/`action_id` 与 `soft_reload`；三条 `("remove", ...)` 物理移除 glob 与 结论不变。
- 表单布局与设置项 `<setting>` 块（HEAD `23e73d1`，2026-12-19）：`web_form_meta.js` 把 `<setting>` 解析为 `kind:"setting"` 节点（`id`/`label`/`help`/`documentation`/`title`/`invisible`/子节点，首个 boolean 字段成为左栏 `booleanField` 并从右栏内容剔除，`nolabel` 控制标签显示），`group` 节点保留 arch `class`/`style`，`containerNode` 增 `icon`（`data-icon`）/`title`；`web_view_form.js` 新增 `SettingBlock`（`LayoutBlock` 映射 `setting` → `SettingBlock`，`formComponents` 注册），`GroupBlock.sectionClass`/`groupStyle` 输出 arch 类与样式，`ContainerBlock` 输出 `data-icon`/`title`，`ButtonControl.buttonClass` 对 `btn-*` 类补 `btn`，`ScalarControl.hideStructuredFallback` 在只读且显式非结构化 widget 时隐藏 `json`/`properties` 文本回落，空 properties 值显示为空文本；`web_form.xml` 新增模板 `webclient_next.SettingBlock`（`.appweb-setting.o_setting_box` 左右栏 `.o_setting_left_pane`/`.o_setting_right_pane`、标签/帮助/内容子布局），`web.css` 补对应布局样式。测试：`test_web_form_meta.mjs` 332→336，10 套 mjs 合计 3563→3567；模板 117→118（`web_form.xml` 71→72，含 `SettingBlock` 1 个），编排导出类 114→115（`web_view_form.js` 75→76），全 23 JS `export class` 140→141。边界：只补齐设置项容器左右栏与表单布局细节，不实现原生 `SettingsPage` 的设置搜索/高亮/URL 路由；三条 `("remove", ...)` 物理移除 glob 与 全量实机验收结论不变。

**已知边界（不影响本小目标结论，但属于未达成项）**
- 样式（v5.282 更新）：原生 `webclient/**/*` SCSS 随物理移除消失后，自有 `web.css` 已扩展为完整设计系统（品牌令牌、暗色主题、`.oi` 图标基类、按钮/输入、shell 顶栏与下拉、EE 主页覆盖层、启动器、列表/表单/看板/图表卡片、登录与状态页、移动抽屉及响应式断点）；同时修复深链/栈恢复后 `state.route` 为空导致导航分区与标签标题缺失、动作页下方重复挂载主页启动器/RouteOutlet、表单空 widget 间隙及登录页用户切换按钮排版。仍未达到 Odoo 像素级 UX：`<app>` 自 v5.297 起按 `SettingsLayout` 导航切换并只渲染当前 app（v5.294 起有 `AppBlock`），`<block>` 自 v5.297 起按 `SettingsBlock` 区块渲染，`<setting>` 自 HEAD `23e73d1` 起按 `SettingBlock` 左右栏渲染；不提供原生 `SettingsPage` 的设置搜索/高亮与 app 切换 URL 路由，其余被折叠的 arch 包裹节点（如 `alert`）仍按文本块渲染；表单提示文本未保持原生分组。
- 全量实机验收未执行；§13.4「完全兼容尚未达成」结论不变；§14.1 列出的原生 `form_compilers`、`patch()`、`t-inherit-mode="extension"`、`PortalApp` 非目标等均未改变。
- 复现：`docker compose up -d` 后访问 `http://127.0.0.1:8069/web` 或 `/odoo`（`admin`/`admin`）；静态回归在仓库根目录运行 `python3 addons/webclient_next/tests/test_web_vectors.py` 与各 `addons/webclient_next/tests/*.mjs`。

### 13.7 shell 替换合取门槛判定（本项目的目标口径）

按用户明确「我们要干的事情，是 shell 替换」，本项目的完成判定采用 `odoo-webclient-spec.bnf` LAYER 5/6 的合取门槛，三条件必须同时成立：

| 条件 | 契约来源 | 当前状态 |
|---|---|---|
| 数据契约对齐（data→semantic→behavior→polymorph） | BNF LAYER 1–4 | §6–§9 静态收口；实机行为待验收 |
| substrate 身份保真（runtime 组件可解析、类身份稳定、服务契约一致） | BNF LAYER 5 `runtime_substrate` + LAYER 6 `runtime_identity` | **部分达成**：服务栈/registry/ORM 复用成立；view/field 类因物理移除未保持身份，属 §14 登记的 L3 边界 |
| 双挂载点保真（`registry.add` append + `patch` modify 均生效） | BNF LAYER 5 `extension_mount` + LAYER 6 | append 基本保真；modify 对已移除原生类的目标失效，经 L3 替代通道承接 |

**判定**：三条件缺一即"shell 替换契约未完整达成"。当前第一、第三条部分收口，第二条因物理移除路径与 LAYER 5 identity-stable 目标存在差距（§1.8、§13.5），故**不宣称 shell 替换契约已达成**，这与 §13.4「完全兼容尚未达成」的结论一致。后续若把 view/field 收敛到 identity-stable 保留路径，须重新核对本表三条并重跑 §13.1 门禁；本表只改判定口径，不降低任何门禁计数或证据分级。

## 14. 明确边界与非目标

### 14.1 实现边界

1. 不复刻 Elang 运行时、QWeb→IR 编译器、JSON-2 wire、Odoo `WebClient`/`Dialog`/form compiler、原生 `ActionContainer` 的动作栈实现、`t-inherit-mode="extension"` 的模板重编译、`patch()` 原型改写。
2. 不引入 Odoo 的 `controllerStack`/`_makeController`/`_updateUI`/`_computeStackIndex`，也不实例化 Odoo `WebClient`；`services.delete(ActionPlugin)` 移除原生动作插件，`AppActionContainer` 只消费自有 `ActionManager` 的控制器决策。
3. `DropdownItem` 用户菜单项与 `<chatter/>` 编译补丁仍未接线（v5.307 起 `ChatterSlot` 改由 `odoo.loader` 直接挂载 mail 原生 `Chatter` 并传原生 props，不依赖 `form_compilers`）；`target: "new"` 的动作自 v5.308 起由自有 `ActionManager` 经复用栈的原生 `dialog` 服务挂载自有 `ActionDialog`（组合原生 `Dialog`，不复制被移除的原生 `action_dialog.js`，`dialog` 服务不可用时回退主栈），`options.onClose`/`additionalContext`/`dialog_size`/`ir.actions.act_window_close` 已接线（v5.309 起用户菜单 My Preferences 经 `res.users.action_get` 复用该弹窗，`preference_cancel` 等 `special` 按钮按原生 `doActionButton` 的 `special` 优先于 `type` 规则处理，`CLIENT_TAG_RE` 准入 `reload_context` 等无点 snake_case 客户端 tag 并由 `_execute` 整页重载）；弹窗表单的 arch `<footer>` 仍在表单体内渲染（未迁入 `.modal-footer`），`options.props`/`newWindow`、对话框内 `switchView` 与 `DebugMenu` 等高级选项仍未接线；第三方绕过控制器直接 `request.render('web.webclient_bootstrap')` 的路径未接管。
4. 仍依赖 `base`/`web`/`bus`，复用 `mountComponent`、服务/插件栈、registry、`orm`、`rpc`、browser、`/web/action/load` 与 `/web/action/run` 端点及 Odoo `View` 视图包装层；「完全替换」不等于重写 `web` 服务层，仅替换 webclient 编排层。
5. 不改 Odoo core、`ir.asset`/`assetsbundle.py`、QWeb 编译器与任一业务模块；不复制 Odoo/EE 源码或资产。
6. `PortalApp` 与门户落地分支不是「完全兼容 Odoo 模块 web 定制」的实现目标，无需实现或扩展：现有 `PortalApp` 组件与 `webclient_next.PortalApp` 模板、`controllers/home.py` 的 `portal=True` 分支和 `web_client_pure.js` 的门户准入保留现状，不新增门户壳功能、扩展宿主、兼容面或实机验收项；§1.2 七面与 §13.4 达成条件只覆盖内部 shell 的 `App` 路径。

### 14.2 兼容性判定边界

「完全兼容」的判据是 §1.2 的 L1/L2/L3 三分，边界必须有证据、原因与替代通道；**不得**把未承载的模块注册项静默丢弃。模块内部/前端页类别（POS/website/builder、mail Store、EE 自有类别）、测试束类别与 web-core-only 7 类别按入口 §13.1.5 的规则判为 L3，判据是「无 `web` 核心消费者」，不是「名字带模块前缀」。

### 14.3 边界规模登记

`patch()` 命中 37 个 `web` 核心类 / 51 处业务模块站点（J25）；`t-inherit` 以 `web.*` 为父模板 198 处 / 47 业务模块（`project` 21、`account` 20、`mail` 19、`website` 12、`calendar` 11、`stock` 11；J26）；社区资产指令 `web.assets_backend` 482 条 / 151 模块、`web.assets_backend_lazy` 30 / 13、`web.assets_web_dark` 18 / 13、`web.assets_web_print` 1，EE `web_enterprise/__manifest__.py:68` 以 `replace` 改写 `main.js`（J27）；`form_compilers` 的业务侧证据由 `mail` 扩到 `project`（J28）。这些是 K20/K21/K37/K39 的真实规模，不得用 `mail`/`account` 的样本数字替代；EE `replace` 纳入束编译实机验收。§14.2 的 7 个 web-core-only 类别（J13：`favoriteMenu`/`parsers`/`dialogs`/`effects`/`error_notifications`/`debug_section`/`phone_call_handlers`）只在 `web` 核心被消费，业务模块 0 注册，随原生组件替换失效，在此按 K39 登记为 L3 边界。

### 14.4 已知兼容缺口与当前处置状态

以下为第 1 步取证时的原始发现，编号与事实沿用审计 §9，不因后续收口而改写；当前处置状态见本节末表，七面评估与达成条件见 §13.4。

`Renderer` 投递链与 `FormController` 等 7 个核心、16 个模块 Controller 无承载宿主（I01/I03–I25/I27），`views` 描述符的 `Controller` 组件只准入不挂载、`ControllerComponent`/`env.config` 宿主缺失（H01/H02/H05/H07）；`ACTION_MANAGER:UPDATE {}` 清空事件被准入函数丢弃（D08）、`CLEAR-UNCOMMITTED-CHANGES` 无消费者（D13）；`o_web_client` body 类、原生 head 元数据、`o_view_controller` 类、`action_handlers` 分派语义与登录页响应头等已实现未声明差异见 B08/B09/H03/D03/A06（K38）；全模块取证另发现 9 个未分级的 `registry.category` 面（J01–J09，含被 K17 误判 L3 的 `formatters`）、`views` 描述符额外键丢键（J15）、跨模块 bus 事件面缺失（J21/J24）；视图 `props` 契约链整体缺失（§5.4 L，发现 22）；描述符键与 `buttonTemplate`/`buttonDialogTemplate` 覆盖优先级、`archInfo.activeActions` 形状与版本敏感的 `readonly` 派生见 §5.4 L07–L09 与发现 23；client action 的 URL 状态反查与 `{context, params: state, tag, type: "ir.actions.client"}` 构造见 §5.5 M 与发现 24。

| 发现编号 | 当前处置 |
|---|---|
| 1–4、7、22 | **静态已收口（条件 1）**：`descr.props` 三参链、`archInfo`/标准 props、闭集 `config` 与 10 个 `ViewControllerHost` 挂载宿主接成 K32 L1；原生 `useSubEnv({config})`/`ArchParser`/Renderer 投递链按 §14.2 逐项登记为显式边界并给出替代通道 |
| 5/6 | **行为层已收口（条件 2）**：`admitActionManagerUpdate` 接受 `{}` 作清场、`AppActionContainer` 据此清空；`App.clearUncommittedChanges()` 在动作/原生动作/导航离开前等待 `CLEAR-UNCOMMITTED-CHANGES` 回调并支持否决 |
| 16–19、21、23 | **已收口**：K22–K31/K33 补准入、离线向量、具名消费者与渲染容器；K29/K30 更正 `public_components`/`formatters` 分级证据并新增 `App.errorText()` 渲染宿主；K31 补描述符键与覆盖优先级；K32 升 L1 有界宿主 |
| 24 | **静态已收口**：K35 反查接入 `start()`，K36 升 L2 并以有界 `history.state.clientAction` 写回/恢复；原生虚拟控制器栈的完整往返仍为边界，待实机验收 |
| 8–12、13–15、20 | 边界规模已按 K37/K39 登记；`B08`/`B09`/`A06`/`H03`/`D03` 已按 §14.5 表 3 逐条登记（K38 收口），运行时表现待实机验收 |

逐条证据与建议处置见 `doc/odoo-webclient-contract-audit.md` §9；本节结论、七面评估、L3 替代通道与达成条件见 §13.4。

### 14.5 未达成项逐项处置台账

本节给 §13.4 结论里的每个未达成项一个可追溯的处置行：**原因/证据 → 当前落点或替代通道 → 升级条件与实机项**。台账消除「无处置」与「静默丢弃」，不改变 `EXTENSION_CONTRACTS` 的 L1/L2/L3 分级，也不把静态接线写成实机验收；替代通道按 §9.4 不构成「已兼容原生扩展」。

**表 1：7 条 L3 契约（K16/K17/K18/K19/K21/K37/K39，7/40）**

| ID | 规模证据与原因 | 替代通道 / 当前落点 | 升级条件与实机项 |
|---|---|---|---|
| K16 `form_compilers` | mail `chatter_compiler` 与 `project` sharing 编译器（J28）；需 QWeb→IR 编译器与 `FormCompiler.prototype` 改写，属 §14.1 第 1 条非目标 | `webclient_next.view_extensions`、`ChatterSlot` 插槽 | 实机证明业务模块表单被阻断才升 L1/L2；实机验收 |
| K17 `debug`/`command_provider`/`command_categories`/`command_setup` | `core/commands/command_service.js:38` 的原生命令服务（J10/J11），无自有服务名契约 | 自有 `CommandPalette`（含 `/` 命名空间） | 若模块依赖原生命令服务名，需 L2 适配宿主；实机验收 |
| K18 `mail.*`/`discuss.*` | 消费者只在同模块前端（mail Store），按入口 §13.1.5 规则 2 无 `web` 核心消费者（J14） | 自有实现或文档声明，后端替代客户端不加载这些容器 | 仅当后端 shell 引入该容器才重新判定；实机验收 |
| K19 `web_tour.tours` 等测试/公开页类别 | 只在测试资产束加载（J12，社区 26/21、EE 19/17 调用点） | `public_components` 已拆为 K29/L2 `App.publicComponents`；其余按文档声明 | 测试束不在后端 shell 加载，无升级计划；实机验收 |
| K21 `patch()`/`t-inherit web.*` | 37 个 `web` 核心类 / 51 处业务站点（J25）、198 处 / 47 业务模块（J26）；需原型改写与模板重编译（§14.1 第 1 条） | `webclient_next.component_overrides`、`assets_custom` | 实机核对第三方定制失效范围；实机验收 |
| K37 资产/模板边界规模 | `web.assets_backend` 482 条 / 151 模块、lazy 30 / 13、dark 18 / 13、print 1；EE `web_enterprise/__manifest__.py:68` `replace` `main.js`（J27） | 束顺序门禁 + `assets_custom` + 规格书声明 | EE `replace` 的加载顺序由束编译实机核对；实机验收 |
| K39 模块内部与测试边界 | 7 个 web-core-only 类别（J13）业务模块 0 注册；EE 自有类别按入口 §13.1.5 规则 2 | `webclient_next.view_extensions` / `component_overrides` 或文档声明 | 不升级；逐族实机核对见 `doc/odoo-webclient-runtime-spec.md` §11.6 与 实机验收 |

**表 2：显式行为边界（§13.4 剩余行为边界）**

| 边界 | 当前落点 | 原因与替代通道 | 实机项 |
|---|---|---|---|
| `useSubEnv({config})`/`ArchParser`/原生 `useProps` 校验 | K32 `AppView.viewControllerContract()`、闭集 `controllerConfig()` 与 10 个 `ViewControllerHost` | 原生子 env 与编译链属 §14.1 第 1 条非目标；`config` 以闭集 props 传入，替代 `view_extensions`/`component_overrides` | 实机验收 |
| `/odoo/<path>` 原生动作地址 | `nativeActionAddress()` 有界准入 `path`/`resId`，`start()` 交自有 `ActionManager.loadState()` 恢复，动作描述符走 `/web/action/load`；`parseRoute` 只认 `/web`、`/odoo` 与 `/odoo/action-<id>` | 不引入与 `/odoo/app` 同义冲突的自有前缀；原生虚拟控制器栈的完整往返仍为边界 | 实机验收 |
| 虚拟控制器与动作栈恢复 | 自有 `ActionManager` 的 `stack`/`_push`/`_pop`/`restore`/`loadState` 与 `web_action_manager_pure.js` 有界决策；原生 `ACTION_MANAGER:UPDATE` 无消费者 | §14.1 第 2 条非目标：不引入 `controllerStack`/`_updateUI`；`services.delete(ActionPlugin)` 与 `{ force: true }` 服务替换是显式通道 | 实机验收 |
| `formatters` 字段渲染链 | K30 `App.formatterEntries()`、`App.formattedText()`/`errorText()`；`FieldWidgetComponent.formattedValue()` 经 `admitFormatters`/`formatWithFormatter` 接入 `ScalarControl.readText()` 只读 `t-out` | 其余控件仍走 `displayText()`，原生 `useSubEnv` 格式化上下文未复刻；替代 `view_extensions` | 实机验收 |
| 原生 Renderer 投递链 | `admitViewDescriptor` 的 `Renderer`/`Compiler` 随标准 props 传入 `ViewControllerHost` | §14.1 第 1 条非目标；不作原生投递实现（H01/H02） | 实机验收 |
| `target: "new"` 动作对话框、`DropdownItem`、`<chatter/>` 编译补丁 | `web_action_manager_pure.js` 的 `actionDialogInfo`/`DIALOG_SIZES` 与 `ActionManager._openActionDialog`/`_closeAction`：`target: "new"` 的 window/client 动作经 `env.services.dialog.add(ActionDialog, ...)` 挂载自有 `ActionDialog`（组合原生 `@web/core/dialog/dialog`），不压入主栈与地址，`onClose`/`ir.actions.act_window_close` 回传 `infos`，`dialog` 服务不可用时回退 `_push`；`RecordForm` 经 `env.inDialog`/`env.dialogData` 识别弹窗（隐藏自有工具栏、arch footer 或默认 `dialog-form-footer`、object 按钮走 `/web/dataset/call_button` 并按空结果关闭，`special` 优先于 `type`/`name` 且无 `string` 的 `cancel` 默认文案 `Discard`）；用户菜单 My Preferences 经 `res.users.action_get` 打开 `res.users` 偏好弹窗，`reload_context` 以整页重载实现；`ChatterSlot` 为自有插槽，v5.307 起在 `mail.store` 可用时经 `odoo.loader` 挂载原生 `@mail/chatter/web_portal_project/chatter` `Chatter` 并传原生 props（不静态导入 `@mail/...`），仍不接线 `form_compilers` | 复用原生 `dialog` 服务/`Dialog` 组件而非重写，弹窗 arch footer 未迁入 `.modal-footer`；`DropdownItem` 与编译补丁属 §14.1 第 1/3 条；替代 `component_overrides` | 实机验收 |
| 绕过控制器 `request.render('web.webclient_bootstrap')` | `_shell()` 只改写 `is_qweb` 惰性响应 | 不修改 Odoo core/业务模块（§14.1 第 5 条）；定制 addon 需走 `/web`/`/odoo` 原生路由或控制器覆写 | 实机验收 |

**表 3：K38 已实现未声明差异逐条登记（原 §13.4 条件 2 的待补项）**

| 编号 | 原生行为 | 替代行为 | 原因 / 替代通道 | 实机项 |
|---|---|---|---|---|
| B09 | `o_web_client` body 类 | `body_classname="app_web_client"` | 第三方样式若用 `.o_web_client` 选择器需经 `assets_custom` 适配；更严格但非等价 | 实机验收 |
| B08 | head 的 `theme-color`/`manifest`/`apple-touch-icon` | 自有 shell 未产出这些 meta/link | 自有 `web.layout` head 槽可由定制 addon 扩展；记录为差异而非冒充等价 | 实机验收 |
| H03 | 原生视图容器 `o_view_controller` 类 | 自有视图容器无该类 | 由 `view_extensions`/自有 CSS 承载，不复制原生模板 | 实机验收 |
| D03 | `action_handlers` 仅在未知类型 default 分支按 `get(type)` 调用（`action_plugin.js:1569-1574`） | `App.executeOdooAction()` 经 `admitActionHandlers` 对全部类型与 `*` 在内置派发前短路 | 自有派发优先于原生语义，已实现未声明差异；登记为 L2 差异说明 | 实机验收 |
| A06 | 登录页 `Cache-Control: no-cache`、`X-Frame-Options: SAMEORIGIN`、CSP `frame-ancestors 'self'`（`home.py:170-172`） | `wire.shell_headers()` 统一 `DENY`/`no-store`，CSP 沿用父类响应 | 更严格但非等价，不改变安全头；登记为差异 | 实机验收 |

台账完成口径：表 1/2/3 的每项都有证据、原因、替代通道（或明确非目标理由）与实机项；K38 的「逐条补齐」由此收口，但差异的运行时表现仍只由实机验收确定，静态门禁 PASS 不改变 §13.4 的结论（未达成）。

## 15. 文档关系、版本与三步法交接

| 文档 | 角色 |
|---|---|
| `doc/webclient-next-spec.md`（本文件） | 完整规范性规格书（§1–15）：shell 替换的实现链 + 兼容面 + 验收判据；判定口径见 §1.8、§13.7 |
| `doc/odoo-webclient-spec.bnf` | webclient 的**规范性规格基准**：LAYER 5（换壳边界、保留基质、双挂载点、合取门槛）+ LAYER 6（runtime 接口/身份/生命周期）+ LAYER 7（runtime 细分、可替换中段、patch 目标身份）+ LAYER 1–4（数据契约地板）+ 覆盖/规范性不变量；本文件 §1.8/§13.7 引用其判定 |
| `doc/odoo-webclient-runtime-spec.md` | 文档族层规格之一：LAYER 7 逐面完整规格（§1–10）：模块化底座复用清单、可替换中段 12 类契约面、patch 目标身份契约、合取验收门禁、差距登记与 BNF 块覆盖索引；不承载实现结论 |
| `doc/odoo-webclient-modular-spec.md` | 文档族层规格之一：必须复用的模块化底座寻址点清单、生命周期、双挂载路径与验收差距 |
| `doc/odoo-webclient-shell-spec.md` | 文档族层规格之一：LAYER 5 四类可替换表面、边界、`[S]` 条目索引、挂载点与宿主约束 |
| `doc/odoo-client-layered-architecture.svg` | 分层架构图（§2.2.1）：文档族入口 → 模块物理结构 → 双挂载路径 → runtime（LAYER 7 三分）→ shell → 宿主 → 数据契约与七项合取门禁，对应 BNF LAYER 5/6/7 |
| `doc/odoo-webclient-contract-audit.md` | 逐契约审计底稿（A–J/L/M 143 条，含 client JS controller、`Renderer`/具体 Controller、全业务模块 JS 扩展面、视图 `props` 契约链与 client action URL 状态）、证据行号、结论分级与 GAP 清单 |
| `doc/odoo-webclient-contract.md` | C1–C10 契约索引、门禁矩阵与第 1 步域映射（§1–12） |
| `doc/odoo-webclient-runtime-spec.md` §11（K01–K39）/入口 §13.1（全模块清单） | K01–K21 扩展面 L1/L2/L3 规格（§11.1–§11.9）+ 全社区/EE 清单与边界规则（入口 §13.1.4/§13.1.5）+ 全模块验收面（runtime §11.6）+ K22–K39 补表（§11.8） |
| `doc/odoo-webclient-native-spec.md` | **文档族唯一入口**与被替换方基准：Odoo 20 原生 web client 可观察规格（§0 文档族路由与维护约定；§1–15 页面/路由、资产与模块加载、启动链、env 与服务插件栈、registry、模板、URL 状态、组件树、action/view 系统、扩展点、失败语义、证据矩阵）；按其 §2 拆为 runtime / shell 两部，§0 路由三份层规格；不承载替换方门禁 |

新增契约或消费者时，必须同步：本规格书对应章节、契约索引/`doc/odoo-webclient-runtime-spec.md` §11 的相应表、`EXTENSION_CONTRACTS` 或纯准入函数、离线向量、接线静态断言、门禁矩阵与 §13 的计数；原生侧事实变更另须按入口 §0 的维护规则同步 `doc/odoo-webclient-native-spec.md` 的对应章节与 §15 证据矩阵、相应层规格（modular/runtime/shell）与 `tests/verify_ows_spec_dsl.py` 的文档族断言；任何「已兼容」表述都必须能追溯到某个 L1/L2 宿主或 L3 声明。

> **命名**：本文件由不含 `-next` 的旧名更名为 `doc/webclient-next-spec.md`；`tests/test_web_vectors.py` 的读取路径、`EXTENSION_CONTRACTS` 的 `consumer` 字段与各文档关系表一律使用新名，旧名不得再作为路径引用。

三步法交接：第 1 步（本轮完成）为契约/规格文档准备，交付 C1–C10 索引、K01–K39 分级规格、A–J/L/M 143 条审计底稿与本规格书；第 2 步（本轮完成）已按 `doc/odoo-webclient-runtime-spec.md` §11.8 的交接清单把 K22–K39 写入 `EXTENSION_CONTRACTS`（40 行）、纯准入函数与门禁，并决出 K32/K36 为 L3 边界、K33/K34 为 L1；行为层收口后 K32 升为 L1 有界宿主、K36 升为 L2 URL 状态适配宿主；第 3 步（渲染容器已静态接线）按同一表的「目标消费者」列接成 `web_app.xml`/`web_views.xml` 的 OWL 3 容器，实机验收仍待。只有 §9.3 全部收口、§14.4 的 GAP 或处置或登记，且实机验收项通过，才能宣称达成本文件 §1.1 的「完全兼容 Odoo 模块并替换原生 webclient」。当前评估结论（未达成）、落地四层与达成条件见 §13.4；任何「完全兼容」表述都必须能追溯到某个 L1/L2 宿主或 L3 声明，静态门禁 PASS 单独不构成该追溯。
