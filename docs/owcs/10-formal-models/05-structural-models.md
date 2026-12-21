# OWCS Phase 6 — Structural Models（UML 结构模型）

> 补齐 `OWCS-FORMALISM-PROFILE.md` §2.10 标注的缺口：此前结构语义仅有 `00-foundation/subsystem-mapping/dependency-graph.md`（25 条依赖边 + §7 六类依赖标注），缺 UML class / component 图与显式 multiplicity。
>
> 本文件是**增量补充**，不改写 `dependency-graph.md` 的既有边与分类，不分配新 WCR ID，不改成熟度。采纳级别 RECOMMENDED（见 profile §1/§2.10）。所有结构关系为 OBSERVED（源码直取）或 DERIVED（由已取证节点推导），版本差异 UNVERIFIED。

## 约定

- Mermaid `classDiagram` 承载**结构身份与 multiplicity**，`flowchart TB` 承载**子系统边界与依赖边**；规范性对应物是各自下方的证据表（回指 WCR ID 与 `path:line`），Mermaid 代码内不嵌 WCR ID 以保持可渲染（沿用 `README.md` §3 回指机制）。
- **渲染载体说明**：Mermaid 不存在 `componentDiagram` 图类型（该写法无法渲染），故 UML 组件/依赖图以 `flowchart TB` 渲染；节点即子系统，虚线开放箭头 `-.->` 对应 UML `dependency` 的虚线语义，边标签仅 `E# + 类型`。此为**渲染载体替换**，不改变 §1 的 25 条边、§3 六类标注或任何 WCR。
- multiplicity 记号：`1`、`0..1`、`1..*`、`0..*`，取值来自源码容器类型（`Map` / `Record` / `Set` / 数组）与静态约束，不凭目录结构推断。
- 依赖边编号 E1–E25、分类 `[O]/[D]` 与六类依赖类型沿用 `dependency-graph.md` §1/§7；本文件只做 UML 渲染与 multiplicity 赋值，不新增边。
- 正向基数「1」仅在源码有强制约束时给出（如 `serviceRegistry` 唯一 category、`env.services` 单一容器）；其余容器一律 `0..*`，避免伪装成已证实的下限。

---

## 1. Class Model（结构身份与 multiplicity）

覆盖核心类、注册表条目、运行时容器与错误类型。类身份与成员均取自 Odoo 20.0 源码；`Error` / `Component` / `EventBus` 为宿主基类（Owl / JS），不在本规格重定义。

```mermaid
classDiagram
    class Registry {
        +content: Record
        +subRegistries: Record
        +add(key, value, options) Registry
        +get(key, defaultValue) T
        +getEntries() Array
        +category(sub) Registry
    }
    class RegistryEntry {
        +sequence: number
        +value: unknown
    }
    class ModuleLoader {
        +factories: Map
        +modules: Map
        +failed: Set
        +jobs: Set
        +bus: EventTarget
    }
    class ServiceStarter {
        +startServices(env, runScope) Promise
    }
    class View {
        +props: ViewProps
        +setup() void
        +loadView(props) Promise
    }
    class ORMService {
        +call(model, method, args, kwargs) Promise
    }
    class RPCError {
        +name: RPC_ERROR
        +type: string
        +code: number
    }
    class ConnectionLostError {
        +url: string
    }
    class EventBus
    class Component
    class Error

    Registry --|> EventBus
    RPCError --|> Error
    ConnectionLostError --|> Error
    View --|> Component
    Registry "1" o-- "0..*" RegistryEntry : content
    Registry "1" o-- "0..*" Registry : subRegistries
    ModuleLoader "1" o-- "0..*" Registry : E2-init
    ServiceStarter "1" --> "1" Registry : E6-services
    View "1" --> "1" Registry : E15-js_class
    View "1" --> "1" ORMService : E17-get_views
    ORMService "1" --> "0..1" RPCError : response-error
    ORMService "1" --> "0..1" ConnectionLostError : network-failure
```

