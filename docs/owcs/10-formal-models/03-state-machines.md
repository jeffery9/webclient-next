# OWCS Phase 6 — State Machines（Master Prompt §6.3）

> Phase 6 交付物。定义 Module / Service / Action / View / Error 五个生命周期的**合法与非法转换**。
>
> 状态与转换均来自 Phase 4/5 已取证行为；每条标注依据 requirement 与 `path:line` 证据。版本差异 UNVERIFIED。M3；requirement 仍 OPEN。

## 约定

- 状态以 `S0` 起始编号；`⊥` 表示不可转换（非法），转换表「非法转换」列显式列出被禁止的边。
- 「依据」列回指 WCR ID；「证据」列为本轮实测 `path:line`。
- Mermaid `stateDiagram-v2` 仅呈现合法转换；非法转换只在表格登记（避免图上出现禁止边造成误读）。

---

## 1. Module Lifecycle（模块加载）

证据：`module_loader.js:41-43,47-60,144-150,217-243`；依据 WCR-MODULE-001/002/004/005/007。

```mermaid
stateDiagram-v2
    [*] --> Undefined
    Undefined --> Registered: define(name,deps,factory)
    Registered --> Queued: addJob(name)
    Registered --> Registered: define(dup) ignored
    Queued --> Queued: deps not ready (findJob null)
    Queued --> Executing: findJob deps all in modules
    Executing --> Started: factory ok -> modules.set -> module-started
    Executing --> Failed: factory threw -> failed.add
    Started --> [*]
    Failed --> [*]
```

| 状态 | 含义 | 依据 |
|---|---|---|
| Undefined | 名字未注册 | — |
| Registered | factory 已存入 factories | WCR-MODULE-006 |
| Queued | 在 jobs 集合，等待依赖 | WCR-MODULE-002 |
| Executing | factory.fn 正在执行 | WCR-MODULE-004 |
| Started | 值在 modules，事件已派发 | WCR-MODULE-004 |
| Failed | factory 抛错，加入 failed | WCR-MODULE-007 |

| # | 合法转换 | 触发 | 证据 | 依据 |
|---|---|---|---|---|
| T1 | Undefined→Registered | define 参数合法 | `module_loader.js:47-62` | WCR-MODULE-006 |
| T2 | Registered→Registered | 重复 define 同名 | `:60` | WCR-MODULE-001 |
| T3 | Registered→Queued | addJob（非 lazy） | `:41-43` | WCR-MODULE-002 |
| T4 | Queued→Queued | 依赖未全部就绪 | `:144-150` | WCR-MODULE-002 |
| T5 | Queued→Executing | findJob 命中 | `:219-220` | WCR-MODULE-002 |
| T6 | Executing→Started | factory 成功，先 set 后派发 | `:231,236-241` | WCR-MODULE-004 |
| T7 | Executing→Failed | factory 抛错 | `:232-234` | WCR-MODULE-007 |

**非法转换（⊥）**：
- `Registered→Started` 不得跳过 Queued/Executing——值必须先经 factory 计算（`:231`）。
- `Executing→Started` 不得在 `modules.set` 之前派发 `module-started`（顺序不变量，`:236-241`，依据 WCR-MODULE-004）。
- 依赖环中的 Queued 模块不得进入 Executing（findCycle 命中则留在 jobs 并报告，`:84-99,127-128`，依据 WCR-MODULE-005）。

---

## 2. Service Lifecycle（LEGACY service 启动）

证据：`core/legacy_service_starter.js:39-57,79-135`；依据 WCR-SERVICE-001/002/003/005、WCR-ENV-001。

```mermaid
stateDiagram-v2
    [*] --> Unregistered
    Unregistered --> ToStart: registered before/at startup
    ToStart --> ToStart: UPDATE add during startup
    ToStart --> Starting: findNext deps all in services
    Starting --> Started: start() resolves
    Started --> [*]
    ToStart --> Blocked: startup finished, deps unresolved
    Blocked --> [*]: throw missing dependencies
```

