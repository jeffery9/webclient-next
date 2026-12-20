# Odoo webclient 契约（webclient_next 完全替换）

> **定位**：本文件是 `webclient_next` 替代 Odoo 原生 web client 的**契约清单**：把 Odoo 20 webclient 对外可观察的入口、启动链、路由、注册表、client action / view 扩展点与本 addon 的落点逐项对齐。它是 `docs/addons/ERPForAll-webclient_next-还原对照.md` 的契约索引，不替代那份源码级还原对照。
> **取证口径**：Odoo 20 源码树（`/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD）与 ERPForAll 源码树只读；本 addon 内实现文件可读。所有行号为当前 HEAD 的静态证据；2026-12-18 小目标已在 `docker compose`（Odoo 20.0）上完成资产束编译与基础浏览器/bus 抽样，范围见 `doc/webclient-next-spec.md` §13.6，**B-W1…B-W17 全量实机验收仍未执行**。
> **文档分工与阅读顺序**：`doc/webclient-next-spec.md` 是总规格（§1 兼容性定义与验收判据、§9 扩展矩阵、§13 门禁、§15 交接）；本文件是 C1–C10 契约索引，按 §1 总表 → §2–§8 分面 → §9 门禁 → §10 边界 → §11 分级与缺口 → §12 域映射阅读。K01–K39 见 `doc/odoo-webclient-runtime-spec.md` §11（K01–K39）/入口 §13.1（全模块清单），A–J/L/M 143 条逐条证据见 `doc/odoo-webclient-contract-audit.md`；四份文档族以 `doc/odoo-webclient-native-spec.md` 为**入口与原生可观察事实基准**（§0 给出阅读顺序与维护规则，§1–15 按 §2 拆为 runtime / shell 两部）；按其 §0 的三层判据另分 `doc/odoo-webclient-modular-spec.md`（模块化底座，必须复用）、`doc/odoo-webclient-runtime-spec.md`（BNF LAYER 7 可替换 runtime 中段逐面规格）与 `doc/odoo-webclient-shell-spec.md`（LAYER 5 可替换表面）；`doc/odoo-webclient-spec.bnf` LAYER 1–7 为规范性规格基准。上述规格均不与本索引的 addon 落点判定混写。
> **路径约定**：`addons/web/...`、`odoo/addons/base/...` 指 Odoo 源码树；`__manifest__.py`、`static/...`、`models/...`、`controllers/...`、`views/...`、`tests/...` 相对本 addon 根目录；`docs/...` 相对仓库根。证据表中的 Odoo 短路径（如 `views/view.js:94-101`、`registry_hook.js:3-25`）相对 `addons/web/static/src/`。
> **口径对齐（2026-12-20）**：本 C1–C10 契约索引的编号与落点判定保持不变；规范性规格基准以 `odoo-webclient-spec.bnf` 为准（data 65 / semantic 60 / behavior 55 / polymorph 9 块、45 WCR）。后补契约面（EE version_info、error 分发、Resource/Plugin 机制、全局事件总线、notification/dialog 用户反馈服务）以 native-spec §6/§11/§15、runtime-spec §4.1/§4.8/§10 为准，本索引不重复其编号；版本号按语义化分支号表述，不记 HEAD Revision。
> **计数口径**：本文 §1 / §9 / §11 / §12 的门禁计数是登记时快照，断言增删后会漂移；当前值以 §9 门禁矩阵为准，并与总规格 `doc/webclient-next-spec.md` §13.1 门禁表同源。文中已按当前实测统一为 10 套 mjs 合计 3567、扩展准入 173/173、shell 接线 222/222；历史口径仅在括号内保留，不作为当前值。

---

## 1. 契约总表

| ID | Odoo webclient 契约 | 源码证据（A-O，只读） | 本 addon 落点 | 门禁 |
|---|---|---|---|---|
| C1 | 后端页面只有一个资产束入口，且 `web.assets_web` 的 `main.js` 会启动原生 WebClient | `addons/web/__manifest__.py:141-145`、`addons/web/static/src/main.js:1-10`、`addons/web/static/src/start.js:23-65` | `__manifest__.py:30-34` 的 `webclient_next.assets_web` 只 include `web.assets_backend` + `webclient_next.assets_custom` + `web_start.js`；`views/webclient_bootstrap.xml:10-17` 只有自有束产出 JS（第 10 行 print 为 CSS-only 调用） | `web_replacement_pure.js` 的 `NATIVE_CLIENT_ENTRYPOINTS`/`admitShellBundle`；shell 接线静态断言；boot 冒烟 |
| C2 | 引导页由 `web.layout` + `web.webclient_bootstrap` 产出，注入 `odoo.__session_info__` | `addons/web/views/webclient_templates.xml:16-33,277-310`、`addons/web/static/src/session.js:1-2` | `views/webclient_bootstrap.xml`：`t-call="web.layout"`、自有 `#app-root`、`odoo.__session_info__` 与互斥 JSON 脚本 | `verify --doc` XML 良构；shell 接线静态断言 |
| C3 | 后端 SPA 路由与登录/门户落地页 | `addons/web/controllers/home.py:39-82,110,175-180` | `controllers/home.py:126-139` 以 `@route()` 覆写三个原生方法，不新增自有路由前缀；`models/web_bootstrap_pure.py:27-32,248-258` 的路由/响应头闭集 | 引导 wire 向量、`replacement_route_coverage(covered) == []` |
| C4 | `start.js` 的运行时全局量、RPC cache、chrome meta、body class | `addons/web/static/src/start.js:28-65` | `static/src/js/web_start.js:18-48` + `web_replacement_pure.js:44-73` | 28/28 纯向量 + boot 冒烟 7/7 |
| C5 | `mountComponent` 创建 env、启动服务插件栈、设置 `odoo.__WOWL_DEBUG__` | `addons/web/static/src/env.js:32-43,100-118`、`addons/web/static/src/core/services.js:7` | `web_app.js` 的 `boot()`（`static/src/js/web_app.js:2355`）经 `mountComponent` 挂载 `LoginPage`/`PortalApp`/`App` 之一 | 组件桩冒烟；`WEB_CLIENT_READY` 静态断言 |
| C6 | registry 的 `add`/`getEntries`/`sequence`/UPDATE + `useRegistry` | `addons/web/static/src/core/registry.js:95-114,159`、`addons/web/static/src/core/registry_hook.js:3-25` | `web_app.js`、`web_views.js`、`web_form.js` 的 `useRegistry` 宿主；`web_extensions_pure.js` 的准入与合并 | 173/173 纯向量；app 冒烟 |
| C7 | client action 条目为 Component 或函数，`extractProps`/`path`/`target`，`action_handlers`/report handlers 短路 | `addons/web/static/src/@types/registries/registries.d.ts:15-19`、`webclient/actions/action_plugin.js:101-109,1370-1397,1422-1442`、`action_container.js:9-25` | `web_extensions_pure.js:65-87`、`web_app.js:591-620,1475-1481,1961,1983` | 173/173 纯向量；app 冒烟 |
| C8 | `views` 描述符、arch `js_class` 优先、`fields` 前缀键、`view_widgets` 按 name | `addons/web/static/src/views/view.js:94-101,358-368`、`@types/registries/views_registry.d.ts:25-36`、`views/fields/field.js:115-136`、`views/widgets/widget.js:5,18-32` | `web_extensions_pure.js:116-187`、`web_views.js:101-117`、`web_form.js:2163` 与 `static/src/xml/web_form.xml:256` | 173/173 纯向量；app 冒烟；模板审计 |
| C9 | 定制 addon 以资产束 + `t-inherit` + 注册副作用进入客户端 | `odoo/addons/base/models/ir_asset.py:111-112,146,181-183,203-205`、`assetsbundle.py:351-380,426-465,467-520`、`odoo/tools/js_transpiler.py:98-106` | `webclient_next.assets_custom` 空束（§4.1）、`webclient_next.component_overrides` / `webclient_next.view_extensions` 自有类别、`ViewExtensionSlots` | 接线静态断言；B-W13/B-W15 实机待验 |
| C10 | OWL 3 组件/组合与模板语法 | `addons/web/static/src/core/templates.js:156-220`、`addons/web/static/src/env.js:100-118` | `static/src/js/*`（`proxy`/`useProps`/`t-component`/`t-set-slot`）与 `static/src/xml/*`（115 模板 / 114 编排导出类，全 23 JS 139） | 模板表达式/成员审计；`node --check` |

