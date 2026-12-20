# Odoo 20 web client 模块化底座规格（必须复用）

> **入口**：`doc/odoo-webclient-native-spec.md` 是文档族入口与原生可观察事实基准；本文件是三层规格中的**模块化（modularity）层**规格，由入口 §0 路由而来。
> **定位**：本文件规定 shipped Odoo module bundle 据以挂载的**寻址点集合**（`data.module_substrate`）——资产束与模块系统、registry、`patch` 工具、`services` Resource、模板注册与生命周期时序。它是规范性规格与证据索引，不描述替换方实现、不复制 Odoo 源码/模板文本，全部为只读取证后的转述。
> **核心口径**：这一层**必须复用**（身份寻址点不得替换、移除或重标识），但复用的是**契约身份与可观察语义**，不是 OWL 框架本身（`specification_goal` / `no_framework_mandate`）。其它技术可提供同一寻址点的兼容实现，见 `doc/odoo-webclient-runtime-spec.md` §5 的 patch 目标身份契约。
> **判据**：组件被 shipped module bundle 以 `import` 符号、`patch(Class.prototype, ...)` 目标、`registry.category(kind).add/get` 键或 `useService(name)` 名称**按引用寻址**，即归本层（LAYER 7 `semantic.runtime_subdivision_boundary`）。
> **取证口径**：Odoo 20 源码树 `/Volumes/ssd-1tb/_repos/odoo`，当前 HEAD `8738f2d4d99e`，只读静态取证；行号沿用入口文档与 `doc/odoo-webclient-contract.md`、`doc/odoo-webclient-runtime-spec.md` §11（原 `doc/odoo-webclient-extension-spec.md`，已删除）、`odoo-webclient-spec.bnf` 已登记的证据，不引入新源码事实。实机抽样范围见入口 §14 第 6/7 条；**B-W1…B-W17 全量实机验收仍未执行**。
> **路径约定**：`addons/web/...`、`odoo/...` 指 Odoo 源码树；`doc/...` 相对本 addon 根目录；无前缀的 Odoo 短路径（如 `core/registry.js:60`）相对 `addons/web/static/src/`。
> **文档分工**：`doc/odoo-webclient-spec.bnf` 是规范性规格（LAYER 1–7，其中 LAYER 7 `data.module_substrate` 为本层锚点）；`doc/odoo-webclient-native-spec.md` 为入口与原生事实基准；`doc/odoo-webclient-runtime-spec.md` 为可替换中段规格；`doc/odoo-webclient-shell-spec.md` 为 shell 表面规格；C1–C10 / K01–K39 / A–J/L/M 与 B-W 实机项沿用既有编号域，本文件只引用不改写。**规范性义务正文**：本层寻址点对应的 28 条兼容义务（模块加载、registry、`patch`、服务启动与 env、`call_kw` URL）已写入本文件 §8 正文，逐字取自 BNF `requirement` 层；五版本结构差异正文见入口 §14 第 8 条。义务正文与原生事实同处本文件，二者不互相替代。

---

## 1. 范围与判读口径

| 项 | 口径 |
|---|---|
| 描述对象 | 模块化底座：资产束与 `ir.asset` / `js_transpiler`、`odoo.define` 模块加载、registry、`patch` 工具、`services` Resource 与 `useService`、模板注册与 QWeb 编译器寻址、load→register→consume→mutate 时序 |
| 可替换性 | **不可替换**（寻址点必须复用）；框架实现自由，工程内部机制依 `no_engineering` 不在规格内 |
| 规格动词 | 「必须」= 当前 HEAD 可观察契约或 LAYER 7 must 级义务；「应当」= 允许版本/配置差异；「不得」= 不替实现方设立框架约束 |
| 证据等级 | 静态源码事实为主；既有实机抽样只覆盖资产束编译、`/web`/`/odoo` 页面、ORM 往返、bus 推送与 `/web/tests` Hoot 组件执行 |
| 非目标 | 不规定实现框架、不展开可替换中段或 shell 表面、不宣称任何实现已达完全兼容、不改写入口文档 §1–15 编号 |

---

## 2. 层位与边界判据