| 状态 | 含义 | 依据 |
|---|---|---|
| Unregistered | 服务未注册 | — |
| ToStart | 在 toStart 集合待启动 | WCR-SERVICE-001 |
| Starting | start(env, deps) 已调用，Promise 未决 | WCR-SERVICE-003 |
| Started | 解析值写入 env.services | WCR-ENV-001 |
| Blocked | 启动结束后依赖仍缺失 | WCR-SERVICE-002 |

| # | 合法转换 | 触发 | 证据 | 依据 |
|---|---|---|---|---|
| T1 | Unregistered→ToStart | 服务注册（含启动期 UPDATE add） | `:39-57` | WCR-SERVICE-005 |
| T2 | ToStart→ToStart | 启动期动态注册 | `:51-53` | WCR-SERVICE-005 |
| T3 | ToStart→Starting | findNext 依赖全在 services | `:124-135` | WCR-SERVICE-001 |
| T4 | Starting→Started | Promise.resolve(value) 完成 | `:87-94` | WCR-SERVICE-003 |
| T5 | ToStart→Blocked | start() 结束但 toStart 非空 | `:107-116` | WCR-SERVICE-002 |
| T6 | Blocked→[*] | throw 含服务名与缺失依赖 | `:117-121` | WCR-SERVICE-002 |

**非法转换（⊥）**：
- `ToStart→Starting` 不得在依赖缺失时发生（findNext 要求 `deps.every(d => d in services)`，`:127`）；缺依赖只能走 T5→T6。
- 同层服务 MUST 以 `Promise.all` 并行进入 Starting，层间 MUST 串行（`:98-100`，依据 WCR-SERVICE-003）；不得跨层并行。
- 依赖 MUST 经 `start(env, dependencies)` 参数注入而非直接读 `env.services`（`:82-87`，依据 WCR-SERVICE-004）。

---

## 3. Action Lifecycle（动作执行）

证据：`webclient/actions/action_plugin.js:1541-1575`；依据 WCR-ACTION-001/002/003/004/006。

```mermaid
stateDiagram-v2
    [*] --> Requested
    Requested --> Loading: doAction(actionRequest)
    Loading --> Superseded: newer doAction arrives (keepLast)
    Superseded --> [*]
    Loading --> Preprocessed: keepLast resolves
    Preprocessed --> CheckingChanges: type=act_window & needs check
    Preprocessed --> Dispatching: other builtin / extension type
    CheckingChanges --> Cancelled: clearUncommittedChanges false
    Cancelled --> [*]
    CheckingChanges --> Dispatching: canProceed true
    Dispatching --> Handled: executor / handler resolved
    Dispatching --> Rejected: unknown type, no handler
    Handled --> [*]
    Rejected --> [*]
```

| 状态 | 含义 | 依据 |
|---|---|---|
| Requested | doAction 调用 | — |
| Loading | _loadAction 进行中 | WCR-ACTION-001 |
| Superseded | 被后续请求取代 | WCR-ACTION-001 |
| Preprocessed | _preprocessAction 完成 | WCR-ACTION-003 |
| CheckingChanges | act_window 未提交改动检查 | WCR-ACTION-004 |
| Cancelled | 用户拒绝离开 | WCR-ACTION-004 |
| Dispatching | switch 分派 / handler 查找 | WCR-ACTION-003 |
| Handled | 执行器完成 | WCR-ACTION-003 |
| Rejected | 未知 type 抛错 | WCR-ACTION-002 |

