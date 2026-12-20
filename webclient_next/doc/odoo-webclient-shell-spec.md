# Odoo 20 web client shell 表面规格（可替换）

> **入口**：`doc/odoo-webclient-native-spec.md` 是文档族入口与原生可观察事实基准；本文件是三层规格中的 **shell 表面层**规格，由入口 §0 路由而来。
> **定位**：本文件规定 LAYER 5 `data.shell_surface` 的**可替换表面**——chrome/nav、layout、dialog framing、theming——及其边界、原生证据与验收门禁。它是规范性规格与证据索引，不描述替换方实现、不复制 Odoo 源码/模板文本，全部为只读取证后的转述。
> **核心口径**：可换边界由「shipped module bundle code 是否 import/patch 该身份」判定，**不由视觉显著性判定**（`semantic.shell_replacement_boundary`）；view/field 渲染、action 派发、dialog/notification 语义、registry 键与服务身份都不属于可替换表面。规格框架中立：非 OWL 技术同样可以实现本层（`specification_goal`）。
> **取证口径**：Odoo 20 源码树 `/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD `8738f2d4d99e`，只读静态取证；行号沿用入口文档与 `doc/odoo-webclient-contract.md`、`doc/odoo-webclient-runtime-spec.md` §11（原 `doc/odoo-webclient-extension-spec.md`，已删除）、`odoo-webclient-spec.bnf` 已登记的证据，不引入新源码事实。实机抽样范围见入口 §14 第 6/7 条与 `doc/webclient-next-spec.md` §13.6；**B-W1…B-W17 全量实机验收仍未执行**。
> **路径约定**：`addons/web/...`、`odoo/...` 指 Odoo 源码树；`doc/...` 相对本 addon 根目录；无前缀的 Odoo 短路径（如 `webclient/webclient.js:15-71`）相对 `addons/web/static/src/`。
> **文档分工**：`doc/odoo-webclient-spec.bnf` 是规范性规格（LAYER 5 为本层锚点）；`doc/odoo-webclient-native-spec.md` 为入口与原生事实基准（其 §2.2 与 `[S]` 标记给出条目级归属）；`doc/odoo-webclient-modular-spec.md` 为必须复用的模块化底座；`doc/odoo-webclient-runtime-spec.md` 为可替换 runtime 中段；`doc/webclient-next-spec.md` 为替换方总规格与当前实现差距登记；C1–C10 / K01–K39 / A–J/L/M 与 B-W 实机项沿用既有编号域。**规范性边界正文**：视图呈现属本层可替换表面，但视图栈身份（`View`/`WithSearch`/`Controller`/`Renderer`、`js_class` 键、props 链）不可替换；可替换/保留边界正文已写入本文件 §8（不重复定义 `WCR-VIEW-006`，其逐条义务在 `runtime-spec.md` §12），跨版本差异正文见入口 §14 第 8 条。边界正文与原生事实同处本文件，二者不互相替代。

---

## 1. 范围与判读口径

| 项 | 口径 |
|---|---|
| 描述对象 | 原生 web client 的可替换可视外壳：chrome/导航、布局、对话框外框、主题，以及承载它们的引导模板与组件树表面 |
| 可替换性 | **可替换**（LAYER 5 `behavior.replace_shell_surface`）；其它技术可实现，但不得突破 §2 的边界 |
| 规格动词 | 「必须」= 当前 HEAD 可观察契约或 LAYER 5 must 级义务；「应当」= 允许版本/配置差异；「不得」= 不替实现方设立框架约束 |
| 证据等级 | 静态源码事实为主；既有实机抽样覆盖资产束编译、`/web`/`/odoo` 页面、ORM 往返与 Hoot 组件执行，不含完整原生壳启动/DOM 与 B-W 全量验收 |
| 非目标 | 不规定实现框架、不重写 action/view/dialog 服务语义、不宣称「完全兼容」、不改写入口文档 §1–15 编号 |

---

## 2. 边界：可替换表面与非表面

| 面 | 可替换（`shell_surface`） | 不可替换（保留契约身份/语义） |
|---|---|---|
| 内容 | chrome/nav、layout、dialog framing、theming | OWL 组件模型契约符号、registry 分类与校验、`patch` 工具、services、QWeb→OWL 编译器、ORM plugin、Odoo 自带 view/field 类身份 |
| 语义边界 | 仅视觉框与排布 | view/field 渲染、action 派发、dialog/notification 语义、registry 键与服务身份 |
| 模块扩展 | 自有外壳不改模块可见键 | `registry.add`（append）与 `patch(Class.prototype)`（modify）两条挂载点继续生效；被 patch 的类必须是实际渲染的同一对象 |

判定步骤（与 `semantic.runtime_subdivision_boundary` 衔接）：① 模块代码在寻址点引用身份 → 归 `doc/odoo-webclient-modular-spec.md`；② 只消费可观察行为 → 归 `doc/odoo-webclient-runtime-spec.md`；③ 纯视觉表面 → 归本文件。一个被 `patch` 的类即使同时渲染 UI，也不属于可替换表面（LAYER 5 `semantic.shell_replacement_boundary`）。

**术语澄清——视图呈现 vs 视图栈**：「视图呈现」指 form / list / kanban 等视图的**界面外观**（布局、字段排布、样式），归本文件 `layout` 表面，可替换；「视图栈」指产生它的 `View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` registry 键、描述符 props 链与模块 `patch` 目标，归 `doc/odoo-webclient-modular-spec.md` 的寻址面或 `doc/odoo-webclient-runtime-spec.md` 的中段契约，**不属本层**。二者由 BNF `spec.view_presentation_authority` 与 `semantic.shell_replacement_boundary.view_presentation` 登记。当前实现把自有 form/list/kanban 当外壳替换，L3 边界的成因是原生 patch 目标缺失，而非视图呈现归本层；架构图 `doc/odoo-client-layered-architecture.svg` 已按此口径标注。

---

## 3. 可替换表面契约

### 3.1 组件树图

```mermaid
flowchart TD
  WC[WebClient 根组件] --> NB[NavBar 与 systray]
  WC --> AC[ActionContainer 动态组件]
  WC --> MC[MainComponentsContainer]
  AC --> VC[View 与 Controller 内容 - 非 shell 表面]
  NB --> UM[UserMenu 系统托盘项]