| 层 | 可否替换 | 规格文档 | BNF 锚点 |
|---|---|---|---|
| LAYER 1–4 数据契约 | 不可替换（须忠实解读） | 入口 §15 证据矩阵 + `odoo-webclient-spec.bnf` | `invariant.coverage` |
| ① 模块化底座（本文件） | **必须复用** | `doc/odoo-webclient-modular-spec.md` | `data.module_substrate`、`semantic.runtime_subdivision_boundary` |
| ② 可替换 runtime 中段 | 可替换，须逐面成文 | `doc/odoo-webclient-runtime-spec.md` | `data.replaceable_runtime_middle`、`data.patch_target_identity` |
| ③ shell 表面 | 可替换 | `doc/odoo-webclient-shell-spec.md` | LAYER 5 `data.shell_surface` |
| 宿主 | 契约之外 | — | `desktop_host_neutral` |

判据与 LAYER 5 `semantic.shell_replacement_boundary` 同源：由**模块代码是否引用身份**决定，不由视觉显著性、框架打包方式或组件规模决定。一个被 `patch` 的类即使同时渲染 UI，仍属本层身份面；中段实现必须让它成为实际被渲染的对象（`doc/odoo-webclient-runtime-spec.md` §5）。

### 2.1 生命周期与挂载路径图

```mermaid
flowchart LR
  AB[ir.asset 资产束与 js_transpiler 包装] --> ML[odoo.define 模块加载与依赖作业]
  ML --> RG[registry.category add 与 addValidation]
  RG --> CO[useService 与 registry.get 消费]
  CO --> RD[实际渲染与 patch 目标绑定]
  PT[patch 工具] --> RD
```

图中每个节点对应 §3/§4 已登记的寻址点或消费关系；图为正文索引，不新增源码事实。

---

## 3. 寻址点清单（必须复用）

| 寻址点 | 必须保持的可观察要求 | 原生证据 | BNF / 编号域锚点 | 验收门禁 |
|---|---|---|---|---|
| 资产束与页面入口 | 引导页只调用一个资产束入口，`web.assets_web` 的 `main.js` 启动原生 WebClient；`ir.asset` 的 include/prepend/append/replace 决定束内容；`assetsbundle.py` 编译；`bundle_params` 传播、按名缓存、css/js 分列、命名失败与单入口引导均为规范性可观察面 | `addons/web/__manifest__.py:141-145`、`addons/web/static/src/main.js:1-10`、`addons/web/controllers/home.py:49-105`、`odoo/addons/base/models/ir_asset.py:111-112,146,181-183,203-205`、`odoo/addons/base/models/assetsbundle.py:351-380,426-465,467-520`、`addons/web/static/src/core/assets.js:95-143,156-178,204-208` | C1/C2/C3/C9/K14/K20；`module_substrate.asset_bundles`、`data.asset_bundle_contract`、`semantic.asset_bundle_interpretation`、`behavior.preserve_bundle_and_loader` | 接线静态断言、boot 冒烟、`verify --doc`、指令顺序/bundle_params/失败类型向量 |
| `odoo.define` 包装与模块系统 | `js_transpiler.py` 把源码包装成 `odoo.define`；`define(name, deps, factory, lazy)` 校验类型、忽略重复名、按依赖就绪顺序执行工厂并派发 `module-started`，`odoo.loader` 暴露失败集合；签名、事件与两个全局导出均为规范性可观察面 | `odoo/tools/js_transpiler.py:98-106`、`addons/web/static/src/module_loader.js:47-70,217-248` | C9/K20；`module_substrate.module_loader`、`data.module_loader_contract`、`semantic.module_loader_interpretation`、`behavior.preserve_bundle_and_loader` | 资产束编译抽样（`odoo.loader.failed.size = 0`）、接线断言、define 签名/重复名/事件顺序向量 |
| registry 寻址面 | `category` 惰性子注册表；`add` 校验 schema（仅 debug）、sequence 默认 50、`force` 决定替换或 `DuplicatedKeyError`；`get` 缺失抛 `KeyNotFoundError`；`getAll/getEntries` 按 sequence 排序并缓存；UPDATE 触发重算 | `core/registry.js:60-205`、`core/registry_hook.js:3-25`、`@types/registries/registries.d.ts:83-103` | C6/K01–K39；`runtime_interface.registry`；`module_substrate.registry` | 168/168 纯向量、`test_web_vectors.py` 接线断言 |
| `patch` 工具 | `@web/core/utils/patch` 原地改写被 import 的类/原型；模块以对象引用为寻址点 | `core/utils/patch.js:71`、`addons/google_calendar/static/src/views/google_calendar/google_calendar_controller.js:2-10` | K21/K37；`extension_mount.modify_mount`；`module_substrate.patch_tool` | 双挂载点接线断言（modify 侧当前为 L3 边界，见 §6） |
| `services` 容器与 `useService` | `services` 为 `new Resource({ name: "services", validation: t.constructor(Plugin) })`；`useService` 从 `env.services` 取值，缺失抛 `Service ... is not available`；OWL 3 插件与旧 `registry.category("services")` 名称双通道 | `core/services.js:1-10`、`core/utils/hooks.js:157-175`、`env.js:32-45,100-118`、`webclient/actions/action_plugin.js:1981-2017` | C5/K02；`runtime_interface.services`；`module_substrate.services_resource` | 复用接线断言、组件桩冒烟、`WEB_CLIENT_READY` 静态断言 |
| 模板注册与编译器寻址 | `getTemplate`/`registerTemplate`/`registerTemplateExtension` 处理 `t-inherit` 与 blockId 分组；`registerTemplateProcessor`/`setUrlFilters` 提供编译期挂钩；QWeb 指令白名单为开放域 | `core/templates.js:38-77,143-229`、`views/view_compiler.js:195` | C10/K16/K21；`module_substrate.template_hooks`、`data.qweb_directive_set` | 模板表达式/成员审计、`node --check` |
| 生命周期时序 | load（束求值、import 解析）→ register（`registry.add` 早于消费）→ consume（`useService`/`usePlugin`/`get`）→ mutate（`patch` 早于实例化），`should` 级排序辅助 | `core/registry.js:77`、`core/utils/patch.js:71`、`core/utils/hooks.js:157-163`、`core/orm_plugin.js:413-433` | `data.runtime_lifecycle`、`semantic.runtime_lifecycle_interpretation`；`module_substrate.lifecycle` | 排序向量（合取门禁之一） |