| # | 合法转换 | 触发 | 证据 | 依据 |
|---|---|---|---|---|
| T1 | Requested→Loading | _loadAction 调用 | `:1542` | WCR-ACTION-001 |
| T2 | Loading→Superseded | 并发新请求（keepLast） | `:1543` | WCR-ACTION-001 |
| T3 | Loading→Preprocessed | keepLast 返回最新结果 | `:1543-1544` | WCR-ACTION-001 |
| T4 | Preprocessed→CheckingChanges | act_window 且非 new 且非 newWindow | `:1549-1551` | WCR-ACTION-004 |
| T5 | CheckingChanges→Cancelled | canProceed=false | `:1555-1557` | WCR-ACTION-004 |
| T6 | CheckingChanges→Dispatching | canProceed=true | `:1559` | WCR-ACTION-004 |
| T7 | Preprocessed→Dispatching | 非 act_window 分支 | `:1546-1567` | WCR-ACTION-003 |
| T8 | Dispatching→Handled | 内置 case 或 handler 命中 | `:1547-1572` | WCR-ACTION-003/006 |
| T9 | Dispatching→Rejected | handler 为 null → throw | `:1573-1575` | WCR-ACTION-002 |

**非法转换（⊥）**：
- 被 Superseded 的请求不得进入 Preprocessed/Dispatching（只有 keepLast 采纳的最新结果继续，`:1543`）。
- `act_window` 不得在 `clearUncommittedChanges` 返回 false 时进入执行器（`:1555-1557`）。
- 未知 type 不得静默执行为 act_window——必须走 Rejected（`:1573-1575`）。

---

## 4. View Lifecycle（视图加载与更新）

证据：`views/view.js:216-230,248,264,439-449,492-502`；依据 WCR-VIEW-001/002/003/004/005。

```mermaid
stateDiagram-v2
    [*] --> Setup
    Setup --> Invalid: props validation fails
    Invalid --> [*]: throw
    Setup --> WillStart: props valid
    WillStart --> DescriptorReady: loadView resolves
    DescriptorReady --> Rendered: descr.props + Controller + WithSearch
    Rendered --> WillUpdateProps: props change
    WillUpdateProps --> WillStart: arch/type/resModel changed
    WillUpdateProps --> Rendered: only context/domain/groupBy/orderBy changed
    Rendered --> [*]
```

| 状态 | 含义 | 依据 |
|---|---|---|
| Setup | props 校验 | WCR-VIEW-001 |
| Invalid | 校验失败 | WCR-VIEW-001 |
| WillStart | loadView 进行中 | WCR-VIEW-002 |
| DescriptorReady | view 描述已取得 | WCR-VIEW-005 |
| Rendered | 组件树建立 | WCR-VIEW-004/005 |
| WillUpdateProps | props 更新处理 | WCR-VIEW-003 |

| # | 合法转换 | 触发 | 证据 | 依据 |
|---|---|---|---|---|
| T1 | Setup→Invalid | resModel/type/arch-fields/search 配对校验失败 | `:219-230` | WCR-VIEW-001 |
| T2 | Setup→WillStart | props 合法 | `:248` | WCR-VIEW-002 |
| T3 | WillStart→DescriptorReady | loadView 返回描述 | `:264` | WCR-VIEW-002 |
| T4 | DescriptorReady→Rendered | descr.props 钩子 + Controller + WithSearch | `:439-449` | WCR-VIEW-004/005 |
| T5 | Rendered→WillUpdateProps | nextProps 到达 | `:492-502` | WCR-VIEW-003 |
| T6 | WillUpdateProps→WillStart | arch/type/resModel 变化 | `:492-496` | WCR-VIEW-003 |
| T7 | WillUpdateProps→Rendered | 仅 context/domain/groupBy/orderBy 变化 | `:497-502` | WCR-VIEW-003 |

**非法转换（⊥）**：
- Setup 校验失败 MUST 抛错，不得进入 WillStart（四项 throw，`:219-230`）。
- loadView MUST 在 willStart 阶段完成，不得推迟到 mounted（`:248`，依据 WCR-VIEW-002）。
- arch/type/resModel 变化时 MUST 重跑 loadView，不得只做局部更新（`:492-496`，依据 WCR-VIEW-003）。
- Controller MUST 取自 `descr.Controller`，不得由替换方自行替换其寻址身份（`:441`，依据 WCR-VIEW-005/006）。

---

## 5. Error Propagation Lifecycle（错误分发）