---

## 2. 入口与资产束契约（C1/C2/C9）

1. **原生入口**：`web.assets_web` = `('include', 'web.assets_backend')` + `web/static/src/main.js`；`main.js` 调 `startWebClient(WebClient)`，`start.js:52` 用 `mountComponent(Webclient, document.body, { name: "Odoo Web Client" })` 挂载 Odoo 自己的 WebClient。原生引导页 `web.webclient_bootstrap` 调用 `t-call-assets="web.assets_web"`（`t-css="false"` 与 `media="screen" t-js="false"` 两次）、`web.assets_web_print`、`web.assets_web_dark`、`web.conditional_assets_tests`，并注入 `odoo.__session_info__`、`odoo.reloadMenus`、`odoo.loadMenusPromise`。
2. **替代入口**：`webclient_next.assets_web` = `("include", "web.assets_backend")` → `("include", "webclient_next.assets_custom")` → `webclient_next/static/src/js/web_start.js`。`web_start.js` 是**唯一**页面入口（`whenReady()` → `boot(document)`）；`views/webclient_bootstrap.xml` 在 light 分支以 `t-css="false"` 与 `t-js="false"` 各调用一次该束；`web.assets_web_print` 与 dark 分支的 `web.assets_web_dark` 仅以 `t-js="false"` 作 CSS-only 调用（K14），不调用 `web.assets_web` 或 `web.webclient_bootstrap`，因此 `web_start.js` 是唯一 JS 入口。
3. **注册副作用早于 boot**：`odoo/tools/js_transpiler.py:98-106` 把每个 JS 文件包成非 lazy `odoo.define`，`addons/web/static/src/module_loader.js:47-70,217-230` 按束内顺序同步执行工厂；`assetsbundle.py:426-465` 先输出 `registerTemplate` 再输出 `registerTemplateExtension`。因此 `web.assets_backend`（含 mail 等 addon 的 JS/XML/SCSS）、`webclient_next.assets_custom` 的注册副作用与 `t-inherit` 父模板都在 `boot()` 前就位。
4. **自有资产束**：`web.assets_backend` 追加本 addon 的九个无框架导入纯模块、五个编排 JS 文件、四份 XML、CSS；`webclient_next.assets_custom` 声明为空，供第三方 addon 以同名 bundle 追加 JS/XML/CSS/模板。本 addon 不改 Odoo `ir.asset`/`assetsbundle.py`/QWeb 编译器，也不改 `web.assets_backend` 的原生内容。

## 3. 路由、响应与引导 wire（C3）

