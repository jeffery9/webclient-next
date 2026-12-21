# Odoo 20 web client 可替换 runtime 中段规格（完全兼容 Odoo 模块）

> **入口**：`doc/odoo-webclient-native-spec.md` 是文档族入口与原生可观察事实基准；本文件是三层规格中的**可替换 runtime 中段层**规格，由入口 §0 路由而来（BNF `spec.document_family` / `spec.document_entrance`）。
> **定位**：本文件把 `doc/odoo-webclient-spec.bnf` **LAYER 7 — REPLACEABLE RUNTIME CONTRACT** 的三层细分展开为**逐面完整的可观察契约**，供其它技术据此实现一个与 Odoo 模块完全兼容的 client。它是规格与证据索引，不描述替换方实现、不给出「已兼容」结论、不复制 Odoo/EE 源码、图标、文本或模板，全部为只读取证后的转述。
> **规格目标**：`specification_goal` 要求 runtime 与 shell 两层框架中立（非 OWL 亦可实现）；本文件进一步要求**模块化底座被复用**、**底座与 shell 之间那部分 runtime 可替换**，且可替换部分**每一面都有成文的契约与验收门禁**，否则不能宣称完全兼容 Odoo 模块（LAYER 7 `replacement_needs_full_spec`）。
> **判据**：边界按「shipped module bundle code 是否在寻址点引用该组件的身份」划分，不按视觉显著性、框架打包方式或组件规模划分（LAYER 7 `semantic.runtime_subdivision_boundary`、LAYER 5 `semantic.shell_replacement_boundary`）。
> **取证口径**：Odoo 20 源码树 `/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD `8738f2d4d99e`，只读静态取证；Odoo Enterprise 源码树同样只读。行号沿用 `doc/odoo-webclient-native-spec.md`、`doc/odoo-webclient-contract.md`、`doc/odoo-webclient-contract-audit.md` 与 `odoo-webclient-spec.bnf` 已登记的证据，不引入新的源码事实（原 `doc/odoo-webclient-extension-spec.md` 的 K01–K39 内容已并入本文件 §11 与入口 §13.1）。实机抽样的范围与边界见 `doc/odoo-webclient-native-spec.md` §14 第 6/7 条；**全量实机验收仍未执行**。
> **路径约定**：`addons/web/...`、`addons/mail/...`、`addons/sale/...`、`odoo/...` 指 Odoo 源码树；`doc/...` 相对本 addon 根目录；`docs/...` 相对仓库根。Odoo 短路径（如 `views/view.js:94-101`、`core/registry.js:60`）相对 `addons/web/static/src/`。
> **文档分工**：`doc/odoo-webclient-spec.bnf` 是规范性规格（LAYER 1–7）；`doc/odoo-webclient-native-spec.md` 是文档族入口、原生侧被替换方基准（按 runtime / shell 两部编排，§0 路由三层规格）；本文件是 LAYER 7 的完整规格与门禁清单，其 §11 承载 K01–K39 扩展面分级契约（原 `doc/odoo-webclient-extension-spec.md`，已删除）；`doc/odoo-webclient-modular-spec.md` 是必须复用的模块化底座层规格、`doc/odoo-webclient-shell-spec.md` 是 LAYER 5 可替换 shell 表面层规格；`doc/odoo-webclient-contract.md`（C1–C10）、`doc/odoo-webclient-contract-audit.md`（A–J/L/M 143 条）、入口 §13.1（全模块扩展面清单）是既有编号域与事实来源，本文件只引用不改写；`doc/webclient-next-spec.md` 是替换方总规格与当前实现差距登记。下文的 `native §N` 是 `doc/odoo-webclient-native-spec.md` §N 的简写。**规范性义务正文**：本层逐面契约对应的 17 条兼容义务（action 派发、view 栈身份、RPC 错误与事件）已写入本文件 §12 正文，逐字取自 BNF `requirement` 层；跨版本结构差异（Action/Router service→Plugin/函数、View/Field 校验与 js_class 两步解析）正文见入口 §14 第 8 条。义务正文与原生事实同处本文件，二者不互相替代；成熟度口径（45 条 WCR 全 `OPEN`/`M2`、CT `UNEXECUTED`、M4 不成立）以 `docs/owcs/SPECIFICATION-GOVERNANCE.md` 为准。

---

## 1. 范围与判读口径

| 项 | 口径 |
|---|---|
| 描述对象 | Odoo 20 web client 的 runtime 三层细分：模块化底座（复用）、可替换 runtime 中段（可用其它技术实现）、shell 表面（可替换）；以及三者与模块扩展代码之间的可观察契约 |
| 规格动词 | 「必须」= 当前 HEAD 可观察的既定契约或 LAYER 7 的 must 级义务；「应当」= 允许版本/配置差异；「不得」= 本文件不替替换方设立实现框架约束 |
| 三层判据 | 模块代码在寻址点 `import` / `patch` / `registry.category(kind).add` / `useService` 引用身份 → 模块化底座；模块代码只消费其可观察行为（数据、事件、props、RPC 载荷、URL 状态）→ 可替换中段；纯视觉表面 → shell |
| 完全兼容定义 | 依 `behavior.gate_replaceable_runtime_conformance`：数据契约对齐 ∧ 底座身份保真 ∧ 中段契约完整 ∧ patch 目标身份保真 ∧ 双挂载点保真 ∧ shell 边界 ∧ runtime 表面，七项同时成立；「模块 bundle 能执行」不等于兼容 |
| 证据等级 | 静态源码事实（文件 + 行号）为主；既有实机抽样只覆盖资产束编译、`/web`/`/odoo` 页面、ORM 往返、bus 推送与 `/web/tests` Hoot 中的原生组件执行，不含完整壳启动/DOM 与 全量实机验收 |
| 非目标 | 不规定实现框架、不给工程内部机制（`no_engineering`）、不宣称任何实现已达完全兼容、不改写 §1–15 原生基准编号、不展开门户壳规格 |

---

## 2. 三层细分与边界判据

### 2.1 三层总览

| 层 | 可否替换 | 内容 | BNF 对应 | 主要证据 |
|---|---|---|---|---|
| LAYER 1–4 数据契约 | 不可替换（须忠实解读） | 后端数据 → 语义 → 行为 → 多态 | `data` 64 块（含 LAYER 7 的 3 块）、`semantic` 59 块、`behavior` 55 块、`polymorph` 9 块 | `odoo-webclient-spec.bnf` `invariant.coverage`；逐块索引见 §10 |
| ① 模块化底座 | **必须复用**（身份寻址点） | 资产束/`ir.asset`/`js_transpiler`、`odoo.define` 模块加载、registry、`patch` 工具、`services` Resource/`useService`、模板注册与 QWeb 编译器寻址、load→register→consume→mutate 时序 | LAYER 7 `data.module_substrate`；LAYER 5 `runtime_substrate`；LAYER 6 `runtime_identity` | `module_loader.js:47-70,217-248`、`core/registry.js:60-205`、`core/utils/patch.js:71`、`core/services.js:1-10` |
| ② 可替换 runtime 中段 | **可替换，但须完整规格** | env/服务实例、action 派发与动作栈、路由/URL 状态、view service/`get_views`/描述符、字段/Record/格式化、search、模板编译、dialog/notification/error/command/bus、ORM/后端载荷、菜单/翻译/会话 | LAYER 7 `data.replaceable_runtime_middle`；LAYER 1–4 的相应块；LAYER 6 `runtime_interface` | `action_plugin.js:154-190,1541-1595`、`router.js:10-12`、`view_service.js:45-125`、`view.js:206-250` |
| ③ shell 表面 | 可替换 | chrome/nav、layout、dialog framing、theming | LAYER 5 `data.shell_surface` | `webclient/webclient.js:15-71`、`webclient/webclient.xml:4-9` |
| 宿主 | 契约之外 | Web browser / Electron / Tauri webview | `desktop_host_neutral` | `doc/odoo-client-layered-architecture.svg` |

### 2.2 身份判据（逐组件判定）

1. 该组件是否被 shipped module bundle 以 `import` 符号、`patch(Class.prototype, ...)` 目标、`registry.category(kind).get/add` 键或 `useService(name)` 名称**按引用寻址**？是 → ① 模块化底座（或 `patch_target_identity`），不得替换/重标识。
2. 否，但模块代码通过 RPC 载荷、事件 detail、props、URL 状态、注册副作用等消费其**可观察行为**？是 → ② 可替换中段；替换前该面必须有成文的 data/semantic/behavior（必要时 polymorph）契约与门禁。
3. 否，且只影响外观？→ ③ shell 表面，按 LAYER 5 判定。
4. 交叉情形：一个被 `patch` 的类即使同时渲染 UI，仍属底座身份面；中段实现必须让它成为**实际被渲染的对象**（§5）。

判据来源：LAYER 7 `semantic.runtime_subdivision_boundary`、LAYER 5 `semantic.shell_replacement_boundary`、LAYER 6 `semantic.runtime_identity_interpretation`。

**术语澄清——视图呈现 vs 视图栈**：「视图呈现」（form / list / kanban 的界面外观）归 shell 的 `layout` 表面，可替换；「视图栈」（`View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` registry 键、描述符 props 链、模块 `patch` 目标）按上表判据归①底座身份或②中段行为。§4.4 的 view 链契约约束的是后者，不是界面外观；见 BNF `spec.view_presentation_authority` 与 `semantic.shell_replacement_boundary.view_presentation`。

### 2.3 与 BNF 层的对应

| BNF 层 | 在本细分中的角色 |
|---|---|
| LAYER 1 DATA / LAYER 2 SEMANTIC / LAYER 3 BEHAVIOR / LAYER 4 POLYMORPH | 三层共用的可观察契约地板；中段替换必须全部忠实实现 |
| LAYER 5 SHELL REPLACEMENT CONTRACT | 定「换什么、留什么」、双挂载点与 `gate_shell_conformance` |
| LAYER 6 CLIENT RUNTIME CONTRACT | 定 runtime 接口/身份/生命周期表面与 `gate_runtime_conformance` |
| LAYER 7 REPLACEABLE RUNTIME CONTRACT | 定 runtime 内部细分、patch 目标身份与 `gate_replaceable_runtime_conformance`，并指定本文件为逐面规格 |

### 2.4 三层关系图

```mermaid
flowchart TD
  subgraph MOD[模块化底座 - 身份寻址点，必须复用]
    AB[ir.asset 资产束与 js_transpiler 包装]
    ML[odoo.define 模块加载与依赖作业]
    RG[registry category/add/get/UPDATE]
    PT[patch 工具与 services Resource]
    TH[模板注册与 QWeb 编译器寻址]
  end
  subgraph MID[可替换 runtime 中段 - 其它技术可实现]
    AC[action 派发与动作栈]
    RT[router 与 URL 状态]
    VW[view service / View / Controller / Renderer]
    FD[fields / Record / formatters]
    SE[search / panel / favorites]
    SV[dialog / error / command / ORM 服务]
  end
  subgraph SH[shell 表面 - 可替换]
    WB[WebClient 根组件与 NavBar]
    DF[dialog framing / theming / layout]
  end
  MOD --> MID
  MID --> SH
  RG --> AC
  RG --> VW
  PT --> FD
  TH --> VW
  ML --> AC
