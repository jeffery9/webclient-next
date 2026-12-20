# Odoo 20 原生 web client 规格

> **定位**：本文件描述 Odoo 20 **原生 web client** 的可观察规格——服务端页面与路由、资产与模块加载、启动链、env 与服务插件栈、registry、模板系统、路由/URL 状态、WebClient 组件树、action 与 view 系统、模块扩展点及失败语义。它是 `webclient_next` 完全替换与兼容判定中的**被替换方基准**，不描述替换方实现、不给出替换方门禁、不复制 Odoo 源码/模板文本，全部为只读取证后的转述。
> **两部编排（2026-12-20）**：规范性规格拆为两层两部——**第一部 Client runtime 层**（identity-stable 保留面，对应 `doc/odoo-webclient-spec.bnf` LAYER 6 与 LAYER 5 的 `runtime_substrate`/`extension_mount`）与**第二部 WebClient shell 层**（可替换表面，对应 LAYER 5 的 `shell_surface`，含 chrome / layout（其中含 form / list / kanban 的**视图呈现**）/ theming / dialog framing）。§1–§2 是共同口径、§15 是跨两部的证据矩阵；判据见 §2.1，逐节归属见 §2.2，关系图见 §2.4。编排调整不改章节号，外部文档继续按 §1–§15 引用；四份文档族的入口、阅读顺序与维护规则见 §0。runtime 层内部另按 `odoo-webclient-spec.bnf` **LAYER 7** 细分为「②a 模块化底座（身份寻址点必须复用）/ ②b 可替换 runtime 中段（逐面成文并过门禁）」，分别见 `doc/odoo-webclient-modular-spec.md` 与 `doc/odoo-webclient-runtime-spec.md`；视图栈身份（`View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` 键、props 链与模块 `patch` 目标）属第一部的 ②a / ②b，其渲染出的视图呈现属第二部 shell。shell 表面见 `doc/odoo-webclient-shell-spec.md`；本文件章节与证据行号不因此改变。
> **规格目标（2026-12-20）**：两部都是**框架中立的可观察契约**：LAYER 5 定可替换的 shell 表面，LAYER 6 定 runtime 的接口/身份/生命周期；文中 OWL 3、`@odoo/owl`、`mountComponent` 等原生事实是 registered baseline 的取证与寻址点，**不是实现规定**。使用**非 OWL 技术同样可以实现 runtime 与 shell**，只要满足相同的接口/身份/生命周期、双挂载点边界与合取门禁（见 `doc/odoo-webclient-spec.bnf` 的 `specification_goal`、`framework_neutral_goal`、`no_framework_mandate`、`non_owl_conformance`）；本文件描述 OWL 不构成对非 OWL 实现的排除；LAYER 7 进一步要求可替换中段逐面成文并可验收（`doc/odoo-webclient-runtime-spec.md`）。
> **评审结论（2026-12-20）**：① 原 §2 的 10 行「分层总览」是取证/启动链路的横切阶段，与 BNF LAYER 5/6 的规范性两层并不对应，现降为 §2.3 链路索引；② 原生 shell 事实稀疏且分散（§3 第 5 条、§10、`§11` 的 `动作对话框组件` 行、§13 的 UI 容器行），主体仍是 runtime 基底，不标归属会把 action/view 渲染误当作可换壳面；③ 既有跨文档引用统一按 §1–15 编号，故保留编号，以「两部 + `[S]` 例外条目 + §15「层」列」完成拆分，不改证据行号、不复制模板文本、不新增源码事实。
> **取证口径**：Odoo 20 源码树 `/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD `8738f2d4d99e`，只读静态取证；Odoo Enterprise 与 ERPForAll 源码树同样只读。所有行号为该 HEAD 的快照，版本敏感处显式标注。**静态源码取证仍是本文件的主口径**；2026-12-18 小目标已在 `docker compose`（Odoo 20.0 + PostgreSQL 16，`odoo:20.0` 镜像 `20.0-20261102`）上完成资产束编译、`/web`/`/odoo` 页面、ORM 往返与 bus 推送抽样（走替换入口，见 `doc/webclient-next-spec.md` §13.6）。同日又在同一实例上运行了 Odoo 自带 `/web/tests` Hoot 套件：原生 view/field/widget/action 组件在测试资产束中于真实浏览器执行（`@web` 套件首轮 6557 passed / 15 failed，v5.290 复查 6558 passed / 14 failed，v5.291 复跑 6558 passed / 14 failed，失败均为日期/无头相机/拖拽/字体等环境敏感项，见 §14 第 7 条；替换 addon 自带的 `webclient_next_smoke`/`webclient_next_views` 共 18 条 135 assertions 全部通过，2026-12-18 v5.290 时为 12 条 98 assertions）；但 `/web/tests` 不加载原生 `web.webclient_bootstrap` 与 `web.assets_web`，完整原生 WebClient 壳的启动与 DOM 仍未通过原生入口实机验证，B-W1…B-W17 全量实机验收仍未执行。
> **路径约定**：`addons/web/...`、`odoo/...` 指 Odoo 源码树；`doc/...` 相对本 addon 根目录；`docs/...` 相对仓库根。证据一律给全路径或带行号的 `addons/web/static/src/...` 短引用，避免短路径与 Odoo 证据混淆。
> **本次更新摘要（2026-12-19，v5.308/v5.309 配套）**：§11 补原生 `target: "new"` 动作对话框契约（`DIALOG_SIZES`、`ActionDialog` 与 `web.ActionDialog` 模板、`dialogService.add(..., { onClose })` 更换旧对话框并传递 `onClose`、`_executeCloseAction`/`_removeDialog` 的 `onCloseInfo`）、`DialogPlugin`/`dialog` 服务（`useOwnedDialogs`）、`doActionButton` 的服务端调用与上下文/关闭/effect 行为、内置 client action（`reload_context`/`reload`/`soft_reload`/`home`/`display_notification`/`display_exception`）与用户菜单 `preferences` 项及 `res.users` 服务端契约；§12 补 `get_views` 服务端选项契约（`toolbar`/`load_filters`/`action_id`/`embedded_*` 与返回键）、arch 根 `activeActions` 与 list/form 控制器的 `readonly`/`mode`/`editable`/`multiEdit`（并注明原生 arch 无 `edit_mode` 属性）、`formatters` 22 个注册键与 20 个导出函数、原生字段辅助模块（`standard_field_props`、`file_handler`/`FileUploader`、`relational_utils` 导出与模板、`select_create` 对话框注册）、kanban 解析返回键与卡片 `templates`/`menu` 约定；§13 补应用侧 `form_compilers`（`mail` 的 `chatter_compiler`/`attachment_preview_compiler`）与 `dialogs`/`dialog` 服务行；§14 第 7 条更新 addon Hoot 为 18 条 135 assertions、`@web` 补 v5.291 复跑 6558/14；§15 证据矩阵同步新增行与锚点。
> **上次更新摘要（2026-12-18，v5.290 配套）**：§3 补 `/web/tests` 单元测试路由与 `web.unit_tests_suite` 模板；§4 补 `web.assets_unit_tests_setup` / `web.assets_unit_tests` 两个测试资产束的组成、2026-12-18 实测规模与替换 addon 追加的 2 个测试文件；§12 补原生 `fields` 组件的关系模型 `Record` 契约（第 8 条）与原生字段控件的类型/视图解析契约（`getFieldFromRegistry` 的前缀顺序、`widget`/`supportedTypes` 行为、form/list/card 的 `viewType` 与视图前缀注册，第 9 条）；§14 补 Hoot 过滤 hash、`WebSuite`/`MobileWebSuite`/`HootSuite` 运行约定、`@web` 套件两次实机结果（6557/15、6558/14）与 addon Hoot 结果（12 条 98 assertions）；§15 证据矩阵同步新增行与锚点。
> **文档分工**：本文件是四份文档族的唯一入口（§0 路由、BNF `spec.document_entrance` / `spec.document_family`）：`doc/odoo-webclient-modular-spec.md` 为必须复用的模块化底座、`doc/odoo-webclient-runtime-spec.md` 为可替换 runtime 中段、`doc/odoo-webclient-shell-spec.md` 为可替换 shell 表面，三者均由本文件 §0 与 §2 路由。另有既有编号域文档：`doc/odoo-webclient-contract.md` 是 C1–C10 契约索引与本 addon 落点对照；`doc/odoo-webclient-contract-audit.md` 是 A–J/L/M 143 条逐条审计底稿；K01–K39 分级规格见 `doc/odoo-webclient-runtime-spec.md` §11、全模块扩展面清单见本文件 §13.1（原 `doc/odoo-webclient-extension-spec.md` 已删除，内容并入此二处）；`doc/webclient-next-spec.md` 是替换方总规格；`docs/addons/ERPForAll-webclient_next-还原对照.md` 是源码级还原对照与 B-W 实机项。本文件补的是上述文档共同引用却尚未独立成文的「原生侧规格」。规范性兼容规格（client 必须遵守的义务）**正文已写入本文件族**：底座面 28 条见 `doc/odoo-webclient-modular-spec.md` §8、中段面 17 条见 `doc/odoo-webclient-runtime-spec.md` §12、shell 边界见 `doc/odoo-webclient-shell-spec.md` §8、五版本差异判定见本文件 §14 第 8 条，均逐字取自本 BNF `requirement` 层；`docs/owcs/` 保留章程、台账与取证底稿，本文件族与 OWCS 共享同一规格正文、不互相替代。

---

## 0. 文档族入口与维护约定

> 本节是**入口路由与维护约定**，不新增源码事实、不改 §1–§15 编号与证据行号、不替替换方设立门禁；规范性条款以 `doc/odoo-webclient-spec.bnf` 为准。

| 项 | 口径 |
|---|---|
| 入口 | `doc/odoo-webclient-native-spec.md`（本文件）是四份文档族的**唯一入口**与 Odoo 20 原生可观察事实基准；BNF `spec.document_entrance` 与 `spec.document_family` 登记同一口径，三份层规格的 `> **入口**` 行回指本文件 |
| 文档族 | ① 本文件（入口/原生事实基准，§1–§15）；② `doc/odoo-webclient-modular-spec.md`（模块化底座，寻址点身份必须复用）；③ `doc/odoo-webclient-runtime-spec.md`（底座与 shell 之间的可替换 runtime 中段，逐面完整契约与合取门禁）；④ `doc/odoo-webclient-shell-spec.md`（LAYER 5 可替换 shell 表面） |
| 规范性规格 | `doc/odoo-webclient-spec.bnf` **LAYER 1–7** 是规范性规格基准：LAYER 1–4 数据契约地板、LAYER 5 shell 表面与换壳边界、LAYER 6 runtime 接口/身份/生命周期、LAYER 7 runtime 细分与可替换中段；文档族解释并落证，不另立规格 |
| 数据契约定位 | 数据契约（§13 的 65 个 `data` 块）与其语义解释规则（BNF `semantic` 层，含 `field_value_formatting`）是 **client 必须履行的规范性义务**，不是对后端输出的描述性记录。client 必须实现这些数据形状并读出约定语义（含字段值→显示字符串、关系标签、动作/会话解释等），因为这些语义正是 client 正确表达 Odoo 功能与 UX 的必要条件；只返回正确字节而不实现语义属合规缺陷，非外观选择。可替换的仅为视觉样式（见 `docs/owcs/SPECIFICATION.md` P5 与 BNF `spec.data_contract_normativity`） |
| OWCS 兼容性规格体系 | 规范性兼容契约的**人类可读正文**已写入 `doc/odoo-webclient-modular-spec.md` §8 与 `doc/odoo-webclient-runtime-spec.md` §12（45 条 WCR，RFC 2119 用词），其**机器可读写照**是本 BNF 的 `requirement` 层（45 条 WCR，逐条 `id/level/statement/evidence/verification`）；二者冲突时以 BNF 为准。证据分级与成熟度的权威章程为 `docs/owcs/SPECIFICATION-GOVERNANCE.md`，需求台账与状态为 `docs/owcs/REQUIREMENTS-INDEX.md` 与 `docs/owcs/contracts/`，逐条追溯到证据与测试为 `docs/owcs/TRACEABILITY-MATRIX.md`，跨版本差异为 `docs/owcs/COMPATIBILITY-MATRIX.md` 与 `docs/owcs/15-version-baseline/`。本文件与三份层文档是**原生可观察事实基准**（被替换方），OWCS 是**规范性兼容规格**（client 必须遵守的义务）：前者提供证据、后者给出义务，两者不互相替代；本表的登记不新增源码事实、不改 §1–§15 编号与证据行号、不改成熟度口径 |
| 阅读顺序 | 本文件 §1–§2 判读口径与两部编排 → 按 LAYER 7 判据分读 ②/③/④ → 需规范条款回查 BNF；`doc/webclient-next-spec.md` 是替换方总规格与当前实现差距登记，C1–C10 / K01–K39 / A–J/L/M 与 B-W 实机项沿用既有编号域 |
| 三层判据 | 模块代码在寻址点引用身份（含视图栈身份） → ②a；只消费可观察行为（数据、事件、props、RPC 载荷、URL 状态，含视图行为链）→ ②b；纯视觉表面（含 form / list / kanban 的视图呈现）→ ④。判据见 LAYER 5 `semantic.shell_replacement_boundary` 与 `spec.view_presentation_authority`、LAYER 7 `semantic.runtime_subdivision_boundary`，不按视觉显著性或框架打包方式划分 |
| 维护规则 | 新增或变更契约面时同步相应层文档的清单/证据矩阵、BNF 对应块的 `specification` 字段、`tests/verify_ows_spec_dsl.py` 的文档族断言与本文件 §15「层」列；保持 `[S]` 标记与 §1–§15 编号、不新建重复 ID、不把 B-W1…B-W17 未执行写成已验收；旧名 `odoo-webclient-replaceable-runtime-spec.md` 不再是当前路径引用 |

本文件 §2 的「两部」是**规范性分层与阅读顺序**（runtime 保留面 / shell 可换面），§0 的②/③是 LAYER 7 对第一部的**内部细分**，④对应第二部；二者不冲突，混用「两部」与「三层」表述时以本行口径为准。

---

## 1. 范围与判读口径

| 项 | 口径 |
|---|---|
| 描述对象 | Odoo 20 原生 web client（`web` 模块的前端与承载它的服务端页面/资产链） |
| 规格动词 | 「必须」= 源码在当前 HEAD 可观察的既定行为；「应当」= 允许版本/配置差异；「不得」= 本文件不替替换方设立约束，边界判定见 `doc/webclient-next-spec.md` §1.2/§14 |
| 证据等级 | 静态源码事实（文件 + 行号）为主；2026-12-18 Odoo 20.0 实机抽样覆盖服务端页面、资产束编译、ORM 往返、bus 通道（替换入口，见 `doc/webclient-next-spec.md` §13.6），以及 Odoo 自带 `/web/tests` Hoot 套件中原生组件在真实浏览器的执行结果（`@web` 首轮 6557 passed / 15 failed、v5.290 与 v5.291 复查 6558 passed / 14 failed，见 §14 第 7 条）；不含原生 WebClient 壳的启动/DOM、性能、UI 视觉或跨版本行为验证 |
| 版本基线 | 源码 HEAD `8738f2d4d99e`；实机镜像 Odoo 20.0-20261102；EE 行为只在扩展面规模中引用既有取证，不展开 EE 源码规格 |
| 非目标 | 不描述 `webclient_next` 的任何组件、模板、门禁或落点；门户落地页只在服务端路由层登记为事实，不展开门户前端壳规格（范围决策见 `doc/webclient-next-spec.md` §14.1 第 6 条）；不复制 Odoo/EE/ERPForAll 代码、图标、文本或模板 |
| 两部拆分 | 第一部 Client runtime 层 = 须原样保留的基底、接口与身份（含视图栈身份与行为链）；第二部 WebClient shell 层 = 可替换的 chrome / layout / theming / dialog framing，其中 layout 含 form / list / kanban 的**视图呈现**。判据是「模块代码是否引用其身份」，不是视觉显著性（`doc/odoo-webclient-spec.bnf` LAYER 5 `semantic shell_replacement_boundary` / `spec.view_presentation_authority`、LAYER 6 `data runtime_identity`）；混合章节里的例外条目标记 `[S]`，其余条目属第一部；LAYER 7 的 ②a / ②b 细分与四份文档族路由见 §0，视图呈现与视图栈的区分见 §2.1 / §12 |
| 实现中立性 | OWL 相关事实是原生实现基线的取证与寻址点（evidence），不是对实现框架的约束；非 OWL 实现按同一两部契约、扩展挂载点与合取门禁判定，取证行号不变（判据见 BNF `invariant.normativity.non_owl_conformance` / `no_framework_mandate`） |
| 规范性兼容义务 | 本文件与三份层文档是**原生可观察事实基准**（被替换方）；client 必须遵守的**规范性兼容义务正文**已写入 `doc/odoo-webclient-modular-spec.md` §8（底座面 28 条：MODULE/REGISTRY/PATCH/SERVICE/ENV/ORM-004）与 `doc/odoo-webclient-runtime-spec.md` §12（中段面 17 条：ACTION/VIEW/ORM-001…003/EXT），合计 45 条逐字取自本规格 BNF `requirement` 层、用词依 RFC 2119/8174；shell 侧可替换/保留边界正文见 `doc/odoo-webclient-shell-spec.md` §8，五版本差异判定正文见本文件 §14 第 8 条。义务与事实同处文档族正文、互不替代；成熟度口径以 `docs/owcs/SPECIFICATION-GOVERNANCE.md` 为准 |

---

## 2. 两层拆分与分层总览

> 编排说明：§1–§15 章节号保持历史编号；两部是规范性分层与阅读顺序，不因编排调整改号。§2.3 的横切链路表是取证阶段索引，不构成第三层。

### 2.1 两部规范（规范性分层）

| 部 / 层 | 规范性口径 | BNF 对应 | 本文章节 | 主要证据 |
|---|---|---|---|---|
| 第一部 · Client runtime 层（保留面） | 模块代码据以 `import` / `registry.add` / `patch` / `useService` 的基底：接口、身份与生命周期；含**视图栈**（`View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` 键、描述符 props 链与模块 `patch` 目标）及其行为链；替换 shell 时不得替换、移除或重标识 | LAYER 6 `runtime_interface` / `runtime_identity` / `runtime_lifecycle`；LAYER 5 `runtime_substrate` / `extension_mount` / `semantic shell_replacement_boundary`；LAYER 7 `semantic.runtime_subdivision_boundary` / `spec.view_presentation_authority` | §3–§9、§11–§14（标记 `[S]` 的例外条目与视图呈现除外） | `addons/web/static/src/core/registry.js:60-205`、`env.js:100-118`、`views/view.js:206-250` |
| 第二部 · WebClient shell 层（可替换面） | chrome、layout、theming、dialog framing 四类表面，其中 **layout 含 form / list / kanban 等视图呈现**（界面外观、字段排布、样式）；判据是「模块代码是否引用其身份」，不是视觉显著性 | LAYER 5 `data shell_surface.layout` / `semantic shell_replacement_boundary.view_presentation` / `behavior replace_shell_surface` / `spec.view_presentation_authority` | §10，以及 §3 / §11 / §12 / §13 中标记 `[S]` 的条目与 §12 注明的视图呈现 | `addons/web/static/src/webclient/webclient.js:15-71`、`webclient/webclient.xml:4-9`、`webclient/actions/action_dialog.xml:4-21`、`views/kanban/kanban_record.xml:19,31`（呈现面） |

规范性裁定（依 LAYER 5 `behavior replace_shell_surface` 与 `semantic shell_replacement_boundary`、LAYER 7 `spec.view_presentation_authority`）：**视图栈身份与渲染语义**（`View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` 键、props 链、view/field 渲染语义）、action 派发、dialog/notification 语义、registry 键与服务身份均**不属**可替换表面；但视图栈**渲染出的外观**（form / list / kanban 的视图呈现）属第二部 `shell_surface.layout`，可替换。`ActionDialog` 的**视觉框**与表单/列表/看板的外观归第二部，其 `dialog` 服务契约、`target: "new"` 分派语义与产生外观的视图栈归第一部。§14 的实机边界、§15 的证据矩阵是两部共用的取证口径，不作为规范性主张。两部都只约束**可观察面**（寻址点、签名、身份关系、表面范围、挂载点与门禁），实现框架自由：OWL 是原生基线事实，非 OWL 实现依 `specification_goal` / `non_owl_conformance` 达成同一契约即可，工程内部机制依 `no_engineering` 不在规格内。

第一部内部按 LAYER 7 `semantic.runtime_subdivision_boundary` 再分 ②a / ②b（见下表）；本文件 §3–§9、§11–§14 的主体事实是两部共用的取证基线，底座寻址点清单由 `doc/odoo-webclient-modular-spec.md` 承载、中段逐面契约与门禁清单由 `doc/odoo-webclient-runtime-spec.md` 承载、四类表面与 `[S]` 条目索引（含视图呈现）由 `doc/odoo-webclient-shell-spec.md` 承载；三份层规格的完整阅读与维护路由见 §0。

| LAYER 7 细分 | 归部 | 判据 | 层规格 | 本文件主要取证落点 |
|---|---|---|---|---|
| ②a 模块化底座 `module_substrate` / `patch_target_identity` | 第一部 | 模块代码在寻址点引用身份，必须复用；视图栈身份在此 | `doc/odoo-webclient-modular-spec.md` | §4–§8、§12 第 2–6 条、§13、§14 |
| ②b 可替换 runtime 中段 `replaceable_runtime_middle` | 第一部 | 只消费可观察行为，须逐面成文并过七项合取门禁；视图行为链在此 | `doc/odoo-webclient-runtime-spec.md` §1–§10、§11（K01–K39） | §9、§11、§12 第 1/4/7/10–14 条 |
| ③ shell 表面 `shell_surface` | 第二部 | 纯视觉表面，可替换；含视图呈现 | `doc/odoo-webclient-shell-spec.md` §2 | §10、§3/§11/§12/§13 的 `[S]` 条目 |

术语澄清——「视图呈现」与「视图栈」：「视图呈现」指 form / list / kanban 的界面外观（布局、字段排布、样式），属第二部 shell 的 `layout` 表面，可替换；「视图栈」指 `View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` registry 键、描述符 props 链与模块 `patch` 目标，属第一部身份/行为面（②a 身份、②b 行为，BNF `spec.view_presentation_authority` 与 `semantic.shell_replacement_boundary.view_presentation`）。替换视图呈现是换壳；替换视图栈是 runtime 替换，受 LAYER 7 门禁约束。架构图 `doc/odoo-client-layered-architecture.svg` 与 §2.4 已按此口径标注。

### 2.2 章节归属

| 章节 | 层 | 归属说明 |
|---|---|---|
| §3 服务端页面与路由契约 | 第一部，含 `[S]` | 入口路由、准入顺序、引导上下文与资产束调用属 runtime 生命周期；第 5 条暗/亮色 CSS 调用属 shell theming |
| §4 资产束与模块加载 | 第一部 | bundle 声明、`odoo.define` 模块系统、测试束组成对应 LAYER 6 `runtime_lifecycle.load` |
| §5 启动链 | 第一部 | `startWebClient` / `mountComponent` / OWL `App` 装配与全局量 |
| §6 env 与服务插件栈 | 第一部 | `services` Resource、`useService` / `usePlugin` 与 env bus（LAYER 6 `runtime_interface.services`） |
| §7 registry 契约 | 第一部 | `category` / `add` / `get` / `addValidation` / UPDATE 与类别形状（LAYER 6 `runtime_interface.registry`） |
| §8 模板系统 | 第一部 | `getTemplate` / `registerTemplate` / `t-inherit` 与 QWeb→OWL 编译链 |
| §9 路由与 URL 状态 | 第一部 | `router.current`、`stateToUrl` / `urlToState`、动作栈状态构造与回写 |
| §10 WebClient 组件树 | 第二部 | `WebClient` / `NavBar` / `ActionContainer` / `MainComponentsContainer` 是 chrome 与 layout 表面；`ActionContainer` 的动态挂载位按 §2.1 归第二部，模块按身份引用的扩展点仍归第一部 |
| §11 action 服务与动作栈 | 第一部，含 `[S]` | 动作派发、控制器栈、`dialog` 服务、client action 与 `doActionButton` 语义为保留面；`动作对话框组件` 行的视觉框标 `[S]` |
| §12 view 系统 | 第一部，含 `[S]` | `get_views`、`View` / `WithSearch` / `Controller` / `Renderer` 视图栈、`fields` / `formatters` 与 arch 解析归第一部（身份属 ②a、行为属 ②b）；第 14 条 kanban 卡片模板等所呈现的 form / list / kanban 外观归第二部 shell 的 `layout`，见 §12 开头术语澄清 |
| §13 模块扩展点 | 第一部，含 `[S]` | 注册表面、`patch()` / `t-inherit` / bus 事件是双挂载路径；UI 容器与导航扩展行标 `[S]` |
| §14 失败语义与版本敏感项 | 第一部（跨部取证边界） | 失败语义属 runtime；第 6/7 条的实机边界与 Hoot 结果是两部共用的验证口径 |
| §15 证据矩阵与文档关系 | 共同部 | 以「层」列标注每行归属，只作索引不新增规范性主张 |

> 「层」列是 §2.1 的两部归属口径，**不等同** LAYER 7 的 ②a / ②b / ③ 细分；第一部的底座/中段划分与第二部的四类表面（含视图呈现）分别由 §0 路由的三份层规格承载，`[S]` 例外条目与 §12 注明的视图呈现归 shell 表面，其余归第一部。

### 2.3 原生链路（横切取证阶段，非规范分层）

| 阶段 | 职责 | 主要证据 |
|---|---|---|
| 服务端页面 | SPA 路由、会话/引导上下文、响应头、引导模板与资产束调用 | `addons/web/controllers/home.py:49-105`、`addons/web/views/webclient_templates.xml:277-310` |
| 资产/模块加载 | bundle 声明与 include/replace、`odoo.define` 模块系统、按需 `loadBundle` | `addons/web/__manifest__.py:141-145`、`addons/web/static/src/module_loader.js:47-70`、`addons/web/static/src/core/assets.js:95-178` |
| 启动链 | `main.js` → `startWebClient` → `mountComponent` → OWL `App` + 插件就绪 → 根组件挂载与全局量 | `addons/web/static/src/main.js:1-10`、`start.js:27-66`、`env.js:100-118` |
| env 与服务栈 | `makeEnv` Proxy、OWL 3 `Plugin`/`Resource` 服务、`useService`/`usePlugin`、env bus | `addons/web/static/src/core/services.js:1-10`、`core/utils/hooks.js:111,157-175`、`env.js:32-45` |
| 注册表 | 带 sequence 的键值注册表、UPDATE 事件、子类别与校验 schema | `addons/web/static/src/core/registry.js:60-205`、`core/registry_hook.js:3-25` |
| 模板 | `t-inherit` 扩展合并、模板注册、处理器与 App 的模板配置 | `addons/web/static/src/core/templates.js:38-77,143-229` |
| 路由/URL 状态 | `router.current`、actionStack、stateToUrl/urlToState、ROUTE_CHANGE、`makeState`/`loadState` | `addons/web/static/src/core/browser/router.js:10-12,126,176,278,446-462`、`webclient/actions/action_plugin.js:1906-1930` |
| 组件树 | `WebClient` → `NavBar` / `ActionContainer` / `MainComponentsContainer` 与动态 `t-component` 挂载 | `addons/web/static/src/webclient/webclient.js:15-71`、`webclient/webclient.xml:4-9`、`webclient/actions/action_container.js:9-25` |
| 动作与视图 | action plugin/controllerStack、view service/get_views、View 描述符与 Controller/Renderer | `addons/web/static/src/webclient/actions/action_plugin.js:154-169,927-1081`、`views/view.js:206-250,351-449` |
| 测试与验证 | `/web/tests` 路由与 Hoot 套件、`web.assets_unit_tests_setup`/`web.assets_unit_tests` 测试束、模块过滤 hash | `addons/web/controllers/webclient.py:98-107`、`addons/web/views/webclient_templates.xml:261-278`、`addons/web/tests/test_js.py:13-230`、`addons/web/__manifest__.py:422-471` |

### 2.4 分层关系图（两部 + LAYER 7 细分）

```mermaid
flowchart TD
  subgraph HOST[承载页 - 两部之外的宿主面]
    A[controllers/home.py SPA 路由与引导页]
  end
  subgraph RT[第一部 Client runtime 层 - 保留面]
    B[web.assets_web 资产束]
    subgraph SUB[②a 模块化底座 - 身份寻址点必须复用]
      C[module_loader odoo.define 模块系统]
      E[OWL App + services Resource/Plugin]
      I[registry 类别与模板编译器]
      H[视图栈身份 View / WithSearch / Controller / Renderer]
    end
    subgraph MID[②b 可替换 runtime 中段 - 逐面成文并过门禁]
      D[startWebClient 与 mountComponent]
      J[router 与 URL 状态]
      K[action 派发与 get_views / props 行为链]
    end
  end
  subgraph SH[第二部 WebClient shell 层 - 可替换面]
    F[WebClient 根组件 / chrome / theming]
    G[ActionContainer 动态挂载位]
    L[视图呈现 form / list / kanban 外观]
  end
  A --> B
  B --> C
  C --> D
  D --> F
  E --> I
  I --> H
  J --> G
  K --> H
  F --> G
  G --> H
  H --> L