| 契约项 | 原生 | 替代 |
|---|---|---|
| SPA 路由 | `/web`、`/odoo`、`/odoo/<path:subpath>`、`/scoped_app/<path:subpath>`（`home.py:49`） | `@route()` 覆写 `web_client`，继承全部四个原生路由；不新增自有前缀 |
| 登录页 | `/web/login`（`home.py:110`） | `@route()` 覆写 `web_login`；无自有别名，直接提交原生 `/web/login`；认证/验证码/注册流程仍由 Odoo 控制器负责 |
| 门户落地页 | `/web/login_successful`（`home.py:175`） | 覆写 `login_successful_external_user`，渲染自有 shell 的 portal 分支 |
| 页面模板 | `web.webclient_bootstrap`（`home.py:80`） | `_shell()` 把惰性 QWeb 响应的 `response.template` 换成 `webclient_next.webclient_shell` |
| 响应头 | `X-Frame-Options: DENY`、`Cache-Control: no-store`（`home.py:81-82`） | `_shell()` 经 `wire.shell_headers()` 对每个 shell 响应统一安装 |
| 会话数据 | `webclient_rendering_context()['session_info']` + `browser_cache_secret`（`home.py:69-78`） | 原样注入 `odoo.__session_info__`；`@web/session` 读取并删除它 |
| 页面 wire | 无（原生靠 `odoo.loadMenusPromise` fetch） | `#app-bootstrap` / `#app-login` 互斥 JSON 脚本，由 `models/web_bootstrap_pure.py` 的 `bootstrap_payload`/`login_payload`/`encode_payload` 产出，`readBootPage` 准入 |
| 服务 worker | `/web/service-worker.js` | 复用原生 worker，安全上下文下由 `boot()` 以 `{scope:"/odoo"}` 注册 |

`NATIVE_WEBCLIENT_ROUTES`、`NATIVE_WEBCLIENT_METHODS`、`replacement_route_coverage()` 把「哪些原生渲染方法必须被覆写」做成纯判定，离线向量与 shell 静态断言一起保证覆盖闭集不回退。

## 4. 启动链与运行时全局量（C4/C5）

原生 `start.js` 安装的、替代入口必须等价提供的契约：

| 全局量 / 页面标记 | 原生 | 替代 |
|---|---|---|
| `odoo.info` | `start.js:28-33`（`db`/`server_version`/`server_version_info`/`isEnterprise`） | `bootInfo(session)` + `bootGlobals(session)`，有界字符串与版本部件 |
| `odoo.isReady` | `start.js:34` 置 false、`:65` 置 true | `bootGlobals` / `readyGlobals`，`boot()` 完成后 `Object.assign(odoo, readyGlobals())` |
| RPC 离线缓存 | `start.js:37-39` 的 `rpc.setCache(new RPCCache("rpc", session.registry_hash, session.browser_cache_secret))` | `web_start.js:24-29`，失败降级不阻断启动 |
| chrome meta | `start.js:13-17` | `whenReady()` 后创建同名 `chrome`/`nointentdetection` meta |
| body class | `start.js:55-64`：`o_rtl`/`o_is_superuser`/`o_debug`/`o_touch_device` | `bootBodyClasses({direction, userId, debug, hasTouch})` |
| `odoo.__WOWL_DEBUG__` | `env.js:100-118` 的 `mountComponent` | 仍由 `@web/env` 的 `mountComponent` 设置（复用 Odoo 服务栈） |
| 挂载 | `mountComponent(Webclient, document.body)` | `mountComponent(LoginPage\|PortalApp\|App, host)`，`host` 来自 `prepareClientMount()` 的 `#app-root` |

`boot()` 三分支由 `readBootPage`/`readLoginPage`/`isPortalBootstrap` 决定；启动失败以 `StatusPage` 承载，不抛未捕获异常。`App` 挂载后在 `env.bus` 触发 `WEB_CLIENT_READY`（原生 `WebClient` 在 `webclient/webclient.js:61-66` 触发）。

## 5. 服务、注册表与就绪事件（C6/C10）

- **复用**：`mountComponent` 创建的 env 会启动 `services`（`core/services.js:7`）插件栈；本 addon 用 `useService("orm"/"action"/"notification")`、`user`、`BusPlugin`、`registry`、`useRegistry`、`mountComponent`。这些是 Odoo 服务/契约的复用，不是原生 WebClient 组件的复用。原生 `standardActionServiceProps`/`standardWidgetProps` 随 `webclient/**/*` 与 `views/**/*` 一起被移出 shell bundle，改由 `web_extensions_pure.js` 的 `ownActionServiceProps(t)`/`ownWidgetProps(t)` 提供等价 props 契约。
- **registry**：`add(key, value, {force, sequence})` 允许重复 key 的 UPDATE 与排序，`getEntries()` 返回 `[key, value]` 有序条目，`useRegistry`（`registry_hook.js:3-25`）订阅 UPDATE 保持响应式。
- **既有宿主**：`main_components`（`RegistryComponents`）、`systray`、`user_menuitems`、`cogMenu`、`actions`（`NativeActionScreen`）；`ACTION_MANAGER:UPDATE` 由原生 action 插件触发（`action_container.js:9-25` 是原生监听者）；本 addon 由 `AppActionContainer` 以 `useBus` + `t-component` 消费该事件，不复刻 `controllerStack` 等动作栈内部实现。
- **OWL 3 约束**：`proxy`/`useProps`/`t-component`/`t-props`/`t-set-slot`/`t-slot`/`t-foreach`+`t-key`/`t-out`；不使用 `useState`/`useRef`/`t-esc`，模板内无 HTML 注释与全局标识符裸用。当前 115 个 QWeb 模板 / 114 个编排导出类（全 23 JS 含纯模块 139 个 `export class`，其中 3 个为原生契约模块类）。
- **QWeb 模板视图**：`ir.ui.view` 的 `qweb` 类型经自有 client action `webclient_next.qweb`（`action_qweb`，第 13 条）以 `params.view_id` 或 `params.key` 打开：`QWebTemplateView` 调 `ir.ui.view.app_qweb_template` 取有界模板投影（Source 页文本转义）与 `ir.ui.view.app_qweb_preview`（`ir.qweb._render(record.id, {})`，错误封装为文本），预览在 `sandbox=""` 的 `srcdoc` iframe 内隔离；`qweb` 同时被 `VIEW_TYPES`/`CONTROL_PANEL_VIEW_TYPES`/`ODOO_VIEW_TYPES`/`describeViewResponse` 的 `buildQwebView` 准入。代码字段由 `CodeControl`（`code`/`code_ir_ui_view`/`ace` 与 `list.code`/`card.code`）承载，`codeFieldMode` 闭集为 `text/javascript/xml/qweb/scss/python/json/bash/lua`（缺省 `qweb`、`xml→qweb`、非法 `text`）。Odoo 原生 `ir.actions.act_window.view.view_mode` selection 不含 `qweb`，故不存在数据库级 qweb action view。
- **设置表单 `<app>` 块**：`res.config.settings` 表单的 `<app string/data-string name logo notApp>` 经 `appDisplay`（`web_forms_pure.js`）准入后由 `web_form_meta.js` 产出 `kind:"app"` 节点，`AppBlock`（`web_form.js`/`web_form.xml`）渲染 `.appweb-app[data-key][data-string]`、`.appweb-app-header`（`.appweb-app-logo` + `.appweb-app-title`）与 `.appweb-app-body` 子布局；`notApp="1"` 跳过整个 app，缺省 logo 为 `/<name>/static/description/icon.png`。边界：不实现原生 `SettingsPage` 的设置搜索/高亮；`<app>` 自 v5.297 起按 `SettingsLayout` 导航切换、`<block>` 按 `SettingsBlock` 区块渲染，`<setting>` 仍按透明包裹节点处理。
- **HTML 与图片字段（v5.298）**：`html` 字段经 `sanitizeHtmlField` 白名单清洗后由 `HtmlControl` 渲染（只读 OWL `markup`、表单 contenteditable + HTML 源码模式、`height` 选项）；`image`/`contact_image`/`background_image`/`attachment_image`/`image_with_media_dialog`/`image_url` 由 `BinaryControl` 承载上传、预览、清除与 URL 校验，读取 Odoo 20 二进制元数据 `{size, checksum}` 时经 `imageFieldSource` 生成 `/web/image/<model>/<id>/<field>?unique=<checksum>`。边界：不引入原生 `@html_editor` 完整工具栏/媒体对话框/裁剪。