| # | 结构关系（源 → 目标） | multiplicity | 依据 | 证据 |
|---|---|---|---|---|
| S1 | `Registry` ──▷ `EventBus` | 继承 1 | 类声明 OBSERVED | `core/registry.js:60` |
| S2 | `Registry` o─ `RegistryEntry` | 1 : 0..* | `content` 为 `Record<string,[number,value]>`，空初始化 | `core/registry.js:66` |
| S3 | `Registry` o─ `Registry`（子类别） | 1 : 0..* | `subRegistries` 为 `Record`，空初始化 | `core/registry.js:69` |
| S4 | `ModuleLoader` o─ `Registry` | 1 : 0..* | factory 执行期注册（E2，init） | `module_loader.js:16,21`；`core/registry.js:95` |
| S5 | `ServiceStarter` ── `Registry` | 1 : 1 | `registry.category("services")` 唯一容器 | `core/legacy_service_starter.js:12` |
| S6 | `View` ── `Registry` | 1 : 1 | js_class 注册表解析（E15） | `views/view.js:206`；见 `dependency-graph.md` E15 |
| S7 | `View` ── `ORMService` | 1 : 1 | `get_views` RPC（E17） | `views/view.js:248`；`core/orm_plugin.js:120` |
| S8 | `ORMService` ── `RPCError` | 1 : 0..1 | 仅错误响应时构造 | `core/network/rpc.js:66,149-154` |
| S9 | `ORMService` ── `ConnectionLostError` | 1 : 0..1 | 仅网络失败时构造 | `core/network/rpc.js:41,125,143` |
| S10 | `RPCError` / `ConnectionLostError` ──▷ `Error` | 继承 1 | 类声明 OBSERVED | `core/network/rpc.js:29,41` |
| S11 | `View` ──▷ `Component` | 继承 1 | 类声明 OBSERVED | `views/view.js:206` |

**multiplicity 不变量**：
- `Registry.content` 下限为 0（`:66` 空 `{}`），不得写成 `1..*`；类别可空。
- `RPCError` / `ConnectionLostError` 为**按次调用**的可选产物（0..1），不得写成每个 RPC 必产生错误对象。

**结构回指（WCR）**：S2/S3 → WCR-REGISTRY-001/002/004；S4 → WCR-REGISTRY-002 + WCR-MODULE-006；S5 → WCR-SERVICE-001/005；S6 → WCR-VIEW-004/005；S7 → WCR-VIEW-002 + WCR-ORM-004；S8/S9 → WCR-ORM-001/003。

---

## 2. Component Model（子系统边界与依赖边）

渲染 `dependency-graph.md` §1 的 25 条边（不新增）；边标签只写 `E# + 类型`，类型字母对应 §3 六类。

```mermaid
flowchart TB
    MODULE
    REGISTRY
    PATCH
    HOOK
    SERVICE
    ENV
    COMPONENT
    OWL
    ACTION
    NAV
    VIEW
    FIELD
    ORM
    RPC
    SHELL
    EXT

    MODULE -.->|"E1 data"| MODULE
    REGISTRY -.->|"E2 init"| MODULE
    PATCH -.->|"E3 ext"| MODULE
    HOOK -.->|"E4 runtime"| COMPONENT
    HOOK -.->|"E5 runtime"| SERVICE
    SERVICE -.->|"E6 init"| REGISTRY
    SERVICE -.->|"E7 init"| ENV
    ENV -.->|"E8 runtime"| SERVICE
    COMPONENT -.->|"E9 static"| OWL
    COMPONENT -.->|"E10 runtime"| REGISTRY
    ACTION -.->|"E11 runtime"| REGISTRY
    ACTION -.->|"E12 runtime"| NAV
    ACTION -.->|"E13 runtime"| VIEW
    NAV -.->|"E14 runtime"| ACTION
    VIEW -.->|"E15 runtime"| REGISTRY
    VIEW -.->|"E16 runtime"| FIELD
    VIEW -.->|"E17 runtime"| ORM
    FIELD -.->|"E18 runtime"| VIEW
    FIELD -.->|"E19 data"| ORM
    ORM -.->|"E20 runtime"| RPC
    ORM -.->|"E21 runtime"| ENV
    SHELL -.->|"E22 init"| REGISTRY
    SHELL -.->|"E23 runtime"| SERVICE
    EXT -.->|"E24 ext"| MODULE
    EXT -.->|"E25 ext"| SERVICE
```