---

## 4. 生命周期与双挂载路径

1. **load**：资产束求值，`odoo.define` 包装的模块按依赖顺序执行；注册副作用早于 `boot()`（K20）。
2. **register**：模块代码以 `registry.category(kind).add(name, impl)` 追加新键（append_mount）；类别与键保持可寻址，`addValidation` 与 sequence 语义见 §3。
3. **consume**：组件 `setup` 期间经 `useService`/`usePlugin`、`registry.get`/`getEntries`、`useRegistry`（订阅 UPDATE）取得实例；注册必须早于消费。
4. **mutate**：`patch(ImportedClass.prototype, ...)` 在实例化前改写目标；被 patch 的对象必须就是后续渲染的对象（modify_mount）。当前 addon 物理移除三棵原生树使该路径缺目标，见 `doc/odoo-webclient-runtime-spec.md` §5 的 `patch_target_identity` 契约。

`behavior.preserve_extension_mounts` 与 `semantic.extension_mount_interpretation` 规定两条挂载路径必须同时存活：批量替换 field/view 实现会切断所有 `modify_mount`，在新键下追加替代实现则不会。

---

## 5. 框架中立与不可替换规则

1. 本层是**寻址点集合**：依 `specification_goal` / `no_framework_mandate`，OWL 相关原生事实是 registered baseline 的取证，不是实现框架强制；非 OWL 技术可提供同一寻址点的兼容实现。
2. 不得替换、移除或重标识 §3 的任何寻址点（`module_substrate.rule`、LAYER 6 `behavior.preserve_runtime_identity`）；身份按寻址点处的**引用**判定，形状或行为等价不满足身份。资产束与 `odoo.define` 首批受 `data.asset_bundle_contract` / `data.module_loader_contract` 与 `behavior.preserve_bundle_and_loader` 约束：束名、指令词汇、`/web/bundle/<name>`、模块名、`define` 签名与 `odoo.define` / `odoo.loader` 两个全局导出都不可重标识；非 OWL 实现可提供同一可观察面的兼容实现（框架自由），但丢指令、忽略 `bundle_params`、改失败类型、缺 `module-started` 事件或改变加载顺序都属 substrate drift，计入 `gate_replaceable_runtime_conformance` 的不合取项。
3. 跨框架实现必须同时满足 LAYER 6 的 interface/identity/lifecycle 与 `data.patch_target_identity`；具体中段契约见 `doc/odoo-webclient-runtime-spec.md`。
4. 框架内部机制（路由、启动、服务/registry 接线、模板、module loader、组件树内部）依 `no_engineering` 不在规格范围内；版本变更须重新核对寻址点与 patch 目标。