## 6. client action 契约（C7）

1. `actions` 类别条目是 Component 或函数（`@types/registries/registries.d.ts:15-19`）；`_executeClientAction`（`action_plugin.js:1370-1397`）以 `actionRegistry.get(action.tag)` 取类或函数，读 `extractProps`/`path`/`target`，`standardActionServiceProps`（`:101-109`）提供 `action`/`actionId`/`globalState` 等 props。
2. `clientActionContract(entry, action, Component)` 做有界准入，产出 `kind: "component" | "function"`、`Component`/`invoke`、`extractProps` 结果 + `action.params` + `action`/`actionId`、`displayName`/`path`/`target`；`NativeActionScreen` 以 `t-component` 挂组件形态，函数形态在 `onWillStart` 调用并把下一动作经 `doAction` 转发。
3. `action_handlers` 按动作类型与 `*` 通配符短路（`admitActionHandlers`），在 `executeOdooAction()` 内置派发**之前**执行；`ir.actions.report handlers` 按序调用 `(action, options, env)`，首个真值短路报表 URL（对齐 `_executeReportAction`，`action_plugin.js:1429-1442`）。
4. 内置派发六类 Odoo 动作：window 路由、url/report 地址、server 链式、client 标签、close 关 tab、未知描述符交回 Odoo `action` 服务（受 `odooActionPlan`/`ODOO_ACTION_CHAIN_LIMIT` 约束）。

## 7. view / 字段 / widget 契约（C8）

| 契约 | Odoo | 本 addon |
|---|---|---|
| `views` 描述符 | `view.js:94-101` 校验；`views_registry.d.ts:25-36` 的 `type`/`Controller`/`Renderer`/`Model`/`ArchParser`/`props`/`buttonTemplate`/`searchMenuTypes` | `admitViewDescriptor()` + `AppView.nativeViewDescriptor()` + `AppView.descriptorViewProps()`（组装 `loadView` `viewProps` 并调用 `descr.props`） |
| 子类型优先级 | `view.js:358-368` 的 arch `js_class` 优先 | `viewSubType(archAttrs, {jsClass, type})`：`archAttrs.js_class > props.jsClass > props.type`；`KanbanView` 仅接受 `type === "kanban"` 的描述符并消费 `ArchParser` 的 `archInfo`/`buttonTemplate`/`activeActions` |
| 根类名 | `views/utils.js:50-73` 仅对已注册 type/`js_class` 输出 `o_<name>_view` | `viewRootClasses(..., hasView)` + `AppView.hasViewClass()`（`views` 注册表或 shell 自有视图类型） |
| 字段键 | `field.js:115-136` 依次试 `js_class`、view type 前缀、裸键；widget 跨前缀优先，再 type 跨前缀 | `fieldRegistryKeys()`（widget 跨前缀优先）+ `admitFieldEntry()`/`admitFieldComponent()`；支持直接组件与 `{ component }`；`RecordField.nativeComponent` 优先挂载，未命中回退 `WidgetHost` |
| view widget | `widget.js:5,18-32` 的 `view_widgets` 校验与 name 查找 | `admitViewWidget()` + `AppView.nativeWidget()` |
| 数据接口 | `get_views` 返回组装后 arch 与 `fields_get` 字段定义 | `web_form_meta.js` 翻译、`web_forms_pure.js` 描述、`RecordForm` 经 `makeRecordRpc(orm)` 走 `web_read`/`onchange`/`web_save` |
| 容器/菜单 | `web.Layout`/`ControlPanel`、`cogMenu` | `ControlPanel`、`CogMenu`、`Pager`、`ViewSwitcher` 按 WebClient Next 组件+组合模式还原 |