```

图中每条边对应 §3/§4 已登记的寻址点或消费关系；图为正文索引，不新增源码事实。

---

## 3. 模块化底座（必须复用）

| 契约 | 必须保持的可观察要求 | 原生证据 | 规格锚点 |
|---|---|---|---|
| 后端页面与资产束入口 | 引导页只调用一个资产束入口，`web.assets_web` 的 `main.js` 启动原生 WebClient；`ir.asset` 的 include/prepend/append/replace 决定束内容 | `addons/web/__manifest__.py:141-145`、`addons/web/static/src/main.js:1-10`、`addons/web/controllers/home.py:49-105`、`odoo/addons/base/models/ir_asset.py:111-112,146,181-183,203-205`、`odoo/addons/base/models/assetsbundle.py:351-380,426-465,467-520` | C1/C2/C3/C9/K14/K20；LAYER 7 `module_substrate.asset_bundles` |
| `odoo.define` 包装与模块系统 | `js_transpiler.py` 把模块源码包装成 `odoo.define`；`define(name, deps, factory, lazy)` 校验类型、忽略重复名、按依赖就绪顺序执行工厂并派发 `module-started`，`odoo.loader` 暴露失败集合 | `odoo/tools/js_transpiler.py:98-106`、`addons/web/static/src/module_loader.js:47-70,217-248` | C9/K20；LAYER 7 `module_substrate.module_loader` |
| registry 寻址面 | `category` 惰性子注册表；`add` 校验 schema（仅 debug）、sequence 默认 50、`force` 决定替换或 `DuplicatedKeyError`；`get` 缺失抛 `KeyNotFoundError`；`getAll/getEntries` 按 sequence 排序并缓存；UPDATE 触发重算 | `addons/web/static/src/core/registry.js:60-205`、`core/registry_hook.js:3-25`、`@types/registries/registries.d.ts:83-103` | C6/K01–K39；LAYER 6 `runtime_interface.registry`；LAYER 7 `module_substrate.registry` |
| `patch` 工具 | `@web/core/utils/patch` 原地改写被 import 的类/原型；模块代码以对象引用为寻址点 | `addons/web/static/src/core/utils/patch.js:71`、`addons/google_calendar/static/src/views/google_calendar/google_calendar_controller.js:2-10` | K21/K37；LAYER 5 `extension_mount.modify_mount` |
| `services` 容器与 `useService` | `services` 为 `new Resource({ name: "services", validation: t.constructor(Plugin) })`；`useService` 从 `env.services` 取值，缺失抛 `Service ... is not available` | `core/services.js:1-10`、`core/utils/hooks.js:157-175`、`env.js:32-45,100-118` | C5/K02；LAYER 6 `runtime_interface.services` |
| 模板注册与编译器寻址 | `getTemplate`/`registerTemplate`/`registerTemplateExtension` 处理 `t-inherit` 与 blockId 分组；`registerTemplateProcessor`/`setUrlFilters` 提供编译期挂钩；编译器指令白名单为开放域 | `core/templates.js:38-77,143-229`、`views/view_compiler.js:195` | C10/K16/K21；LAYER 7 `module_substrate.template_hooks` |
| 生命周期时序 | load（束求值、import 解析）→ register（registry.add 早于消费）→ consume（useService/usePlugin/get）→ mutate（patch 早于实例化），`should` 级排序辅助 | `core/registry.js:77`、`core/utils/patch.js:71`、`core/utils/hooks.js:157-163`、`core/orm_plugin.js:413-433` | LAYER 6 `data.runtime_lifecycle`、`semantic.runtime_lifecycle_interpretation` |

底座是**寻址点集合**，不是「必须用 OWL 实现」：依 `specification_goal` / `no_framework_mandate`，其它技术可以提供同一寻址点的兼容实现，但不得替换、移除或重标识它们（LAYER 7 `module_substrate.rule`、LAYER 6 `behavior.preserve_runtime_identity`）。

---

## 4. 可替换中段的完整契约清单

下表是本文件的核心规格：每一面给出**必须实现的可观察契约**、**证据**、**既有规格锚点**与**验收门禁**。锚点均为已登记的编号域或 BNF 块，行号均来自既有文档；门禁状态照实登记，静态门禁通过不等于实机验收通过。

### 4.1 env、服务实例与会话

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `mountComponent` 创建 env、以 `plugins: services` 装配 OWL `App`、等待插件就绪、挂载根组件并写 `odoo.__WOWL_DEBUG__`；`makeEnv` 为 Proxy，`REMOVED_KEYS` 对已迁移键抛错 | `env.js:32-45,100-118`、`start.js:27-66`、`core/services.js:1-10` | C5/K02；LAYER 6 `provide_runtime_interface` | 组件桩冒烟、`WEB_CLIENT_READY` 静态断言；`doc/webclient-next-spec.md` §13 |
| 服务插件双通道：`ActionPlugin`/`DialogPlugin` 注册进 `services` Resource，旧 `registry.category("services")` 仍保留 `action`/`dialog` 服务名 | `webclient/actions/action_plugin.js:1981-2017`、`core/dialog/dialog_plugin.js:29-132` | C5/K02/K34；LAYER 6 `runtime_interface.services` | 复用接线断言、纯向量 |
| Framework 插件机制：`services` 为 `new Resource({ name: "services", validation: t.constructor(Plugin) })`；Plugin 子类声明 `static id`/`static sequence`、`setup()`、可选 `static scoped()`；PluginManager 按 sequence 升序启动（默认 50），`usePlugin` 返回 scoped 视图、`providePlugins` 为子树注入；legacy service 别名 `start()` 返回 `usePlugin(...)` 保持两条消费路径同一状态 | `core/services.js:1-10`、`lib/owl/owl.d.ts:312-384`、`lib/owl/owl.js:1434-1470,1553,4938`、`owl2/owl3_compatibility_layer.js:147,296` | `data.plugin_service_resource`、`semantic.plugin_service_resolution`、`behavior.resolve_plugin_service` | 身份/sequence 排序/scoped 视图静态断言 |
| 会话能力由 `session_info` 的 flags/groups 派生，`has_group`/`has_access` 为能力查询且结果直接门禁控件 | `data.session_info`、`semantic.session_capability_resolution`、`behavior.apply_session_capabilities`、`behavior.gate_by_access_query`、C 索引 C2/C3 | `data.access_query_result`、`semantic.access_query_interpretation` | 离线向量 + 静态接线断言 |

### 4.2 action 派发与动作栈

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `doAction` 分派 `act_url`/`act_window`/`act_window_close`/`client`/`server`/`report`，未知类型走 `action_handlers.get(type, null)`，无 `*` 通配 | `webclient/actions/action_plugin.js:1541-1595` | C7/K04；`behavior.action_dispatch`、`behavior.resolve_action_request` | `test_web_extensions_pure.mjs` 向量、app 冒烟；差异登记见审计 D03 |
| `ACTION_MANAGER:UPDATE` 的 `{id, Component, componentProps, fullscreen}` 驱动 `ActionContainer` 动态挂载，空 detail 清场；`ACTION_MANAGER:UI-UPDATED` 驱动全屏态 | `action_plugin.js:927-1081,1020,1059,1184,1206`、`webclient/actions/action_container.js:9-25` | K01/K01b/K34；`data.action_act_window`、`behavior.honor_target` | `admitActionManagerUpdate` 向量、接线断言 |
| client action 可为 Component 或函数；`extractProps`/`displayName`/`target`/`path`，`action.path \|\|= clientAction.path`，标准 props 七键 | `action_plugin.js:101-109,1370-1397` | C7/K03/K35；`polymorph.action_component` | 纯向量 + app 冒烟 |
| `doActionButton`：`special` → `act_window_close`；`object` → `/web/dataset/call_button/${resModel}/${name}`；`action` → `_loadAction`；上下文合并顺序 `makeContext([currentCtx, buttonContext, activeCtx, action.context])`；`close`/`effect`/缺 `type` 抛错 | `action_plugin.js:1595-1735` | K03/K34；`behavior.dispatch_object_button_result`、`data.call_button_result` | 纯向量 + 实机待验 |
| 内置 client action `reload_context`/`reload`/`soft_reload`/`home`/`display_notification`/`display_exception` 的各自行为 | `webclient/actions/client_actions.js:9-105` | C7/K03；`data.action_load_result`、`behavior.execute_server_action` | 既有向量 |
| `target: "new"` 走 `ActionDialog`，`DIALOG_SIZES` 映射、`onClose` 承接、关闭时先 `await onClose?.(closeParams)`；`Dialog` 的 props/size/slots 契约 | `action_plugin.js:121-126,342-351,692,764-785,927-1143,1523-1528`、`webclient/actions/action_dialog.js:7-30`、`webclient/actions/action_dialog.xml:4-21`、`core/dialog/dialog.js:40-65` | C7/K03/K34；`behavior.honor_target` | 静态向量 + 实机待验 |
| 面包屑名称按批 `display_name` 解析，取不到即丢弃控制器 | `data.action_breadcrumbs_result`、`behavior.build_breadcrumb_names` | C7；审计 M 域 | 离线向量 |

### 4.3 路由与 URL 状态

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `PATH_KEYS` 为 `resId`/`action`/`active_id`/`model`；`stateToUrl`/`urlToState` 双向转换、`actionStack` 逐段映射路径；push/replace 防抖并作历史标题补偿 | `core/browser/router.js:10,126,176,278,384-396,446-462` | C7/K35/K36；`behavior.share_and_restore_search` | 向量 + 接线断言 |
| `makeState` 以 `action.path \|\| action.id`、否则 `tag`/`model` 组状态；`loadState` 先恢复虚拟控制器栈再 `doAction`；`_getActionParams` 先 `contains` 再 `getEntries().find(path)` 反查 | `action_plugin.js:544-578,1865-1882,1906-1930` | K35/K36；审计 M；`semantic.action_mode_resolution` | 纯向量（M 域完整往返登记为边界） |
| 启动时 `odoo.info`/`odoo.isReady`、`RPCCache` 安装（安全上下文 + `browser_cache_secret`）、body class 按 RTL/superuser/debug/touch 追加 | `start.js:27-66`、`core/browser/router.js:278-295` | C4；`data.action_context_keys` | 28/28 纯向量 + boot 冒烟 7/7 |

### 4.4 view service、`get_views` 与描述符

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `get_views(views, options)` 返回 `{ views, models }`；`options` 支持 `toolbar`/`load_filters`/`action_id`/`embedded_*`，`context` 仅保留 `lang` 与 `*_view_ref`；`toolbar`→`actionMenus`、`filters`→`irFilters` | `odoo/addons/base/models/ir_ui_view.py:2931-3001`、`views/view_service.js:45-125` | C8/K06；`data.get_views_result`、`data.get_views_options`、`data.view_description`、`behavior.render_get_views` | 离线向量 + 实机 `get_views` 抽样（native §12 第 7 条） |
| `View` 的宽松 `useProps()`，`resModel`/`type` 必填，`arch`/`fields`/`searchViewArch`/`searchViewFields` 成对；`setup` 注入 `keepLast`/`config` 与回调记录器 | `views/view.js:206-250` | C8；`polymorph.view_component` | 静态接线断言 + Hoot 套件（见 native §14 第 7 条） |
| 描述符解析：`js_class` 取 arch 属性 → `props.jsClass` → `type`；未注册按 `color_scheme` cookie 加载 lazy 束；`descr.props(viewProps, descr, env.config)` 三参调用；`WithSearch` 与 `standardViewProps` 键 | `views/view.js:351-449`、`views/view.xml:4-8`、`views/standard_view_props.js:3-26`、`@types/registries/views_registry.d.ts:25-36` | C8/K06/K13/K31/K32；`behavior.resolve_view_stack`、`semantic.view_type_resolution` | `test_web_views_pure.mjs`、接线断言；L 域子 env/`ArchParser` 为边界 |
| 动作的 domain/context/resId 施加与视图切换时的上下文传递；视图类型成员资格由 `session.view_info` 解析且为开放域，不得写成闭集 | `odoo-webclient-spec.bnf` `behavior.apply_domain_context_resid`、`behavior.resolve_view_type`、`semantic.view_type_resolution`、`data.view_type_domain` | C7/C8；`invariant.normativity.no_closed_view_type_enum` | 离线向量 + 静态接线断言 |
| arch 的 `limit`/`countLimit`/`groupsLimit` 与归档（`archivable`）语义、活动/非活动切换的边界 | `views/list/list_arch_parser.js:232-273`、`views/kanban/kanban_arch_parser.js:7-134`、`behavior.archive_and_limits` | C8；审计 D 域 | 离线向量 |
| arch 根 `activeActions`（`edit`/`create`/`delete` 缺省 `true`，派生 `duplicate`）与 list/form 控制器 `readonly`/`mode`/`editable`/`multiEdit`/`openFormView`；原生 arch 无 `edit_mode` | `views/utils.js:160-170`、`views/form/form_arch_parser.js:8-50`、`views/list/list_arch_parser.js:232-273`、`views/list/list_controller.js:60,82-83,234`、`views/form/form_controller.js:133,140-141,395` | `semantic.active_actions`、`semantic.editable_arch`、`behavior.resolve_active_actions_by_container` | 纯向量 + 实机采样 |

### 4.5 字段、Record、格式化与视图多态

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `getFieldFromRegistry` 前缀链 `[jsClass, viewType, ""]`，`widget` 优先（不匹配 `supportedTypes` 只 warn 不回落），未命中回落 `fieldType`，最终 `DefaultField`；`viewType` 由各 arch parser 传入 | `views/fields/field.js:17,66-77,115-137,222-229`、`views/form/form_arch_parser.js:19`、`views/list/list_arch_parser.js:24`、`views/card/card_arch_parser.js:23-29` | C8/K07/K15；`polymorph.field_component`、`semantic.field_type_to_widget_family`、`behavior.field_value_rendering` | `test_web_extensions_pure.mjs` + 实机采样 |
| 原生字段组件 props `{ id?, name, readonly?, record }`，`record` 为关系模型 `Record`；组件直接读 `record.data[name]`、`record.fields[name]`、`isFieldTranslatable`、`record.model` | `views/fields/standard_field_props.js:11-16`、`views/fields/char/char_field.js:42-59`、`selection_field.js:26-29,72-96`、`x2many_field.js:48,109,118,153`、`field.js:150,363,409,438-439,483` | K07/K15；`polymorph.record_component`、`behavior.inline_editing` | Hoot 套件中原生字段组件执行（native §14 第 7 条）；替换方 `RecordField` 不声称方法等价 |
| `formatters` 20 个 `format*` 函数与 22 个注册键，`extractOptions` 与 `get(field.type, …)` 消费链 | `views/fields/formatters.js:30-544`、`views/utils.js:144` | K30；`behavior.field_value_rendering` | 准入 + 格式化向量 |
| 字段可见性/可编辑性、`readonly`/`required`/`groups`、动态表达式与行内编辑 | `data.field_metadata`、`semantic.readonly_required_groups`、`semantic.dynamic_expression`、`behavior.field_visibility_and_editability`、`behavior.inline_editing` | C8/K15 | 离线向量 |
| 视图容纳维度 standalone/embedded/dialog/inline；嵌入视图的上下文传播、模式选择与子动作分派 | `data.embedded_view_spec`、`data.subview_flags`、`semantic.view_containment`、`semantic.embedded_context_propagation`、`behavior.render_embedded_view`、`behavior.open_embedded_record`、`behavior.dispatch_embedded_action` | 审计 L 域；`polymorph.view_component` | 离线向量 + 静态接线断言 |

### 4.6 模板、QWeb 与 arch 编译

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `t-inherit`/`t-inherit-mode` 扩展合并、递归取父模板、`getTemplate` 缓存与 `registerTemplate` 同名不同源拒绝 | `core/templates.js:38-77,143-229` | C10/K21；`behavior.compile_arch_templates` | 模板表达式/成员审计、`node --check` |
| QWeb 指令集为开放域（以当前编译器白名单为准）、`t-name` 模板收集、`t-call` 解析、card/kanban 模板编译与 `menu` 键判定、form arch 编译为 ONE 模板 | `views/view_compiler.js:195`、`views/card/card_arch_parser.js:10,18,58`、`views/card/card_renderer.js:103-105`、`views/kanban/kanban_record.js:24,88`、`views/kanban/kanban_arch_parser.js:7-134` | `data.qweb_directive_set`、`data.compiled_template`、`data.qweb_template_host`、`data.arch_form_template`、`semantic.qweb_directive_interpretation`、`semantic.t_call_resolution`、`semantic.card_template_resolution`、`semantic.form_arch_as_template`；K16/K21 | 模板审计 + 向量；`form_compilers`/`FormCompiler.prototype` patch 在当前 addon 为 L3 边界（K16/K21） |

| form arch 整份编译为单一模板、card 记录渲染与字段降级：缺模板/字段时按已登记规则降级而不静默丢面 | `views/card/card_renderer.js:103-105`、`views/kanban/kanban_record.js:24,88` | `behavior.compile_form_arch_template`、`behavior.render_card_record`、`behavior.degrade_card_field`、`semantic.card_template_resolution`、`form_arch_distinct`（normativity） | 模板审计 + 降级向量 |

### 4.7 search、面板与收藏

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| 从 arch/动态过滤器/`ir.filters` 构建 search items，稳定 id/groupId/groupNumber；有导出 state 则恢复，否则应用 URL 共享过滤器或默认值 | `doc/odoo-webclient-native-spec.md` §14、`odoo-webclient-spec.bnf` `behavior.build_search_state` | `data.search_view_result`、`data.search_query_state`、`data.search_item`、`data.ir_filter_record` | 离线向量 + `/web/tests` Hoot（见 native §14 第 7 条） |
| `search_default_<name>` 从全局 context 抽到 `searchDefaults` 并从转发 context 移除；`isDefault` 项按类型激活；默认收藏 > 默认过滤器，`defaultRank` 升序 | `odoo-webclient-spec.bnf` `semantic.search_default_activation`、`data.action_context_keys` | `semantic.search_default_activation`、`semantic.search_favorite_scope`、`behavior.toggle_search_filter`、`behavior.manage_favorites` | 离线向量 + Hoot |
| 域合成、facet 贡献、search panel 范围、菜单分派（compare 为扩展项）、URL 共享与失败回退 | `odoo-webclient-spec.bnf` `search_functions` 覆盖项 | `semantic.search_domain_composition`、`semantic.search_facet_contribution`、`semantic.search_panel_scope`、`behavior.compose_search_output`、`behavior.render_search_panel`、`behavior.dispatch_search_menu`、`semantic.search_url_sharing` | 离线向量 + Hoot；`open_domains` 不得写成闭集 |

### 4.8 dialog、notification、error、command 与 bus

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `DialogPlugin` 经 `overlay.add(DialogWrapper, ...)` 注入 `subEnv = { id, close, isActive }`，`onClose` 只执行一次；`add()` 校验 `DialogOptionSchema` 返回 `remove`；`useOwnedDialogs` 卸载时自动关闭。dialog 以 LIFO 栈 + `deactivate`/`modal-open` 管理，退栈时恢复顶层并清空 body class | `core/dialog/dialog_plugin.js:29-132`、`core/utils/hooks.js:232-249` | K34；`data.user_feedback_payload`、`behavior.emit_user_feedback` | 纯向量 + Hoot |
| `NotificationPlugin.add(message, options)` 返回 `closeFn`、相同 message 去重、经内部 `notifications` Resource 承载；dialog/notification 均双注册（Plugin 类 + legacy service 别名 `start()` 返回 `usePlugin(...)`）；语义属 runtime 不可替换，视觉框架归 shell_surface | `core/notifications/notification_plugin.js:24-101`、`core/dialog/dialog_plugin.js:121-132` | `data.user_feedback_payload`、`semantic.user_feedback_dispatch`、`behavior.emit_user_feedback` | 双消费路径向量 + 去重/栈序断言 |
| `error_handlers`/`error_dialogs` 按异常类型分派并选对话框；`MainComponentsContainer` 出错组件移除后异步重抛 | `core/errors/error_handlers.js:26-28`、`core/main_components_container.js:8-46` | K22/K23；`data.error_dispatch_payload`、`behavior.dispatch_error` | 准入 + 顺序向量；接线断言 |
| 命令面板的 `command_categories`/`command_provider`/`command_setup` 消费 | `core/commands/command_service.js:37-39,260` | K17；`data.registry` 类别面 | 差异登记与自有宿主向量 |
| 跨模块 bus 事件面（**事件名开放集**）：`GlobalBusPlugin.bus` 为单例 `EventBus`，可由 `bus` config 注入；`EnvBusBridgePlugin`（sequence=1）令 `env.bus` 与全局 bus 同一对象；`useBus` 在 `onMounted` 订阅、`onWillUnmount` 退订。典型事件 `ACTION_MANAGER:UPDATE`/`UI-UPDATED`、`WEB_CLIENT_READY`、`WEBCLIENT:LOAD_DEFAULT_APP`、`RPC:RESPONSE`、`mail.message/delete` 等，模块可新增事件名无需改契约；脏表单守卫任一 `false` 即否决切换 | `core/global_bus_plugin.js:1-25`、`core/utils/hooks.js:111-115`、`action_plugin.js:94-99,1375-1378` | K33/K34；`data.event_bus_payload`、`semantic.event_bus_dispatch`、`behavior.subscribe_event_bus` | 开放集准入 + 订阅生命周期接线断言 |

### 4.9 ORM、CRUD 与后端载荷

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `orm` 服务 async 方法集完整（含 `nameGet`，且不同于后端 `name_get`）；调用可缓存/重试语义依已登记契约 | `core/orm_plugin.js:413-433` | LAYER 6 `runtime_interface.orm`、`runtime_interface_interpretation` | 签名向量 + 实机 ORM 往返抽样 |
| CRUD、`onchange`（只 `value`/`warning`，无 domain 键）、`has_group`/`has_access`、关系标签以 `display_name` 为准、聚合 arch（graph/pivot）、calendar arch | `odoo-webclient-spec.bnf` `invariant.coverage.backend_payloads` | `behavior.execute_orm_crud`、`apply_onchange_result`、`gate_by_access_query`、`resolve_relation_label`、`render_aggregate_view`、`render_calendar_view` | 离线向量 + 实机 `get_views`/记录读写抽样 |
| 动作类后端载荷：`action_load_result`、`action_run_result`、`action_breadcrumbs_result`、`call_button_result` 的字典解释与分派 | 同上 `backend_payloads` | `behavior.resolve_action_request`、`execute_server_action`、`build_breadcrumb_names`、`dispatch_object_button_result` | 离线向量 + 门禁矩阵 |
| 边界级载荷：`export_payload`、`currency_rate_payload`、`domain_validation_result`、`translation_payload`、`field_translation_payload` 须登记但不作为硬视图义务 | 同上 `backend_payloads`、`semantic.translation_payload_interpretation` | `behavior.export_data_selection`、`apply_currency_rates`、`validate_domain_expression`、`apply_translations`、`edit_field_translation` | 边界声明 + 静态断言防误称已实现 |

### 4.10 菜单、翻译、用户偏好与公司切换

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| `/web/webclient/load_menus` 为 `auth='user'` GET，返回 `no-store` JSON，菜单树按 id 寻址、`appID`/`actionID`、IndexedDB 缓存 | `addons/web/controllers/home.py:87-105`、`odoo-webclient-spec.bnf` `data.menu_payload` | `semantic.menu_payload_interpretation`、`behavior.build_menu_state` | 离线向量 + 实机页面抽样 |
| 用户菜单项顺序、`preferencesItem()` 调 `orm.call("res.users", "action_get")` 后 `doAction`；服务端 `action_get`/`preference_save`/改密向导合约 | `webclient/user_menu/user_menu_items.js:65-80,148-156`、`odoo/addons/base/models/res_users.py:764-766,1051-1068` | K11/K34；`data.action_load_result` | 向量 + 实机待验 |
| 翻译载荷为 boundary 级，i18n 交付与 hash 失效登记但不作硬客户端义务 | `semantic.translation_payload_interpretation`、`invariant.normativity.translation_is_boundary` | K17/K30 附近差异登记 | 边界声明 |

### 4.11 生命周期、失败语义与版本敏感项

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| load→register→consume→mutate 的 `should` 级排序：register 早于 consume，patch 早于实例化 | `core/registry.js:77`、`core/utils/patch.js:71`、`core/orm_plugin.js:413-433` | `data.runtime_lifecycle`、`semantic.runtime_lifecycle_interpretation`、`behavior.gate_runtime_conformance` | 排序向量（合取门禁之一） |
| 失败语义：`KeyNotFoundError`/`DuplicatedKeyError`、schema 仅 debug 校验、`AssetsLoadingError` 与 3 次/5s+2.5s 重试、`_updateUI` 挂载失败回退、非安全上下文只记日志 | `doc/odoo-webclient-native-spec.md` §14 第 1–4 条 | `behavior.gate_runtime_conformance`、`data.action_context_keys` | 离线向量 + 静态断言 |
| 版本敏感：基线为当前 HEAD；`formView` 描述符的 `buttonDialogTemplate` 与旧 `readonly` 派生的引入/移除只作历史记录；原生 arch 无 `edit_mode`；`view_type` 集合由 `session.view_info` 决定且为开放域 | `doc/odoo-webclient-native-spec.md` §14 第 5 条、`data.view_type_domain` | `invariant.normativity.no_closed_view_type_enum`、`form_arch_distinct`、`extensibility` | 静态向量 + 新版本需重取证 |

### 4.12 多态维度与契约组合

| 必须实现的可观察契约 | 证据 | 规格锚点 | 验收门禁 |
|---|---|---|---|
| 多态以正交维度（containment/select/state/value/access）表达，不得用「类型 × 容器 × 状态」枚举组合表；8 个 subject 各有块，维度词汇由框架块统一定义 | `odoo-webclient-spec.bnf` `polymorph_framework` 与 `invariant.normativity.dimension_vocabulary` / `no_combination_table` | `polymorph.field_component`、`polymorph.view_component`、`polymorph.action_component`、`polymorph.button_component`、`polymorph.menu_component`、`polymorph.widget_component`、`polymorph.record_component`、`polymorph.search_component` | `verify_ows_spec_dsl.py` 的维度/计数断言 |
| 按钮、菜单、widget、search 四类主体沿同一维度词汇给出准入、状态与访问面；`view`/`action`/`field`/`record` 见 §4.2/§4.4/§4.5 | 同上 8 个 polymorph 块 | C7/C8、K01–K39、`invariant.coverage.polymorphic_subjects` | 离线向量 + 接线静态断言 |

---

## 5. patch 目标身份契约（完全兼容的关键）

依 `data.patch_target_identity`、`semantic.patch_identity_interpretation` 与 `invariant.normativity.patch_target_identity_required`，可替换中段由非 OWL 技术实现时，**必须**提供下列身份面：

| 身份面 | 契约要求 | 证据 |
|---|---|---|
| `import_symbol` | 模块代码 import 的符号解析到一个可 patch 的对象；路径与导出名保持寻址一致 | `core/utils/patch.js:71`、`@types/registries/registries.d.ts:83-103` |
| `patched_object` | `patch(Class.prototype, ...)` 改写的对象，就是之后被实例化并渲染的对象；不接受同名 look-alike 或新键下的等价实现 | `addons/google_calendar/static/src/views/google_calendar/google_calendar_controller.js:2-10`、`addons/sale/static/src/js/sale_product_field/sale_product_field.js:115-134` |
| `class_identity` | 原生 view/field/controller 类在换宿主后仍保持寻址身份，模块 `patch` 目标不失效 | `views/view.js:94-101`、`views/fields/field.js:115-136`、`core/utils/patch.js:71` |
| `service_identity` | `useService(name)` 解析到同一服务实例 | `core/utils/hooks.js:157-163` |

**当前差距（照实登记）**：`doc/webclient-next-spec.md` §1.8 说明现有实现用三条 `("remove", ...)` glob 物理移除 `web/static/src/{webclient,views,search}/**/*`，并以自有 form/list/kanban 与 shell-only 契约模块替代；这使「被 patch 的原生 view/field 类」身份不存在，`modify_mount` 只能靠 `component_overrides`/`view_extensions` 等 L3 替代通道承接（总规格 §9.4、§14.5 表 1，K21/K37）。因此当前状态**不构成** LAYER 7 意义的完全兼容；静态门禁通过或模块 bundle 可执行均不能填补该缺口（`substrate_fidelity_not_executability`）。

**规格必须补齐的交付物**（供后续实现与验收，不在本文件声称已实现）：
1. 逐 patch 目标的身份登记表（import 路径、导出符号、类对象、被渲染绑定点）；
2. 「被 patch 对象 == 被渲染对象」的静态接线断言与运行期绑定检查；
3. `patch` 早于实例化、`registry.add` 早于消费的生命周期门禁；
4. 覆盖 `append_mount` 与 `modify_mount` 的实机验收项与失败判定；
5. 与 `gate_replaceable_runtime_conformance` 的合取条件逐项对应。

---

## 6. 生命周期与替换规则

1. 允许替换的只有 `data.replaceable_runtime_middle` 的十类面与 LAYER 5 `shell_surface` 的四类表面；`data.module_substrate` 与 `data.patch_target_identity` 的寻址点不得替换或重标识。
2. 替换实现必须逐面满足 §4 的契约、LAYER 1–4 的 data/semantic/behavior/polymorph、LAYER 6 的 interface/identity/lifecycle 与 §5 的身份面；未完成任何一面即属「未成文/未验收」，不得计入兼容。
3. 框架内部机制（路由、启动、服务/registry 接线、模板、module loader、组件树内部）依 `no_engineering` 不在规格范围内；`specification_goal` 保证非 OWL 技术不受框架限制。
4. 版本变更须重新核对寻址点、patch 目标、接口签名与验收门禁；旧快照行为不得写成本基线规格。

---

## 7. 验收门禁与「完全兼容」判定

| 合取条件 | 规范性来源 | 当前证据状态 |
|---|---|---|
| LAYER 1–4 数据契约对齐 | `invariant.coverage`、65 data / 60 semantic / 55 behavior / 9 polymorph 块 | 规格成文；静态向量与接线断言已登记 |
| 模块化底座身份保真 | `data.module_substrate`、`behavior.implement_replaceable_middle` | 复用接线断言；跨框架实现未实机验收 |
| 中段契约完整覆盖 | 本文件 §4 十一类面 + 各 BNF/C/K/审计锚点 | 规格成文；实机验收未执行 |
| patch 目标身份保真 | `data.patch_target_identity`、§5 | **未达成**：物理移除导致 L3 边界（§5） |
| 双挂载点保真 | `data.extension_mount`、`behavior.preserve_extension_mounts` | append 基本保真；modify 未保真 |
| shell 边界 | `behavior.replace_shell_surface`、`gate_shell_conformance` | 换壳与数据契约部分静态收口 |
| runtime 表面 | `behavior.gate_runtime_conformance` | 接口/身份/生命周期静态门禁；实机未验收 |

既有验收手段：10 套无框架 mjs 纯向量、`test_web_vectors.py` 接线静态断言、`/web/tests` Hoot 套件（原生组件与 addon 套件结果见 `doc/odoo-webclient-native-spec.md` §14 第 7 条）。**全量实机验收仍未执行**；依 `behavior.gate_replaceable_runtime_conformance` 与 `invariant.normativity.replaceable_runtime_gate_conjunctive`，在七项同时成立前不得宣称「完全兼容 Odoo 模块的 client」。

---

## 8. 证据矩阵与文档关系

| 面 | 本文章节 | 主证据 | 规格锚点 |
|---|---|---|---|
| 三层细分与身份判据 | §2 | `core/utils/patch.js:71`、`core/registry.js:95`、`views/view.js:94-101` | LAYER 7 `runtime_subdivision_boundary`、LAYER 5/6 |
| 模块化底座 | §3 | `module_loader.js:47-70,217-248`、`core/registry.js:60-205`、`core/services.js:1-10`、`core/templates.js:38-229` | C1/C2/C5/C6/C9/C10、K02/K14/K20/K21 |
| action / router | §4.2/§4.3 | `action_plugin.js:154-190,544-578,1541-1735,1906-1930`、`router.js:10-462` | C4/C7、K01/K01b/K03/K04/K05/K34/K35/K36、审计 D/M |
| view / field / template | §4.4–§4.6 | `view_service.js:45-125`、`view.js:206-449`、`field.js:115-137,222-229`、`formatters.js:30-544`、`templates.js:38-229` | C8/C10、K06/K07/K13/K15/K16/K30/K31/K32、审计 L |
| search / dialog / bus | §4.7/§4.8 | `core/dialog/dialog_plugin.js:29-132`、`core/errors/error_handlers.js:26-28`、`core/commands/command_service.js:37-39,260` | K17/K22/K23/K30/K33/K34、`search_functions` |
| ORM / 后端载荷 | §4.9 | `core/orm_plugin.js:413-433`、`ir_ui_view.py:2931-3001` | `backend_payloads`、C8 |
| 菜单 / 偏好 / 翻译 | §4.10 | `controllers/home.py:87-105`、`user_menu_items.js:65-80,148-156`、`res_users.py:764-766,1051-1068` | K11/K17/K34、C2/C3 |
| patch 目标身份 | §5 | `core/utils/patch.js:71`、`views/view.js:94-101`、`views/fields/field.js:115-136`、`google_calendar_controller.js:2-10` | K21/K37、`patch_target_identity` |
| 门禁与差距 | §7/§9 | `doc/webclient-next-spec.md` §1.8/§13.4/§14.2、native §14 第 7 条 | `gate_replaceable_runtime_conformance`、全部实机验收项 |

---

## 9. 差距与待办登记（规格成文 ≠ 已实现）

1. §5 的 patch 目标身份登记表、绑定断言与实机验收项尚无实现；当前 addon 的物理移除路径是 L3 边界，不得据此宣称完全兼容。
2. §4 各面的实机层验收未成体系：全量实机验收未执行，Hoot 结果只证明原生组件在测试束中可执行。
3. `form_compilers` / `FormCompiler.prototype` patch、`view/field` 类身份、部分 bus 事件（K16/K21/K33/K37）仍以边界声明与替代通道承接，需按 §5 逐项收口或明确登记为非目标。
4. 跨框架实现（非 OWL）的寻址点兼容层、接口签名与生命周期门禁均属后续工程范围，本文件只定义规格与验收口径。
5. 新 Odoo 版本须按 §6 第 4 条重新取证；任何新增契约面须同步本文件 §4/§8、`odoo-webclient-spec.bnf` 的对应块与 `verify_ows_spec_dsl.py` 断言，并沿用既有编号域，不新建重复 ID。

---

## 10. BNF 契约块覆盖索引（完整性判定）

> 本文件不重写 `odoo-webclient-spec.bnf` 各块的规范性文本；本节给出**逐块落点**：每个块必须登记到本文件的某一面（§1–§2 判据与总览 / §3 底座 / §4 中段各面 / §5 身份 / §6 规则 / §7 门禁），并由 §8 证据矩阵与相应门禁承接。`verify_ows_spec_dsl.py` 校验本文件对每个块名均有登记；未登记块即「未成文契约面」，依 `replacement_needs_full_spec` 不得计入兼容。

### 10.1 data（65 块）

- §2 总览/判据：`arch_form`、`event_bus_payload`、`module_substrate`、`onchange_result`、`patch_target_identity`、`plugin_service_resource`、`relation_label`、`replaceable_runtime_middle`、`runtime_identity`、`runtime_interface`、`runtime_substrate`、`shell_surface`（`plugin_service_resource` 细化 N6：Owl `services` Resource 容器 + Plugin 类契约 + PluginManager 生命周期 + usePlugin/providePlugins；`event_bus_payload` 细化 N7：GlobalBusPlugin 单例 EventBus + EnvBusBridgePlugin 桥接 + useBus 生命周期，二者均属 Framework 级基础设施与跨模块寻址面）
- §3：`asset_bundle_contract`、`extension_mount`、`module_loader_contract`、`runtime_lifecycle`
- §4.1：`access_query_result`、`session_info`、`version_info_payload`（startup `odoo.info`/`isEnterprise` 派生与 `/web/webclient/version_info` 探活；EE 版本标识见 `enterprise:web_enterprise/version.py:9`）
- §4.10：`menu_payload`
- §4.2：`action_act_window`、`action_breadcrumbs_result`、`action_load_result`、`action_type_union`、`action_views_ordering`、`call_button_result`
- §4.3：`action_context_keys`
- §4.4：`arch_list`、`custom_arch`、`get_views_options`、`get_views_result`、`view_description`、`view_descriptor`、`view_type_domain`、`view_type_family`
- §4.5：`arch_field_expression`、`embedded_view_spec`、`field_metadata`、`field_format_registry`、`subview_flags`（`field_format_registry` 为字段值→显示字符串的 formatters 注册表契约：22 键/20 导出函数，client 必须按字段类型解析格式化函数，属「正确表达 Odoo 功能与 UX」的必备语义）
- §4.6：`arch_card`、`arch_form_template`、`compiled_template`、`qweb_directive_set`、`qweb_template_host`
- §4.7：`arch_search`、`ir_filter_record`、`search_item`、`search_item_type_domain`、`search_menu_types`、`search_panel_section`、`search_query_state`、`search_view_result`
- §4.9：`action_run_result`、`arch_calendar`、`arch_graph`、`arch_pivot`、`currency_rate_payload`、`domain_validation_result`、`error_dispatch_payload`、`export_payload`、`field_translation_payload`、`orm_crud_payload`、`translation_payload`、`user_feedback_payload`（`error_dispatch_payload` 细化 N3：error_handlers/error_dialogs/error_notifications 注册表与 rpcErrorHandler 匹配键集，对应 WCR-EXT-001/002；`user_feedback_payload` 细化 N8：notification/dialog 双注册服务、add/close 签名、去重与 LIFO 栈，语义属 runtime 不可替换）

### 10.2 semantic（60 块）

- §2 总览/判据：`event_bus_dispatch`、`plugin_service_resolution`、`runtime_identity_interpretation`、`runtime_subdivision_boundary`、`shell_replacement_boundary`
- §3：`asset_bundle_interpretation`、`module_loader_interpretation`、`runtime_lifecycle_interpretation`
- §4.1：`access_query_interpretation`、`session_capability_resolution`
- §4.10：`field_translation_interpretation`、`menu_payload_interpretation`
- §4.2：`action_breadcrumbs_interpretation`、`action_load_interpretation`、`action_run_interpretation`、`action_target`、`action_view_mode`、`call_button_result_interpretation`、`sign_and_context`
- §4.3：`action_mode_resolution`
- §4.4：`active_actions`、`active_actions_in_embedded`、`editable_arch`、`view_type_resolution`
- §4.5：`dynamic_expression`、`embedded_context_propagation`、`embedded_view_mode_selection`、`field_type_to_widget_family`、`field_value_formatting`、`field_widget_override`、`readonly_required_groups`、`relation_and_selection`、`view_containment`（`field_value_formatting` 定义原始值→显示字符串规则：日期本地化、货币符号、digits 精度、selection 标签等；与 `data.field_format_registry` 配套，属 client 必遵守的 UX 表达语义）
- §4.6：`card_template_resolution`、`form_arch_as_template`、`qweb_directive_interpretation`、`qweb_template_host_resolution`、`t_call_resolution`
- §4.7：`search_default_activation`、`search_domain_composition`、`search_facet_contribution`、`search_favorite_scope`、`search_item_type_resolution`、`search_panel_scope`、`search_url_sharing`
- §4.9：`aggregate_arch_interpretation`、`calendar_arch_interpretation`、`crud_result_interpretation`、`currency_rate_interpretation`、`domain_validation_interpretation`、`error_dispatch_resolution`、`export_payload_interpretation`、`onchange_result_interpretation`、`relation_label_resolution`、`runtime_interface_interpretation`、`translation_payload_interpretation`、`user_feedback_dispatch`
- §5：`extension_mount_interpretation`、`patch_identity_interpretation`、`substrate_fidelity_interpretation`

### 10.3 behavior（55 块）

- §2 总览/判据：`gate_runtime_conformance`、`gate_shell_conformance`、`resolve_plugin_service`、`subscribe_event_bus`
- §1/§7 门禁定义：`gate_replaceable_runtime_conformance`
- §3：`preserve_bundle_and_loader`、`preserve_runtime_identity`
- §4.1：`apply_session_capabilities`、`gate_by_access_query`、`provide_runtime_interface`
- §4.10：`build_menu_state`
- §4.2：`action_dispatch`、`build_breadcrumb_names`、`dispatch_object_button_result`、`execute_server_action`、`honor_target`、`resolve_action_request`
- §4.3：`share_and_restore_search`
- §4.4：`apply_domain_context_resid`、`archive_and_limits`、`render_get_views`、`resolve_active_actions_by_container`、`resolve_view_stack`、`resolve_view_type`
- §4.5：`dispatch_embedded_action`、`field_value_rendering`、`field_visibility_and_editability`、`inline_editing`、`open_embedded_record`、`render_embedded_view`
- §4.6：`compile_arch_templates`、`compile_form_arch_template`、`degrade_card_field`、`render_card_record`
- §4.7：`build_search_state`、`compose_search_output`、`dispatch_search_menu`、`manage_favorites`、`render_search_panel`、`toggle_search_filter`
- §4.9：`apply_currency_rates`、`apply_onchange_result`、`apply_translations`、`dispatch_error`、`edit_field_translation`、`emit_user_feedback`、`execute_orm_crud`、`export_data_selection`、`render_aggregate_view`、`render_calendar_view`、`resolve_relation_label`、`validate_domain_expression`
- §7：`implement_replaceable_middle`、`preserve_extension_mounts`、`replace_shell_surface`

### 10.4 polymorph（9 块）

- §4.12：`button_component`、`menu_component`、`polymorph_framework`、`search_component`、`widget_component`
- §4.2：`action_component`
- §4.4：`view_component`
- §4.5：`field_component`、`record_component`

---

## 11. 扩展面分级契约（K01–K39）

> 本节由原 `doc/odoo-webclient-extension-spec.md` §1–§9 迁入，是该文件的唯一续存位置；K01–K39 的分级、契约表、验收面与门禁在此成文，原生侧的注册类别清单与计数口径见入口 `doc/odoo-webclient-native-spec.md` §13.1。§11.1–§11.9 与原文件 §1–§9 一一对应，跨文档引用一律按本节编号与 K ID，不改号。原文件是三步法第 1 步产物，规定业务模块（不限于 `account`、`mail`）对 webclient 的扩展中哪些是可观察契约、哪些是工程细节、哪些属明确边界；`mail`/`account` 只是两个代表样本，全模块清单见入口 §13.1，全模块验收面见 §11.6，分级补表见 §11.8。

> **验证口径**：源码取证 + 离线向量 + 静态接线断言 + 临时组件桩；2026-12-18 小目标已在真实 Odoo 20 实例上完成资产束编译与基础浏览器/bus 抽样（见入口 §14 第 7 条与 `doc/webclient-next-spec.md` §13.6，样式未达 UX、全量 实机验收未执行），**K01–K39 消费面仍以静态证据为主，不等于实机验收**。

### 11.1 契约与工程细节的区分

| 判定 | 定义 | 例子 |
|---|---|---|
| **契约** | 业务模块可以稳定依赖、第三方 addon 会复用的入口、事件、描述符形状、props、资产束名与调用顺序 | `registry.category("fields").add`、`ACTION_MANAGER:UPDATE`、`views` 描述符键、`standardFieldProps`、`web.assets_backend_lazy`、`web.assets_web_dark` |
| **工程细节** | Odoo 内部如何组织状态与渲染；替换实现可以不同但对外行为等价 | `controllerStack`、`_makeController`、`_updateUI`、`_computeStackIndex`、`WebClient` 组件本体、`FormCompiler` 的 QWeb→IR 编译过程 |
| **明确边界** | 需要实例化 Odoo 原类或复制其编译器/模板重编译才能生效；规格书显式声明不支持，并给出替代通道 | `patch()` 原型改写、`t-inherit-mode="extension"` 针对 Odoo 原模板、EE `web.assets_web` 的 `main.js` 替换 |

**「完全支持模块扩展」的验收定义**：所有 L1 契约在 `webclient_next` 内有**具名消费者**且准入有界；L2 契约有适配宿主；L3 边界有明确声明与替代通道，而不是静默丢弃。不以「能实例化 Odoo WebClient」为验收条件。

### 11.2 分级规则

| 级别 | 含义 | 门禁要求 |
|---|---|---|
| **L1** | 模块可见契约，替换客户端必须直接消费 | 纯准入函数 + 离线向量 + 具名消费者 + 接线静态断言 |
| **L2** | 语义等价/适配契约，允许用自有组件承载 | 适配函数或宿主 + 向量；写明与 Odoo 原生行为的差异 |
| **L3** | 明确不支持，或经声明式通道替代 | 规格书写明证据、原因与替代通道；静态断言保证不误称已实现 |

### 11.3 L1 契约表（已落地 K01–K21）

**编排口径**：§11.3–§11.5 是既有契约面；`EXTENSION_CONTRACTS` 现为 40 行（L1 27 / L2 6 / L3 7，第 2 步已完成），K22–K39 的级别、目标消费者与门禁统一列在 §11.8，全模块清单与判定规则在入口 §13.1.4/§13.1.5。

| ID | 契约（Odoo 证据） | 输入 → 输出 / 失败 | 消费者 | 门禁 |
|---|---|---|---|---|
| K01 | `ACTION_MANAGER:UPDATE` 的 `{id, Component, componentProps, fullscreen}`（`action_plugin.js:1020,1184,1206`；`action_container.js:9-25`） | 事件 detail → 准入后 info；非法 detail → null | `AppActionContainer` | `admitActionManagerUpdate` 向量 + 模板/组件桩 |
| K02 | `services` 类别条目经 `startServices` 启动（`env.js:32-43`、`core/services.js:7`、`legacy_service_starter.js:150`） | 注册表条目 → env 服务 | `boot()` / `mountComponent` | 契约表 + 复用接线断言 |
| K03 | `actions` 条目为 Component 或函数，`extractProps`/`path`/`target`（`registries.d.ts:15-19`、`action_plugin.js:1370-1397`） | 条目+动作 → `clientActionContract` | `NativeActionScreen` | `test_web_extensions_pure.mjs` 153/153 |
| K04 | `action_handlers` 按动作类型/`*` 短路；原生 `action_plugin.js:1569-1574` 只在未知类型的 default 分支按 `get(type)` 调用，本 addon 前置短路且支持 `*`，属已声明差异（审计 D03） | `getEntries()` → 有序 handlers | `App.executeOdooAction` | `test_web_extensions_pure.mjs` 153/153 + 接线断言 |
| K05 | `ir.actions.report handlers` 按序首个真值短路（`action_plugin.js:1422-1442`） | 条目 → handlers | `App.reportHandlerEntries` | 既有向量 |
| K06 | `views` 描述符键与 arch `js_class` 优先（`views_registry.d.ts:25-36`、`view.js:358-368`） | 描述符 → `admitViewDescriptor` / `viewSubType`；`descr.props(viewProps, descr, config)` 与 `ArchParser` 驱动 `archInfo` | `AppView.nativeViewDescriptor`/`descriptorViewProps`、`KanbanView.kanbanDescriptorProps` | `test_web_extensions_pure.mjs`（172/172）、`test_web_views_pure.mjs`（450/450）与实机采样（v5.302–v5.303） |
| K07 | `fields` 的 `js_class`、视图类型前缀、裸键顺序；widget 跨前缀优先再 type 跨前缀（`fields/field.js:115-136`） | 键列表 → 首个条目 | `fieldRegistryKeys`/`admitFieldEntry`、`RecordField.nativeComponent`、`AppView.nativeField` | `test_web_extensions_pure.mjs`（v5.302） |
| K08 | `view_widgets` 按 `name` 查组件（`widgets/widget.js:5,18-32`） | name → 组件 | `AppView.nativeWidget` | 既有向量 |
| K09 | `main_components` 条目响应式（`main_components_container.js`） | `useRegistry` 条目 → `t-component` | `RegistryComponents` | 既有 `admitNativeComponents` 向量 |
| K10 | `systray` 条目与 `isDisplayed(env)` | 条目 → 宿主条目 | `Systray.nativeItems` | 既有 `admitNativeSystray` 向量 |
| K11 | `user_menuitems` 工厂条目 | 条目 → 菜单项 | `UserMenu.nativeItems` | 既有 `admitNativeUserMenuItems` 向量 |
| K12 | `cogMenu` 的 `isDisplayed(env)` 与分组 | `getAll()` → 准入条目 | `CogMenu.loadRegistryItems` | `admitCogRegistry` 向量 |
| K13 | 视图 `js_class` 未命中时按配色加载 lazy 束（`view.js:362-366`） | 配色 → 束名；`loadBundle` 后重查 | `AppView.loadLazyViewBundle` | `lazyViewBundle` 向量 |
| K14 | 引导页 print/dark CSS-only 束调用（`webclient_templates.xml:298,302`） | 配色 → 调用表；`t-js="false"` 不执行原生 `main.js` | `views/webclient_bootstrap.xml` | `shellStyleBundles` 向量 + 接线断言 |
| K20 | 注册副作用早于 `boot()`（`js_transpiler.py:98-106`、`assetsbundle.py:426-465`） | 束顺序 → 注册就位 | `__manifest__.py` 的 `assets_web` include 顺序 | 既有 shell 接线断言 |

### 11.4 L2 适配契约（已落地）

| ID | 契约与差异 | 消费者 |
|---|---|---|
| K15 | `standardFieldProps = {name, record, readonly?, id?}`（`views/fields/standard_field_props.js:11`）与 `extractProps`。本 addon 没有 Odoo `Record`，`record` 由 WebClient Next `form` 适配对象承载，并额外提供 `field/form/value/env` 兼容键；不声称 `Record` 方法等价 | `RecordField.nativeProps` |
| K01b | `ACTION_MANAGER:UPDATE` 只承载 `Component`/`componentProps`，不复刻 `controllerStack`、breadcrumb/状态恢复与 `ACTION_MANAGER:UI-UPDATED` | `AppActionContainer` |

**当前态，不改写上表及更早快照（2026-12-20，K15 宿主补齐）**：K15 的字段组件挂载链在 account/sale 的 section-and-note 场景曾因两处被移除的 import 契约而中断——`section_and_note_one2many` → `product_label_section_and_note_field_o2m` → `sol_o2m` 依赖 `@web/views/fields/x2many/x2many_field` 与 `@web/views/list/list_renderer`（均在 `web/static/src/views/**`，被替换束移除）。本轮在 `web_native_view_contracts.js` 补这两个 `defineContract` 别名并提供安全空实现的 `X2ManyField`/`ListRenderer` 基类和 props 形状，使这三个字段描述符能完成求值并进入 `registry.category("fields")`；另在 `static/src/xml/web_list_renderer_stubs.xml` 补 `web.ListRenderer` 等父模板存根（manifest 中排在 `web.assets_backend` include 之前），使 account/sale 的 `t-inherit` 链成立。这些基类与模板不被 shell 挂载，渲染仍归 `One2ManyControl`（K15 的 `RecordField.nativeProps` 通道）；补齐的是「注册与继承不失败」，不声称原生 section/note 特殊 UI 已实机等价。`test_web_vectors.py` 增 3 条断言并负向验证。

**当前态，不改写上表及更早快照（2026-12-20，业务模块 OWL 组件本体宿主链）**：上条只做到「注册与继承不失败」；本轮把 account/sale 的组件本体真正挂载到替换 shell 的渲染路径，且不在 shell 内复写 section/note 语义。补齐的契约面如下（均为 K15 宿主范围内的有界投影，不新增 K ID）：

1. `RecordField.nativeFieldEntry()` 保留 registry 描述符，让模块自己的 `extractProps` 执行；原先 `admitFieldComponent()` 只返回 `Component`，丢掉描述符上的 `extractProps`。`fieldExtractProps(entry, props, dynamicInfo)` 转发第二参数，`nativeProps()` 在 `extractProps` **之前**构造 `staticInfo`（`attrs`/`options`/`views`/`viewMode`/`relatedFields`/`string`/`widget`）与 `dynamicInfo`（`context`/`domain`/`readonly`）。`web_form_meta.js` 的字段描述符新增有界 `attrs` 副本，否则 `sectionAndNoteFieldOne2Many.extractProps` 读不到 `attrs.aggregated_fields`。
2. `web.X2ManyField` 存根模板改用 OWL 的 `<ListRenderer .../>` 组件标签：`t-component="this.ListRenderer"` 解析的是实例属性，而 OWL 从 `constructor.components` 取组件，旧写法必抛 `TypeError`。`X2ManyField.components = { ListRenderer }` 与 `ListRenderer.components`（`Dropdown`/`DropdownItem`/`CheckBox`/`Field`/`Widget`/`Pager`/`ViewButton`）提供继承模板所需的可挂载子组件；这些子组件用 `useProps` 暴露 slot 与回调，模板以 `t-call-slot` 渲染 slot（`t-slot` 在 OWL 3 不渲染内容）。
3. `x2manyListModel()` 增 `model.bus`（`addEventListener`/`removeEventListener`/`dispatchEvent`），使模块 patch 的 `useBus(this.props.list.model.bus, "NEED_LOCAL_CHANGES", ...)` 可执行；`x2manyRecordContract()` 把 shell 行值投影为 x2many datapoint；`x2manyNativeProps()` 把扁平子视图列合成 `product_and_description` 列组，供模块的 `getSectionAndNoteColumns`/`isColumnGroupFieldVisible` 决定 section/note 行布局。
4. 存根 `web.ListRenderer.Rows`/`RecordRow` 改用原生动态钩子 `t-call="{{ this.constructor.rowsTemplate }}"` / `t-call="{{ this.constructor.recordRowTemplate }}"`，否则 `account.SectionAndNoteListRenderer.RecordRow` 与 `sale.ListRenderer.RecordRow` 被硬编码父模板跳过。

实机取证（Odoo 20 容器，含 `display_type = line_section/line_note` 的报价单）：`odoo.loader.failed` 为空；DOM 出现 `.o_field_x2many`、`.o_list_table`、`.o_section_and_note_list_view`、模块自身 `getRowClass()` 产出的 `o_is_line_section`/`o_is_line_note` 行类；section/note 名称由模块继承模板渲染；模块自身的行菜单渲染出 Add a line / Set Optional / Add a note / Save as Template / Duplicate。点击 Add a line 不产生新错误。

**边界（不声明等价）**：`x2manyListModel.onCommands` 未接 ORM 命令桥，点击 Add a line 不新增行；本项目只提供关系模型的最小投影，不实现原生 List/DataPoint 全契约；`active_id` 动作上下文与字段元数据 `Trailing tokens` 属被捕获的非阻塞异常，未在本轮处理。静态门禁：`test_web_extensions_pure.mjs` 197/197、`test_web_vectors.py` 267 checks、DSL 763 PASS/0 FAIL、11 份 XML well-formed、34 份 JS ESM parse、compileall 与 `git diff --check` 全绿。

**当前态，不改写上表及更早快照（2026-12-21，XML stub 合并）**：K15 宿主与后续目标模块闭包使用的原生 `web.*` 父模板已合并为单一 `static/src/xml/web_native_template_stubs.xml`。原 `web_list_renderer_stubs.xml` 的 7 个 list/x2many 父模板保留在文件前段，原 58 个字段/视图/搜索/日历父模板保留在后段，共 65 个 `t-name`，集合与相对顺序不变；manifest 只注册该 XML 一次，且仍排在 `web.assets_backend` include 之前。`test_web_vectors.py` 以「单文件、单次注册、list 父模板先于字段父模板、旧路径不存在」取代原双文件注册断言。该变更不改变 K15 或任何 L1/L2/L3 分级，也不改变本节上述实机证据与兼容边界；合并后实机回归通过：报价单 `action-373?id=6&view_type=form` 的 `odoo.loader.failed` 为 `{}`、控制台 error/warning 为 0，`o_is_line_section`/`o_is_line_note` 仍由模块组件本体渲染；stock `action-487`、purchase `action-640`、project `action-684`、hr `action-402` 列表视图错误数均为 0。

**当前态，不改写上表及更早快照（2026-12-21，JS stub 合并）**：K15 与目标模块闭包依赖的 shell-only 原生 stub JS 已合并为单一 `static/src/js/web_native_stubs.js`。五个旧模块（standard field props、formatters、relational utils、file handler、view contracts）按依赖顺序并入，manifest 只注册一次 stub JS，位置仍在 `web_native_compat_pure.js` 之后与 `web_start.js` 之前；纯判定模块 `web_native_compat_pure.js` 保持独立，不把 OWL 依赖带入离线测试。合并保留全部 alias 与导出集合：补全 `@web/views/fields/standard_field_props`，`@web/views/fields/formatters` / `relational_utils` 使用完整命名空间，重复 `FileUploader` 存根删除并由真实 file-upload 控件兑现。`test_web_vectors.py` 以单 JS、单次注册、旧路径不存在与 alias 存在断言取代原多文件断言（shell wiring 279→280，负向验证旧路径写回失败）。该变更不改变 K15 或任何 L1/L2/L3 分级，也不改变本节上述实机证据与兼容边界；合并后实机回归通过：报价单 `action-373?id=6&view_type=form` 的 `odoo.loader.failed` 为 `{}`、控制台 error/warning 为 0，discuss `action-138` 与 stock/purchase/project/hr/products 列表、crm/stock/project 看板抽查错误数均为 0。

### 11.5 L3 明确边界（已落地；分级修正见 §11.8）

| ID | 边界 | 证据 | 替代通道 |
|---|---|---|---|
| K16 | `form_compilers` 的 `{selector, fn}`（`form_compiler.js:21,52`；mail `chatter/web/form_compiler.js:44-52`）需要 QWeb→IR 编译器与对 `FormCompiler.prototype` 的 `patch`，本客户端不引入 | `addons/web/static/src/views/form/form_compiler.js`、`core/utils/patch.js:71` | `webclient_next.view_extensions` 扩展槽、`t-component` 动态组件 |
| K17 | `debug`/`command_provider`/`command_categories`/`command_setup`/`formatters` 由 Odoo 服务与 EE 命令面板消费；`formatters`(account `:434`) 只在 account 自有控件内查表 | `core/commands/command_service.js:38`、`webclient/menus/menu_providers.js:30` | 自有 `CommandPalette` 的 `resolveCommandQuery`/`orderCommands` |
| K18 | `mail.*`/`discuss.*` 自有类别由 mail Store/服务消费，不是 webclient 契约 | `addons/mail/static/src/**` | 无（模块内部） |
| K19 | `web_tour.tours`/`public_components` 只在测试资产束或公开组件容器中加载 | `web.assets_unit_tests`、`web.conditional_assets_tests` | 无（测试/公开页边界） |
| K21 | 对 Odoo 原类 `patch()`、对 `web.*` 原模板 `t-inherit-mode="extension"`、EE `web.assets_web` 的 `main.js` 替换 | `core/utils/patch.js:71`、`assetsbundle.py:467-520` | `webclient_next.component_overrides`、`assets_custom` 自有模板 |

### 11.6 验收面（不限于 `account` / `mail`）

**口径**：`mail`/`account` 是抽样验收点，不是验收面上界。按 §11.1 的验收定义，入口 §13.1.4 中每个 L1 类别都要有具名消费者与有界准入、L2 要有适配宿主、L3 要有声明与替代通道；全模块面按 §11.6 判定，逐条证据见 `doc/odoo-webclient-contract-audit.md` §5.3 J。

**`mail` 抽样**：`mail.action_discuss` 等 3 个 `actions` 条目经 `NativeActionScreen` 挂载；`mail.ChatHub` 等 `main_components` 与 systray 项由 `RegistryComponents`/`Systray` 响应式挂载；26 个服务由 `mountComponent` 启动；`store_service`/`upgrade_plugin` 的 `services.add` 不因替换入口失效；32 个字段与 10 个 view 描述符按前缀顺序准入；`views/web/activity/**` 经 lazy 束加载后 `activity` 视图描述符可见；`*.dark.scss` 与 `discuss_print.scss` 在 dark/print 束中输出。不验收 `chatter_compiler` 的 arch 改写与对 `Thread` 的 `patch`。

**`account` 抽样**：36 个字段、10 个 view 描述符、6 个 `view_widgets`、1 个 `actions` 与 `cogMenu` 条目按 L1 宿主消费；2 个服务由服务栈启动；`account/static/src/**/*.dark.scss` 在 dark 束中输出。不验收 `formatters` 在 account 自有列表控件之外的行为与对 `Record` 的 `patch`。

**全模块验收面（社区 + EE）**：抽样通过不等于验收通过。下表按证据族列出 `mail`/`account` 之外的模块，命中数按入口 §13.1.4 的类别调用点口径，契约 ID 与状态按 §11.8。

| 模块族 | 扩展证据（不限于） | 契约 ID / 级别 | 验收判据 |
|---|---|---|---|
| `project`/`project_todo`/`crm`/`hr_expense`/`hr_holidays` | `share_target_items` 6 个业务模块（J03/J22）、`kanban_examples`（`project`/`utm`，J05）、`addons/project/static/src/project_sharing/views/form/project_sharing_form_compiler.js:30,42`（J28）、`t-inherit web.*` 在 `project` 21 处（J26） | K24/K26 / L1；K16/K21/K37/K39 / L3 | 分享目标对话框与空看板示例需有界宿主；编译器与模板改写按边界声明，不误称实现 |
| `sale`/`sale_management`/`hr_timesheet`/`mrp`/`hr_attendance`/`mass_mailing`/`partner_autocomplete` | `formatters` 业务 12 处（J09）、`NEED_LOCAL_CHANGES` 与 `FORM-CONTROLLER:FORM-IN-DIALOG:ADD`/`REMOVE`（J24）、`patch(FormController)`（J25） | K30 / L1；K33 / L1；K21/K37 / L3 | 格式化链有界准入；事件名闭集由 `admitBusEvents` 订阅；原型改写不承载 |
| `hr_expense`/`lunch`/`crm`/`board`/`web_hierarchy` | `views` 额外键 `buttonTemplate`/`SearchModel`/`SearchPanel`/`ControlPanel`（J15）、3 个模块自定义 `props()`（审计 §5.4 L）、`CLEAR-CACHES`（J24） | K31 / L2；K32 / L1；K33 / L1 | 4 键准入与覆盖优先级向量；`props` 三参链、`archInfo`/标准 props 与 9 个 `ViewControllerHost` 挂载宿主已接，`useSubEnv({config})`/`ArchParser` 为显式边界 |
| `point_of_sale`/`website`/`website_cf_turnstile`/`survey` | `error_handlers` 业务 6 处（J01）、`public.interactions` 123、`website-plugins` 108（J14） | K22 / L1；K18/K19/K39 / L3 | 异常处理器顺序与接线断言；前端页类别按入口 §13.1.5 规则 2 排除 |
| `base_automation`/`l10n_jo_edi`/`calendar`/`website`/`mass_mailing`/`spreadsheet_dashboard` | `error_dialogs`（J02）、`group_config_items`（J04）、`sample_server`（J06）、`lazy_components`（J07） | K23/K25/K27/K28 / L1 | 各自准入函数 + 离线向量 + 具名宿主 |
| `portal`/`website_sale`/`website_sale_collect`/`auth_password_policy_signup`/`spreadsheet_dashboard` | `public_components` 6 个业务模块、4 处 `web` 核心消费者（J08） | K29 / L2 | 适配宿主声明 + 与公开页原生容器的差异说明 |
| EE `account_accountant`/`web_studio`/`spreadsheet_dashboard`/`pos_restaurant`/`frontdesk` | EE `views` 197/74、`fields` 207/70、`actions` 73/42、`cogMenu` 19/15、`view_widgets` 52/28、`services` 41/22（入口 §13.1.4 口径）；自有类别 `grid_components` 12、`studio_editors` 11、`frontdesk_screens` 7 | K02/K03/K06/K07/K08/K12 / L1；K39 / L3 | 与社区共用同一 L1 宿主，不另开第二套服务栈或注册表；EE 自有类别按入口 §13.1.5 规则 2 排除；`web.assets_web` 的 `main.js` `replace` 属 K21/K37 边界 |

**当前结论**：§11.8 的 `待落地`/`需决策`/`边界补强` 是第 1 步的历史状态；第 2 步已把 K22–K39 写入 `EXTENSION_CONTRACTS`（40 行，L1 27 / L2 6 / L3 7），每条 L1 有纯准入与离线向量（153/153）、L2 有适配说明、L3 有证据与替代通道，接线静态断言（154/154）逐 ID 覆盖目标消费者。四条决策已决并落地：K32 为 L1 有界宿主、K36 为 L2 URL 状态适配宿主，K33/K34 为 L1 有界宿主。本节**仍不声明**全模块验收达成：第 3 步的渲染容器已按目标消费者静态接线（`web_app.xml` 扩展面/错误文本容器、`web_views.xml` 的 9 个 `ViewControllerHost` 与看板示例/示例数据入口，154/154 断言覆盖），资产束编译与实机验收未完成，`mail`/`account` 抽样通过也不等于全模块实机覆盖。全模块验收判据仍按本节与 §11.8 的目标消费者列逐 ID 收口。

### 11.7 门禁矩阵

逐条证据与判定见 `doc/odoo-webclient-contract-audit.md`（A–J/L/M 143 条，§5.1 H 8 条、§5.2 I 为 `Renderer`/具体 Controller 28 条、§5.3 J 为全业务模块 JS 扩展面 28 条、§5.4 L 为视图 `props` 契约链与描述符键 9 条、§5.5 M 为 client action 与 URL 状态契约 5 条，§9 为 24 条发现）；静态门禁不覆盖其中 `GAP` 与未声明差异的实现层（I01/I10–I25/I27、H01/H02/H05/H07、D03、B08/B09/A06、J16、L01–L04/L06 与 M05）；第 2 步已把 D08/D13、J01–J09/J15/J21/J24、M01–M03 的准入与接线纳入静态门禁（153/153、154/154），但渲染容器与实机行为仍不由静态门禁覆盖。

全模块盘点口径与数量见入口 §13.1.4（社区 76 类别 / 1522 命中 / 137 模块，EE 48 类别 / 742 命中 / 159 模块），边界判定规则见入口 §13.1.5，验收面见 §11.6；以上均为静态取证与规格判定，不构成实机覆盖。把取证面从 `mail`/`account` 扩到全部社区模块与 EE 后，§5.3 J 发现 28 条契约，其中 J01–J09 曾在 K01–K21 未分级；第 2 步已按 §11.1 的验收定义补齐具名消费者与有界准入（K22–K28、K30 为 L1，K29 为 L2），K17 的 `formatters`、K19 的 `public_components` 分级证据按 J09/J08 更正，K20/K21 的边界规模按 J25–J27 记入 K37。`§5.4 L` 另把 `{ViewType}View.props` 的 `descr.props(viewProps, descr, env.config)` 三参调用、`ArchParser` 产出的 `archInfo`、`standardViewProps` 通用 props 与 Controller 端 `useProps` 必填键编号为一条契约链：按 §11.1 的验收定义已升为 K32 L1 有界宿主：`viewControllerContract()` 三参调用、有界 `archInfo`/`STANDARD_VIEW_PROPS`/`controllerConfig()` 与 `AppView` 的 `ViewControllerHost` 挂载；`useSubEnv({config})`/`ArchParser` 为显式边界（替代通道 `webclient_next.view_extensions`），描述符键与覆盖优先级由 K31/L2 准入。当前 `EXTENSION_CONTRACTS` 为 40 条（L1 27 / L2 6 / L3 7），第 2 步已改动分级数据并同步门禁。

第 2 步（已完成）的 `EXTENSION_CONTRACTS` 表与 `tests/test_web_extensions_pure.mjs` 向量约定 ID/级别/消费者；`tests/test_web_vectors.py` 的 shell 接线静态向量（154/154）保证每个具名消费者确实接线与本规格书/完整规格书断面；组件桩冒烟与模板审计保证 OWL 3 语法；`git diff --check`、`node --check`、XML 良构、`verify_odoo_addon.py --doc` 与 `consistency_scan.py` 保证仓库一致。全部为静态门禁，不替代实机验收；当前兼容评估结论、七面评估与达成条件见总规格 `doc/webclient-next-spec.md` §13.4。

### 11.8 第 1 步交付：全模块契约补充表（K22–K39）与第 2 步交接

**第 1 步完成口径**：Odoo 20 社区全模块 + EE 只读取证已完成，143 条可观察契约逐条编号、取证、分级判定并写入 `doc/odoo-webclient-contract-audit.md`（A–J/L/M，§9 24 条发现）；其中 K01–K21 在第 1 步收口时为 22 行，已落到 `EXTENSION_CONTRACTS` 与具名消费者。本节把**尚未纳入 K 编号**的契约按 §11.2 的分级规则补齐 ID、级别、目标消费者与门禁要求，使第 2 步可以按 ID 直接写代码约定；状态列统一为 `待落地`（需第 2/3 步代码）、`需决策`（实现或显式边界二选一）或 `边界补强`（只补声明与证据，不改实现）。本节的 ID/级别/目标消费者/门禁要求是第 1 步规格定义；状态列为**第 1 步历史状态**，不代表当前未实现。第 2 步已按本节收口，`EXTENSION_CONTRACTS` 由 22 行扩为 40 行（L1 27 / L2 6 / L3 7），结果见本节末的收口说明。

| ID | 契约与证据 | 级别 | 目标消费者（第 3 步） | 门禁要求（第 2 步） | 第 1 步状态（历史） |
|---|---|---|---|---|---|
| K22 | `error_handlers`（审计 J01；`addons/web/static/src/core/errors/error_handlers.js:26,176`；业务 6 处） | L1 | 有界异常处理器宿主（错误呈现链） | 准入 + 顺序向量 + 接线断言 | 待落地 |
| K23 | `error_dialogs`（J02；`addons/web/static/src/core/errors/error_dialogs.js:317`） | L1 | 按异常类型选对话框的宿主 | 准入 + 向量 | 待落地 |
| K24 | `share_target_items` 与 `WEB_CLIENT_READY` 一次性消费者（J03/J22；`addons/web/static/src/webclient/share_target/share_target_service.js:43,47`） | L1 | 分享目标对话框宿主 | `getAll()` 准入 + READY 事件接线断言 | 待落地 |
| K25 | `group_config_items` 的 `{label, isVisible, class, icon, method}`（J04；`addons/web/static/src/views/view_components/group_config_menu.js:87`） | L1 | 分组菜单条目宿主 | 准入 + sequence 向量 | 待落地 |
| K26 | `kanban_examples`（J05；`addons/web/static/src/views/kanban/kanban_renderer.js:98`） | L1 | 空看板示例宿主 | 准入 + 向量 | 待落地 |
| K27 | `sample_server`（J06；`addons/web/static/src/model/sample_server.js:141-146`） | L1 | 示例数据宿主 | 准入 + 向量 | 待落地 |
| K28 | `lazy_components` 的 `get(Component)`（J07；`addons/web/static/src/core/lazy_component.js:19`） | L1 | 延迟组件宿主或 `view_extensions` 替代通道 | 准入 + 向量 | 待落地 |
| K29 | `public_components`（J08；`addons/web/static/src/public/public_component_interaction.js:18` 等 4 处核心消费者、6 个业务模块） | L2 | 公开/身份校验页组件容器 | 适配宿主声明 + 差异说明 | 待落地（从 K19 拆出） |
| K30 | `formatters` 的 `get(field.type, …)` 与 `extractOptions`（J09；`addons/web/static/src/views/utils.js:144` 等 14 处核心消费者） | L1 | 字段格式化链宿主 | 有界准入 + 格式化向量 | 待落地（从 K17 拆出，纠正 L3 误判） |
| K31 | `views` 描述符额外键 `SearchModel`/`SearchPanel`/`ControlPanel`/`buttonDialogTemplate` 与通用 props 覆盖优先级（J15/L07；`addons/lunch/static/src/views/list.js:43-48`、`addons/web/static/src/views/form/form_view.js:28-29`） | L2 | `admitViewDescriptor` 扩展 | 4 键准入 + 覆盖优先级向量 | 待落地 |
| K32 | 视图 `props` 链：`descr.props(viewProps, descr, env.config)` 三参调用、`archInfo` 产出、`standardViewProps` 与 Controller `useProps` 必填键、`config` 子 env（L01–L04/L06） | L1 | `AppView.viewControllerContract` 有界宿主 + 9 个 `ViewControllerHost` 挂载 | 三参调用断言 + `archInfo`/标准 props/`controllerConfig` 向量 + 挂载宿主断言 | 已收口（L1；子 env 与 `ArchParser` 为边界） |
| K33 | 跨模块 bus 事件面（J21/J24）：`CLEAR-CACHES`/`RPC:RESPONSE`/`FIELD_IS_DIRTY`/`NEED_LOCAL_CHANGES`/`FORM-CONTROLLER:FORM-IN-DIALOG:ADD` 与 `REMOVE` | L1 或 L3 | 事件消费者或逐项边界声明 | 事件名闭集准入 + 订阅接线断言 | 需决策（§9 发现 19） |
| K34 | `ACTION_MANAGER:UPDATE {}` 清场语义与 `CLEAR-UNCOMMITTED-CHANGES` 守卫（D08/D13） | L1 | `AppActionContainer`/`executeOdooAction` | 空 detail 向量 + 回调收集向量 | 需决策（§9 发现 5/6） |
| K35 | client action URL 状态反查与 `actionRequest` 构造、裸 tag 字符串入口（M01–M03；`addons/web/static/src/webclient/actions/action_plugin.js:566-578,402-409`） | L1 | `odooActionPlan`/`openNativeAction` 前的反查宿主 | `contains`/`getEntries` 反查向量 + `params: state` 断言 | 待落地（§9 发现 24） |
| K36 | client action URL 往返、`path` 回写与虚拟控制器恢复（M04/M05；`:1371-1389`、`:1906-1916`、`:228-243`） | L2 | `App.clientActionStateUrl` + `start()` 的 `clientActionFromState` | `path\|\|id\|\|tag` 往返向量 + 接线断言 | 已收口（L2；原生虚拟控制器栈的完整往返属 D11 边界） |
| K37 | 全模块/EE 资产与模板边界规模（J25–J27）：`t-inherit web.*` 198 处 / 47 模块、37 个核心类 51 处 `patch`、`web.assets_backend` 482 条 / 151 模块、EE `main.js` `replace` | L3 | 边界声明与 实机项 | 静态断言保证不误称已实现 | 边界补强（K20/K21） |
| K38 | 已实现但未声明的差异（A06/B08/B09/B06/D03/D04/H03；§9 发现 8–14） | L2 | 差异登记（无新宿主） | 规格书/契约索引差异条目 + 门禁或说明 | 边界补强 |
| K39 | 模块内部/测试边界口径（J12/J13/J14/J28）：`web_tour.tours`、web-core-only 7 类别、`pos_*`/`website_*`/`builder*`、`form_compilers` 的 project 证据 | L3 | 无（模块内部或测试束） | 规格书声明与替代通道说明 | 边界补强（K16/K18/K19） |

**分级修正（第 1 步结论，第 2 步已落地）**：K17 的 `formatters` 拆为 K30（L1），`debug`/`command_provider` 等仍为 L3；K19 的 `public_components` 拆为 K29（L2），`web_tour.tours` 仍属 L3（K39）；K20/K21 的边界证据按 K37 补记真实规模；K16 按 K39 补 `project_sharing` 的 `form_compilers` 证据。

**第 2 步交接清单（已完成，按本节 ID 对齐）**：1) K22–K39 已写入 `web_extensions_pure.js` 的 `EXTENSION_CONTRACTS`（级别、消费者、证据三字段）；2) 每条 L1 有纯准入函数与离线向量（`test_web_extensions_pure.mjs` 153/153）；3) L2 写明与 Odoo 原生行为的差异（K29 `App.publicComponents`、K31 `viewDescriptorProps`、K38 差异登记）；4) L3 写出证据、原因与替代通道（K16/K17/K18/K19/K21/K37/K39）；5) `tests/test_web_vectors.py` 的接线断言与 §11.3/§11.4/§11.5/§11.7 的分级计数已同步（154/154）。四条前置决策已决并落地：K32 为 L1 有界宿主、K36 为 L2 URL 状态适配宿主，K33/K34 为 L1 有界宿主；K35 由 `App.clientActionFromState` 在 `start()` 具名消费。第 3 步已按「目标消费者」列把准入接成渲染容器并扩展 154/154 接线断言（异常对话框、分享目标、分组配置、公开页组件、格式化链、脏表单离开守卫、9 个控制器宿主、看板示例与示例数据入口）；实机验收仍待，在此之前不声明全模块兼容完成。

### 11.9 与其他文档的关系

`doc/odoo-webclient-contract.md` 是 C1–C10 的契约索引，`doc/odoo-webclient-contract-audit.md` 是逐条审计底稿；本节是扩展面的 L1/L2/L3 规格书；完整规范性规格书见 `doc/webclient-next-spec.md`（§1–15，含 C1–C10 与 K01–K39 的统一验收面）；`doc/odoo-webclient-native-spec.md` 是被替换方的原生侧规格基准（§1–15），其 §13.1 给出这些注册表面在 Odoo 当前 HEAD 的清点，本节只给分级与替代通道。**编排口径**：§11.1–§11.2 给判定与分级，§11.3–§11.5 给已落地契约，§11.6–§11.7 给验收面与门禁，§11.8 作为第 1 步交付的补表置于其后以便按 K22–K39 查表；跨文档引用一律按本节编号与 K ID，不因编排调整而改号。

---

## 12. 规范性兼容义务正文（可替换中段面 / WCR）

> 本节把 `docs/owcs/SPECIFICATION.md` §5–§7 的规范性义务条款**写入本文件正文**（不是指针）；条款逐字取自本规格 BNF 的 `requirement` 层（机器可读正本），用词依 RFC 2119/8174。每条给出规范陈述、证据落点与验证测试 ID。这些是替换方实现中段时必须遵守的兼容义务；本文件 §4 的逐面契约清单与 §5 的 patch 目标身份契约是它们的取证与落位基础。证据与验证 ID 只作追溯，不削弱义务。版本差异（16.0–19.0）见入口 §14 第 8 条，不改变下列 20.0 基线义务。

### 12.1 ACTION — action 派发并发、类型覆盖与扩展路由

> 对应 §4.2 / 入口 §11；ID 域 WCR-ACTION-001…006；共 6 条。

**WCR-ACTION-001** — level = `must`；证据 `action_plugin.js:1540-1572`；验证 `CT-ACTION-001`。

A client action runtime MUST adopt only the result of the most recent doAction request when multiple requests are in flight, using last-request-wins semantics.

**WCR-ACTION-002** — level = `must`；证据 `action_plugin.js:1573-1575`；验证 `CT-ACTION-002`。

A client action runtime MUST throw an error for an action type that matches neither a built-in case nor a registered extension handler, and MUST NOT silently ignore it.

**WCR-ACTION-003** — level = `must`；证据 `action_plugin.js:1450-1570`；验证 `CT-ACTION-003`。

A client action runtime MUST dispatch each of the six built-in action types act_url, act_window, act_window_close, client, server and report to its corresponding executor.

**WCR-ACTION-004** — level = `must`；证据 `action_plugin.js:1100-1140`；验证 `CT-ACTION-004`。

A client action runtime MUST check for uncommitted changes before executing an ir.actions.act_window action with target !== new and no newWindow option, and MUST abort if the check does not permit proceeding.

**WCR-ACTION-005** — level = `must`；证据 `client_actions.js:1-60`；验证 `CT-ACTION-005`。

A client action runtime MUST resolve client actions by their tag through the actions registry, and MUST NOT hard-code client action tags.

**WCR-ACTION-006** — level = `must`；证据 `action_plugin.js:1570-1585`；验证 `CT-ACTION-006`。

A client action runtime MUST route extension action types through actionHandlersRegistry without modifying the built-in dispatch switch.

### 12.2 VIEW — view 栈身份、prop 校验与加载生命周期

> 对应 §4.4 / 入口 §12；ID 域 WCR-VIEW-001…006；共 6 条。

**WCR-VIEW-001** — level = `must`；证据 `view.js:219-226`；验证 `CT-VIEW-001`。

A client View MUST validate at setup that resModel and type props are present, that arch and fields are supplied together, and that searchViewArch and searchViewFields are supplied together, throwing on violation.

**WCR-VIEW-002** — level = `must`；证据 `view.js:280-300`；验证 `CT-VIEW-002`。

A client View MUST perform its initial view loading during the willStart phase via loadView(props).

**WCR-VIEW-003** — level = `must`；证据 `view.js:310-340`；验证 `CT-VIEW-003`。

A client View MUST re-run loadView when any of arch, type or resModel props change, and MUST NOT re-run it for changes limited to search keys.

**WCR-VIEW-004** — level = `must`；证据 `view.js:420-436`；验证 `CT-VIEW-004`。

A client View MUST invoke the view descriptor's props(viewProps, descr, config) hook, when defined, to compute final controller props.

**WCR-VIEW-005** — level = `must`；证据 `view.js:368-380`；验证 `CT-VIEW-005`。

A client View MUST obtain its Controller component from the view descriptor (descr.Controller) rather than importing a fixed Controller class, and MUST compose the search layer through the fixed WithSearch component.

**WCR-VIEW-006** — level = `must`；证据 `view.js:206,358; shell-spec.md section 2`；验证 `CT-VIEW-006`。

A compatible client MUST preserve the view-stack identity surface — the View / descriptor chain, js_class registry keys and descr.props() chain — as modules address these by identity; it MAY replace view presentation (renderer appearance).

### 12.3 ORM — RPC 错误构造、事件广播与网络失败

> 对应 §4.9；ID 域 WCR-ORM-001…003；共 3 条。

**WCR-ORM-001** — level = `must`；证据 `rpc.js:29-50`；验证 `CT-ORM-001`。

A client RPC layer MUST construct an RPCError with name set to RPC_ERROR from a server response's error field, carrying code, message, data, exceptionName and subType.

**WCR-ORM-002** — level = `must`；证据 `rpc.js:93-161`；验证 `CT-ORM-002`。

A client RPC layer MUST broadcast an RPC:RESPONSE event on rpcBus for every request outcome, carrying either result or the constructed error.

**WCR-ORM-003** — level = `must`；证据 `rpc.js:120-140`；验证 `CT-ORM-003`。

A client RPC layer MUST construct a ConnectionLostError and reject the request promise when the network layer emits an error event.

### 12.4 EXT — 错误处理器注册顺序与 fallback

> 对应 §4.8；ID 域 WCR-EXT-001…002；共 2 条。

**WCR-EXT-001** — level = `must`；证据 `error_handlers.js:92,149`；验证 `CT-EXT-001`。

A client error handling layer MUST register handlers in the error_handlers category with a sequence, and MUST evaluate them in ascending sequence order.

**WCR-EXT-002** — level = `must`；证据 `error_handlers.js:149-160`；验证 `CT-EXT-002`。

A client error handling layer MUST keep defaultHandler as the last-resort handler by assigning it the highest sequence among built-in handlers.

> 本节 17 条与 `modular-spec.md` §8 的 28 条合计 45 条，完整覆盖 BNF `requirement` 层与 `SPECIFICATION.md` §10 索引；每条 WCR 只在一处定义，不重复。视图呈现可替换 vs 视图栈身份保留的边界见 `shell-spec.md` §8；成熟度口径以 `docs/owcs/SPECIFICATION-GOVERNANCE.md` 为准。