---

## 6. 验收门禁与差距

| 合取条件 | 规范性来源 | 当前证据状态 |
|---|---|---|
| 数据契约对齐 | `invariant.coverage`（LAYER 1–4） | 规格成文；静态向量与接线断言已登记 |
| 模块化底座身份保真 | `data.module_substrate`、`behavior.implement_replaceable_middle` | 复用接线断言；跨框架实现未实机验收 |
| patch 目标身份保真 | `data.patch_target_identity`、`patch_target_identity_required` | **未达成**：三条 `("remove", ...)` glob 物理移除 view/field 类，登记为 L3 边界 |
| 双挂载点保真 | `data.extension_mount`、`behavior.preserve_extension_mounts` | append 基本保真；modify 未保真 |
| runtime 表面与中段覆盖 | `behavior.gate_runtime_conformance`、`gate_replaceable_runtime_conformance` | 接口/身份/生命周期静态门禁；实机未验收 |

既有验收手段：10 套无框架 mjs 纯向量、`test_web_vectors.py` 接线静态断言、`/web/tests` Hoot 套件（见入口 §14 第 7 条）、B-W1…B-W17 实机项。**B-W 全量实机验收仍未执行**；依 `invariant.normativity.replaceable_runtime_gate_conjunctive`，在七项同时成立前不得宣称「完全兼容 Odoo 模块的 client」。

---

## 7. 证据矩阵与文档关系

| 面 | 本文章节 | 主证据 | 规格锚点 |
|---|---|---|---|
| 层位与身份判据 | §2 | `core/utils/patch.js:71`、`core/registry.js:95`、`views/view.js:94-101` | LAYER 7 `runtime_subdivision_boundary`、LAYER 5/6 |
| 资产束与模块系统 | §3 | `module_loader.js:47-70,217-248`、`js_transpiler.py:98-106`、`ir_asset.py:111-112` | C1/C9/K20、`module_substrate.asset_bundles` |
| registry 与 patch | §3/§4 | `core/registry.js:60-205`、`core/utils/patch.js:71`、`google_calendar_controller.js:2-10` | C6/K21/K37、`extension_mount` |
| services 与模板寻址 | §3 | `core/services.js:1-10`、`core/utils/hooks.js:157-175`、`core/templates.js:38-229` | C5/C10/K02/K16、`runtime_interface` |
| Framework 插件/事件总线/用户反馈服务寻址 | §3/§4 | `core/services.js:1-10`、`lib/owl/owl.d.ts:312-384`、`lib/owl/owl.js:1434-1470,1553,4938`、`core/global_bus_plugin.js:1-25`、`core/notifications/notification_plugin.js:24-101`、`core/dialog/dialog_plugin.js:29-132` | `data.plugin_service_resource`/`data.event_bus_payload`/`data.user_feedback_payload` 及对应 semantic/behavior 块 |
| 生命周期与挂载 | §4 | `core/registry.js:77`、`core/orm_plugin.js:413-433` | `data.runtime_lifecycle`、`semantic.runtime_lifecycle_interpretation` |
| 门禁与差距 | §6 | `doc/webclient-next-spec.md` §1.8/§13.4、入口 §14 第 7 条 | `gate_replaceable_runtime_conformance`、B-W1…B-W17 |

新增寻址点或变更消费者时，须同步本文件 §3/§7、`odoo-webclient-spec.bnf` 的对应块、`verify_ows_spec_dsl.py` 断言与入口文档 §15 证据矩阵；不新建重复 ID，不因编排调整改章节号。

---

## 8. 规范性兼容义务正文（模块底座面 / WCR）