- **视图编辑 / 只读模式（v5.300）**：`web_forms_pure.js` 的 `formEditMode`/`formCanEdit`/`formInitialReadonly`/`formReadonlyAfterSave`/`formCanSwitchToEdit` 决定 `<form edit_mode="read|edit">` 与记录表单的读优先/切换编辑语义，`web_views_pure.js` 的 `viewActiveActions`/`viewReadonly`/`listEditableMode`/`listColumnEditable`/`listDraftWriteValues` 决定列表/看板/树编辑器的 `readonly` 与 `editable` 行内写回；入口来自视图 props/params（`readonly`/`readOnly`/`mode`）、动作 `params`、context `edit` 与 arch 根 `create`/`edit`/`delete`/`duplicate`。`RecordForm` 以 `data-mode`/`record-form-read` 与 `modeChanged`/`saved`/`saveFailed`/`discarded` 事件暴露状态，`E` 只对已保存且可编辑记录生效；列表只读时隐藏 New/Actions 与行内输入、点击行打开表单，`editable="top|bottom"` 时行内 Save/Discard 经 `orm.create`/`orm.write` 写回；树编辑器只读时隐藏 Save 并显示 `.appweb-tree-read`。边界：列表 `editable` 单元格仍以 `viewContext="list"` 传入，字段控件按 `readonly` 渲染；不提供原生多记录批量编辑、表单状态栏与保存提示。

- **看板未分组横向布局（v5.301）**：`web_views_pure.js` 的 `kanbanGroupField(view, options)` 由动作/视图 `params.group_by`（字符串或数组首项，取逗号首项）或 arch `default_group_by.name` 决定分组字段，并经 `fields`/`hasField` 校验字段存在，否则返回 `""`；`kanbanGrouped(view, options)` 据此判定分组列或未分组网格。`KanbanView.groupField()` 不再回退 `"stage_id"`，`isGrouped()` 决定 `web_views.xml` 渲染 `.appweb-kanban-columns` 分组列或 `.appweb-kanban-grid` 卡片网格；`web.css` 的 `.appweb-kanban-grid` 使用 `repeat(auto-fill, minmax(260px, 1fr))` 先横向排满再换行，`max-width: 640px` 时为单列。边界：未分组网格不提供拖拽排序/跨列移动、列折叠与快速创建，`group_by` 仅来自动作/视图 `params` 或 arch `default_group_by`（不是路由查询参数）；分组看板仍为固定宽度列容器横向滚动。
- **`js_class` 视图描述符约定（v5.302）**：`web_extensions_pure.js` 的 `viewRootClasses(..., hasView)` 按 `views` 注册表成员输出 `o_<name>_view`，`fieldRegistryKeys` 改为 widget 跨前缀优先再 type 跨前缀，并新增 `admitFieldEntry`；`web_views.js` 的 `AppView.descriptorViewProps` 按 `loadView` 组装 `viewProps` 并调用描述符 `props`，`KanbanView` 仅接受 `type === "kanban"` 的描述符，经 `@web/views/kanban/kanban_view` 的 `kanbanViewProps`/业务 `ArchParser` 得到 `archInfo`（含 `progressAttributes`/`sumField`/`*_sum_field`/`activeActions`）与 `buttonTemplate`；`web_views_pure.js` 的 `kanbanProgressColors`/`kanbanProgressConfig`/`kanbanProgressBars` 计算进度条并在分组列与未分组看板渲染 `.appweb-kanban-progress`；`web_native_view_contracts.js`/`web_standard_field_props.js` 仅随 shell 束提供被移除视图栈的 25 个 `@web/...` 基础契约，不内置 `JournalDashboardGraphField`、`picking_type_dashboard_graph` 或任何业务 widget；描述符 `Controller`/`Renderer`/`Model`/`Compiler` 为 shell 宿主类不挂载执行，业务 `fields` widget 不挂载。
- **kanban 嵌入 QWeb `<templates>`（v5.303）**：`web_qweb_pure.js` 的 `evaluateQwebExpression`/`qwebKanbanScope`/`renderQwebTemplate` 以受限 JS 风格表达式解释器（有界、无 `eval`/`new Function`、拒绝原型键）与纯节点树渲染 `<templates>` 中的 `t-name` 模板（`t-if`/`t-elif`/`t-else`/`t-foreach`/`t-set`/`t-out`/`t-call`/`t-att*`/`t-attf*`、标签/属性白名单、URL/style 清洗）；`web_form_meta.js` 翻译 kanban `<templates>`/`highlight_color` 与 `record.<field>` 引用，`KanbanView` 新增 `kanbanCardScope`/`kanbanCardTree`/`kanbanMenuTree`/`kanbanAction` 与 `KanbanTemplateNode` 递归组件，object/action/open/edit/delete/archive/unarchive 卡片动作经 `orm.call`/`doAction` 派发（返回动作 `res_id: 0` 规范化），业务图表 widget 仍按 `ViewWidget` 降级。

## 8. 扩展接口与定制通道（C9）

- **发布通道**：`webclient_next.assets_custom`（空束，由 `assets_web` 在 `web.assets_backend` 之后、`web_start.js` 之前 include），第三方以同名 bundle 发布 OWL JS/XML/CSS/模板；`t-inherit` 扩展按 blockId 生效。
- **自有类别**：`webclient_next.component_overrides`（命名组件替换，`mergeComponentTable` 只替换既有名字、按 sequence 最后胜出）；`webclient_next.view_extensions`（按 `viewType`/`jsClass`/`model`/`isDisplayed(env)`/sequence 的扩展槽，`ViewExtensionSlots` 在 `<main>` 动态挂载）。
- **原生类别消费**：`actions`、`action_handlers`、`ir.actions.report handlers`、`views`、`fields`、`view_widgets`、`main_components`、`systray`、`user_menuitems`、`cogMenu`。
- **`patch()` 边界**：`core/utils/patch.js:71` 是运行时原型改写，纯模块无法等价替代；本 addon 不实例化 Odoo `WebClient`，对 `WebClient.prototype` 的 patch 不生效，改用声明式 override/slot 注册表。

