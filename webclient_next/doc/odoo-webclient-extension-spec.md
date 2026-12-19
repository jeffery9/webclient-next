# Odoo webclient 扩展规格书（webclient_next 完全替换）

> **定位**：本文件是「调查 Odoo web 规格 → 提取契约 → 在 webclient_next 实现契约」三步法的第 1 步产物。它规定 **Odoo 业务模块（不限于 `account`、`mail`）对 webclient 的扩展** 中，哪些是可观察契约、哪些是 Odoo 工程细节、哪些属于明确边界；第 2 步的纯契约代码与第 3 步的消费者按本文件的 ID 对齐。全模块清单见 §3.4/§3.5，全模块验收面见 §7.3，分级补表见 §10；`mail`/`account` 只是两个代表性样本。
> **取证口径**：Odoo 20 源码树（`/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD）、Odoo Enterprise 与 ERPForAll 源码树只读；本 addon 内文件可读。§3.1/§3.2 的类别计数为 `grep -rhoE 'registry.category\("[^"]+"\)'` 在 `addons/mail/static/src` 与 `addons/account/static/src` 的静态命中，只作样本；全社区与 EE 的盘点口径、数量与分级见 §3.4/§3.5；行号为当前 HEAD 证据。
> **文档分工与阅读顺序**：`doc/webclient-next-spec.md` 是总规格（§1 兼容性定义与验收判据、§9 扩展矩阵、§13 门禁、§15 交接）；本文件是 K01–K39 扩展面分级规格，按 §1–2 判定 → §3 全模块清单 → §4–6 已落地分级 → §7 验收面 → §8 门禁 → §9 文档关系 → §10 补表与交接阅读。C1–C10 见 `doc/odoo-webclient-contract.md`，逐条证据见 `doc/odoo-webclient-contract-audit.md`；原生侧注册表面与消费点的完整规格见 `doc/odoo-webclient-native-spec.md` §7/§13（被替换方基准）。
> **路径约定**：`addons/web/...`、`addons/mail/...`、`addons/account/...` 指 Odoo 源码树；无前缀路径相对本 addon 根目录；`docs/...` 相对仓库根。证据中的 Odoo 短路径（如 `views/view.js:94-101`、`core/services.js:7`）相对 `addons/web/static/src/`。
> **验证口径**：源码取证 + 离线向量 + 静态接线断言 + 临时组件桩；2026-12-18 小目标已在真实 Odoo 20 实例上完成资产束编译与基础浏览器/bus 抽样（见 `doc/webclient-next-spec.md` §13.6，样式未达 UX、全量 B-W 未执行），**本扩展规格的 K01–K39 消费面仍以静态证据为主，不等于实机验收**。

---

## 1. 契约与工程细节的区分

| 判定 | 定义 | 例子 |
|---|---|---|
| **契约** | 业务模块可以稳定依赖、第三方 addon 会复用的入口、事件、描述符形状、props、资产束名与调用顺序 | `registry.category("fields").add`、`ACTION_MANAGER:UPDATE`、`views` 描述符键、`standardFieldProps`、`web.assets_backend_lazy`、`web.assets_web_dark` |
| **工程细节** | Odoo 内部如何组织状态与渲染；替换实现可以不同但对外行为等价 | `controllerStack`、`_makeController`、`_updateUI`、`_computeStackIndex`、`WebClient` 组件本体、`FormCompiler` 的 QWeb→IR 编译过程 |
| **明确边界** | 需要实例化 Odoo 原类或复制其编译器/模板重编译才能生效；规格书显式声明不支持，并给出替代通道 | `patch()` 原型改写、`t-inherit-mode="extension"` 针对 Odoo 原模板、EE `web.assets_web` 的 `main.js` 替换 |

**「完全支持模块扩展」的验收定义**：所有 L1 契约在 `webclient_next` 内有**具名消费者**且准入有界；L2 契约有适配宿主；L3 边界有明确声明与替代通道，而不是静默丢弃。不以「能实例化 Odoo WebClient」为验收条件。

## 2. 分级规则

| 级别 | 含义 | 门禁要求 |
|---|---|---|
| **L1** | 模块可见契约，替换客户端必须直接消费 | 纯准入函数 + 离线向量 + 具名消费者 + 接线静态断言 |
| **L2** | 语义等价/适配契约，允许用自有组件承载 | 适配函数或宿主 + 向量；写明与 Odoo 原生行为的差异 |
| **L3** | 明确不支持，或经声明式通道替代 | 规格书写明证据、原因与替代通道；静态断言保证不误称已实现 |

## 3. 业务模块扩展面清单（全模块口径）

**范围声明**：取证面是 Odoo 20 社区树 `addons/*` 的全部模块与 Odoo Enterprise 只读源码树，不是 `mail`/`account` 两个模块。§3.1/§3.2 给两个代表性模块的逐类细目，§3.3 给资产束与模板面，§3.4 给全社区 + EE 的类别盘点与契约 ID 映射，§3.5 给「模块内部类别」的判定规则；全模块验收面见 §7.3，分级补表见 §10。样本中的数字不能当作全模块规模上界。

### 3.1 `mail`（`addons/mail/static/src`，只读）

| 类别 / 手段 | 次数 | 契约 ID | 级别 | `webclient_next` 消费方 |
|---|---|---|---|---|
| `fields` | 32 | K07 | L1 | `RecordField.nativeComponent` / `AppView.nativeField` |
| `services` | 26 | K02 | L1（复用） | `boot()` 的 `mountComponent` → `startServices` |
| `views` | 10 | K06 | L1 | `AppView.nativeViewDescriptor` |
| `discuss.channel_commands` | 4 | K18 | L3 | mail 自有 Store 命令目录 |
| `main_components` | 3 | K09 | L1 | `RegistryComponents` |
| `actions` | 3 | K03 | L1 | `NativeActionScreen` / `App.openNativeAction` |
| `view_widgets` | 2 | K08 | L1 | `AppView.nativeWidget` |
| `form_compilers` | 2 | K16 | L3 | 无（需 Odoo `FormCompiler`；替代 `webclient_next.view_extensions`） |
| `discuss.call/components` | 2 | K18 | L3 | mail 自有类别 |
| `command_provider` / `command_categories` / `command_setup` | 2/2/1 | K17 | L3 | Odoo `command` 服务/EE 命令面板 |
| `web_tour.tours` | 1 | K19 | L3 | 测试资产束 `web.assets_unit_tests` |
| `user_menuitems` / `systray` | 1/1 | K11/K10 | L1 | `UserMenu` / `Systray` |
| `debug` | 1 | K17 | L3 | `registry.category("debug").category("form")` |

另有 `mail.*`、`discuss.*` 自有类别（`mail.thread/actions`、`mail.message/actions`、`discuss.model` 等各 1 次），属于模块内部注册表，不是 webclient 契约（K18）。`services.add` 出现在 `upgrade_plugin.js:28` 与 `sound_effects_plugin.js:100`；`t-inherit web.*` 19 处、`patch` 目标以 `Thread`(11)、`Composer`(8)、`Message`(7)、`Store`(7) 为主。

### 3.2 `account`（`addons/account/static/src`，只读）

| 类别 / 手段 | 次数 | 契约 ID | 级别 | `webclient_next` 消费方 |
|---|---|---|---|---|
| `fields` | 36 | K07 | L1 | `RecordField.nativeComponent` / `AppView.nativeField` |
| `views` | 10 | K06 | L1 | `AppView.nativeViewDescriptor` |
| `view_widgets` | 6 | K08 | L1 | `AppView.nativeWidget` |
| `services` | 2 | K02 | L1（复用） | `mountComponent` 服务栈 |
| `web_tour.tours` / `public_components` / `formatters` / `cogMenu` / `actions` | 各 1 | K19/K19/K17/K12/K03 | L3/L3/L3/L1/L1 | `account` 的 `formatters`(`:434`) 只在自有列表控件内查表；`cogMenu` 由 `CogMenu` 消费 |

`t-inherit web.*` 20 处；`patch` 目标 `Record`(3)、`ProductCatalogKanbanController`(1)、`SearchBar`(1)；`services.add` 0 处（服务经 `web.assets_backend` 的 `account/static/src/services/*.js` 注册副作用进入 `services` 类别）。

### 3.3 资产束与模板

| 资产 | 证据 | ID / 级别 | 消费方 |
|---|---|---|---|
| `web.assets_backend` 追加 JS/XML/SCSS | `addons/mail/__manifest__.py`、`addons/account/__manifest__.py:115-121` | K20 / L1（复用） | `__manifest__.py` 的 `("include", "web.assets_backend")` |
| `web.assets_backend_lazy` / `_lazy_dark` | `addons/web/static/src/views/view.js:358-368`；mail `:216` 追加 `views/web/activity/**` | K13 / L1 | `AppView.loadLazyViewBundle()` |
| `web.assets_web_print` / `web.assets_web_dark` | `addons/web/views/webclient_templates.xml:298,302`；mail `:219,:229`，account `:123` | K14 / L1 | `views/webclient_bootstrap.xml` 的 CSS-only 调用 |
| `t-inherit-mode="extension"` 针对 `web.*` | mail 19 + account 20 处 | K21 / L3 | 不重编译 Odoo 原模板；自有模板可用 `assets_custom` 扩展 |

### 3.4 全社区 + EE 类别盘点（不限于 `mail`/`account`）

**计数口径**：`registry.category("…")` 的**类别调用点**静态命中，社区取 `addons/*/static/src/**/*.js`（4184 文件，含 `web` 核心自身，76 类别 / 1522 命中 / 137 模块），EE 取 `*/static/src/**/*.js`（2752 文件，48 类别 / 742 命中 / 159 模块）。表中「社区/EE」列为「命中 / 模块数」，`—` 表示该口径下 EE 无调用点。此口径与 `doc/odoo-webclient-contract-audit.md` §5.3 J 的**业务模块注册条目**口径不同（J 表不含 `web` 核心自身，EE 按注册条目计），因此同类数字不相等、不合并、不互相替代；例如 `web_tour.tours` 本表为社区 26 / 21、EE 19 / 17 个调用点，J12 记 EE 722 处注册条目。社区前十类合计 1150/1522（约 76%），其中 `public.interactions` 123、`website-plugins` 108、`website-options` 64、`public.interactions.edit` 63、`web_tour.tours` 26 共 384 命中属 §3.5 的边界，不是 webclient 契约。

| 类别 | 社区 | EE | 核心消费者 / 审计 ID | 契约 ID / 级别 |
|---|---|---|---|---|
| `fields` | 362 / 63 | 207 / 70 | `addons/web/static/src/views/fields/field.js:115-136`；J18 | K07 / L1 |
| `views` | 184 / 52 | 197 / 74 | `addons/web/static/src/views/view.js:358-368`；J16/J15 | K06 / L1；K31 / L2；K32 / L1（有界宿主） |
| `services` | 124 / 32 | 41 / 22 | `addons/web/static/src/core/services.js:7`；J20 | K02 / L1（复用） |
| `view_widgets` | 53 / 26 | 52 / 28 | `addons/web/static/src/views/widgets/widget.js:18-32`；J18 | K08 / L1 |
| `actions` | 43 / 22 | 73 / 42 | `addons/web/static/src/webclient/actions/action_plugin.js:1370-1397`；J17/M | K03 / L1；K35/K36 |
| `main_components` | 25 / 10 | 3 / 2 | `addons/web/static/src/core/main_components_container.js`；J19 | K09 / L1 |
| `cogMenu` | 15 / 13 | 19 / 15 | `addons/web/static/src/search/cog_menu/cog_menu.js`；J19 | K12 / L1 |
| `systray` | 10 / 3 | 5 / 4 | J19 | K10 / L1 |
| `user_menuitems` | 3 / 3 | 2 / 2 | J19 | K11 / L1 |
| `formatters` | 25 / 9 | 5 / 5 | `addons/web/static/src/views/utils.js:144` 等 14 处核心消费点；J09 | K30 / L1（从 K17 拆出） |
| `public_components` | 9 / 6 | 6 / 5 | `addons/web/static/src/public/public_component_interaction.js:18` 等 4 处；J08 | K29 / L2（从 K19 拆出） |
| `error_handlers` | 9 / 4 | — | `addons/web/static/src/core/errors/error_handlers.js:26,176`；J01 | K22 / L1（已落地） |
| `error_dialogs` | 2 / 2 | — | `addons/web/static/src/core/errors/error_dialogs.js:317`；J02 | K23 / L1（已落地） |
| `share_target_items` | 6 / 6 | — | `addons/web/static/src/webclient/share_target/share_target_service.js:43,47`；J03/J22 | K24 / L1（已落地） |
| `group_config_items` | 4 / 2 | — | `addons/web/static/src/views/view_components/group_config_menu.js:87`；J04 | K25 / L1（已落地） |
| `kanban_examples` | 2 / 2 | — | `addons/web/static/src/views/kanban/kanban_renderer.js:98`；J05 | K26 / L1（已落地） |
| `sample_server` | 4 / 1 | 2 / 2 | `addons/web/static/src/model/sample_server.js:141-146`；J06 | K27 / L1（已落地） |
| `lazy_components` | 3 / 3 | — | `addons/web/static/src/core/lazy_component.js:19`；J07 | K28 / L1（已落地） |
| `command_provider`/`command_categories`/`debug`/`command_setup` | 10/6、8/4、6/3、4/2 | 4 / 4（`command_provider`） | `addons/web/static/src/core/commands/command_service.js:38`；J10/J11 | K17 / L3 |
| `web_tour.tours` | 26 / 21 | 19 / 17 | `addons/web_tour/__manifest__.py:34-37` 只在测试束加载；J12 | K39 / L3 |
| `form_compilers` | 4 / 3 | — | `addons/project/static/src/project_sharing/views/form/project_sharing_form_compiler.js:30,42`；J28 | K16 / L3（K39 补强） |
| `favoriteMenu`/`parsers`/`dialogs`/`effects`/`error_notifications`/`debug_section`/`phone_call_handlers` | 各 1–2 / `web` 1 | — | 7 个 web-core-only 类别，业务模块 0 注册；J13 | K39 / L3 |
| `public.interactions` 系列、`website-*`、`pos_*`、`builder*`、`mail.*`/`discuss.*` | 见 §3.5 | 见 §3.5 | 无 `web` 核心消费者；J14 | K18/K19/K39 / L3 |

跨类别的事件与 URL 面不在上表（不是 `registry.category` 面）：`ACTION_MANAGER:UPDATE`、`ACTION_MANAGER:UI-UPDATED`、`WEB_CLIENT_READY`、`CLEAR-CACHES`、`RPC:RESPONSE`、`FIELD_IS_DIRTY`、`NEED_LOCAL_CHANGES`、`FORM-CONTROLLER:FORM-IN-DIALOG:ADD`/`REMOVE` 等由 J21–J24 编号，分级见 K01/K01b/K24/K33/K34/K35/K36；资产与模板边界规模见 §8 与 K37/K38。

### 3.5 模块内部类别与边界判定规则

1. **判为 webclient 契约（L1/L2）**：`addons/web/static/src/` 内有具名消费者（`get`/`getAll`/`contains`/`useRegistry`/`useBus`），且有至少一个非 `web` 业务模块注册。J01–J09 的 9 个新类别、J18–J20 的 `fields`/`views`/`services`/`view_widgets`/`actions` 与 shell 容器类别均属此类；按 §1 验收定义必须有具名消费者与有界准入，或 L2 适配宿主。
2. **判为模块内部或前端页边界（L3）**：消费者只在同模块或同族前端（POS/website/builder/mail Store）内，后端替代客户端不加载这些容器。社区侧 `public.interactions` 123/17、`website-plugins` 108/6、`website-options` 64/7、`public.interactions.edit` 63/5、`builder-plugins` 25/3、`pos_available_models` 23/4、`pos_payment_providers` 15/15、`pos_pages` 14/2、`mass_mailing-plugins` 18/1 与 `mail.*`/`discuss.*` 自有类别属此类（J14）；EE 自有的 `grid_components` 12/2、`studio_editors` 11/1、`l10n_be_pos_blackbox.mutations` 8/1、`account_reports.default_components` 7/1、`frontdesk_screens` 7/2、`web_studio.editor_tabs` 3/2 同规则。判据是「无 `web` 核心消费者」，不是「名字带模块前缀」。
3. **判为测试/公开页边界（L3）或适配（L2）**：只在测试资产束加载的 `web_tour.tours`（J12）属 L3；`public_components` 有 4 处 `web` 核心消费者与 6 个业务模块注册，按规则 1 拆为 K29 / L2 适配宿主，不再与 `web_tour.tours` 合并为 K19 的「无替代通道」边界；7 个 web-core-only 类别（J13）随原生组件替换失效，按 K39 声明。
4. **边界不得静默丢弃**：每个 L3 类别在 §6 或 §10 有证据、原因与替代通道；`patch()`、`t-inherit web.*` 与资产指令的真实规模按 J25–J27 记入 K37/K38，`form_compilers` 的 `project` 证据记入 K39。第三方 addon 新注册到 §3.4 任一类时，按以上规则判定，不因「不在 `mail`/`account` 样本里」而默认忽略。

## 4. L1 契约表（已落地 K01–K21；第 2 步代码约定，第 3 步消费）

**编排口径**：§4–§6 是既有契约面；`EXTENSION_CONTRACTS` 现为 40 行（L1 27 / L2 6 / L3 7，第 2 步已完成），K22–K39 的级别、目标消费者与门禁统一列在 §10，全模块清单与判定规则在 §3.4/§3.5。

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

## 5. L2 适配契约（已落地）

| ID | 契约与差异 | 消费者 |
|---|---|---|
| K15 | `standardFieldProps = {name, record, readonly?, id?}`（`views/fields/standard_field_props.js:11`）与 `extractProps`。本 addon 没有 Odoo `Record`，`record` 由 WebClient Next `form` 适配对象承载，并额外提供 `field/form/value/env` 兼容键；不声称 `Record` 方法等价 | `RecordField.nativeProps` |
| K01b | `ACTION_MANAGER:UPDATE` 只承载 `Component`/`componentProps`，不复刻 `controllerStack`、breadcrumb/状态恢复与 `ACTION_MANAGER:UI-UPDATED` | `AppActionContainer` |

## 6. L3 明确边界（已落地；分级修正见 §10）

| ID | 边界 | 证据 | 替代通道 |
|---|---|---|---|
| K16 | `form_compilers` 的 `{selector, fn}`（`form_compiler.js:21,52`；mail `chatter/web/form_compiler.js:44-52`）需要 QWeb→IR 编译器与对 `FormCompiler.prototype` 的 `patch`，本客户端不引入 | `addons/web/static/src/views/form/form_compiler.js`、`core/utils/patch.js:71` | `webclient_next.view_extensions` 扩展槽、`t-component` 动态组件 |
| K17 | `debug`/`command_provider`/`command_categories`/`command_setup`/`formatters` 由 Odoo 服务与 EE 命令面板消费；`formatters`(account `:434`) 只在 account 自有控件内查表 | `core/commands/command_service.js:38`、`webclient/menus/menu_providers.js:30` | 自有 `CommandPalette` 的 `resolveCommandQuery`/`orderCommands` |
| K18 | `mail.*`/`discuss.*` 自有类别由 mail Store/服务消费，不是 webclient 契约 | `addons/mail/static/src/**` | 无（模块内部） |
| K19 | `web_tour.tours`/`public_components` 只在测试资产束或公开组件容器中加载 | `web.assets_unit_tests`、`web.conditional_assets_tests` | 无（测试/公开页边界） |
| K21 | 对 Odoo 原类 `patch()`、对 `web.*` 原模板 `t-inherit-mode="extension"`、EE `web.assets_web` 的 `main.js` 替换 | `core/utils/patch.js:71`、`assetsbundle.py:467-520` | `webclient_next.component_overrides`、`assets_custom` 自有模板 |

## 7. 验收面（不限于 `account` / `mail`）

**口径**：`mail`/`account` 是抽样验收点，不是验收面上界。按 §1 的验收定义，§3.4 中每个 L1 类别都要有具名消费者与有界准入、L2 要有适配宿主、L3 要有声明与替代通道；全模块面按 §7.3 判定，逐条证据见 `doc/odoo-webclient-contract-audit.md` §5.3 J。

### 7.1 `mail`

`mail.action_discuss` 等 3 个 `actions` 条目经 `NativeActionScreen` 挂载；`mail.ChatHub` 等 `main_components` 与 systray 项由 `RegistryComponents`/`Systray` 响应式挂载；26 个服务由 `mountComponent` 启动；`store_service`/`upgrade_plugin` 的 `services.add` 不因替换入口失效；32 个字段与 10 个 view 描述符按前缀顺序准入；`views/web/activity/**` 经 lazy 束加载后 `activity` 视图描述符可见；`*.dark.scss` 与 `discuss_print.scss` 在 dark/print 束中输出。不验收 `chatter_compiler` 的 arch 改写与对 `Thread` 的 `patch`。

### 7.2 `account`

36 个字段、10 个 view 描述符、6 个 `view_widgets`、1 个 `actions` 与 `cogMenu` 条目按 L1 宿主消费；2 个服务由服务栈启动；`account/static/src/**/*.dark.scss` 在 dark 束中输出。不验收 `formatters` 在 account 自有列表控件之外的行为与对 `Record` 的 `patch`。

### 7.3 全模块验收面（社区 + EE）

抽样通过不等于验收通过。下表按证据族列出 `mail`/`account` 之外的模块，命中数按 §3.4 的类别调用点口径，契约 ID 与状态按 §10。

| 模块族 | 扩展证据（不限于） | 契约 ID / 级别 | 验收判据 |
|---|---|---|---|
| `project`/`project_todo`/`crm`/`hr_expense`/`hr_holidays` | `share_target_items` 6 个业务模块（J03/J22）、`kanban_examples`（`project`/`utm`，J05）、`addons/project/static/src/project_sharing/views/form/project_sharing_form_compiler.js:30,42`（J28）、`t-inherit web.*` 在 `project` 21 处（J26） | K24/K26 / L1；K16/K21/K37/K39 / L3 | 分享目标对话框与空看板示例需有界宿主；编译器与模板改写按边界声明，不误称实现 |
| `sale`/`sale_management`/`hr_timesheet`/`mrp`/`hr_attendance`/`mass_mailing`/`partner_autocomplete` | `formatters` 业务 12 处（J09）、`NEED_LOCAL_CHANGES` 与 `FORM-CONTROLLER:FORM-IN-DIALOG:ADD`/`REMOVE`（J24）、`patch(FormController)`（J25） | K30 / L1；K33 / L1；K21/K37 / L3 | 格式化链有界准入；事件名闭集由 `admitBusEvents` 订阅；原型改写不承载 |
| `hr_expense`/`lunch`/`crm`/`board`/`web_hierarchy` | `views` 额外键 `buttonTemplate`/`SearchModel`/`SearchPanel`/`ControlPanel`（J15）、3 个模块自定义 `props()`（§5.4 L）、`CLEAR-CACHES`（J24） | K31 / L2；K32 / L1；K33 / L1 | 4 键准入与覆盖优先级向量；`props` 三参链、`archInfo`/标准 props 与 9 个 `ViewControllerHost` 挂载宿主已接，`useSubEnv({config})`/`ArchParser` 为显式边界 |
| `point_of_sale`/`website`/`website_cf_turnstile`/`survey` | `error_handlers` 业务 6 处（J01）、`public.interactions` 123、`website-plugins` 108（J14） | K22 / L1；K18/K19/K39 / L3 | 异常处理器顺序与接线断言；前端页类别按 §3.5 规则 2 排除 |
| `base_automation`/`l10n_jo_edi`/`calendar`/`website`/`mass_mailing`/`spreadsheet_dashboard` | `error_dialogs`（J02）、`group_config_items`（J04）、`sample_server`（J06）、`lazy_components`（J07） | K23/K25/K27/K28 / L1 | 各自准入函数 + 离线向量 + 具名宿主 |
| `portal`/`website_sale`/`website_sale_collect`/`auth_password_policy_signup`/`spreadsheet_dashboard` | `public_components` 6 个业务模块、4 处 `web` 核心消费者（J08） | K29 / L2 | 适配宿主声明 + 与公开页原生容器的差异说明 |
| EE `account_accountant`/`web_studio`/`spreadsheet_dashboard`/`pos_restaurant`/`frontdesk` | EE `views` 197/74、`fields` 207/70、`actions` 73/42、`cogMenu` 19/15、`view_widgets` 52/28、`services` 41/22（§3.4 口径）；自有类别 `grid_components` 12、`studio_editors` 11、`frontdesk_screens` 7 | K02/K03/K06/K07/K08/K12 / L1；K39 / L3 | 与社区共用同一 L1 宿主，不另开第二套服务栈或注册表；EE 自有类别按 §3.5 规则 2 排除；`web.assets_web` 的 `main.js` `replace` 属 K21/K37 边界 |

**当前结论**：§10 的 `待落地`/`需决策`/`边界补强` 是第 1 步的历史状态；第 2 步已把 K22–K39 写入 `EXTENSION_CONTRACTS`（40 行，L1 27 / L2 6 / L3 7），每条 L1 有纯准入与离线向量（153/153）、L2 有适配说明、L3 有证据与替代通道，接线静态断言（154/154）逐 ID 覆盖目标消费者。四条决策已决并落地：K32 为 L1 有界宿主、K36 为 L2 URL 状态适配宿主，K33/K34 为 L1 有界宿主。本规格书**仍不声明**全模块验收达成：第 3 步的渲染容器已按目标消费者静态接线（`web_app.xml` 扩展面/错误文本容器、`web_views.xml` 的 9 个 `ViewControllerHost` 与看板示例/示例数据入口，154/154 断言覆盖），资产束编译与实机验收未完成，`mail`/`account` 抽样通过也不等于全模块实机覆盖。全模块验收判据仍按 §7.3 与 §10 的目标消费者列逐 ID 收口。

## 8. 门禁矩阵

逐条证据与判定见 `doc/odoo-webclient-contract-audit.md`（A–J/L/M 143 条，§5.1 H 8 条、§5.2 I 为 `Renderer`/具体 Controller 28 条、§5.3 J 为全业务模块 JS 扩展面 28 条、§5.4 L 为视图 `props` 契约链与描述符键 9 条、§5.5 M 为 client action 与 URL 状态契约 5 条，§9 为 24 条发现）；静态门禁不覆盖其中 `GAP` 与未声明差异的实现层（I01/I10–I25/I27、H01/H02/H05/H07、D03、B08/B09/A06、J16、L01–L04/L06 与 M05）；第 2 步已把 D08/D13、J01–J09/J15/J21/J24、M01–M03 的准入与接线纳入静态门禁（153/153、154/154），但渲染容器与实机行为仍不由静态门禁覆盖。

全模块盘点口径与数量见 §3.4（社区 76 类别 / 1522 命中 / 137 模块，EE 48 类别 / 742 命中 / 159 模块），边界判定规则见 §3.5，验收面见 §7.3；以上均为静态取证与规格判定，不构成实机覆盖。把取证面从 `mail`/`account` 扩到全部社区模块与 EE 后，§5.3 J 发现 28 条契约，其中 J01–J09 曾在 K01–K21 未分级；第 2 步已按本文件 §1 的验收定义补齐具名消费者与有界准入（K22–K28、K30 为 L1，K29 为 L2），K17 的 `formatters`、K19 的 `public_components` 分级证据按 J09/J08 更正，K20/K21 的边界规模按 J25–J27 记入 K37。`§5.4 L` 另把 `{ViewType}View.props` 的 `descr.props(viewProps, descr, env.config)` 三参调用、`ArchParser` 产出的 `archInfo`、`standardViewProps` 通用 props 与 Controller 端 `useProps` 必填键编号为一条契约链：按本文件 §1 的验收定义已升为 K32 L1 有界宿主：`viewControllerContract()` 三参调用、有界 `archInfo`/`STANDARD_VIEW_PROPS`/`controllerConfig()` 与 `AppView` 的 `ViewControllerHost` 挂载；`useSubEnv({config})`/`ArchParser` 为显式边界（替代通道 `webclient_next.view_extensions`），描述符键与覆盖优先级由 K31/L2 准入。当前 `EXTENSION_CONTRACTS` 为 40 条（L1 27 / L2 6 / L3 7），第 2 步已改动分级数据并同步门禁。

第 2 步（已完成）的 `EXTENSION_CONTRACTS` 表与 `tests/test_web_extensions_pure.mjs` 向量约定 ID/级别/消费者；`tests/test_web_vectors.py` 的 shell 接线静态向量（154/154）保证每个具名消费者确实接线与本规格书/完整规格书断面；组件桩冒烟与模板审计保证 OWL 3 语法；`git diff --check`、`node --check`、XML 良构、`verify_odoo_addon.py --doc` 与 `consistency_scan.py` 保证仓库一致。全部为静态门禁，不替代实机验收；当前兼容评估结论、七面评估与达成条件见总规格 `doc/webclient-next-spec.md` §13.4。

## 9. 与其他文档的关系

`doc/odoo-webclient-contract.md` 是 C1–C10 的契约索引，`doc/odoo-webclient-contract-audit.md` 是逐条审计底稿；本文件是扩展面的 L1/L2/L3 规格书；`docs/addons/ERPForAll-webclient_next-还原对照.md` 仍是源码级还原对照与实机验收项（B-W1…B-W17）；完整规范性规格书见 `doc/webclient-next-spec.md`（§1–15，含 C1–C10 与 K01–K39 的统一验收面）；`doc/odoo-webclient-native-spec.md` 是被替换方的原生侧规格基准（§1–15），给出这些注册表面在 Odoo 当前 HEAD 的消费点与失败语义，本文件只给分级与替代通道。本文件 §3.4/§3.5/§7.3/§10 分别是全模块清单、边界规则、全模块验收面与 K22–K39 分级补表，`mail`/`account` 只作样本。**编排口径**：§1–§2 给判定与分级，§3 给全模块清单，§4–§6 给已落地契约，§7–§8 给验收面与门禁，§10 作为第 1 步交付的补表置于文末以便按 K22–K39 查表；跨文档引用一律按本文件的章节号与 ID，不因编排调整而改号。

---

## 10. 第 1 步交付：全模块契约补充表（K22–K39）与第 2 步交接

**第 1 步完成口径**：Odoo 20 社区全模块 + EE 只读取证已完成，143 条可观察契约逐条编号、取证、分级判定并写入 `doc/odoo-webclient-contract-audit.md`（A–J/L/M，§9 24 条发现）；其中 K01–K21 在第 1 步收口时为 22 行，已落到 `EXTENSION_CONTRACTS` 与具名消费者。本节把**尚未纳入 K 编号**的契约按本文件 §2 的分级规则补齐 ID、级别、目标消费者与门禁要求，使第 2 步可以按 ID 直接写代码约定；状态列统一为 `待落地`（需第 2/3 步代码）、`需决策`（实现或显式边界二选一）或 `边界补强`（只补声明与证据，不改实现）。本节的 ID/级别/目标消费者/门禁要求是第 1 步规格定义；状态列为**第 1 步历史状态**，不代表当前未实现。第 2 步已按本节收口，`EXTENSION_CONTRACTS` 由 22 行扩为 40 行（L1 27 / L2 6 / L3 7），结果见本节末的收口说明。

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
| K37 | 全模块/EE 资产与模板边界规模（J25–J27）：`t-inherit web.*` 198 处 / 47 模块、37 个核心类 51 处 `patch`、`web.assets_backend` 482 条 / 151 模块、EE `main.js` `replace` | L3 | 边界声明与 B-W16/B-W17 实机项 | 静态断言保证不误称已实现 | 边界补强（K20/K21） |
| K38 | 已实现但未声明的差异（A06/B08/B09/B06/D03/D04/H03；§9 发现 8–14） | L2 | 差异登记（无新宿主） | 规格书/契约索引差异条目 + 门禁或说明 | 边界补强 |
| K39 | 模块内部/测试边界口径（J12/J13/J14/J28）：`web_tour.tours`、web-core-only 7 类别、`pos_*`/`website_*`/`builder*`、`form_compilers` 的 project 证据 | L3 | 无（模块内部或测试束） | 规格书声明与替代通道说明 | 边界补强（K16/K18/K19） |

**分级修正（第 1 步结论，第 2 步已落地）**：K17 的 `formatters` 拆为 K30（L1），`debug`/`command_provider` 等仍为 L3；K19 的 `public_components` 拆为 K29（L2），`web_tour.tours` 仍属 L3（K39）；K20/K21 的边界证据按 K37 补记真实规模；K16 按 K39 补 `project_sharing` 的 `form_compilers` 证据。

**第 2 步交接清单（已完成，按本文件 ID 对齐）**：1) K22–K39 已写入 `web_extensions_pure.js` 的 `EXTENSION_CONTRACTS`（级别、消费者、证据三字段）；2) 每条 L1 有纯准入函数与离线向量（`test_web_extensions_pure.mjs` 153/153）；3) L2 写明与 Odoo 原生行为的差异（K29 `App.publicComponents`、K31 `viewDescriptorProps`、K38 差异登记）；4) L3 写出证据、原因与替代通道（K16/K17/K18/K19/K21/K37/K39）；5) `tests/test_web_vectors.py` 的接线断言与 §4/§5/§6/§8 的分级计数已同步（154/154）。四条前置决策已决并落地：K32 为 L1 有界宿主、K36 为 L2 URL 状态适配宿主，K33/K34 为 L1 有界宿主；K35 由 `App.clientActionFromState` 在 `start()` 具名消费。第 3 步已按「目标消费者」列把准入接成渲染容器并扩展 154/154 接线断言（异常对话框、分享目标、分组配置、公开页组件、格式化链、脏表单离开守卫、9 个控制器宿主、看板示例与示例数据入口）；实机验收仍待，在此之前不声明全模块兼容完成。