| 组件 | 承载子系统 | 结构证据（示例） | 组件性质 |
|---|---|---|---|
| `REGISTRY` | REGISTRY | `core/registry.js:60` `Registry` 类 | 类 + 容器（§1 S1–S3） |
| `MODULE` | MODULE | `module_loader.js:16` `ModuleLoader` 类 | 类 + `Map`/`Set` 容器 |
| `SERVICE` | SERVICE | `core/legacy_service_starter.js:12,39` | 注册表 category + 启动器 |
| `ENV` | ENV | `core/legacy_service_starter.js:58` `env.services = {}` | 单一容器 |
| `VIEW` | VIEW | `views/view.js:206` `View` 类 | 类 + 注册表解析 |
| `ORM` / `RPC` | ORM / RPC | `core/orm_plugin.js:120,126`；`core/network/rpc.js:93` | 服务 + 函数 |
| `SHELL` / `EXT` | SHELL / EXT | `core/errors/error_handlers.js:92,149` | 注册表 category + handler |

**已识别环**：E7/E8（SERVICE↔ENV）、E12/E14（ACTION↔NAV）、E16/E18（VIEW↔FIELD）——沿用 `dependency-graph.md` §1 结论，是双向契约依赖，不在本图改写为单向。

---

## 3. 六类依赖类型（UML 渲染映射）

`dependency-graph.md` §7 已为 E1–E25 逐边赋类型；本节只给出图例与 UML 渲染约定，不复制 25 行表（单一来源原则）。

| 图例 | 类型 | 含义 | 本图边数 |
|---|---|---|---|
| `static` | 静态基类依赖 | 编译期继承 / 基类 | 1（E9） |
| `init` | 初始化期依赖 | 注册、启动期注入 | 4（E2/E6/E7/E22） |
| `runtime` | 运行时依赖 | 调用、解析、状态回写 | 15（E4/E5/E8/E10–E15/E17/E18/E20/E21/E23） |
| `extension` | 扩展挂载 | patch / handler 注册消费 | 3（E3/E24/E25） |
| `data` | 数据供给 | 源码或字段值供给 | 2（E1/E19） |

> 注：§2 组件图标签 `ext` = extension、`runtime` = runtime；`init`/`static`/`data` 同名直写。边数统计以 `dependency-graph.md` §7 为准，`static` 1 + `init` 4（E2/E6/E7/E22）+ `runtime` 15 + `extension` 3 + `data` 2 = 25，与 §1 边数一致。E1 归 data，不计入 init。

---

## 4. 校验自检

- 两张可渲染 Mermaid 图（`classDiagram` + `flowchart TB`，后者渲染 UML 组件/依赖模型）已产出，补齐 profile §2.10「当前缺失」缺口；`flowchart TB` 块经 `mermaid-viz-architect/main.py --validate` 校验通过。
- 每个结构关系附 multiplicity 与 `path:line`；multiplicity 来自容器类型或强制约束，不凭目录推断。
- 25 条组件依赖边与 `dependency-graph.md` §1/§7 一一对应，无新增边；六类依赖标注沿用单一来源。
- 所有元素回指有效 WCR ID（`verify_formal.py` C1/C9 校验）；无 PROPOSED、无版本差异结论。
- 不分配新 WCR、不改成熟度、不改写 `dependency-graph.md` 既有边；requirement 仍 OPEN。