## 9. 门禁矩阵（静态）

| 门禁 | 当前结果 |
|---|---|
| 10 套离线向量（11 个无框架导入纯模块） | `86/532/173/336/852/141/43/588/364/452`（合计 3567）PASS（v5.292 口径 3484；更早历史 3461/3418/3386、3344/3120；与总规格 §13.1 同源） |
| 服务端纯逻辑 / 接线向量 `tests/test_web_vectors.py` | `29 + 74 + 104 + 100 + 222` PASS（含物理移除、SCSS 契约与硬禁用门禁） |
| `node --check`（23 JS）、`compileall`（13 Python）、XML well-formed（8） | PASS |
| 模板表达式/成员审计 | 115 模板 / 114 编排导出类（全 23 JS 139 个 `export class`），两处 `TEMPLATE_AUDIT_OK` |
| Hoot 浏览器测试（addon 套件 `/web/tests?...&id=76491f53`） | 18/18 PASS（135 assertions，含 settings `<app>` 块、code widget、qweb Source/sandboxed Preview、key 查寻与错误/缺标识符用例） |
| 组件桩冒烟 | `42/20/28` + boot 冒烟 `7/7`；跨语言 bootstrap/client-result PASS |
| 实机抽样（2026-12-18 小目标） | Odoo 20 实例上 JS/CSS 资产束编译、`/web`/`/odoo` 基础流程、bus 推送与 SW 抽样通过；样式未达 UX，B-W 全量未执行（总规格 §13.6） |
| `verify_odoo_addon.py --doc`、`consistency_scan.py`、`git diff --check` | 10 PASS / PASS（3 条既有 ADVISORY）/ PASS |
| 逐契约审计 | `doc/odoo-webclient-contract-audit.md` 143 条（PASS/ADAPT/BOUNDARY/GAP/REAL；§5.1 H 为 client JS controller 8 条、§5.2 I 为 `Renderer`/具体 Controller 28 条、§5.3 J 为全业务模块 JS 扩展面 28 条、§5.4 L 为视图 `props` 契约链与描述符键 9 条、§5.5 M 为 client action 与 URL 状态契约 5 条），§9 列出 24 条发现 |

实机验收项对应还原对照 §7：B-W1/B-W10（引导与路由）、B-W13（assets_custom）、B-W14（mail 原生组件）、B-W15（扩展接口）、B-W16（完全替换的启动链/路由/响应头）、B-W17（业务模块扩展面）。

## 10. 有意不还原与边界

- 不复刻 Elang 运行时、QWeb→IR 编译器、JSON-2 wire、Odoo `WebClient`/`Dialog`/form compiler、原生 `ActionContainer` 的动作栈实现、`t-inherit-mode="extension"` 的模板重编译、`patch()` 原型改写；`AppActionContainer` 只消费 `ACTION_MANAGER:UPDATE` 的事件契约。
- 仍依赖 `base`/`web`/`bus`，复用 Odoo `mountComponent`、服务/插件栈、registry 与 `orm` 数据端点；「完全替换」指原生 WebClient 组件、引导页/路由、启动链与页面 UI 由本 addon 独占，不是重写 `web` 模块的服务层。
- `target: "new"` 的 dialog client action、`DropdownItem` 用户菜单项、`<chatter/>` 编译补丁仍交回 Odoo 服务或未接线；第三方绕过控制器直接 `request.render('web.webclient_bootstrap')` 的路径未接管（B-W16）。
- 全部结论为源码取证 + 离线向量 + 静态接线断言 + 临时组件桩的方法级执行；**不等价于 Odoo 资产束编译、真实 DOM 挂载、ORM 往返与 bus 推送验收**。

## 11. 扩展面规格书与 L1/L2/L3

### 11.1 文档分工与阅读顺序

`doc/odoo-webclient-runtime-spec.md` §11（K01–K39）/入口 §13.1（全模块清单） 承载「调查 Odoo web 规格 → 提取契约 → 在 webclient_next 实现契约」三步法的规格内容：把业务模块（不限于 `mail`/`account`）对 webclient 的扩展面分成 K01–K21，L1 必须具名消费、L2 允许适配宿主、L3 明确不支持并给出替代通道；全社区 + EE 清单与边界规则见入口 §13.1.4/§13.1.5，全模块验收面见 `doc/odoo-webclient-runtime-spec.md` §11.6，K22–K39 分级补表见 §11.8。本文件是 C1–C10 的契约索引，runtime-spec §11 是扩展面的分级规范；两者与完整规格书 `doc/webclient-next-spec.md`（§1–15，页面/启动/路由/视图/扩展/门禁的规范性文本）配套，完整规格书为总规格。原生侧页面、启动链、组件树与失败语义的完整事实以 `doc/odoo-webclient-native-spec.md` 为准，本文件只做契约索引与落点对照。

### 11.2 已落地的 L1/L2/L3 分级（40 行 `EXTENSION_CONTRACTS`）