```

> 图示只表达归属路由，不新增源码事实；②a / ②b / ③ 的判据与文档族路由见 §0 / §2.1，节点证据见 §2.3 与 §15。视图栈身份在 ②a、行为链在 ②b，视图呈现在 ③；替换视图呈现属于换壳，替换视图栈受 LAYER 7 门禁约束。

---

## 第一部 · Client runtime 层（identity-stable 保留面）

> 本部自 §3 起：§3–§9 属本部，§10 为第二部，§11–§14 回到本部（章节号连续不改）。混合章节里标记 `[S]` 的条目归第二部，原位保留以免拆散证据链；逐节归属见 §2.2。

---

## 3. 服务端页面与路由契约

1. **入口路由**：`addons/web/controllers/home.py:49-50` 的 `web_client` 接受 `/web`、`/odoo`、`/odoo/<path:subpath>`、`/scoped_app/<path:subpath>`，`type='http'`、`auth="none"`，并用 `readonly=_web_client_readonly` 只读判定（`home.py:45-46`）。
2. **准入顺序**：`ensure_db()` → 无 `session.uid` 重定向到 `/web/login` 并带 `redirect` → `redirect` 参数短路 → `check(session, request)` → 非内部用户重定向 `/web/login_successful` → `touch()` 续期 → `update_env(user=...)` → `_on_webclient_bootstrap()` → `webclient_rendering_context()`（`home.py:52-70`）。
3. **引导上下文与页面**：`browser_cache_secret` 由 `_session_token_get_values()` 的 HMAC 生成并只放进该页面（`home.py:76-78`），随后 `request.render('web.webclient_bootstrap', qcontext=context)`，响应头 `X-Frame-Options: DENY` 与 `Cache-Control: no-store`（`home.py:80-83`）；`AccessError` 重定向 `/web/login?error=access`（`home.py:84-85`）。
4. **菜单端点**：`/web/webclient/load_menus` 为 `auth='user'`、`readonly=True`、`check_identity=False` 的 GET，调 `ir.ui.menu.load_web_menus` 并返回 `no-store` JSON（`home.py:87-105`）；注释明确该端点由 `fetch` 而非 `rpc` 调用，因此绕过 `CheckIdentityException` 捕获。
5. **引导模板**：`addons/web/views/webclient_templates.xml:277-310` 的 `web.webclient_bootstrap` 注入 `odoo.__session_info__` 与 `user_context`（`:286-287`），print 束以 `t-js="false"` 只出 CSS（`:298`），`web.assets_web` 以 `t-css="false"` 只出 JS（`:299`），暗/亮色 CSS 分别由 `web.assets_web_dark` 与 `web.assets_web` 的 `t-js="false"` 调用提供（`:302,305`）。`[S]` 判定：暗/亮色 CSS 调用属第二部 theming 表面；本条其余事实属第一部（见 §2.1）。
6. **登录/门户落地**：`/web/login`（`home.py:110`）与 `login_successful_external_user`（`home.py:176`）为服务端路由事实；本文件不展开门户壳规格。
7. **实机抽样（2026-12-18）**：`docker compose` 的 Odoo 20.0 实例上 `/web` 与 `/odoo` 可达并渲染，`/app`、`/app/foo` 返回 404；登录页只加载替换入口的 `webclient_next.assets_web.min.css` 与 `webclient_next.assets_web.min.js`，范围见 `doc/webclient-next-spec.md` §13.6。
8. **单元测试入口**：`addons/web/controllers/webclient.py:98-107` 的 `/web/tests`（`type='http'`、`auth='user'`、`readonly=True`）由 `unit_tests_suite` 渲染 `web.unit_tests_suite`（`addons/web/views/webclient_templates.xml:261-278`），上下文注入 `server_version`、`server_version_info` 与 `ir.ui.view.get_view_info()`；模板在 `head` 中先调用 `web.assets_unit_tests_setup`，再以 `defer_load="True"` 调用 `web.assets_unit_tests`，经 `web.layout` 输出标题 `Web Unit Tests`。该路由不调用 `web.webclient_bootstrap`，也不加载 `web.assets_web` 与原生 `web/static/src/main.js`/`start.js`，因此与 `/web`/`/odoo` 的 SPA 入口是两套独立资产入口。

---

## 4. 资产束与模块加载

> **规范性落点**：本节是原生可观察事实基准；其规范性规格由 `odoo-webclient-spec.bnf` 的 `data.asset_bundle_contract`（束声明/指令顺序/递归 include/编译/`/web/bundle/<name>`/bundle_params/缓存/命名失败/单入口引导）、`data.module_loader_contract`（`define` 签名/重复名/依赖就绪顺序/`module-started`/失败集合/`odoo.define` 与 `odoo.loader` 全局导出）、对应语义块与 `behavior.preserve_bundle_and_loader` 承接，并进入 `gate_replaceable_runtime_conformance` 的合取门禁。二者属 `module_substrate`，**不可替换、不可重标识**；框架实现自由（非 OWL 亦可），但必须复现同一可观察面。寻址点清单见 `doc/odoo-webclient-modular-spec.md` §3，逐块落点见 `doc/odoo-webclient-runtime-spec.md` §10。

1. **束声明**：`addons/web/__manifest__.py:141-145` 的 `web.assets_web` 以 `('include', 'web.assets_backend')` 打底，再列 `web/static/src/main.js` 与 `web/static/src/start.js`；`web.assets_web_print`（`:323`）与 `web.assets_web_dark`（`:334-335`，include `web.assets_web`）是 CSS 侧束；`web.assets_backend_lazy_dark` include `web.assets_backend_lazy`（`:138-140`）。`ir.asset` 的 include/prepend/append/replace 与 `assetsbundle.py` 编译、`js_transpiler.py` 包装成 `odoo.define` 的证据见契约索引 C9 与审计 §9。
2. **模块系统**：`addons/web/static/src/module_loader.js:47-70` 的 `define(name, deps, factory, lazy)` 校验 name/deps/factory 类型、忽略重复模块名；非 lazy 模块立即 `addJob` 并做错误检查。`startModules`/`startModule`（`:217-243`）按依赖就绪顺序执行工厂、登记 `modules` 并派发 `module-started` 事件；`odoo.define` 与 `odoo.loader` 在 `:247-248` 暴露。
3. **按需加载**：`addons/web/static/src/core/assets.js:95-143` 的 `assets.getBundle` 用 `/web/bundle/<name>` 加 `session.bundle_params` 取回 `cssLibs`/`jsLibs`，以 `globalCache` 去重，失败抛 `AssetsLoadingError`；重试参数为 3 次、5s 基础延迟、2.5s 递增（`:101-105,204-208`）。`assets.loadBundle`（`:156-178`）只接受字符串束名，按 `options.css`/`options.js` 开关分别加载并 `Promise.all` 汇总。
4. **视图侧的 lazy 束**：`addons/web/static/src/views/view.js:358-368` 在 `js_class` 未注册时按 `color_scheme` cookie 加载 `web.assets_backend_lazy` 或 `web.assets_backend_lazy_dark`，使业务模块后注册的描述符可见。
5. **实机抽样（2026-12-18）**：Odoo 20.0 资产束流水线可编译 `webclient_next.assets_web`（含 `@web/*` 模块与三条 remove glob），CSS 无 `Style error`/`A css error occurred`；运行时 `odoo.loader.failed.size = 0`、jobs 308、modules 878、factories 1186。原生 `webclient`/`views`/`search` 模块因替换方物理移除未进入运行，见 `doc/webclient-next-spec.md` §13.6。
6. **测试束组成（源码）**：`addons/web/__manifest__.py:422-452` 的 `web.assets_unit_tests_setup` 依次列 `web/static/src/module_loader.js`、OWL/Owl2 兼容层、`web/static/lib/hoot/**/*`（remove `ui/hoot_style.css` 与 `tests/**/*`）、`web/static/tests/_framework/hoot_module_loader.js`，随后 `('include', 'web.assets_backend')` 与 `('include', 'web.assets_backend_lazy')`，再列 `public/**/*.js`（remove `public_root.js`/`public_root_instance.js`/`database_manager.js`/`error_notifications.js`）、`public/**/*.xml`、`web/static/tests/public/**/*.xml` 与 `webclient/clickbot/clickbot.js`；`web.assets_unit_tests`（`:459-466`）由 `web/static/tests/**/*` 起底并 remove `tours/**/*` 与 `ignore_missing_deps/**/*`。因为 setup 束 include 了 `web.assets_backend` 与 `web.assets_backend_lazy`，原生 `views/**`、`search/**`、`webclient/**` 模块与 `fields` 注册表组件都在测试环境中被编译加载；`main.js`/`start.js` 只直接列在 `web.assets_web`（`:141-145`），不进入测试束。
7. **测试束实测规模（2026-12-18，Odoo 20.0-20261102，安装替换 addon 后）**：通过 `ir.qweb._get_asset_content` 读取，`web.assets_unit_tests_setup` 共 2959 个文件；`web.assets_unit_tests` 共 1116 个文件，其中 `.test.js` 715 个，包含替换 addon 追加的两个测试文件 URL `/webclient_next/static/tests/webclient_next_smoke.test.js` 与 `.../webclient_next_views.test.js`（共 12 条测试、98 assertions）；`/web/tests` 页面只加载 `web.assets_unit_tests_setup.min.css/js` 与 `web.assets_unit_tests.min.css/js`，不加载 `webclient_next.assets_web` 的样式或脚本。

---

## 5. 启动链

1. `addons/web/static/src/main.js:1-10` 调 `startWebClient(WebClient)`；注释说明该文件独立成文件是为了让 EE 以子类 WebClient 替换入口。
2. `addons/web/static/src/start.js:27-40` 的 `startWebClient` 先写 `odoo.info`（db、server_version、server_version_info、isEnterprise 取版本尾字符 `e`）、`odoo.isReady=false`，在 `isSecureContext` 且存在 `browser_cache_secret` 时以 `RPCCache("rpc", registry_hash, browser_cache_secret)` 安装 `rpc` 缓存，再 `await whenReady()`。
3. `start.js:41` 以 `mountComponent(Webclient, document.body, { name: "Odoo Web Client" })` 挂载；非安全上下文在 `:43-49` 打印错误日志；`body` 类按 RTL、`userId===1`、`odoo.debug`、触屏依次加 `o_rtl`/`o_is_superuser`/`o_debug`/`o_touch_device`（`:51-63`），最后 `odoo.isReady=true`（`:65`）。
4. `addons/web/static/src/env.js:100-118` 的 `mountComponent`：`makeEnv()` → `new App({ customDirectives, dev, env, getTemplate, globalValues, name, plugins: services, translatableAttributes: ["data-tooltip"], translateFn, ...appConfig })` → `await app.pluginManager.ready` → `app.createRoot(component, {...appConfig}).mount(target)` → `odoo.__WOWL_DEBUG__ = { root }`，返回 `{ env, app, root }`。
5. `env.js:32-45` 的 `makeEnv` 返回 Proxy；`REMOVED_KEYS`（`:16-25`）对已迁移的 `env.debug`/`env.isSmall` 读取抛错并指明替代物，`env.bus` 由 `EnvBusBridgePlugin` 在插件启动后写入（`:33`）。`customDirectives.click` 与 `globalValues.click`（`:47-87`）提供 `t-custom-click` 的 click/auxclick 双监听与修饰键语义。

---

## 6. env 与服务插件栈

1. **OWL 3 服务资源**：`addons/web/static/src/core/services.js:1-10` 把 `services` 定义为 `new Resource({ name: "services", validation: t.constructor(Plugin) })`；框架启动在此注册的所有 `Plugin` 子类，见 `env.js:109` 的 `plugins: services`。`Resource<T>`（`lib/owl/owl.d.ts:312-337`、`owl.js:1434-1470`）持响应式 `items`，按 `sequence` 升序（默认 50）排序，`add` 先按 `validation` 断言类型；`Plugin` 子类声明 `static id`/`static sequence`、`setup()`、可选 `static scoped(plugin, scope)`；`PluginManager`（`owl.d.ts:375-384`）按 sequence 启动并提供 `getPlugin`/`getPluginById`/`startPlugin`，`usePlugin` 返回 scoped 视图（`:708`），`providePlugins` 为子树注入（`:1022`）。契约块：`data.plugin_service_resource`、`semantic.plugin_service_resolution`、`behavior.resolve_plugin_service`。
2. **组件侧消费**：`addons/web/static/src/core/utils/hooks.js:157-175` 的 `useService(serviceName)` 从 `useEnv().services` 取值，缺失即抛 `Service ... is not available`，并按 `SERVICES_METADATA` 用 `protectMethod` 绑定作用域；`useBus(target, type, listener)` 见 `:111`，`useRegistry` 见 `addons/web/static/src/core/registry_hook.js:3-25`（组件挂载前订阅 UPDATE、销毁时移除）。
3. **双通道过渡**：`addons/web/static/src/webclient/actions/action_plugin.js:1981-2002` 的 `ActionPlugin extends Plugin` 由 `services.add(ActionPlugin)` 注册；同文件 `:2010-2017` 仍保留 `actionService` 的 `start(){ return usePlugin(ActionPlugin) }` 并 `registry.category("services").add("action", actionService)`，注释标为 OWL 3 迁移期的临时兼容层。`views/view_service.js:45-48` 的 `viewService` 亦属该旧通道（`dependencies: ["orm","ui"]`、`async: ["loadViews"]`）。
4. **事件总线**：`GlobalBusPlugin`（`core/global_bus_plugin.js:5-11`）以 `useConfig("bus", instanceOf(EventBus).optional(() => new EventBus()))` 暴露单例 `bus`，可由 config 注入替代实例；`EnvBusBridgePlugin`（同文件 `:15-24`，`static sequence = 1`）在 `setup()` 中令 `env.bus = globalBus.bus`，桥接 legacy 与插件两条消费路径。`useBus(target, type, listener)`（`core/utils/hooks.js:111-115`）在 `onMounted` 订阅、`onWillUnmount` 退订。事件名是**开放集**：`ACTION_MANAGER:UPDATE`/`UI-UPDATED`、`WEB_CLIENT_READY`、`WEBCLIENT:LOAD_DEFAULT_APP`、`mail.message/delete` 等，业务模块可新增事件名；`rpcBus`、`routerBus` 为独立总线（`views/view_service.js:51`、`core/browser/router.js:12`）。契约块：`data.event_bus_payload`、`semantic.event_bus_dispatch`、`behavior.subscribe_event_bus`。

---

## 7. registry 契约

| 语义 | 当前 HEAD 行为 | 证据 |
|---|---|---|
| 数据结构 | `Registry extends EventBus`，`content` 为 `key -> [sequence, value]`，另有 `subRegistries` 与缓存 `elements`/`entries` | `addons/web/static/src/core/registry.js:60-81` |
| add | 校验 schema（仅 debug 模式，`:14-19`）、`force` 决定重复键是替换还是抛 `DuplicatedKeyError`、默认 `sequence=50`、force 时保留旧 sequence，触发 `UPDATE { operation, key, value }` | `:95-114` |
| get | 无默认值且键缺失时抛 `KeyNotFoundError`；有默认值时返回默认值 | `:122-128` |
| contains / getAll / getEntries | `contains` 直接查 `content`；`getAll`/`getEntries` 按 sequence 升序（默认 50）并缓存，返回拷贝 | `:136-165` |
| remove / UPDATE 缓存 | `remove` 删键并触发 UPDATE；UPDATE 监听把 `elements`/`entries` 置空以重算 | `:77-80,172-177` |
| category | 惰性创建并返回子 `Registry`，子类别名即新 Registry 的 `name` | `:186-191` |
| addValidation | schema 只能设置一次，随后对现有条目全部校验 | `:193-201` |
| 全局实例 | `export const registry = new Registry()`，类别形状由类型声明约束 | `:204-205`、`@types/registries/registries.d.ts:83-103` |

声明的类别包括 `action_handlers`、`actions`、`cogMenu`、`dialogs`、`effetcs`、`error_dialogs`、`error_handlers`、`favoriteMenu`、`formatters`、`form_compilers`、`group_config_items`、`lazy_components`、`main_components`、`parsers`、`public_components`、`public.interactions`、`sample_server`、`systray`、`ir.actions.report handlers`（`addons/web/static/src/@types/registries/registries.d.ts:83-103`）；业务模块还使用 `views`、`fields`、`view_widgets`、`kanban_examples` 等未在该接口列出的类别，全模块清单与判定规则见本文件 §13.1.4/§13.1.5。典型形状校验见 `addons/web/static/src/core/main_components_container.js:10-15`（`Component` 必填、`props` 可选）。

---

## 8. 模板系统

1. **编译与继承**：`addons/web/static/src/core/templates.js:38-77` 的 `_getTemplate` 解析 `t-inherit`/`t-inherit-mode`、按 `blockId` 合并扩展并递归取父模板；`checkPrimaryTemplateParents`（`:129`）与 `clearProcessedTemplates`（`:136`）提供一致性检查与缓存清理。
2. **注册与消费**：`getTemplate(name)` 缓存已处理模板（`:143-149`）；`registerTemplate(name, url, templateString)` 拒绝同名不同源注册并返回反注册函数（`:156-180`）；`registerTemplateExtension(inheritFrom, url, templateString)` 按父模板与 blockId 分组登记扩展（`:187-217`）；`registerTemplateProcessor`（`:222-224`）与 `setUrlFilters`（`:229`）提供编译期挂钩。
3. **App 配置**：`env.js:100-113` 把 `getTemplate`、`customDirectives`、`globalValues`、`translateFn`、`translatableAttributes` 与 `dev` 传给 OWL `App`。
4. **内联模板**：部分核心容器以 `xml` 内联模板定义并交给动态组件，例如 `addons/web/static/src/webclient/actions/action_container.js:9-25` 的 `web.ActionContainer` 与 `core/main_components_container.js:17-47`；多数模板由资产束中的 XML 经 `registerTemplate` 登记。
5. **视图编译器**：`addons/web/static/src/views/view_compiler.js:195` 的 `ViewCompiler`、`:478` 的 `useViewCompiler` 把 arch 编译为 OWL 模板；`form_compilers` 类别承载 form 侧编译器扩展，替换方判定为边界（见 `doc/webclient-next-spec.md` §14.3）。

---

## 9. 路由与 URL 状态

1. **状态形状**：`addons/web/static/src/core/browser/router.js:10` 的 `PATH_KEYS` 为 `resId`/`action`/`active_id`/`model`；`routerBus`（`:12`）在状态变化时派发 `ROUTE_CHANGE`（`webclient/webclient.js:42-49` 订阅）。`parseHash`（`:79`）与 `parseSearchQuery`（`:87`）解析 URL 片段与查询串。
2. **双向转换**：`stateToUrl`（`:126`）与 `urlToState`（`:176`）负责状态↔URL，`actionStack` 逐段映射为路径（`:129-160`）；`startRouter`（`:278-295`）在模块加载时调用（`:462`），把 `PATH_KEYS` 与 `actionStack` 登记为不显式出现在 URL 的键。
3. **写入语义**：`router`（`:446-460`）暴露 `current`、`stateToUrl`、`urlToState`、`pushState`、`replaceState`、`cancelPushes`、`addLockedKey`、`hideKeyFromUrl`、`skipLoad`；push/replace 为防抖实现（`:453-455` 注释标明是待移除的过渡手段），并对历史条目标题做补偿（`core/browser/router.js:384-396`）。
4. **动作栈状态**：`WebClient.loadRouterState`（`webclient/webclient.js:73-140`）读取 `router.current.menu_id`、`sessionStorage.menu_id` 与 `router.current.actionStack?.[0]?.action` 还原当前菜单，再调 `actionService.loadState()`；仅有 `menu_id` 的旧 URL 回退为 `doAction(actionId, { clearBreadcrumbs: true })`，加载后按动作反查菜单并处理 hash 锚点滚动。
5. **反查与构造**：`addons/web/static/src/webclient/actions/action_plugin.js:544-578` 的 `_getActionParams` 从 `state.action` 先用 `actionRegistry.contains`，否则 `getEntries().find(a => a[1].path === state.action)` 反查；命中即构造 `{ context, params: state, tag, type: "ir.actions.client" }`，并在 `clientAction.path` 存在时补 `path`；`state.active_id/active_ids` 单独组 `context`，`sessionStorage.current_action` 用于公司切换等场景。`loadState`（`:1865-1882`）先用 `_controllersFromState` 恢复虚拟控制器栈，再据此 `doAction`。
6. **回写**：`makeState`（`:1906-1930`）对每个控制器优先以 `action.path || action.id` 作 `actionState.action`，否则 client action 用 `tag`、act_window 用 `model`，并补 `view_type`/`resId`/`active_id` 等；`_updateUI` 在控制器挂载后提交 `controllerStack` 并 `pushState(..., { sync: true })`（`:1080-1081`）。

---

## 第二部 · WebClient shell 层（可替换表面）

> 本部正文为 §10；§3 / §11 / §13 中标记 `[S]` 的条目按 §2.2 亦归本部。`dialog` 服务契约、action 派发与 view/field 渲染语义不在本部（LAYER 5 `data shell_surface.boundary`）。

---

## 10. WebClient 组件树

1. **根组件**：`addons/web/static/src/webclient/webclient.js:15-21` 的 `WebClient` 使用 `web.WebClient` 模板，静态组件为 `ActionContainer`/`NavBar`/`MainComponentsContainer`；`webclient/webclient.xml:4-9` 在非全屏时渲染 `NavBar`，随后始终渲染 `ActionContainer` 与 `MainComponentsContainer`。
2. **setup**：`webclient.js:23-71` 取 `menu`/`action`/`title` 服务，`useOwnDebugContext`、`usePlugin(DebugModePlugin)`（激活时向 `systray` 注册 debug 菜单，sequence 100），`proxy({ fullscreen:false })`；事件订阅包括 `routerBus:ROUTE_CHANGE`（加载期间禁用 `pointerEvents`）、`ACTION_MANAGER:UPDATE`/`ACTION_MANAGER:UI-UPDATED`（全屏态）、`WEBCLIENT:LOAD_DEFAULT_APP`；`onMounted` 调 `loadRouterState()` 并触发 `WEB_CLIENT_READY`；`onWillStart` 注册 service worker。
3. **动作容器**：`addons/web/static/src/webclient/actions/action_container.js:9-25` 订阅 `ACTION_MANAGER:UPDATE` 把 `detail` 存为 `info` 并 `render(this)`，模板以 `t-component="this.info.Component"`、`t-props`、`t-key`、`className="'o_action'"` 动态挂载当前控制器；空 detail 即清场（`action_plugin.js:1059`）。
4. **全局组件容器**：`addons/web/static/src/core/main_components_container.js:8-46` 取 `main_components` 类别并 `addValidation`，模板以 `useRegistry` 的 `entries` 逐个包 `ErrorHandler` 动态挂载；组件出错时从列表中移除、重渲染并在下一 tick 重抛。
5. **导航与系统托盘**：`addons/web/static/src/webclient/navbar/navbar.js:25` 消费 `systray` 类别；`webclient/user_menu/user_menu.js:12,47` 消费 `user_menuitems` 并以 sequence 0 注册 `web.user_menu` 系统托盘项。

---

## 第一部 · Client runtime 层（续）

> 自 §11 起回到 runtime 层，至 §14 结束；章节号保持原编号。§11 的 `动作对话框组件` 行按 `[S]` 例外归第二部。

---

## 11. action 服务与动作栈

| 契约 | 当前 HEAD 行为 | 证据 |
|---|---|---|
| 管理器 | `useActionManager(router)` 建立 `controllerStack` 与虚拟栈 | `addons/web/static/src/webclient/actions/action_plugin.js:154-190` |
| 派发入口 | `doAction(actionRequest, options)`、`doActionButton(...)`；未知动作类型才走 `action_handlers` 的 `get(type, null)` 默认分支，无 `*` 通配 | `:1541,1595,1568-1575`；差异登记见审计 D03 |
| UI 提交 | `_updateUI` 计算 `nextStack`、触发 `ACTION_MANAGER:UPDATE`、控制器挂载成功后提交栈并同步 URL | `:927-1081` |
| 事件 | `ACTION_MANAGER:UPDATE`（含空 detail 清场）与 `ACTION_MANAGER:UI-UPDATED` 驱动 `ActionContainer` 与 `WebClient` | `:1020,1059,1184,1206` |
| client action | `_executeClientAction` 取 `actions` 条目，`action.path \|\|= clientAction.path`；Component 形态先过脏表单守卫、读 `target`、`extractProps`、`displayName` 再 `_makeController`/`_updateUI`；函数形态调 `clientAction(env, action, options)` 并把返回值交给 `doAction` | `:1370-1397` |
| 脏表单守卫 | `clearUncommittedChanges` 经 `CLEAR-UNCOMMITTED-CHANGES` 收集回调、`Promise.all` 等待，任一 `false` 即否决离开 | `:94-99,1375-1378` |
| 标准 props | `standardActionServiceProps` 七键：`action`、`actionId`、`className`、`globalState`、`state`、`resId`、`updateActionState` | `:101-109` |
| 报表 | `ir.actions.report handlers` 类别 `getAll()` 依次尝试 | `:1430` |
| 迁移兼容 | `ActionPlugin` 注册到 `services` Resource，同时旧 `registry.category("services")` 保留 `action` 服务名 | `:1981-2017` |
| `target: "new"` 动作对话框 | `_executeActWindowAction`/`_executeClientAction` 构造控制器后交 `_updateUI(controller, options)`；`_updateUI` 在 `action.target === "new"` 时不把控制器挂入 ActionContainer，而以 `ActionDialog` 为类、`{ ActionComponent: ControllerComponent, actionProps: controller.props, actionType: action.type, title?, size?, header?, footer? }` 为 props 调 `dialogService.add(...)`：`title` 取 `action.name`（数组取首项），`size` 取 `DIALOG_SIZES[action.context.dialog_size]`（`extra-large→xl`、`large→lg`、`medium→md`、`small→sm`），`header`/`footer` 取自 `action.context`；新对话框入栈时 `nextDialog.remove()` 关闭前一个并承接其 `onClose`（沿用 `options.onClose`）；控制器挂载后的 `onMounted` 才把 `dialog` 切到 `nextDialog`，渲染出错则 `removeDialogFn?.()`；关闭经 `_removeDialog(closeParams)` 的 `{ onClose, remove }` 先 `await onClose?.(closeParams)` 再移除并置空 `dialog`；`_executeCloseAction(params)` 有对话框时走 `_removeDialog(params.onCloseInfo)`，无对话框时调 `params.onClose?.(params.onCloseInfo)`。`_getActionMode` 对 `target: "new"` 固定返回 `"new"`（注释明确不可被 override），form 视图在 `target === "new"` 时 `viewProps.readonly = false` 且无 `onSave` 时默认在 `params.closable` 下 `doAction({ type: "ir.actions.act_window_close" })` | `webclient/actions/action_plugin.js:121-126,342-351,692,764-785,927-1143,1523-1528` |
| `[S]` 动作对话框组件 | `ActionDialog extends Dialog`，模板 `web.ActionDialog` 继承 `web.Dialog`：用 `t-component` 渲染 `actionProps.ActionComponent` 替换默认 slot，在标题前插 `DebugMenu`（仅 debug 模式），`modal-body` 加 `o_act_window` 类（仅 `actionType === "ir.actions.act_window"`）；props 覆写 `slots` 为可选、`withBodyPadding` 默认 `false`，并 `useOwnDebugContext()` | `webclient/actions/action_dialog.js:7-30`、`webclient/actions/action_dialog.xml:4-21` |
| Dialog 基础契约 | `dialogProps`：`contentClass`/`bodyClass`（`""`）、`fullscreen`（`false`）、`footer`/`header`（`true`）、`size` 选择 `sm\|md\|lg\|xl\|fs\|fullscreen`（默认 `lg`）、`technical`（`true`）、`title`（`"Odoo"`）、`slots`（`default` 必填、`header`/`footer` 可选）、`withBodyPadding`（`true`）、`onExpand?`；`Dialog extends Component`，模板 `web.Dialog`，`static props = dialogProps` 且以 `useProps(this.constructor.props)` 读取 | `core/dialog/dialog.js:40-65` |
| dialog 服务（OWL 3 插件 + 旧服务名） | `DialogPlugin extends Plugin` 调 `overlay.add(DialogWrapper, ...)`，为每个对话框注入 `subEnv = { id, close, isActive }`（`close(params)` 即 `remove(params)`），`onClose` 在 overlay 移除时 `await options.onClose?.(closeParams)` 且只执行一次；`add(dialogClass, props, options)` 校验 `DialogOptionSchema { onClose?, rootRef?, scope? }` 并返回 `remove` 函数；对话框以 LIFO 栈 + `deactivate`/`modal-open` body class 管理，关闭时 pop 并恢复新栈顶、栈空则移除 `modal-open`；服务经 `services.add(DialogPlugin)` 注册，同时保留 `dialogService = { start(){ return usePlugin(DialogPlugin) } }` 并注册到 `registry.category("services")` 的 `"dialog"`；`useOwnedDialogs(options)` 包装 `useService("dialog").add` 并在组件卸载时自动关闭所有已开对话框（`options.withScope` 时带 `scope`） | `core/dialog/dialog_plugin.js:29-132`、`core/utils/hooks.js:232-249` |
| notification 服务（OWL 3 插件 + 旧服务名） | `NotificationPlugin extends Plugin` 以内部 `Resource`（`name: "notifications"`，校验 `NotificationOptionWrapperSchema`）承载 `{ id, props, onClose }`；`add(message, options)` 校验 `NotificationSchema`（`type ∈ warning/danger/success/info`、`title`、`sticky`、`buttons`、`autocloseDelay`、`onClose`），对相同 `message.toString()` 的既有通知先 `close` 去重，返回 `closeFn`；`close` 触发 `onClose` 并从 Resource 删除；经 `services.add(NotificationPlugin)` 与 `registry.category("services").add("notification", notificationService)` 双注册，legacy `start()` 返回 `usePlugin(NotificationPlugin)`。契约块：`data.user_feedback_payload`、`semantic.user_feedback_dispatch`、`behavior.emit_user_feedback` | `core/notifications/notification_plugin.js:24-101` |
| `doActionButton` 契约 | 入参 `params` 与 `{ isEmbeddedAction, newWindow }`；`name` 与 `special` 均空直接返回；`params.special` → `{ type: "ir.actions.act_window_close", infos: { special: true } }`；`type: "object"` → `rpc("/web/dataset/call_button/${resModel}/${name}", { args, kwargs: { context }, method, model })`，返回非对象时按 `act_window_close` 处理；`type: "action"` → `_loadAction(name, context)`；合并上下文顺序为 `makeContext([currentCtx, params.buttonContext, activeCtx, action.context])` 后 `doAction(action, { newWindow, onClose, stackPosition, viewType })`；`params.close` 触发 `_executeCloseAction()`；`params.effect` 经 effect 服务展示；缺 `type` 时抛 `InvalidButtonParamsError` | `webclient/actions/action_plugin.js:1595-1735` |
| 内置 client action | `actions` 注册项可为 `(env, action[, options])` 函数（返回值交给 `doAction`）或 Component 类；`reload` 用 `action.params.menu_id`/`action_id` 构造路由并 `router.pushState(route, { replace: true, reload: true })`（替换成功才重载）；`reload_context` 直接调用 `reload`；`soft_reload` 取 `action.currentController` 并 `action.restore(controller.jsId)`；`home` 先以 1s 间隔轮询 `/web/webclient/version_info`（失败每 250ms 重试）再 `location.assign("/" + location.search)`；`display_notification` 按 `params`（`sticky`/`title`/`type`/`links` 等）发通知并返回 `params.next`；`display_exception` 以 `makeErrorFromResponse(action.params)` 抛出 | `webclient/actions/client_actions.js:9-105` |
| 用户菜单与偏好服务端契约 | `user_menu_items` 注册顺序 `support`、`shortcuts`、`separator`、`preferences`、`install_pwa`、`log_out`、`share_url`；`preferencesItem()` 返回 `{ type: "item", id: "preferences", description: _t("My Preferences"), sequence: 50 }`，回调调 `orm.call("res.users", "action_get")`、写入 `actionDescription.res_id = user.userId` 后 `action.doAction(...)`；服务端 `res.users.action_get()` 返回 `self.sudo().env.ref("base.action_res_users_my").read()[0]`，`preference_save()` 返回 `{ type: "ir.actions.client", tag: "reload_context" }`，`action_change_password_wizard()` 为 `target: "new"` 的 `ir.actions.act_window`（`res_model: "change.password.wizard"`） | `webclient/user_menu/user_menu_items.js:65-80,148-156`、`odoo/addons/base/models/res_users.py:764-766,1051-1068` |

`doAction` 的类型分派（`action_plugin.js:1541-1595`）处理 `ir.actions.act_url`、`ir.actions.act_window`（`target !== "new"` 时入控制器栈）、`ir.actions.act_window_close`（`_executeCloseAction({ onClose, onCloseInfo: action.infos })`）、`ir.actions.client`、`ir.actions.server`、`ir.actions.report`，未知类型走 `action_handlers` 的 `get(type, null)`，仍无则抛错。动作栈的完整实现细节（`controllerStack`/`_makeController`/`_updateUI`/`_computeStackIndex` 等价物）属于原生内部机制；替换方明确不引入这些结构，见 `doc/webclient-next-spec.md` §14.1 第 2 条。

实机抽样（2026-12-18）：替换入口下必填校验（`Name is required.`）、状态按钮 Confirm→Posted→Reset to Draft 与 Cancel→Reset to Draft 均与服务端 ORM 状态一致，失败网络请求 0；这些结果验证的是服务端动作/ORM 往返，不包含原生 `action_plugin.js` 管理器在浏览器中的行为（见 `doc/webclient-next-spec.md` §13.6）。

---

## 12. view 系统

> **术语澄清（与 §2.1、BNF `spec.view_presentation_authority` 一致）**：本节取证的是**视图栈**——`View` / `WithSearch` / `Controller` / `Renderer` 类、`js_class` registry 键、`descr.props()` 链与模块 `patch` 目标，归第一部（身份寻址点属 ②a 模块化底座、行为链属 ②b 可替换中段）；由它渲染出的 form / list / kanban **视图呈现**（界面外观、字段排布、样式）属第二部 shell 的 `layout` 表面，可替换，见 `doc/odoo-webclient-shell-spec.md` §2 与 `doc/odoo-client-layered-architecture.svg`。第 14 条 kanban 卡片模板等是呈现面的原生证据，不改变本节其余条目的 runtime 归属。替换视图呈现不改变本节取证事实；替换视图栈则受 LAYER 7 门禁约束。

1. **视图服务**：`addons/web/static/src/views/view_service.js:45-125` 的 `loadViews` 在 `RPC:RESPONSE` 上监听 `ir.ui.view`/`ir.filters` 的更新方法并触发 `CLEAR-CACHES "get_views"`；按 `actionId`/`embeddedActionId`/`embeddedParentResId`/`loadIrFilters`/`loadActionMenus` 组 `options`，小屏与 debug 分别补 `mobile`/`debug`，`context` 只保留 `lang` 与 `*_view_ref`；随后 `orm.cache({type:"disk"}).call(resModel, "get_views", [], { context, views, options })` 并把 `result.models`/`result.views` 投影为 `ViewDescriptions`（`fields`、`relatedModels`、各类型 `arch/id/custom_view_id` 与 `actionMenus`/`irFilters`）。
2. **View 组件**：`addons/web/static/src/views/view.js:206-250` 的 `View` 用宽松 `useProps()`，要求 `resModel`/`type`，`arch` 与 `fields`、`searchViewArch` 与 `searchViewFields` 必须成对；`setup` 以 `useSubEnv` 注入 `keepLast`、`config`（`getDefaultConfig()` 叠加 `env.config`）与回调记录器，`onWillStart` 加载视图。
3. **描述符解析**：`:351-386` 解析 arch XML，`js_class` 优先取 arch 属性、其次 `props.jsClass`、最后 `type`；未注册则加载 lazy 束；`computeViewClassName` 加 `o_view_controller`；`env.config` 被赋 `rawArch`/`viewArch`/`viewId`/`viewType`/`viewSubType`/`noBreadcrumbs` 与 `extractLayoutComponents(descr)`。
4. **props 三参链**：`:397-439` 组出 `info`/`arch`/`fields`/`relatedModels`/`resModel`/`useSampleModel`/`className`，把非 `STANDARD_PROPS` 的额外 props 透传，确定 `searchMenuTypes` 与 `canOrderByCount`，最后 `descr.props(viewProps, descr, this.env.config)`（有 `props` 时才调用）；`:441-449` 把 `descr.Controller` 记为 `this.Controller`、`finalProps` 记为 `componentProps`，并组 `WithSearch` 所需的 `SearchModel` 等。
5. **挂载形态**：`addons/web/static/src/views/view.xml:4-8` 的 `web.View` 模板以 `WithSearch` 的 `t-slot-scope` 包裹动态 `t-component="this.Controller"` 与 `t-props="this.componentProps"`；`views/standard_view_props.js:3-26` 给出 Controller 端 `useProps` 所需的标准键（`info`/`resModel`/`arch`/`fields`/`domain`/`groupBy`/`searchMenuTypes` 等）。
6. **注册面**：`@types/registries/views_registry.d.ts:25-36` 约束 `views` 描述符形状；`fields`/`view_widgets` 分别由 `views/fields/field.js:15-17` 与 `views/widgets/widget.js:5` 消费；`ArchParser`/`Compiler` 与 `form_compilers` 属于编译链，证据与版本敏感口径见 `doc/odoo-webclient-contract-audit.md` §5.4 L 与发现 23。
7. **实机抽样（2026-12-18）**：替换入口按真实 `get_views` 响应工作（描述符、`fields`、`arch` 与视图切换器），列表/表单/Kanban/Activity 视图及 x2many/many2one/many2many 的 ORM 往返均以 Odoo 20 服务端响应为准；原生 `View`/`Controller`/`Renderer` 组件经由 Odoo 自带 `/web/tests` Hoot 套件在真实浏览器执行（见 §14 第 7 条），但原生入口 `/web` 在该实例上被替换壳接管，完整原生 WebClient 壳未走原生启动链（另见 `doc/webclient-next-spec.md` §13.6）。
8. **原生字段组件的 Record 契约**：`addons/web/static/src/views/fields/standard_field_props.js:11-16` 规定字段组件 props 为 `{ id?, name, readonly?, record }`，其中 `record` 是关系模型 `Record`（`@web/model/relational_model/record`）。原生组件直接读取 `record.data[name]`、`record.fields[name]`（`.type`/`.trim`/`.size`/`.relation`/`.selection`）、`record.isFieldTranslatable(name)` 与 `record.model`：`CharField.setup` 读 `record.data[name]` 并在 `shouldTrim`/`maxLength`/`isTranslatable` 读 `record.fields[name]` 与 `isFieldTranslatable`（`views/fields/char/char_field.js:42-59`）；`SelectionField.setup` 读 `record.fields[name].type`（`views/fields/selection/selection_field.js:26-29,72-96`）；`X2ManyField` 读 `record.fields[name]` 与 `record.data[name]` 的 `resModel`/`currentIds`（`views/fields/x2many/x2many_field.js:48,109,118,153`）；`Field` 组件自身也在 `views/fields/field.js:150,363,409,438-439,483` 读 `record.data`/`record.fields`。这些组件由 `web.assets_backend` 内的 `views/fields/**` 注册到 `fields` 类别（如 `registry.category("fields").add("char", ...)`），仅当 `record` 提供上述关系模型形状时才能挂载。
9. **原生字段控件的类型/视图解析契约**：`views/fields/field.js:17` 以 `fields` 类别建立 `fieldRegistry`；`Field.parseFieldNode(node, models, modelName, viewType, jsClass)`（`:222-229`）读取 `<field>` 的 `name`/`widget` 属性与 `models[modelName].fields[name].type`，交给 `getFieldFromRegistry(fieldType, widget, viewType, jsClass)`（`:115-137`）解析控件。解析规则：前缀序列在 `jsClass` 存在时为 `[jsClass, viewType, ""]`，否则为 `[viewType, ""]`；`findInRegistry(key)` 按前缀顺序尝试 `${prefix}.${key}`（空前缀为 `key`）并返回首个命中项。若节点带 `widget`：按 `widget` 查到的控件为最终结果，即使它声明了 `supportedTypes` 且不包含当前 `fieldType`，原生也只 `console.warn("The widget: ... don't support the type ...")` 而不回落；`widget` 未查到则 `console.warn("Missing widget: ...")` 后回落到按 `fieldType` 查找；按 `fieldType` 未查到（或未提供 widget 时）返回 `{ component: DefaultField }` 兜底。`viewType` 由各 arch parser 传入：`form_arch_parser.js:19` 传 `"form"`、`list_arch_parser.js:24` 传 `"list"`、`card_arch_parser.js:29` 传 `"card"`（kanban 经 `KanbanArchParser` 复用 `CardArchParser`，见 `views/kanban/kanban_arch_parser.js:9`），因此同一字段在不同视图会命中不同注册项。原生 `fields` 类别除无前缀基础项（如 `char`、`badge`、`selection`）外，现有 5 个 `list.*` 项（`list.one2many`/`list.many2many`/`list.binary`/`list.text`/`list.many2many_tags_avatar`）与 6 个 `card.*` 项（`card.one2many`/`card.many2many`/`card.many2many_tags`/`card.many2many_tags_avatar`/`card.many2one_avatar`/`card.properties`）；`supportedTypes` 在 `fieldRegistry.addValidation` 中校验数组元素必须属于 `validFieldTypes`（`views/fields/field.js:66-77`）。此外 `CardArchParser.parse` 在字段未显式指定 `widget` 且类型为 `many2many` 时会补写 `widget="many2many_tags"`（`views/card/card_arch_parser.js:23-29`）后再调用 `getFieldFromRegistry`，属于视图级默认控件行为。
10. **`get_views` 服务端选项与返回契约**：`odoo/addons/base/models/ir_ui_view.py:2931-3001` 的 `get_views(views, options=None)` 文档规定返回值只能依赖请求的视图类型、访问权限、视图访问规则、`options`、`context.lang` 与 `TYPE_view_ref`；`options` 支持 `toolbar`（为每个视图写 `view['toolbar']`，按 `ir.actions.actions.get_bindings(model)` 把 `report`→`print`、`action`→`action` 的绑定按 `binding_view_types` 分配，未指定时分配到全部请求视图）、`load_filters`（仅在请求含 `search` 时写 `views['search']['filters'] = ir.filters.get_filters(model, action_id, embedded_action_id, embedded_parent_res_id)`）与 `action_id`；返回 `{ views: { viewType: { arch, id, custom_view_id, toolbar?, filters? } }, models: { model: { fields: fields_get(allfields=..., attributes=_get_view_field_attributes()) } } }`（各视图的 `models` 被弹出合并进顶层 `models`）。前端 `views/view_service.js:45-125` 的 `loadViews` 组装 `loadViewsOptions`：`action_id`（`options.actionId || false`）、`embedded_action_id`、`embedded_parent_res_id`、`load_filters`（`options.loadIrFilters || false`）、`toolbar`（`(!context?.disable_toolbar && options.loadActionMenus) || false`），其余未知选项原样透传；小屏补 `mobile: true`、debug 激活补 `debug: true`；`context` 过滤为仅 `lang` 与 `*_view_ref`；调用 `orm.cache({ type: "disk" }).call(resModel, "get_views", [], { context, views, options })` 后投影为 `{ fields, relatedModels, views: { [viewType]: { arch, id, custom_view_id, actionMenus?, irFilters? } } }`（`toolbar`→`actionMenus`、`filters`→`irFilters`）。
11. **arch 根 `activeActions` 与 list/form 控制器模式**：`views/utils.js:160-170` 的 `getActiveActions(rootNode)` 从 arch 根读取 `edit`/`create`/`delete`（经 `exprToBoolean(attr, true)`，缺省 `true`），并派生 `duplicate = create && duplicate(attr, true)`，返回 `{ type: "view", edit, create, delete, duplicate }`。`FormArchParser.parse`（`views/form/form_arch_parser.js:8-50`）返回 `{ activeActions, autofocusFieldIds, disableAutofocus, fieldNodes, widgetNodes, xmlDoc }`，遇 `properties`/`properties_definition` 字段时追加 `activeActions.addPropertyFieldValue = true`。`ListArchParser`（`views/list/list_arch_parser.js:232-273`）扩展 `activeActions` 加 `exportXlsx`/`createGroup`/`editGroup`/`deleteGroup`（对应 `export_xlsx`/`group_create`/`group_edit`/`group_delete`，缺省 `true`），并解析 `className`、`editable`、`multiEdit`（仅 `activeActions.edit` 为真时取 `multi_edit`，否则 `false`）、`openFormView`（仅 `editable` 为真时取 `open_form_view`，否则 `false`）、`defaultGroupBy`（逗号分隔）、`limit`/`countLimit`/`groupsLimit`（`parseInt`）、`noOpen`、`rawExpand`、`decorations`、`defaultOrder` 与 `openAction`。控制器侧：list 控制器 `readonly` prop（`:60`）参与 `editable = (!props.readonly && archInfo.editable) || false`（`:82`）、`hasOpenFormViewButton`（`:83`）与 `multiEdit: !props.readonly && archInfo.multiEdit`（`:234`）；form 控制器 `readonly` prop 默认 `false`（`views/form/form_controller.js:133`），初始 `mode: !props.readonly && this.canEdit ? "edit" : "readonly"`（`:395`），另有 `buttonTemplate`/`buttonDialogTemplate` props（`:140-141`）。**当前 HEAD 原生 arch 没有 `edit_mode` 属性**（`views/` 与 `webclient/` 仅见无关的 CSS 类名 `o_edit_mode`），编辑/只读由 `readonly` prop、`activeActions.edit` 与上下文共同决定；任何 `edit_mode` 语义属于替换方扩展，不得记作原生行为。
12. **`formatters` 注册表**：`views/fields/formatters.js` 导出 20 个 `format*` 函数（`formatBinary`、`formatBoolean`、`formatChar`、`formatDate`、`formatDateTime`、`formatFloat`、`formatFloatFactor`、`formatDuration`、`formatFloatTime`、`formatInteger`、`formatMany2one`、`formatX2many`、`formatMonetary`、`formatPercentage`、`formatReference`、`formatMany2oneReference`、`formatSelection`、`formatText`、`formatHtml`、`formatJson`，`:30-519`），多数带 `extractOptions`；`:521-544` 向 `registry.category("formatters")` 注册 22 个键：`binary`、`boolean`、`char`、`date`、`datetime`、`float`、`float_factor`、`float_time`、`html`、`integer`、`json`、`many2one`、`many2one_reference`、`one2many`、`many2many`（与 `one2many` 共用 `formatX2many`）、`monetary`、`percentage`、`properties`、`properties_definition`（后两者共用内部 `formatProperties`）、`reference`、`selection`、`text`。
13. **原生字段辅助模块契约**：`views/fields/file_handler.js:8-22` 的 `FileUploader extends Component`（模板 `web.FileUploader`，`file_handler.xml:4-20`）props 为 `{ onClick?, onUploaded, onUploadComplete?, multiUpload?, checkSize?(true), inputName?, fileUploadClass?, acceptedFileExtensions?, showUploadingText?(true), allowedMIMETypes? }`；`onFileChange`（`:36-70`）按 `validFileType` 过滤文件、按 `checkSize` 调 `checkFileSize`、用 `getDataURLFromFile` 读取后 `onUploaded({ name, size, type, data, objectUrl })`，多文件上传结束调 `onUploadComplete({})`；`validFileType`（`:80-93`）对不在 `allowedMIMETypes` 白名单内的 MIME 发通知并拒绝。`views/fields/relational_utils.js` 导出 `useSelectCreate`（`:54`，内部用 `useOwnedDialogs` 打开 `SelectCreateDialog`，`noCreate: !activeActions.create`）、`useActiveActions`（`:87`）、`useSpecialData`（`:150`）、`many2XAutocompleteProps`（`:197`）、`Many2XAutocomplete`（`:225`，模板 `web.Many2XAutocomplete`）、`useOpenMany2XRecord`（`:624`，默认组件 `FormViewDialog`）、`x2ManyFieldDialogProps`（`:696`）、`X2ManyFieldDialog`（`:709`，模板 `web.X2ManyFieldDialog`，组件含 `Dialog`/`FormRenderer`/`ViewButton`）、`useAddInlineRecord`（`:899`）、`useOpenX2ManyRecord`（`:915`）、`useX2ManyCrud`（`:1026`）；对应模板 `web.X2ManyFieldDialog`、`web.Many2XAutocomplete`、`web.X2ManyFieldDialogDefaultButtons` 在 `relational_utils.xml:4-46`。`SelectCreateDialog` 在 `views/view_dialogs/select_create_dialog.js:35,126` 定义并注册为 `registry.category("dialogs")` 的 `"select_create"`。这些模块随 `views/**` 位于 `web.assets_backend`，不属于其它独立注册表。
14. **kanban 解析与卡片模板约定**：`views/kanban/kanban_arch_parser.js:7-134` 的 `KanbanArchParser.parse` 先委托 `CardArchParser`，再解析 `action`+`type`（合成 `openAction`）、`activeActions`（`archiveGroup` 取 `archivable`、`createGroup`/`deleteGroup`/`editGroup`、`quickCreate = create && quick_create(缺省 true)`）、`limit`/`countLimit`、`defaultGroupBy`（`default_group_by`）、`group_by_tooltip`、handle 字段（`isHandle`）、`defaultOrder`（无 `default_order` 且有 handle 字段时为 `${handleField}, id`）、`<header>` 按钮与 `<control>`（`button`/`create`/`delete` 等）、`progressbar`（`parseProgressBar` 解析 `field`/`colors`/`sum_field`/`help`），并返回 `{ ...cardArchInfo, activeActions, canOpenRecords, cardArchInfo, cardColorField, className, controls, defaultGroupBy, handleField, headerButtons, defaultOrder, onCreate, openAction, quickCreateView, recordsDraggable, groupsDraggable, limit, countLimit, progressAttributes, tooltipInfo, examples }`（`can_open`/`records_draggable`/`groups_draggable` 缺省 `true`）。arch 内 `<templates>` 块中的每个 `<t t-name="...">` 由 `CardArchParser` 收入 `templateDocs`（`views/card/card_arch_parser.js:10,18,58`），随 `archInfo.templateDocs` 交给 `ViewCompiler` 编译为 `templates`（`views/card/card_renderer.js:103-105`）；`KanbanRecord` 以 `MENU_ATTRIBUTE = "menu"` 判定 `this.templates` 是否含 `menu` 键来显示卡片菜单（`views/kanban/kanban_record.js:24,88`），由静态模板 `web.KanbanMenu` 以 `t-call="{{ this.templates[this.constructor.MENU_ATTRIBUTE] }}"` 渲染（`views/kanban/kanban_record.xml:19,31`）。

---

## 13. 模块扩展点

| 面 | 原生消费点 | 说明 |
|---|---|---|
| `[S]` `main_components` / `systray` / `user_menuitems` | `core/main_components_container.js:8-31`、`webclient/navbar/navbar.js:25`、`webclient/user_menu/user_menu.js:12,47` | UI 容器与导航扩展（chrome/layout 表面归第二部；注册表消费契约属第一部） |
| `actions` / `action_handlers` / `ir.actions.report handlers` | `webclient/actions/action_plugin.js:67-68,1430,1568-1575` | client action、未知类型 handler、报表 handler |
| `views` / `fields` / `view_widgets` / `form_compilers` | `views/view.js:358-368`、`views/fields/field.js:15-17`、`views/widgets/widget.js:5`、`views/view_compiler.js:195` | 描述符、字段控件、widget 与编译链 |
| `form_compilers`（应用侧实例） | `addons/mail/static/src/chatter/web/form_compiler.js:1-55` | `mail` 注册 `chatter_compiler`（selector `chatter`）与 `attachment_preview_compiler`（selector `div.o_attachment_preview`）：前者生成 `.o-mail-ChatterContainer.o-mail-Form-chatter`（`t-if="!__comp__.env.inDialog"`）并以 `__comp__.mailComponents.Chatter` 渲染，后者注入 `.o_attachment_preview` 与 `AttachmentView`，证明该类别由业务模块实际消费 |
| `dialogs` / `dialog` 服务 | `views/view_dialogs/select_create_dialog.js:126`、`core/dialog/dialog_plugin.js:29-132` | `select_create` 对话框注册与模态服务栈（对话框可经 `registry.category("dialogs")` 取用，也可由组件通过 `dialog` 服务直接打开） |
| `error_handlers` / `error_dialogs` / `error_notifications` | `core/errors/error_handlers.js:26-28` | 异常分派与对话框 |
| `command_categories` / `command_provider` / `command_setup` | `core/commands/command_service.js:37-39,260` | 命令面板扩展 |
| `formatters` / `public_components` / `public.interactions` / `lazy_components` / `sample_server` / `group_config_items` / `cogMenu` / `favoriteMenu` / `parsers` / `dialogs` | `@types/registries/registries.d.ts:83-103` | 通用注册表面，业务侧消费者见本文件 §13.1.4 |
| `patch()` | `core/utils/patch.js:71` | 原型改写式定制 |
| `t-inherit` / `t-inherit-mode` | `core/templates.js:38-77,187-217` | 模板继承式定制 |
| bus 事件 | `ACTION_MANAGER:UPDATE`/`UI-UPDATED`、`WEB_CLIENT_READY`、`WEBCLIENT:LOAD_DEFAULT_APP`、`CLEAR-CACHES`、`RPC:RESPONSE`、`CLEAR-UNCOMMITTED-CHANGES`、`ROUTE_CHANGE` | 跨模块事件面，闭集与分级见 `doc/odoo-webclient-runtime-spec.md` §11（K33） |

规模口径（既有取证，非本文件新测）：社区 76 类别 / 1522 命中 / 137 模块，EE 48 / 742 / 159；`patch()` 37 个 `web` 核心类与 51 处业务站点；`t-inherit` 以 `web.*` 为父模板 198 处 / 47 业务模块；`web.assets_backend` 482 条 / 151 模块。逐项证据见本文件 §13.1、`doc/odoo-webclient-contract-audit.md` §5.3 J 与 `doc/webclient-next-spec.md` §14.3。

### 13.1 全模块扩展面清单（原生侧事实）

> 本节由原 `doc/odoo-webclient-extension-spec.md` §3 迁入，只保留 Odoo 原生侧可观察事实（注册类别、消费点、计数口径与判定规则）；K01–K39 的分级、契约表、验收与门禁见 `doc/odoo-webclient-runtime-spec.md` §11。取证面是 Odoo 20 社区树 `addons/*` 全部模块与 Odoo Enterprise 只读源码树，不是 `mail`/`account` 两个模块；§13.1.1/§13.1.2 给两个代表性模块的逐类细目，§13.1.3 给资产束与模板面，§13.1.4 给全社区 + EE 的类别盘点与契约 ID 映射，§13.1.5 给模块内部类别的判定规则。样本数字不作全模块规模上界。

**取证口径**：§13.1.1/§13.1.2 的类别计数为 `grep -rhoE 'registry.category\("[^"]+"\)'` 在 `addons/mail/static/src` 与 `addons/account/static/src` 的静态命中，只作样本；数量口径见 §13.1.4；行号为当前 HEAD 证据。

#### 13.1.1 `mail`（`addons/mail/static/src`，只读）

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

#### 13.1.2 `account`（`addons/account/static/src`，只读）

| 类别 / 手段 | 次数 | 契约 ID | 级别 | `webclient_next` 消费方 |
|---|---|---|---|---|
| `fields` | 36 | K07 | L1 | `RecordField.nativeComponent` / `AppView.nativeField` |
| `views` | 10 | K06 | L1 | `AppView.nativeViewDescriptor` |
| `view_widgets` | 6 | K08 | L1 | `AppView.nativeWidget` |
| `services` | 2 | K02 | L1（复用） | `mountComponent` 服务栈 |
| `web_tour.tours` / `public_components` / `formatters` / `cogMenu` / `actions` | 各 1 | K19/K19/K17/K12/K03 | L3/L3/L3/L1/L1 | `account` 的 `formatters`(`:434`) 只在自有列表控件内查表；`cogMenu` 由 `CogMenu` 消费 |

`t-inherit web.*` 20 处；`patch` 目标 `Record`(3)、`ProductCatalogKanbanController`(1)、`SearchBar`(1)；`services.add` 0 处（服务经 `web.assets_backend` 的 `account/static/src/services/*.js` 注册副作用进入 `services` 类别）。

#### 13.1.3 资产束与模板

| 资产 | 证据 | ID / 级别 | 消费方 |
|---|---|---|---|
| `web.assets_backend` 追加 JS/XML/SCSS | `addons/mail/__manifest__.py`、`addons/account/__manifest__.py:115-121` | K20 / L1（复用） | `__manifest__.py` 的 `("include", "web.assets_backend")` |
| `web.assets_backend_lazy` / `_lazy_dark` | `addons/web/static/src/views/view.js:358-368`；mail `:216` 追加 `views/web/activity/**` | K13 / L1 | `AppView.loadLazyViewBundle()` |
| `web.assets_web_print` / `web.assets_web_dark` | `addons/web/views/webclient_templates.xml:298,302`；mail `:219,:229`，account `:123` | K14 / L1 | `views/webclient_bootstrap.xml` 的 CSS-only 调用 |
| `t-inherit-mode="extension"` 针对 `web.*` | mail 19 + account 20 处 | K21 / L3 | 不重编译 Odoo 原模板；自有模板可用 `assets_custom` 扩展 |

#### 13.1.4 全社区 + EE 类别盘点（不限于 `mail`/`account`）

**计数口径**：`registry.category("…")` 的**类别调用点**静态命中，社区取 `addons/*/static/src/**/*.js`（4184 文件，含 `web` 核心自身，76 类别 / 1522 命中 / 137 模块），EE 取 `*/static/src/**/*.js`（2752 文件，48 类别 / 742 命中 / 159 模块）。表中「社区/EE」列为「命中 / 模块数」，`—` 表示该口径下 EE 无调用点。此口径与 `doc/odoo-webclient-contract-audit.md` §5.3 J 的**业务模块注册条目**口径不同（J 表不含 `web` 核心自身，EE 按注册条目计），因此同类数字不相等、不合并、不互相替代；例如 `web_tour.tours` 本表为社区 26 / 21、EE 19 / 17 个调用点，J12 记 EE 722 处注册条目。社区前十类合计 1150/1522（约 76%），其中 `public.interactions` 123、`website-plugins` 108、`website-options` 64、`public.interactions.edit` 63、`web_tour.tours` 26 共 384 命中属 §13.1.5 的边界，不是 webclient 契约。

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
| `public.interactions` 系列、`website-*`、`pos_*`、`builder*`、`mail.*`/`discuss.*` | 见 §13.1.5 | 见 §13.1.5 | 无 `web` 核心消费者；J14 | K18/K19/K39 / L3 |

跨类别的事件与 URL 面不在上表（不是 `registry.category` 面）：`ACTION_MANAGER:UPDATE`、`ACTION_MANAGER:UI-UPDATED`、`WEB_CLIENT_READY`、`CLEAR-CACHES`、`RPC:RESPONSE`、`FIELD_IS_DIRTY`、`NEED_LOCAL_CHANGES`、`FORM-CONTROLLER:FORM-IN-DIALOG:ADD`/`REMOVE` 等由 J21–J24 编号，分级见 K01/K01b/K24/K33/K34/K35/K36；资产与模板边界规模见 §8 与 K37/K38。

#### 13.1.5 模块内部类别与边界判定规则

1. **判为 webclient 契约（L1/L2）**：`addons/web/static/src/` 内有具名消费者（`get`/`getAll`/`contains`/`useRegistry`/`useBus`），且有至少一个非 `web` 业务模块注册。J01–J09 的 9 个新类别、J18–J20 的 `fields`/`views`/`services`/`view_widgets`/`actions` 与 shell 容器类别均属此类；按 §1 验收定义必须有具名消费者与有界准入，或 L2 适配宿主。
2. **判为模块内部或前端页边界（L3）**：消费者只在同模块或同族前端（POS/website/builder/mail Store）内，后端替代客户端不加载这些容器。社区侧 `public.interactions` 123/17、`website-plugins` 108/6、`website-options` 64/7、`public.interactions.edit` 63/5、`builder-plugins` 25/3、`pos_available_models` 23/4、`pos_payment_providers` 15/15、`pos_pages` 14/2、`mass_mailing-plugins` 18/1 与 `mail.*`/`discuss.*` 自有类别属此类（J14）；EE 自有的 `grid_components` 12/2、`studio_editors` 11/1、`l10n_be_pos_blackbox.mutations` 8/1、`account_reports.default_components` 7/1、`frontdesk_screens` 7/2、`web_studio.editor_tabs` 3/2 同规则。判据是「无 `web` 核心消费者」，不是「名字带模块前缀」。
3. **判为测试/公开页边界（L3）或适配（L2）**：只在测试资产束加载的 `web_tour.tours`（J12）属 L3；`public_components` 有 4 处 `web` 核心消费者与 6 个业务模块注册，按规则 1 拆为 K29 / L2 适配宿主，不再与 `web_tour.tours` 合并为 K19 的「无替代通道」边界；7 个 web-core-only 类别（J13）随原生组件替换失效，按 K39 声明。
4. **边界不得静默丢弃**：每个 L3 类别在 `doc/odoo-webclient-runtime-spec.md` §11.5 或 §11.8 有证据、原因与替代通道；`patch()`、`t-inherit web.*` 与资产指令的真实规模按 J25–J27 记入 K37/K38，`form_compilers` 的 `project` 证据记入 K39。第三方 addon 新注册到 §13.1.4 任一类时，按以上规则判定，不因「不在 `mail`/`account` 样本里」而默认忽略。

---

## 14. 失败语义与版本敏感项

1. 注册表：`KeyNotFoundError`/`DuplicatedKeyError`；schema 校验只在 `odoo.debug` 生效，因此生产环境下的形状错误不会在注册时暴露（`core/registry.js:14-19,99-103,122-128`）。
2. 资产：`loadBundle` 对非字符串束名抛错，`getBundle` 失败抛 `AssetsLoadingError` 并按 3 次/5s+2.5s 递增重试（`core/assets.js:101-105,137-141,156-163`）。
3. 离开守卫：任一 `CLEAR-UNCOMMITTED-CHANGES` 回调返回 `false` 即取消动作切换（`webclient/actions/action_plugin.js:94-99,1375-1378`）；`_updateUI` 挂载失败会回退控制器并转发错误（`:1031-1043`）。
4. 容器容错：`MainComponentsContainer` 移除出错组件后异步重抛（`core/main_components_container.js:34-46`）；非安全上下文只记录错误日志、不阻断启动（`start.js:43-49`）。
5. 版本敏感：当前 HEAD `8738f2d4d99e` 的 `formView` 描述符含 `buttonDialogTemplate`、且不含旧版 `readonly` 派生；该派生由 `8c0f47a79997` 引入、在 `fece8ab1f3c2` 移除，详见 `doc/odoo-webclient-contract-audit.md` §5.4 L08 与发现 23。**不得**把旧快照行为写成本基线规格。
6. 实机验证边界：本文件 §3–§13 的原生客户端行为仍以静态源码事实为主；2026-12-18 小目标已在 `docker compose`（Odoo 20.0 + PostgreSQL 16）上验证 Odoo 20 资产束编译、`/web`/`/odoo` 页面、ORM 往返（`get_views`、记录读写、many2one/many2many 搜索与创建）及 bus 推送（`env.cr.commit()` 后多标签收到通知），失败网络请求 0，范围见 `doc/webclient-next-spec.md` §13.6。该抽样走替换入口，原生 `webclient/**` JS 已被物理移除，因此不构成原生 WebClient 壳的启动/DOM 实机证据，B-W1…B-W17 全量实机验收仍未执行。
7. **Hoot 测试运行约定与原生套件结果（2026-12-18）**：`addons/web/tests/test_js.py:13-230` 定义测试侧约定：`unit_test_error_checker` 忽略所有含 `[HOOT]` 的日志；`_generate_hash(s)` 以 `(h << 5) - h + ord(c)` 逐字符取 `& 0xFFFFFFFF` 输出 8 位小写十六进制（如 `@web` → `001ee314`，`@web/core` → `e39ce9ba`）；`_get_addons_from_asset_bundle` 用 `^/(\w+)/` 从 `web.assets_unit_tests` 中 `.test.js` 资产 URL 提取 addon 名，`_get_hoot_module_filters` 为匹配模块生成 `&id=<hash>`；`HootSuite.test_check_suite` 禁止测试束 `.test.js` 使用 `test.only`/`test.debug`（`RE_FORBIDDEN_STATEMENTS`），`HootSuite.test_hoot` 运行 `/web/static/lib/hoot/tests/index.html?headless&loglevel=2`；`WebSuite`/`MobileWebSuite` 打 `hoot`/`post_install`/`-at_install` 标签，分别以 `preset=desktop` 与 `preset=mobile&tag=-headless` 打开 `/web/tests?&headless&loglevel=2&timeout=15000&id=...`，成功信号为 `[HOOT] Test suite succeeded`。在本实例上以 `@web` 过滤 `001ee314` 运行桌面套件：首轮 457 个子套件、**6557 passed / 15 failed**（4m47s）；15 条失败均为环境/时序敏感的原生用例（`@web/core/py_js` 与 `tree_editor/in_range_operator` 日期时区 7 条、无头相机 `barcode_scanner` 2 条、`sortable`/`kanban_view` 拖拽重排 4 条、`code_editor` ace 撤销 1 条、`daterange_field` 字体宽度 1 条）。v5.290（字段多态提交后，2026-12-18）在同一实例重启后复查为 **6558 passed / 14 failed**（4m48s），失败仍为同类环境/时序敏感用例（`py_js` 日期 5 条、`tree_editor/in_range_operator` 日期 2 条、`sortable` 1 条、`kanban_view` 3 条、`barcode_scanner` 无头相机 1 条、`code_editor` ace 撤销 1 条、`daterange_field` 字体宽度 1 条），与替换 addon 无直接关联；v5.291（QWeb 模板视图与 code 字段后，2026-12-18）复跑同为 **6558 passed / 14 failed**（4m53s，失败集合为既有原生环境敏感用例）。替换 addon 自身的 Hoot 套件 `@webclient_next`（过滤 `76491f53`）在 v5.290 时为 12 passed / 98 assertions / 0 failed，v5.294（settings `<app>` 块等用例补齐后）为 18 passed / 135 assertions / 0 failed（含字段多态、settings `<app>` 块、code widget、QWeb Source/sandboxed Preview、key 查寻与 preview 错误、缺标识符用例；v5.308/v5.309 未改变该套件数）。该运行证明原生 view/field/widget/action 组件在测试束中可被浏览器挂载并执行，但不覆盖原生 `web.webclient_bootstrap` 壳启动、原生路由入口与完整页面交互。
8. **跨版本差异取证正文（OWCS，16.0–20.0）**：下表逐面抄录 `docs/owcs/COMPATIBILITY-MATRIX.md` §3.1–§3.5 与 `docs/owcs/15-version-baseline/` 五批次的只读取证结论（`git show <branch>:<path>`，不切换工作树、主基线仍 20.0）。判定口径：`SAME` = 契约语义与关键 token 全版本一致（仅行号漂移）；`DIFFERENT` = 关键 token 变化；`VERSION-SPECIFIC` = 文件/机制该版本不存在；`N/A` = 该版本无对应机制可比。20.0 列为规格基线，其余四列为该版本相对基线的判定。

   **§3.1 先导三面（Registry / Module loader / Error handlers）**

   | 契约面 | 19 | 18 | 17 | 16 | 证据（path:line） |
   |---|---|---|---|---|---|
   | Registry 默认序列 50 | SAME | SAME | SAME | SAME | `core/registry.js` 19:113 / 18:109 / 17:59 / 16:59 |
   | Registry `DuplicatedKeyError` 形态 | DIFFERENT | DIFFERENT | DIFFERENT | DIFFERENT | 16/17 `:52` 带消息构造；18/19/20 `:8` 无参类 |
   | Module loader `lazy` 第 4 参 | SAME | SAME | DIFFERENT（无） | VERSION-SPECIFIC（无文件） | `module_loader.js` 17:29（3 参）/ 18:47 起 4 参；16 无此文件 |
   | Module loader 参数校验 | SAME | SAME | SAME | N/A | 20:49/52/57、19/18 同、17:31/34/37 |
   | Error handler 序列 97/100 | SAME | SAME | SAME | SAME | `error_handlers.js` 20:92/149、19:83/182、18:84/183、17:80/158、16:78/165 |

   **§3.2 扩展三面（Environment / Patch / Domain）**

   | 契约面 | 19 | 18 | 17 | 16 | 证据（path:line） |
   |---|---|---|---|---|---|
   | env 注入 `@web/session` | SAME | SAME | DIFFERENT（无） | DIFFERENT（无） | `env.js` 20:7 / 19:6 / 18:6；17/16 头部无此 import |
   | patch 签名与撤销机制 | SAME | SAME | SAME | VERSION-SPECIFIC | `patch.js` 20/19/18/17:71 双参+返回撤销；16:16 四参 + 16:118 独立 `unpatch` |
   | Domain 核心 API（类/combine/常量） | SAME | SAME | SAME | SAME | `domain.js` 20:18/25/206-207、16:19/26/114-115 |
   | `evalDomain` 导出 | SAME（无） | DIFFERENT（有） | DIFFERENT（有） | SAME（无） | `domain.js` export 计数 20/19/16=2、18:205/17:207=3 |

   **§3.3 RPC / Service / ORM 结构迁移**

   | 契约面 | 19 | 18 | 17 | 16 | 证据（path:line） |
   |---|---|---|---|---|---|
   | RPC 实现结构 | SAME | SAME | VERSION-SPECIFIC | VERSION-SPECIFIC | 18–20 `network/rpc.js` 独立 `rpc()`；16/17 `rpc_service.js` service + registry |
   | RPC 设置白名单校验 | SAME（有） | DIFFERENT（无） | N/A | N/A | 19/20 `rpc.js:16-19` `RPC_SETTINGS`；18 无此校验 |
   | ORM 实现结构 | SAME | SAME | SAME | SAME | 16–19 `orm_service.js` registry service；20.0 `orm_plugin.js:80` `extends Plugin` + `:397` `services.add(ORM)` + `:413` legacy 包装 |
   | services Resource 框架 | N/A | N/A | N/A | N/A | 20.0 `core/services.js:7` `new Resource`；16–19 无此文件 |

   **§3.4 View / Field / OWL 兼容层交互层**

   | 契约面 | 19 | 18 | 17 | 16 | 证据（path:line） |
   |---|---|---|---|---|---|
   | View 基类 `View extends Component` | SAME | SAME | SAME | SAME | `views/view.js` 20:206 / 19:193 / 18:194 / 17:166 / 16:159 |
   | views registry 键 `"views"` | SAME | SAME | SAME | SAME | `views/view.js` 20:94 / 19:91 / 18:92 / 17:24 / 16:24 |
   | view 校验 + `js_class` 两步解析 | SAME | SAME | DIFFERENT（无） | DIFFERENT（无） | `addValidation` 18:94/19:93/20:96；`hasAttribute("js_class")` 18:345/20:358；16/17 单步 `getAttribute` |
   | Field 基类 `Field extends Component` | SAME | SAME | SAME | SAME | `views/fields/field.js` 20:217 / 19:221 / 18:185 / 17:125 / 16:76 |
   | fields registry 键 `"fields"` | SAME | SAME | SAME | SAME | `views/fields/field.js` 20:17 / 19:15 / 18:15 / 17:16 / 16:16 |
   | `getFieldFromRegistry` 导出 | SAME | SAME | SAME | DIFFERENT（无） | `field.js` 17:21/18:89/19:122/20:115；16 无此导出 |
   | fieldRegistry 校验 | SAME | SAME | DIFFERENT（无） | DIFFERENT（无） | `fieldRegistry.addValidation` 18:37/19:65/20:66；16/17 零命中 |
   | OWL 兼容层目录/形态 | N/A | N/A | N/A | VERSION-SPECIFIC | 20.0 `owl2/owl3_compatibility_layer.js`（Owl2→Owl3）；16.0 `legacy/js/owl_compatibility.js`（legacy→Owl）；17–19 无独立文件 |

   **§3.5 Action / Router / NavBar 导航与启动**

   | 契约面 | 19 | 18 | 17 | 16 | 证据（path:line） |
   |---|---|---|---|---|---|
   | Action 实现结构 | SAME | SAME | SAME | SAME | 16–19 `action_service.js` registry service（16:1540/17:1486/18:1794/19:1892） |
   | Action 20.0 Plugin 化 | N/A | N/A | N/A | N/A | 20.0 `action_plugin.js:1981` `extends Plugin` + `:2002` `services.add` + `:2017` legacy 包装 |
   | Router 实现结构 | SAME | SAME | VERSION-SPECIFIC | VERSION-SPECIFIC | 16/17 `router_service.js` registry service；18+ `router.js` 独立 `startRouter()`（18:244/19:248/20:278） |
   | Router EventBus | SAME | SAME | DIFFERENT（无） | DIFFERENT（无） | `routerBus = new EventBus()` 18/19/20 `:12`；16/17 无 |
   | NavBar 基类 | SAME | SAME | SAME | SAME | `navbar.js` `NavBar extends Component` 16:47/17:47/18:27/19:27/20:33 |
   | systray registry 键 | SAME | SAME | SAME | SAME | `navbar.js` `registry.category("systray")` 16:18/17:18/18:19/19:19/20:25 |

   **分组结论**：① 身份键与基类普遍 `SAME`——registry 默认序列 50、error handler 序列、`View`/`Field` 基类与 `"views"`/`"fields"` 键、Domain 核心 API、NavBar 基类与 `"systray"` 键；② 结构性迁移为 `VERSION-SPECIFIC`——Module loader `lazy`（18.0）、`patch` 双参返回撤销（16.0 为四参 + 独立 `unpatch`）、RPC service→`rpc()`（18.0）、Router service→`startRouter()`（18.0）、ORM→Plugin（20.0）、Action→Plugin（20.0）、services Resource（20.0）、OWL 兼容层目录迁移；③ 契约 token 变化为 `DIFFERENT`——`DuplicatedKeyError` 形态（18.0 起无参类）、`@web/session` 注入（18.0）、`evalDomain`（仅 17/18）、`addValidation` 与 `js_class` 两步解析（18.0）、`getFieldFromRegistry`（17.0）、`routerBus`（18.0）。

   **边界**：未在取证范围的子系统/版本仍 `UNVERIFIED`，不得由抽样外推；这些判定只描述 Odoo 各版本原生行为的差异，不改变本文件 20.0 基线的规格陈述，不新增 WCR、不改成熟度口径；不记 HEAD Revision，版本标识仅用语义化分支号（16.0–20.0）。

---

## 15. 证据矩阵与文档关系

| 面 | 层 | 主证据 | 本文章节 | 替换方锚点 |
|---|---|---|---|---|
| 页面/响应头/引导模板 | R（含 `[S]`） | `addons/web/controllers/home.py:49-105`、`addons/web/views/webclient_templates.xml:277-310` | §3 | C1–C3 |
| 资产束/模块系统 | R | `addons/web/__manifest__.py:141-145`、`module_loader.js:47-70`、`core/assets.js:95-178` | §4 | C1/C9/K20/K37 |
| 启动链与 globals | R | `main.js:1-10`、`start.js:27-66`、`env.js:100-118` | §5 | C4/C5 |
| env 与服务插件 | R | `core/services.js:1-10`、`core/utils/hooks.js:157-175`、`action_plugin.js:1981-2017` | §6 | C5/K02 |
| Framework 插件机制 / 事件总线 / 用户反馈服务 | R | `core/services.js:1-10`、`lib/owl/owl.d.ts:312-384`、`core/global_bus_plugin.js:1-25`、`core/utils/hooks.js:111-115`、`core/notifications/notification_plugin.js:24-101`、`core/dialog/dialog_plugin.js:29-132` | §6 第 1/4 条、§11 | `data.plugin_service_resource`/`data.event_bus_payload`/`data.user_feedback_payload` 及其 semantic/behavior 块；EE 版本标识见 `enterprise:web_enterprise/version.py:9` |
| registry | R | `core/registry.js:60-205`、`core/registry_hook.js:3-25` | §7 | C6/K01–K39 |
| 模板 | R | `core/templates.js:38-229`、`views/view_compiler.js:195` | §8 | C9/C10/K16/K21 |
| 路由/URL 状态 | R | `core/browser/router.js:10-462`、`action_plugin.js:1906-1930` | §9 | C7/K35/K36、§5.5 M |
| 组件树 | S | `webclient/webclient.js:15-140`、`action_container.js:9-25`、`main_components_container.js:8-46` | §10 | C7/K01/K09/K10/K11 |
| 动作栈 | R | `action_plugin.js:154-1575,1981-2017` | §11 | C7/K01b/K03/K04/K05/K34 |
| 视图链 | R（含 `[S]`） | `views/view_service.js:45-125`、`views/view.js:206-449`、`views/view.xml:4-8` | §12（视图栈归 R；视图呈现归 S，见 §12 术语澄清） | C8/K06/K15/K31/K32 |
| 扩展点规模 | R | `@types/registries/registries.d.ts:83-103`、`core/utils/patch.js:71` 及本文件 §13.1.4 | §13 | `doc/odoo-webclient-runtime-spec.md` §11.8、审计 §9 |
| 实机抽样边界（2026-12-18 小目标） | 共同 | `docker compose`（Odoo 20.0 + PostgreSQL 16）：资产束编译、`/web`/`/odoo`、ORM 往返、bus 推送；原生 JS 已被替换方移除 | §3/§4/§11/§12/§14 第 6 条 | `doc/webclient-next-spec.md` §13.6 |
| 测试入口与测试束 | 共同 | `addons/web/controllers/webclient.py:98-107`、`webclient_templates.xml:261-278`、`addons/web/__manifest__.py:422-471`、`addons/web/tests/test_js.py:13-230` | §3 第 8 条、§4 第 6–7 条、§14 第 7 条 | 替换 addon 的 Hoot 测试（`webclient_next_smoke`/`webclient_next_views`，18 条 / 135 assertions，v5.290 时为 12 条 / 98 assertions）与 `docs/addons/ERPForAll-webclient_next-还原对照.md` §4.17–§4.22 |
| 原生字段 Record 契约 | R | `views/fields/standard_field_props.js:11-16`、`char_field.js:42-59`、`selection_field.js:26-96`、`x2many_field.js:48-153`、`field.js:150,363,409,483` | §12 第 8 条 | K07/K15（`RecordField` 适配边界） |
| 跨版本差异取证正文（OWCS 16.0–20.0） | 共同 | `docs/owcs/COMPATIBILITY-MATRIX.md` §3.1–§3.5、`docs/owcs/15-version-baseline/` 五批次（`git show` 只读取证）；26 契约面判定 SAME/DIFFERENT/VERSION-SPECIFIC | §14 第 8 条 | `docs/owcs/SPECIFICATION.md` §8 兼容边界；不新增 WCR、不改成熟度、不外推未取证单元格 |
| 原生字段控件类型/视图解析 | R | `views/fields/field.js:17,66-77,115-137,222-229`、`views/form/form_arch_parser.js:19`、`views/list/list_arch_parser.js:24`、`views/card/card_arch_parser.js:23-29`、`views/kanban/kanban_arch_parser.js:9` | §12 第 9 条 | K07/K15、`doc/webclient-next-spec.md` §8.2（字段多态替换方契约） |
| `target: "new"` 动作对话框与 dialog 服务 | R（含 `[S]`） | `webclient/actions/action_plugin.js:121-126,342-351,692,764-785,927-1143,1523-1528`、`webclient/actions/action_dialog.js:7-30`、`webclient/actions/action_dialog.xml:4-21`、`core/dialog/dialog.js:40-65`、`core/dialog/dialog_plugin.js:29-132`、`core/utils/hooks.js:232-249` | §11 | C7/K03/K34 |
| `doActionButton`、内置 client action 与用户偏好 | R | `webclient/actions/action_plugin.js:1541-1735`、`webclient/actions/client_actions.js:9-105`、`webclient/user_menu/user_menu_items.js:65-80,148-156`、`odoo/addons/base/models/res_users.py:764-766,1051-1068` | §11 | K03/K11/K34 |
| `get_views` 选项与返回契约 | R | `odoo/addons/base/models/ir_ui_view.py:2931-3001`、`views/view_service.js:45-125` | §12 第 10 条 | C8/K06 |
| arch `activeActions` 与控制器模式 | R | `views/utils.js:160-170`、`views/form/form_arch_parser.js:8-50`、`views/list/list_arch_parser.js:232-273`、`views/list/list_controller.js:60,82-83,234`、`views/form/form_controller.js:133,140-141,395` | §12 第 11 条 | K06/K15 |
| `formatters` 与字段辅助/对话框注册 | R | `views/fields/formatters.js:30-544`、`views/fields/standard_field_props.js:11-16`、`views/fields/file_handler.js:8-22,36-103`、`views/fields/file_handler.xml:4-20`、`views/fields/relational_utils.js:54-1026`、`views/fields/relational_utils.xml:4-46`、`views/view_dialogs/select_create_dialog.js:35,126` | §12 第 12–13 条 | `data.field_format_registry`/`semantic.field_value_formatting`（值→显示字符串语义，client 必遵守）与 behavior `field_value_rendering`；K07/K15/K30 |
| kanban 解析与卡片模板 | R | `views/kanban/kanban_arch_parser.js:7-134`、`views/card/card_arch_parser.js:10,18,48,58`、`views/card/card_renderer.js:103-105`、`views/kanban/kanban_record.js:24,88`、`views/kanban/kanban_record.xml:19,31` | §12 第 14 条 | K07/K15 |
| 应用侧 `form_compilers` | R | `addons/mail/static/src/chatter/web/form_compiler.js:1-55` | §13 | K16/K21 |

「层」列口径：`R` = 第一部 Client runtime 层、`S` = 第二部 WebClient shell 层、`共同` = 两部共用的取证口径；`R（含 `[S]`）` 表示该行主体属第一部，但含 §2.2 标注的表面条目（包括 §12 的视图呈现）；逐节归属与判据见 §2.1/§2.2，视图呈现与视图栈的区分另见 §12 术语澄清。

新增原生侧事实或变更消费者时，应同步本文件对应章节、`doc/odoo-webclient-contract.md` 的 C 索引、`doc/odoo-webclient-runtime-spec.md` §11 的 K 表、本文件 §13.1 的清单与 `doc/odoo-webclient-contract-audit.md` 的逐条证据，并按 §2.1 判据在本表「层」列标注归属；按 §0 的维护规则另须同步 `doc/odoo-webclient-modular-spec.md`（寻址点）、`doc/odoo-webclient-runtime-spec.md`（中段契约面）或 `doc/odoo-webclient-shell-spec.md`（表面与 `[S]` 条目）、BNF 对应块与 `tests/verify_ows_spec_dsl.py` 断言；`doc/webclient-next-spec.md` 只承载替换方规格与验收判据，不在此重写原生规格。