证据：`core/network/rpc.js:118-161`、`core/errors/error_handlers.js:26,92,116-177`；依据 WCR-ORM-001/002/003、WCR-EXT-001/002。

```mermaid
stateDiagram-v2
    [*] --> Requested
    Requested --> InFlight: RPC:REQUEST on rpcBus
    InFlight --> ServerError: response.error -> RPCError
    InFlight --> ConnLost: parse fail / network error -> ConnectionLostError
    InFlight --> Finished: response ok
    ServerError --> Broadcast: RPC:RESPONSE(error)
    ConnLost --> Broadcast: RPC:RESPONSE(error)
    Finished --> Broadcast: RPC:RESPONSE(result)
    Broadcast --> Dispatching: error_handlers ascending sequence
    Dispatching --> Handled: a handler returns true
    Dispatching --> Defaulted: defaultHandler (seq 100) last resort
    Handled --> [*]
    Defaulted --> [*]
```

| 状态 | 含义 | 依据 |
|---|---|---|
| Requested | rpc(url, params, settings) | — |
| InFlight | 请求已发出 | WCR-ORM-002 |
| ServerError | 服务端 error → RPCError | WCR-ORM-001 |
| ConnLost | 网络/解析失败 → ConnectionLostError | WCR-ORM-003 |
| Finished | 成功响应 | WCR-ORM-002 |
| Broadcast | RPC:RESPONSE 已派发 | WCR-ORM-002 |
| Dispatching | handler 按 sequence 升序 | WCR-EXT-001 |
| Handled | 某 handler 返回 true | WCR-EXT-001 |
| Defaulted | defaultHandler 兜底 | WCR-EXT-002 |

| # | 合法转换 | 触发 | 证据 | 依据 |
|---|---|---|---|---|
| T1 | Requested→InFlight | trigger RPC:REQUEST | `rpc.js:118` | WCR-ORM-002 |
| T2 | InFlight→ServerError | makeErrorFromResponse | `rpc.js:152-155` | WCR-ORM-001 |
| T3 | InFlight→ConnLost | JSON parse fail / error 事件 | `rpc.js:140-145,158-161` | WCR-ORM-003 |
| T4 | InFlight→Finished | 无 error | `rpc.js:148-150` | WCR-ORM-002 |
| T5 | ServerError/ConnLost/Finished→Broadcast | trigger RPC:RESPONSE | `rpc.js:144,149,154,160` | WCR-ORM-002 |
| T6 | Broadcast→Dispatching | error_service 分发 | `error_handlers.js:26` | WCR-EXT-001 |
| T7 | Dispatching→Handled | handler 返回 true | `:40-88,104-115` | WCR-EXT-001 |
| T8 | Dispatching→Defaulted | 无其他 handler 匹配 → seq 100 | `:138-149` | WCR-EXT-002 |

**非法转换（⊥）**：
- RPCError.name MUST 为 `RPC_ERROR`（`:32`）；不得用其他 name 构造服务端错误。
- 每个 RPC 结果/错误 MUST 广播 RPC:RESPONSE（`:144,149,154,160`）；不得有静默失败路径。
- handler MUST 按 sequence 升序分发；defaultHandler（seq 100）不得被提前到低 sequence（`:92,116-117,149,176-177`，依据 WCR-EXT-001/002）。

---

## 校验自检

- 五个生命周期均定义合法转换表与显式非法转换（§1–§5）。
- 每条转换回指 WCR ID 与实测 `path:line`。
- Mermaid 图只含合法边，非法边在表格登记。
- 无 PROPOSED、无版本差异结论；requirement 仍 OPEN，本阶段不标 DONE。

---

## 6. 补充语义登记（Phase 3，指令 §5.4 九字段）

> 本节为**增量补充**，不改写 §1–§5 的 Phase 6 正文。指令 §5.4 要求每个转换定义 source/target/trigger/guard/input/state mutation/side effects/error/observable result 九字段。§1–§5 已含 source/target/trigger/证据/依据；本节补其余五字段。字段值仅取已取证事实；无独立证据者标 `UNVERIFIED`，不推测。