> 本节把 `docs/owcs/SPECIFICATION.md` §1–§4、§7 的规范性义务条款**写入本文件正文**（不是指针）；条款逐字取自本规格 BNF 的 `requirement` 层（机器可读正本），用词依 RFC 2119/8174。每条给出规范陈述、证据落点与验证测试 ID。这些义务是 client 必须遵守的兼容契约，本文件 §3 的寻址点事实是它们的取证来源；证据行号与验证 ID 只作追溯，不削弱义务。版本差异（16.0–19.0）见入口 §14 第 8 条，不改变下列 20.0 基线义务。

### 8.1 MODULE — 模块加载器身份与错误语义

> 对应入口 §4 / §5；ID 域 WCR-MODULE-001…007；共 7 条。

**WCR-MODULE-001** — level = `must`；证据 `module_loader.js:60`；验证 `CT-MODULE-001`。

A client module loader MUST ignore a duplicate define(name, ...) call for a name already present in the module factory registry, without overwriting the existing factory.

**WCR-MODULE-002** — level = `must`；证据 `module_loader.js:144-146`；验证 `CT-MODULE-002`。

A client module loader MUST NOT execute a module until every declared dependency is present in the loaded module map.

**WCR-MODULE-003** — level = `must`；证据 `module_loader.js:10,248`；验证 `CT-MODULE-003`。

A client module loader MUST ignore any subsequent initialization of the loader and MUST expose a single odoo.define / odoo.loader binder for the lifetime of the page.

**WCR-MODULE-004** — level = `must`；证据 `module_loader.js:236-240`；验证 `CT-MODULE-004`。

A client module loader MUST dispatch the module-started event only after the module value has been stored in the loaded module map, with detail carrying both moduleName and module.

**WCR-MODULE-005** — level = `must`；证据 `module_loader.js:84,88-99,170-172`；验证 `CT-MODULE-005`。

A client module loader MUST detect dependency cycles among pending jobs and MUST report them rather than deadlocking.

**WCR-MODULE-006** — level = `must`；证据 `module_loader.js:48-58`；验证 `CT-MODULE-006`。

A client module loader MUST reject a define call whose name is not a string, whose deps is not an array, or whose factory is not a function.

**WCR-MODULE-007** — level = `must`；证据 `module_loader.js:126-140`；验证 `CT-MODULE-007`。

A client module loader MUST classify load failures into the four categories failed, missing, cycle and unloaded when reporting errors.

### 8.2 REGISTRY — registry 键语义、排序与变更通知

> 对应入口 §7；ID 域 WCR-REGISTRY-001…008；共 8 条。

**WCR-REGISTRY-001** — level = `must`；证据 `registry.js:50-52`；验证 `CT-REGISTRY-001`。

A client Registry MUST throw DuplicatedKeyError when add is called with a key already present, unless the force option is set.

**WCR-REGISTRY-002** — level = `must`；证据 `registry.js:109-113`；验证 `CT-REGISTRY-002`。

A client Registry MUST assign a default sequence of 50 when add is called without a sequence option and no previous sequence exists.

**WCR-REGISTRY-003** — level = `must`；证据 `registry.js:55-65`；验证 `CT-REGISTRY-003`。

A client Registry MUST preserve the previous sequence when a force overwrite is performed without an explicit sequence option.

**WCR-REGISTRY-004** — level = `must`；证据 `registry.js:120-140`；验证 `CT-REGISTRY-004`。

A client Registry MUST return entries from getAll and getEntries ordered by ascending sequence number.

**WCR-REGISTRY-005** — level = `must`；证据 `registry.js:120-140`；验证 `CT-REGISTRY-005`。

A client Registry MUST preserve insertion order for entries sharing the same sequence number.

**WCR-REGISTRY-006** — level = `must`；证据 `registry.js:8,85-92`；验证 `CT-REGISTRY-006`。

A client Registry MUST throw KeyNotFoundError when get is called with a missing key and fewer than two arguments.

**WCR-REGISTRY-007** — level = `must`；证据 `registry.js:20-30`；验证 `CT-REGISTRY-007`。

A client Registry MUST return the same sub-registry instance for repeated category calls with the same subcategory name.

**WCR-REGISTRY-008** — level = `must`；证据 `registry.js:60-70`；验证 `CT-REGISTRY-008`。