```

图中每条边对应 §3.2/§4 已登记的原生事实；`View 与 Controller 内容` 为边界提示节点，不属可替换表面。图为正文索引，不新增源码事实。

### 3.2 四类表面

| 表面 | 必须保持的可观察契约 | 原生证据 | BNF / 编号域锚点 | 验收门禁 |
|---|---|---|---|---|
| chrome / nav | 根组件 `WebClient` 使用 `web.WebClient` 模板，静态组件为 `ActionContainer`/`NavBar`/`MainComponentsContainer`；非全屏时渲染 `NavBar`，随后始终渲染 `ActionContainer` 与 `MainComponentsContainer`；`NavBar` 消费 `systray`，用户菜单以 sequence 0 注册系统托盘项 | `webclient/webclient.js:15-71`、`webclient/webclient.xml:4-9`、`webclient/navbar/navbar.js:25`、`webclient/user_menu/user_menu.js:12,47`、`webclient/user_menu/user_menu.js:17`（BNF LAYER 5 证据） | C7/K09/K10/K11；`data.shell_surface.chrome` | 接线静态断言、模板审计、B-W 实机项待验 |
| layout | 动作容器订阅 `ACTION_MANAGER:UPDATE` 把 detail 存为 info，模板以 `t-component`/`t-props`/`t-key`/`o_action` 动态挂载当前控制器，空 detail 清场；全局组件容器经 `useRegistry` 逐个包 `ErrorHandler` 动态挂载，组件出错时移除、重渲染并在下一 tick 重抛 | `webclient/actions/action_container.js:9-25`、`core/main_components_container.js:8-46`、`webclient/actions/action_plugin.js:927-1081,1020,1059,1184,1206` | K01/K01b/K34；`data.shell_surface.layout` | `admitActionManagerUpdate` 向量、接线断言、Hoot |
| dialog framing | `ActionDialog extends Dialog`，模板 `web.ActionDialog` 继承 `web.Dialog`：以 `t-component` 渲染 `actionProps.ActionComponent` 替换默认 slot，标题前插 `DebugMenu`（仅 debug），`modal-body` 加 `o_act_window`（仅 act_window）；props 覆写 `slots` 可选、`withBodyPadding` 默认 false | `webclient/actions/action_dialog.js:7-30`、`webclient/actions/action_dialog.xml:4-21`、`core/dialog/dialog.js:40-65`、`webclient/actions/action_dialog.js:9`（BNF LAYER 5 证据） | C7/K03/K34；`data.shell_surface.dialog_framing` | 模板审计、静态向量、B-W 实机项待验 |
| theming | 引导模板 `web.webclient_bootstrap` 注入 `odoo.__session_info__` 与 `user_context`，print 束 `t-js="false"` 只出 CSS，`web.assets_web` 以 `t-css="false"` 只出 JS；暗/亮 CSS 由 `web.assets_web_dark` 与 `web.assets_web` 的 `t-js="false"` 调用提供 | `addons/web/views/webclient_templates.xml:277-310`、入口 §3 第 5 条（`[S]` 判定）、`addons/web/__manifest__.py:141-145,323,334-335` | C1/C2/C9/K14；`data.shell_surface.theming`；`shellStyleBundles` 向量 | `verify --doc` XML 良构、束接线静态断言、实机资产束编译抽样 |

`Dialog` 本体的 `dialogProps`、`dialog` 服务契约与 `target: "new"` 分派语义**不属于**本层；见入口 §11 与 `doc/odoo-webclient-runtime-spec.md` §4.2/§4.8。

---

## 4. 原生壳事实索引（入口文档中的 `[S]` 条目）

| 入口文档位置 | 归属本层的条目 | 说明 |
|---|---|---|
| §3 第 5 条（`[S]` 判定） | 暗/亮色 CSS 调用 | 引导模板其余事实（注入、响应头、准入）属 runtime/服务端基线 |
| §10 WebClient 组件树 | 整节（根组件、NavBar、ActionContainer、MainComponentsContainer、系统托盘） | 入口 §2.2 把 §10 整体归第二部（shell 层） |
| §11 `动作对话框组件` 行（`[S]`） | `ActionDialog` 视觉框 | 同表 `Dialog 基础契约`/`dialog 服务` 行与 `doActionButton` 语义归 runtime |
| §13 UI 容器与导航扩展行（`[S]`） | `main_components`/`systray`/`user_menuitems` 的 chrome/layout 表面 | 注册表消费契约、事件闭集与规模口径归模块化底座/中段 |
| §15 证据矩阵「层」列 | `S` 与 `R（含 [S]）` 行 | 逐行归属与判据见入口 §2.1/§2.2 |

---

## 5. 挂载点与宿主约束

1. 自有外壳**不得改变模块可见键**：`registry.category(kind).add` 的类别/键保持可寻址，`patch` 目标的类身份保持为实际渲染对象（`behavior.preserve_extension_mounts`、`data.extension_mount`）。
2. 桌面客户端可在 webview（Electron/Tauri）中承载本层，宿主窗口在契约之外，不改变 substrate 或挂载点规则（`desktop_host_neutral`、`shell_surface.note`）。
3. 换壳不得把 view/field 渲染、action 派发或 dialog/notification 语义当作表面一起替换；如同时替换 runtime 中段，须按 `doc/odoo-webclient-runtime-spec.md` 逐面成文并过 `gate_replaceable_runtime_conformance`。
4. 引导页与资产束入口的替换链（入口 §3/§4、总规格 §3–§5）保证原生入口不再生效；该链属实现范围陈述，本文件只登记其可观察契约。

---

## 6. 验收门禁与当前差距

| 合取条件 | 规范性来源 | 当前证据状态 |
|---|---|---|
| 仅替换四类表面 | `behavior.replace_shell_surface`、`semantic.shell_replacement_boundary` | 静态接线断言与模板审计已登记 |
| substrate 身份保真 | `data.runtime_substrate`、`behavior.gate_shell_conformance` | **部分达成**：服务栈/registry/ORM 复用成立；view/field 类身份因物理移除未保持 |
| 双挂载点保真 | `data.extension_mount`、`behavior.preserve_extension_mounts` | append 基本保真；modify 为 L3 边界（总规格 §1.8、K21/K37） |
| 数据契约对齐 | LAYER 1–4 `invariant.coverage` | 静态收口；实机验收未执行 |

既有手段：`verify --doc`、10 套无框架 mjs 纯向量、`test_web_vectors.py` 接线断言、`/web/tests` Hoot（见入口 §14 第 7 条）、`docs/addons/ERPForAll-webclient_next-还原对照.md` 的 B-W1…B-W17 实机项。**B-W 全量实机验收仍未执行**；静态门禁通过或模块 bundle 可执行均不构成「完全兼容」（`substrate_fidelity_not_executability`）。

---

## 7. 证据矩阵与文档关系

| 面 | 本文章节 | 主证据 | 规格锚点 |
|---|---|---|---|
| 边界判据 | §2 | `core/utils/patch.js:71`、`core/registry.js:95`、`views/view.js:94-101` | LAYER 5 `shell_replacement_boundary`、LAYER 7 `runtime_subdivision_boundary` |
| chrome / nav | §3.2 | `webclient/webclient.js:15-71`、`webclient/webclient.xml:4-9`、`webclient/navbar/navbar.js:25` | C7/K09/K10/K11、`shell_surface.chrome` |
| layout / 动态挂载 | §3.1/§3.2 | `webclient/actions/action_container.js:9-25`、`core/main_components_container.js:8-46` | K01/K01b/K34、`shell_surface.layout` |
| dialog framing | §3.2 | `webclient/actions/action_dialog.js:7-30`、`webclient/actions/action_dialog.xml:4-21` | C7/K03/K34、`shell_surface.dialog_framing`；语义归 runtime 见 `data.user_feedback_payload`（§8） |
| theming / 引导模板 | §3.2/§4 | `addons/web/views/webclient_templates.xml:277-310`、`addons/web/__manifest__.py:141-145,323,334-335` | C1/C2/C9/K14、`shell_surface.theming` |
| 挂载点与宿主 | §5 | `addons/web/static/src/webclient/switch_company_menu/switch_company_menu.js:189`、`core/utils/patch.js:71` | `extension_mount`、`desktop_host_neutral` |
| 门禁与差距 | §6 | `doc/webclient-next-spec.md` §1.8/§13.4、入口 §14 第 7 条 | `gate_shell_conformance`、B-W1…B-W17 |

新增表面事实或变更 `[S]` 条目时，须同步本文件 §3/§4/§7、入口文档对应章节与 §15「层」列、`odoo-webclient-spec.bnf` 的 `data.shell_surface` 及 `verify_ows_spec_dsl.py` 断言；不新建重复 ID，不因编排调整改章节号。


---

## 8. 规范性兼容边界正文（shell 表面 / WCR 边界）

> 本节把 `docs/owcs/SPECIFICATION.md` §8「Compatibility Boundaries」的规范性正文**写入本文件正文**（不是指针），并按 shell 层语义归位。用词依 RFC 2119/8174。本节不重复定义 WCR ID——呈现面义务的逐条正文在 `runtime-spec.md` §12（`WCR-VIEW-001…006`），底座面义务在 `modular-spec.md` §8；本节只陈述本层特有的「可替换 vs 保留」边界，是两处义务的 shell 侧读法。

**可替换表面（REPLACEABLE）**：一个 conforming client **MAY** 替换 shell（chrome、含视图呈现的 layout、theming、dialog framing），也 **MAY** 替换 runtime 中段，前提是 `SPECIFICATION.md` §1–§7 的身份面被保留。下列四类表面属本层可替换面：chrome / nav、layout / 动态挂载、视图呈现（renderer 外观）、dialog framing 与 theming。

**不可替换身份（PRESERVED）**：下列对象因 module code 按身份寻址而**不可替换**——`odoo.define` / bundle loader 绑定；registry 类别与键（`views`、`fields`、`actions`、`actionHandlers`、`error_handlers`、`systray`、`services`）；`View`/`WithSearch`/`Controller`/`Renderer` 类身份；patch 机制；`env.services` 入口；`call_kw` URL 契约。这些身份面横跨本层与 runtime / 底座层，本文件 §2/§3 的 `[S]` 归属判据即据此判定。

**dialog / notification 边界（本层与 runtime 的分界）**：本层只拥有 dialog 与 notification 的**视觉框架**（模态外观、通知条外观、`shell_surface.dialog_framing` / `theming`），可替换。其**服务语义**——`DialogPlugin.add` 的 LIFO 栈与 `deactivate`/`modal-open` 管理、`NotificationPlugin.add` 的同消息去重与 `closeFn`、`DialogOptionSchema`/`NotificationSchema` 校验、legacy service 别名与 `usePlugin` 双通道——属 runtime 不可替换面，落在 `data.user_feedback_payload` / `semantic.user_feedback_dispatch` / `behavior.emit_user_feedback`；替换 shell 不得改变这些语义。事件总线与 Plugin 机制同理：`data.event_bus_payload` 与 `data.plugin_service_resource` 是 runtime 身份面，不在本层可替换范围。

**扩展挂载保真（MUST）**：一个 conforming client **MUST** 同时保留两个扩展挂载——经 `registry.add` 追加、以及在稳定且实际被渲染的类身份上经 `patch` 修改；移除或重命名一个被 patch 的类会切断 modify 挂载，即不符合。这与本文件 §5「挂载点与宿主约束」及 `runtime-spec.md` §5 的 patch 目标身份契约同源。

**视图呈现 vs 视图栈身份（本层核心边界）**：`WCR-VIEW-006` 规定视图呈现可替换、视图栈身份（`View`/descriptor 链、`js_class` registry 键、`descr.props()` 链）必须保留。本文件 §2.2 把呈现条目标为 `[S]`、栈身份条目归入 runtime，正是该边界的落位；本节不重复定义 `WCR-VIEW-006` 正文，只说明其 shell 侧读法。

**版本适用性（MUST consult）**：上述义务以 20.0 基线为准；16.0–19.0 的差异（View/Field 基类仍 `SAME`、NavBar 身份与 `systray` 键仍 `SAME`、OWL 兼容层目录迁移为 `VERSION-SPECIFIC`）见入口 §14 第 8 条；版本差异不削弱 20.0 义务。不记 HEAD Revision，版本标识仅用语义化分支号。

> 成熟度与状态口径（45 条 WCR 全 `OPEN`/`M2`、CT `UNEXECUTED`、M4 不成立）以 `docs/owcs/SPECIFICATION-GOVERNANCE.md` 为准；本节只陈述边界正文，不宣称实现已达成。