- **L1（27 条）**：`ACTION_MANAGER:UPDATE`(`AppActionContainer`)、`services`(`mountComponent` 服务栈)、`actions`/handlers/report handlers/`views`/`fields`/`view_widgets`/`main_components`/`systray`/`user_menuitems`/`cogMenu` 的既有宿主，`AppView.loadLazyViewBundle()` 的 `web.assets_backend_lazy[_dark]` 与 `views/webclient_bootstrap.xml` 的 print/dark CSS-only 束调用，`web.assets_backend` include 顺序，以及第 2 步新增的 K22–K28/K30/K33/K34/K35 具名消费者（`App` 的异常处理器/对话框/分享目标/分组配置/格式化/bus 订阅/client action 反查，`AppView` 的看板示例/示例数据/延迟组件，`AppActionContainer` 的空 detail 清场与 `CLEAR-UNCOMMITTED-CHANGES` 回调）。
- **L2（6 条）**：`RecordField.nativeProps()` 的 `standardFieldProps`+`fieldExtractProps` 适配（`record` 是 WebClient Next form 适配器，不声称 Odoo `Record` 等价）；动作栈/breadcrumb 状态等价边界；K29 `public_components` 适配宿主、K31 `views` 描述符键准入与覆盖优先级、K38 差异登记的文档适配说明。
- **L3（7 条）**：`form_compilers`、`debug`/`command_provider`、`mail.*`/`discuss.*`、`web_tour.tours`、`patch()`/`t-inherit web.*`、K37 资产/模板边界规模、K39 模块内部/测试边界（K16/K17/K18/K19/K21/K37/K39）；替代通道为 `webclient_next.view_extensions`、`component_overrides`、`assets_custom`。`formatters` 已按 K30 升为 L1、`public_components` 已按 K29 升为 L2；K32 视图 `props` 链已升 L1 有界宿主（`AppView.viewControllerContract` + `ViewControllerHost`）、K36 client action URL 往返已升 L2 适配宿主（`App.clientActionStateUrl` + `start()` 恢复），均不再计入 L3。

**分级修正（第 1 步结论，第 2 步已落地）**：上表已按第 2 步结果更新为 40 行（含 K22–K39）；`formatters` 有 14 处 `web` 核心消费者，已从 K17 的 L3 拆为 K30（L1），`public_components` 有 4 处核心消费者与 6 个业务模块注册，已从 K19 拆为 K29（L2）。分级证据见`doc/odoo-webclient-runtime-spec.md` §11.8，本文件 §12 的域映射表按修正后口径给出状态。

### 11.3 已知兼容缺口（按审计域）

逐条证据与判定见 `doc/odoo-webclient-contract-audit.md`（A–J/L/M 143 条，其中 D 为 action manager 15 条、§5.1 H 为 client JS controller 8 条、§5.2 I 为 `Renderer`/具体 Controller 28 条、§5.3 J 为全业务模块 JS 扩展面 28 条、§5.4 L 为视图 `props` 契约链与描述符键 9 条、§5.5 M 为 client action 与 URL 状态契约 5 条；§9 为 24 条审计发现）。

**核心域的高危差异（第 1 步取证口径）**：`Renderer` 投递链无宿主（I01/I27）、`FormController` 等 7 个核心与 16 个模块 Controller 不承载（I03–I25）、`views` 描述符的 `Controller` 组件只准入不挂载（H01/H02）、`ControllerComponent` 包装层缺失（H05）；`ACTION_MANAGER:UPDATE {}`（D08）与 `CLEAR-UNCOMMITTED-CHANGES`（D13）已由第 2 步 K34 的空 detail 清场与回调收集收口，已实现但未声明的差异见该文档 §9 发现 7–12 与 K38。渲染容器仍属第 3 步工作。

**全模块取证后新增的高危面（第 1 步取证口径）**：9 个有 `web` 核心消费者与业务模块注册、但第 1 步时 K01–K21 未分级也无准入的类别（`error_handlers`、`error_dialogs`、`share_target_items`、`group_config_items`、`kanban_examples`、`sample_server`、`lazy_components`、`public_components`、`formatters`，J01–J09）、`formatters` 被 K17 误判 L3（J09）、`views` 描述符额外键 `SearchModel`/`SearchPanel`/`ControlPanel` 丢键（J15）、跨模块 bus 事件面缺失（J21/J24），以及 `t-inherit web.*` 198 处 / 47 模块、37 个核心类 51 处 `patch`、`web.assets_backend` 482 条指令 / 151 模块、EE 的 `main.js` `replace` 对 K20/K21 边界规模的修正（J25–J27）。第 2 步已按 §11.2 把 7 个 L1 类别、`public_components`（K29/L2）与 `formatters`（K30/L1）写入 `EXTENSION_CONTRACTS` 并补纯准入与具名消费者，`views` 描述符额外键由 K31 准入（含 `buttonDialogTemplate`）、跨模块 bus 事件面由 K33 的事件名闭集订阅收口，边界规模由 K37/K39 显式登记；这些是静态收口，不构成实机覆盖。

**视图 `props` 契约链（§5.4 L）**：`addons/web/static/src/views/view.js:439` 的 `descr.props(viewProps, descr, env.config)` 三参调用、`new ArchParser().parse` 产出的 `archInfo`、`standardViewProps`/`STANDARD_PROPS` 通用 props 形态与 Controller 端 `useProps` 的必填 `Model/Renderer/buttonTemplate/archInfo`（form/kanban 另需 `Compiler`）在 K32 中由 `viewControllerContract()`/`controllerConfig()`/`STANDARD_VIEW_PROPS` 与 `AppView` 的 9 个 `ViewControllerHost` 有界承载，见 §9 发现 22；`useSubEnv({config})`、原生 `ArchParser` 与 `FormCompiler`/`t-inherit web.*` 仍属显式边界（K16/K21）。

**描述符键与覆盖优先级**（§5.4 L07–L09）：`buttonTemplate`/`buttonDialogTemplate` 由通用 props 优先于描述符默认值，153 处业务模块展开核心描述符、36 个 `buttonTemplate` 与 8 个 `buttonDialogTemplate` 覆盖，`archInfo.activeActions` 形状被三个控制器消费；给定 `formView` 快照的 `readonly` 派生属 `8c0f47a79997`–`fece8ab1f3c2` 之间的旧行为，HEAD `8738f2d4d99e` 已撤销，见 §9 发现 23。

**client action 的 URL 状态契约**（§5.5 M）：`addons/web/static/src/webclient/actions/action_plugin.js:566-578` 以 `contains` 或 `getEntries().find(a => a[1].path === state.action)` 反查 `actions`，构造 `{context, params: state, tag, type: "ir.actions.client", path?}`，`:402-409` 还支持裸 tag 字符串入口；当前 `odooActionRequest` 只认数字 id/含点 xmlid、`portalStartAction` 只认 `/odoo/action-<id>`；`/odoo/<path>` 原生地址由 `nativeActionAddress` 与 `actionService.loadState()` 恢复，虚拟控制器栈的完整往返仍见 §9 发现 24。