### 6.1 Module Lifecycle（§1 补字段）

| # | guard | input | state mutation | side effects | error behavior | observable result |
|---|---|---|---|---|---|---|
| S1·T1 | `typeof name==="string"` 且 `Array.isArray(deps)`（`module_loader.js:48-55`） | name/deps/factory/lazy | factories.set(name,{deps,fn,lazy}) | 无 | 参数非法 → throw（不建条目） | `define()` 返回；后续 `require(name)` 可用 |
| S1·T2 | factories 已有同名（`module_loader.js:60` `// Ignore duplicate modules`） | 同名 define 参数 | 无（既有条目保留） | 无 | 无错误（静默忽略） | F1 仍是该 name 的 factory |
| S1·T3 | 非 lazy（`lazy===false`） | name | jobs.add(name) | 无 | UNVERIFIED | 模块进入待启动队列 |
| S1·T4 | `findJob` 返回 null（依赖未全在 modules，`:144-150`） | 当前 jobs | 无 | 无 | 无 | 模块留在 jobs |
| S1·T5 | `deps.every(d => d in modules)`（`:219-220`） | jobs 中 name | 无（仍在 jobs 至 startModule） | 无 | 无 | 该模块被选中执行 |
| S1·T6 | factory.fn 正常返回（`:231`） | require 绑定 | jobs.delete(name)；modules.set(name,module)（`:226,236`） | bus.dispatchEvent `module-started`（`:237-240`） | 无 | `modules.get(name)` 为 factory 值；事件载荷 `{moduleName,module}` |
| S1·T7 | factory.fn 抛错（`:232-234`） | require 绑定 | jobs.delete(name)；failed.add(name) | 无 | 抛出包装错误 `Error while loading "name"` | 模块在 failed 集合，不在 modules |

### 6.2 Service Lifecycle（§2 补字段）

| # | guard | input | state mutation | side effects | error behavior | observable result |
|---|---|---|---|---|---|---|
| S2·T1 | 服务描述合法（含 start；`:14-19`） | name + 描述 | toStart.add(name) | 无 | 描述非法 → throw | 服务进入待启动集合 |
| S2·T2 | 启动期 registry UPDATE add（`:51-53`） | 新服务描述 | toStart.add(name) | 无 | 无 | 新服务纳入本轮启动 |
| S2·T3 | `deps.every(d => d in services)`（`:127`） | toStart 集合 | toStart.delete；Starting 中 | start(env,deps) 被调用（`:82-87`） | 依赖缺失不走此边（走 T5） | start Promise 创建 |
| S2·T4 | start Promise resolve（`:87-94`） | 解析值 | services[name]=value（`:87-94`） | 无 | Promise reject → 启动失败（UNVERIFIED 具体形态） | `env.services[name]` 可用 |
| S2·T5 | start() 结束但 toStart 非空（`:107-116`） | toStart 剩余 | 无 | 无 | 无 | 进入 Blocked |
| S2·T6 | toStart 非空且启动结束（`:117-121`） | 缺失服务名列表 | 无 | 无 | throw 含服务名与缺失依赖 | 启动中止并报错 |

### 6.3 Action Lifecycle（§3 补字段）