A client Registry MUST trigger an UPDATE event on every add and remove, and MUST invalidate its sorted-element and sorted-entry caches on that event.

### 8.3 PATCH — patch 顺序、super 解析与描述符语义

> 对应入口 §3/§4；ID 域 WCR-PATCH-001…006；共 6 条。

**WCR-PATCH-001** — level = `must`；证据 `patch.js:20-60`；验证 `CT-PATCH-001`。

A client patch mechanism MUST apply patches to a target object in their invocation order, with each patch overwriting the corresponding property descriptor on the target.

**WCR-PATCH-002** — level = `must`；证据 `patch.js:80-110`；验证 `CT-PATCH-002`。

A client patch mechanism MUST make the super keyword inside a patched method resolve to the property version from the immediately preceding patch state.

**WCR-PATCH-003** — level = `must`；证据 `patch.js:72-75`；验证 `CT-PATCH-003`。

A client patch mechanism MUST reject a string second argument to patch with an error.

**WCR-PATCH-004** — level = `must`；证据 `patch.js:40-50`；验证 `CT-PATCH-004`。

A client patch mechanism MUST set patched properties to non-enumerable when the patch target is a class prototype.

**WCR-PATCH-005** — level = `must`；证据 `patch.js:110-140`；验证 `CT-PATCH-005`。

A client patch mechanism MUST, when the function returned by patch is called, restore the original property descriptors and re-apply the remaining patches in their insertion order.

**WCR-PATCH-006** — level = `must`；证据 `patch.js:15-35`；验证 `CT-PATCH-006`。

A client patch mechanism MUST record a property's descriptor before its first patch and MUST NOT overwrite that record on subsequent patches of the same property.

### 8.4 SERVICE / ENV — 服务启动分层、注入与 env.services 入口

> 对应入口 §6；ID 域 WCR-SERVICE-001…005, WCR-ENV-001；共 6 条。

**WCR-SERVICE-001** — level = `must`；证据 `legacy_service_starter.js:82-87`；验证 `CT-SERVICE-001`。

A client service runtime MUST start services in dependency-topological layers, creating each service only when all of its declared dependencies are already present in env.services.

**WCR-SERVICE-002** — level = `must`；证据 `legacy_service_starter.js:107-121`；验证 `CT-SERVICE-002`。

A client service runtime MUST NOT start services whose dependencies cannot be satisfied, and MUST throw an error listing the unfinished services and their missing dependencies.

**WCR-SERVICE-003** — level = `must`；证据 `legacy_service_starter.js:90-105`；验证 `CT-SERVICE-003`。

A client service runtime MUST start all ready services of a layer concurrently via Promise.all and MUST defer the next layer until the current layer's promises settle.

**WCR-SERVICE-004** — level = `must`；证据 `legacy_service_starter.js:87`；验证 `CT-SERVICE-004`。

A client service runtime MUST pass each service's dependencies to its start(env, dependencies) call as an object keyed by dependency name, rather than requiring the service to read peer services from env.services.

**WCR-SERVICE-005** — level = `must`；证据 `legacy_service_starter.js:60-80`；验证 `CT-SERVICE-005`。

A client service runtime MUST capture services registered while startup is in progress by listening to the registry UPDATE event and enqueuing them for startup.

**WCR-ENV-001** — level = `must`；证据 `env.js:1-20`；验证 `CT-ENV-001`。

A client environment MUST expose started services through an env.services object, initialized to empty before service startup.

### 8.5 ORM-004 — call_kw URL 构造

> 对应入口 §3；ID 域 WCR-ORM-004；共 1 条。

**WCR-ORM-004** — level = `must`；证据 `orm_plugin.js:180-210`；验证 `CT-ORM-004`。

A client ORM layer MUST construct backend method-call URLs as /web/dataset/call_kw/<model>/<method> when invoking call(model, method, ...).

> 本节 28 条与 `runtime-spec.md` §12 的 17 条合计 45 条，完整覆盖 BNF `requirement` 层与 `SPECIFICATION.md` §10 索引；每条 WCR 只在一处定义，不重复。成熟度与状态口径（全 `OPEN`/`M2`、CT `UNEXECUTED`）以 `docs/owcs/SPECIFICATION-GOVERNANCE.md` 为准，本节只陈述义务正文。