### 11.4 门禁接线

`web_extensions_pure.js` 的 `EXTENSION_CONTRACTS` 把 §11.2 的分级写成数据；`tests/test_web_extensions_pure.mjs`（173/173）回放准入；`tests/test_web_vectors.py`（shell 接线 222/222）保证消费者接线；临时桩 `contract_smoke.mjs` 3/3 方法级验证（临时桩已从工作树移除，3/3 为登记时的历史结果，不作当前门禁）。实机验收项见还原对照 §7 B-W17；当前兼容评估结论（未达成）、落地四层与达成条件见总规格 `doc/webclient-next-spec.md` §13.4。

---

## 12. 第 1 步交付：契约域映射与交接

第 1 步（「调查 Odoo web 规格，形成规格书」）的文档交付由本文件、`doc/odoo-webclient-runtime-spec.md` §11（K01–K39）/入口 §13.1（全模块清单）、`doc/webclient-next-spec.md` 与逐条底稿 `doc/odoo-webclient-contract-audit.md` 组成：C1–C10 给契约索引，K01–K21 给已落地的扩展面分级，K22–K39 给全模块取证后补齐的分级（`doc/odoo-webclient-runtime-spec.md` §11.8），A–J/L/M 143 条给逐条证据与判定。第 1 步只负责**规格与契约定义**，收口时 `EXTENSION_CONTRACTS` 为 22 行、不新增消费者、不新增准入函数；第 2 步已按本表与`doc/odoo-webclient-runtime-spec.md` §11.8 的交接清单扩为 40 行并补齐准入与具名消费者。本表与总规格 `doc/webclient-next-spec.md` §9.3/§15 的交接清单对齐；状态列是第 1 步的历史定义与待办，不代表当前未实现，第 2 步结果见表后的收口说明。

| 索引 / 编号 | 覆盖的审计域 | 第 1 步状态（历史） |
|---|---|---|
| C1/C2/C9/K14/K20 | B（页面与资产束）、G（资产与扩展机制）、J27（全模块资产指令与 EE `replace`） | 已定义 + 已落地（静态门禁） |
| C3/C4/C5/C6 | A（controller/路由/响应）、C（启动链/env）、部分 E（服务/注册表） | 已定义 + 已落地 |
| C7/K01/K01b/K03/K04/K05/K20 | D（action manager）、J17（`actions` 全模块范围）、M（client action URL 状态，K35/K36 已静态接线） | 已定义；M 域动作栈的完整往返待实机 |
| C8/K06/K07/K08/K13/K15 | F（视图/字段/widget/数据流）、J15–J19（全模块规模）、L（视图 `props` 链，K31/K32 已静态接线） | 已定义；L 域子 env 与 `ArchParser` 待实机/边界声明 |
| C10 | OWL 3 组件与模板约束 | 已定义 + 已落地 |
| K09/K10/K11/K12/K02 | E（服务/注册表扩展宿主）、J19/J20 | 已定义 + 已落地 |
| K16/K17/K18/K19/K21 | G/J10–J14/J25–J28/J37–J39 的边界部分 | 已定义；分级修正与规模补强见`doc/odoo-webclient-runtime-spec.md` §11.8 |
| K22–K30 | J01–J09（9 个未分级注册表面，含 `formatters` 从 K17 拆出、`public_components` 从 K19 拆出） | 第 1 步已定义，待第 2/3 步落地 |
| K31/K32 | J15/L01–L09（描述符键、`props` 链） | 第 1 步已定义；K32 现有界宿主（L1） |
| K33/K34/K36/K38 | J21/J24、D08/D13、M04/M05、§9 发现 8–14 | 第 1 步已定义；K33/K34 为 L1 宿主、K36 为 L2 宿主 |
| K35/K37/K39 | M01–M03、J25–J27、J12/J13/J14/J28 | 第 1 步已定义；K37/K39 为边界补强 |

**第 2 步收口（已完成）**：`EXTENSION_CONTRACTS` 由 22 行扩为 40 行（K22–K39，L1 27 / L2 6 / L3 7），每条带级别/目标消费者/Odoo 证据；L1 有纯准入函数与离线向量（`test_web_extensions_pure.mjs` 173/173），L2 有适配说明（K29 `App.publicComponents`、K31 `viewDescriptorProps`、K38 差异登记），L3 有证据与替代通道；`tests/test_web_vectors.py` 的接线静态断言（222/222）保证具名消费者接线。四条前置决策已决并落地：K32 视图 `props` 链升为 L1 有界宿主（`AppView.viewControllerContract` 与 9 个 `ViewControllerHost`），K36 client action URL 往返升为 L2 适配宿主（`App.clientActionStateUrl` 写回有界 history state、`start()` 恢复）；K33 bus 事件面与 K34 空 detail 清场/脏表单守卫为 L1 有界宿主，K35 由 `clientActionFromState` 具名消费。第 3 步已把准入接成 OWL 3 渲染容器与行为调用点并扩展 222/222 接线断言（`web_app.xml`/`web_views.xml`），实机验收仍待。

**第 1 步完成判据**：143 条契约均有唯一 ID、Odoo 证据、原生行为、addon 落点、门禁与结论；24 条发现已按严重度登记并给出处置建议；四份文档的计数、编号域与版本口径一致；第 1 步收口时的 22 行分级如实反映当时「第 2/3 步已落地的部分」，不把第 1 步定义冒充已实现。**三步法交接**：第 1 步定义 → 第 2 步契约代码、准入函数与门禁（已完成，见上）→ 第 3 步渲染容器已静态接线、实机验收仍待。