| # | guard | input | state mutation | side effects | error behavior | observable result |
|---|---|---|---|---|---|---|
| S3·T1 | 无（任意 actionRequest） | actionRequest + options | 无 | 调用 _loadAction（`:1542`） | load 失败 → reject | 进入 Loading |
| S3·T2 | 出现更新的 doAction（keepLast，`:1543`） | 新请求 | 旧结果被取代 | 无 | 无 | 旧请求不继续 |
| S3·T3 | keepLast 返回最新结果（`:1543-1544`） | 最新 action | action=最新值 | 无 | 无 | 进入 Preprocessed |
| S3·T4 | `type==="ir.actions.act_window"` 且 `target!=="new"` 且 `!options.newWindow`（`:1549-1551`） | action | 无 | 无 | 无 | 进入 CheckingChanges |
| S3·T5 | `clearUncommittedChanges` 返回 false（`:1555-1557`） | 用户选择 | 无 | 无 | 无 | 动作取消，UI 不变 |
| S3·T6 | canProceed===true（`:1559`） | 无 | 无 | 无 | 无 | 进入 Dispatching |
| S3·T7 | 非 act_window 分支（`:1546-1567`） | action | 无 | 无 | 无 | 进入 Dispatching |
| S3·T8 | 内置 case 命中或 handler 非 null（`:1547-1572`） | action | 执行器更新 UI/controller | 执行器副作用 | 执行器内部错误 → reject | 动作完成 |
| S3·T9 | handler===null（`:1573-1575`） | 未知 type | 无 | 无 | throw `can't handle actions of type X` | 进入 Rejected |

### 6.4 View Lifecycle（§4 补字段）

| # | guard | input | state mutation | side effects | error behavior | observable result |
|---|---|---|---|---|---|---|
| S4·T1 | resModel/type 缺失或 arch-fields/search 配对失败（`:219-230`） | props | 无 | 无 | throw（四条错误消息） | 视图未建立 |
| S4·T2 | props 通过四项校验（`:248`） | props | 无 | 无 | 无 | 进入 willStart |
| S4·T3 | loadView resolve（`:264`） | view 描述 | 无 | RPC 获取描述 | loadView reject → 加载失败（UNVERIFIED 形态） | 取得 descr |
| S4·T4 | descr.props 钩子返回（`:439-449`） | descr + props | 组件树建立 | Controller/WithSearch 挂载 | 无 | 视图渲染完成 |
| S4·T5 | nextProps 到达（`:492-502`） | nextProps | 无 | 无 | 无 | 进入 WillUpdateProps |
| S4·T6 | arch/type/resModel 变化（`:492-496`） | nextProps | 丢弃旧描述 | 重跑 loadView | 无 | 重新加载 |
| S4·T7 | 仅 context/domain/groupBy/orderBy 变化（`:497-502`） | nextProps | 局部 props 更新 | 无 | 无 | 局部刷新，不重载 |

### 6.5 Error Propagation Lifecycle（§5 补字段）

| # | guard | input | state mutation | side effects | error behavior | observable result |
|---|---|---|---|---|---|---|
| S5·T1 | 无（每次 rpc 调用） | url/params/settings | 无 | rpcBus.trigger RPC:REQUEST（`:118`） | 无 | 事件含 `{data,url,settings}` |
| S5·T2 | `response.error` 真值（`:152-155`） | JsonRpcError | 无 | RPCError 构造 | makeErrorFromResponse 归一化（`:65-72`） | error.model=data.params.model |
| S5·T3 | JSON parse 失败或 error 事件（`:140-145,158-161`） | 原始响应 | 无 | 无 | ConnectionLostError 构造 | 进入 ConnLost |
| S5·T4 | 无 error 且响应可解析（`:148-150`） | response.result | 无 | 无 | 无 | resolve(result) |
| S5·T5 | 结果/错误就绪（`:144,149,154,160`） | result 或 error | 无 | rpcBus.trigger RPC:RESPONSE | 无 | 事件含 result 或 error |
| S5·T6 | error_service 开始分发（`:26`） | 错误对象 | 无 | handler 注册表遍历 | 无 | 进入 Dispatching |
| S5·T7 | 某 handler 返回 true（`:40-88,104-115`） | 错误对象 | 无 | 停止继续分发 | 无 | 错误被处理 |
| S5·T8 | 无 handler 匹配（`:138-149`） | 错误对象 | 无 | defaultHandler 兜底 | 默认处理 | 错误被兜底 |

**说明**：本表五字段均取自 §1–§5 已引 `path:line` 的同一证据，未引入新行为；标 `UNVERIFIED` 者为源码未明确规定的失败形态，不外推。本节不改任何 WCR、不改成熟度、不宣称验证。
