# OWCS Phase 6 — Sequence Diagrams（Master Prompt §6.5）

> Phase 6 交付物。对四个关键跨组件交互给出调用顺序与交互关系。
>
> 每张图附「参与者表」与「步骤表」，后者回指 WCR ID 与本轮实测 `path:line`。版本差异 UNVERIFIED。M3；requirement 仍 OPEN。

## 约定

- Mermaid `sequenceDiagram` 呈现 Odoo 20.0 原生调用顺序；步骤表是规范性对应物（含依据与证据）。
- 图中 `Note` 标注不变量（如 keepLast、先 set 后派发）。
- 不引入替换方实现术语；参与者均为 Odoo 原生组件名。

---

## 1. Module Loading（模块加载）

证据：`module_loader.js:41-43,47-60,144-150,217-243`。依据 WCR-MODULE-002/004/006。

```mermaid
sequenceDiagram
    participant App as App code
    participant L as odoo.define/loader
    participant Bus as loader.bus
    App->>L: define(name, deps, factory, lazy?)
    L->>L: validate types (name/deps/factory)
    alt duplicate name
        L-->>App: return (ignored)
    else valid
        L->>L: factories.set(name,{deps,fn})
        opt non-lazy
            L->>L: addJob(name) -> startModules()
        end
    end
    loop while findJob()
        L->>L: pick job whose deps all in modules
        L->>L: factory.fn(require)
        alt factory ok
            L->>L: modules.set(name, module)
            L->>Bus: dispatch module-started {moduleName, module}
        else factory threw
            L->>L: failed.add(name), then throw
        end
    end
```

| 参与者 | 角色 |
|---|---|
| App code | 调用 `odoo.define` 的模块代码 |
| odoo.define/loader | ModuleLoader 单例 |
| loader.bus | 派发 `module-started` 的事件总线 |

| # | 步骤 | 依据 | 证据 |
|---|---|---|---|
| 1 | define 接收 name/deps/factory/lazy | WCR-MODULE-006 | `module_loader.js:47` |
| 2 | 三项类型校验，非法抛错 | WCR-MODULE-006 | `:48-58` |
| 3 | 重复 name 直接 return | WCR-MODULE-001 | `:60` |
| 4 | factories.set 存储 | WCR-MODULE-006 | `:62-66` |
| 5 | 非 lazy 则 addJob→startModules | WCR-MODULE-002 | `:41-43,67-68` |
| 6 | findJob：选依赖全就绪的 job | WCR-MODULE-002 | `:144-150` |
| 7 | factory.fn(require) 执行 | WCR-MODULE-004 | `:231` |
| 8 | 成功后先 modules.set | WCR-MODULE-004 | `:236` |
| 9 | 再 dispatch module-started | WCR-MODULE-004 | `:237-241` |
| 10 | 失败则 failed.add 并 throw | WCR-MODULE-007 | `:232-234` |

**不变量**：步骤 8 必须先于步骤 9（WCR-MODULE-004）；依赖环中 job 不被 findJob 选中（WCR-MODULE-005，`:84-99`）。

---

## 2. Service Initialization（LEGACY service 启动）

证据：`core/legacy_service_starter.js:39-57,79-135`；依据 WCR-SERVICE-001/002/003/004/005、WCR-ENV-001。

```mermaid
sequenceDiagram
    participant Reg as serviceRegistry
    participant St as service starter
    participant Env as env.services
    Reg->>St: UPDATE add (during startup)
    St->>St: toStart.set(name, service)
    loop start() until no ready service
        St->>St: findNext(): deps all in services
        loop each ready service in layer
            St->>St: dependencies = deps.map(d=>[d,services[d]])
            St->>St: value = service.start(env, dependencies)
            St->>St: proms.push(Promise.resolve(value))
        end
        St->>St: await Promise.all(proms)
        St->>Env: services[name] = resolved value
    end
    alt toStart still non-empty
        St->>St: collect missingDeps, then throw
    end
```

| 参与者 | 角色 |
|---|---|
| serviceRegistry | `registry.category("services")` |
| service starter | `startServices` / `findNext` |
| env.services | 已启动服务容器 |

| # | 步骤 | 依据 | 证据 |
|---|---|---|---|
| 1 | 启动期 UPDATE add 入 toStart | WCR-SERVICE-005 | `:39-57,51-53` |
| 2 | findNext 选依赖就绪服务 | WCR-SERVICE-001 | `:124-135` |
| 3 | 构造 dependencies 对象 | WCR-SERVICE-004 | `:82-83` |
| 4 | service.start(env, dependencies) | WCR-SERVICE-004 | `:87` |
| 5 | Promise.resolve(value) 入 proms | WCR-SERVICE-003 | `:91-95` |
| 6 | await Promise.all（层内并行） | WCR-SERVICE-003 | `:98` |
| 7 | 解析值写入 services/env.services | WCR-ENV-001 | `:93,58` |
| 8 | 递归 start() 处理下一层 | WCR-SERVICE-003 | `:99-100` |
| 9 | 残留服务收集缺失依赖并 throw | WCR-SERVICE-002 | `:107-121` |

**不变量**：层内 `Promise.all` 并行、层间递归串行（WCR-SERVICE-003）；依赖仅经参数注入（WCR-SERVICE-004）。

---

## 3. Action Execution（动作执行）

证据：`webclient/actions/action_plugin.js:1541-1575`；依据 WCR-ACTION-001/002/003/004/005/006。

```mermaid
sequenceDiagram
    participant UI as Caller
    participant AM as doAction
    participant KL as keepLast
    participant Reg as actionHandlersRegistry
    UI->>AM: doAction(actionRequest, options)
    AM->>AM: _loadAction(actionRequest, additionalContext)
    AM->>KL: add(actionProm)
    KL-->>AM: latest action only (older superseded)
    AM->>AM: _preprocessAction(action, additionalContext)
    alt type = ir.actions.act_window (needs check)
        AM->>UI: clearUncommittedChanges(bus, options)
        UI-->>AM: canProceed?
        alt false
            AM-->>UI: return (silent cancel)
        end
    end
    alt six built-in types
        AM->>AM: dispatch to matching executor
    else extension type
        AM->>Reg: get(action.type, null)
        alt handler found
            Reg-->>AM: handler, then scope.run(handler)
        else none
            AM-->>UI: throw (cannot handle type)
        end
    end
```

| 参与者 | 角色 |
|---|---|
| Caller | 触发 doAction 的 UI/服务 |
| doAction | ActionPlugin 动作执行入口 |
| keepLast | 并发请求采纳器 |
| actionHandlersRegistry | 扩展 type 的 handler 注册表 |

| # | 步骤 | 依据 | 证据 |
|---|---|---|---|
| 1 | doAction 接收请求与 options | WCR-ACTION-001 | `:1541` |
| 2 | _loadAction 生成 actionProm | WCR-ACTION-001 | `:1542` |
| 3 | keepLast.add 只采纳最新 | WCR-ACTION-001 | `:1543` |
| 4 | _preprocessAction | WCR-ACTION-003 | `:1544` |
| 5 | clearBreadcrumbs 派生 | WCR-ACTION-003 | `:1545` |
| 6 | act_window 未提交改动检查 | WCR-ACTION-004 | `:1550-1557` |
| 7 | 六种内置 type switch 分派 | WCR-ACTION-003 | `:1546-1567` |
| 8 | extension type 查 handler 注册表 | WCR-ACTION-006 | `:1569-1571` |
| 9 | 无 handler 则 throw | WCR-ACTION-002 | `:1573-1575` |

**不变量**：并发只采纳最后一次（WCR-ACTION-001）；act_window 检查未通过静默 return（WCR-ACTION-004）；client action 经 actions registry tag 解析（WCR-ACTION-005，`:68,566,576-577`）。

---

## 4. View Loading（视图加载与更新）

证据：`views/view.js:216-230,248,264,439-449,492-502`；依据 WCR-VIEW-001/002/003/004/005/006。

```mermaid
sequenceDiagram
    participant Host as View host
    participant V as View (Owl Component)
    participant SVC as viewService.get_views
    participant D as view descriptor
    participant C as descr.Controller + WithSearch
    Host->>V: setup(props)
    V->>V: validate resModel/type/arch-fields/search pairing
    alt invalid
        V-->>Host: throw
    end
    V->>V: onWillStart(() => loadView(props))
    V->>SVC: loadView -> get_views(...)
    SVC-->>V: view descriptor (arch, fields, Controller, SearchModel, props?)
    V->>D: descr.props(viewProps, descr, config)?
    D-->>V: finalProps
    V->>C: this.Controller = descr.Controller, build WithSearch props
    Note over V,C: view-stack identity (descr.Controller/SearchModel) preserved
    V->>V: onWillUpdateProps(nextProps)
    alt arch/type/resModel changed
        V->>SVC: loadView again
    else context/domain/groupBy/orderBy changed
        V->>C: local update only
    end
```

| 参与者 | 角色 |
|---|---|
| View host | 创建 View 的父组件 |
| View | Odoo `View` 组件 |
| viewService | `get_views` 视图描述服务 |
| view descriptor | `descr`（含 Controller/SearchModel/props 钩子） |
| Controller + WithSearch | 视图渲染组件树 |

| # | 步骤 | 依据 | 证据 |
|---|---|---|---|
| 1 | setup 接收 props | WCR-VIEW-001 | `:216-218` |
| 2 | 四项 props 校验，非法抛错 | WCR-VIEW-001 | `:219-230` |
| 3 | onWillStart 触发 loadView | WCR-VIEW-002 | `:248` |
| 4 | loadView → get_views | WCR-VIEW-002 | `:264` |
| 5 | 取得 descriptor | WCR-VIEW-005 | Phase 2 `view_service.js` |
| 6 | descr.props 钩子生成 finalProps | WCR-VIEW-004 | `:439` |
| 7 | Controller 取自 descr.Controller | WCR-VIEW-005/006 | `:441` |
| 8 | WithSearch props 含 descr.SearchModel | WCR-VIEW-006 | `:443-449` |
| 9 | onWillUpdateProps 比较结构键 | WCR-VIEW-003 | `:492-502` |
| 10 | arch/type/resModel 变化重载 | WCR-VIEW-003 | `:492-496` |

**不变量**：loadView 在 willStart 完成（WCR-VIEW-002）；视图栈身份面 `descr.Controller`/`SearchModel` 保留（WCR-VIEW-006）；呈现归 shell、栈身份归 runtime 的既有口径不在本图改变。

---

---

## 5. RPC Request / Response（RPC 请求-响应，多组件）

> 增量补充（结构/交互补齐批次）。采纳级别 RECOMMENDED for multi-component interactions（profile §1/§2.11）。证据：`core/network/rpc.js:93-185`；依据 WCR-ORM-001/002/003。

```mermaid
sequenceDiagram
    participant C as Caller (ORM/plugin)
    participant R as rpc()
    participant B as rpcBus
    participant X as XMLHttpRequest
    participant S as Odoo Server
    C->>R: rpc(url, params, settings)
    R->>R: validateRPCSettings; build envelope {id,jsonrpc,method,params}
    opt settings.cache
        R->>R: rpcCache.read(key, loader)
    end
    R->>B: trigger RPC:REQUEST {data,url,settings}
    R->>X: open(POST,url); setRequestHeader; send(JSON)
    X->>S: POST JSON-RPC
    alt HTTP 502 / 413
        S-->>X: status error
        X-->>R: load -> specialError
        R->>B: RPC:RESPONSE {error}
        R-->>C: reject(specialError)
    else non-JSON response
        S-->>X: unparsable body
        R->>R: JSON.parse throws
        R->>B: RPC:RESPONSE {error: ConnectionLostError}
        R-->>C: reject
    else params.error present
        S-->>X: {error: responseError}
        R->>R: makeErrorFromResponse; model = data.params.model
        R->>B: RPC:RESPONSE {error: RPCError}
        R-->>C: reject(error)
    else success
        S-->>X: {result}
        R->>B: RPC:RESPONSE {result}
        R-->>C: resolve(result)
    end
```

| 参与者 | 角色 |
|---|---|
| Caller (ORM/plugin) | 调用 `rpc()` 的 ORM 服务或插件 |
| rpc() | `core/network/rpc.js` 的 JSON-RPC 入口 |
| rpcBus | 全局事件总线，派发 REQUEST/RESPONSE |
| XMLHttpRequest | 宿主网络原语 |
| Odoo Server | 网络边界外的 JSON-RPC 端点 |

| # | 步骤 | 依据 | 证据 |
|---|---|---|---|
| 1 | rpc 委托 `rpc._rpc` | WCR-ORM-002 | `rpc.js:93-94` |
| 2 | 校验 settings 并构造 envelope（id 递增） | WCR-ORM-002 | `:95,108-113` |
| 3 | 可选 cache 读取 | WCR-ORM-002 | `:97-104` |
| 4 | 派发 RPC:REQUEST | WCR-ORM-002 | `:118` |
| 5 | XHR open/send JSON | WCR-ORM-002 | `:174-181` |
| 6 | 502/413 → specialError → reject | WCR-ORM-003 | `:123-133` |
| 7 | 非 JSON → ConnectionLostError | WCR-ORM-003 | `:136-144` |
| 8 | `params.error` → makeErrorFromResponse → RPCError | WCR-ORM-001 | `:146-155` |
| 9 | 成功 → RPC:RESPONSE result → resolve | WCR-ORM-002 | `:148-149` |

**不变量**：每个 `rpc()` 调用恰派发一次 REQUEST 与一次 RESPONSE（成功或失败路径均派发，`:118/133/144/149/154/160/181`）；错误对象按调用可选构造（0..1，见 `05-structural-models.md` S8/S9）。

---

## 6. Error Propagation（错误传播，多组件）

> 增量补充。证据：`core/errors/error_service.js:55-72,143,201` + `core/errors/error_handlers.js:40,92,104,116,138,149`；依据 WCR-EXT-001/002。

```mermaid
sequenceDiagram
    participant Src as Error source
    participant ES as errorService.handleError
    participant Reg as error_handlers registry
    participant H as Handler (by sequence)
    participant UI as notification/dialog
    Src->>ES: handleError(uncaughtError)
    ES->>Reg: getEntries() (ascending sequence)
    loop each handler in order
        Reg-->>ES: [name, handler]
        ES->>H: handler(env, error, originalError)
        alt handler returns true
            H-->>ES: handled
            Note over ES,H: stop dispatch (first true wins)
        else returns false/undefined
            H-->>ES: not handled -> continue
        end
    end
    alt none handled
        ES->>ES: rethrow / defaultHandler (sequence 100)
    end
    H->>UI: useService("notification"/"dialog") for RPCError
```

| 参与者 | 角色 |
|---|---|
| Error source | 抛出未捕获错误的组件/插件 |
| errorService | `handleError` 分发入口 |
| error_handlers registry | `registry.category("error_handlers")` |
| Handler | 按 sequence 排序的处理函数 |
| notification/dialog | 面向用户的呈现服务 |

| # | 步骤 | 依据 | 证据 |
|---|---|---|---|
| 1 | handleError 接收未捕获错误 | WCR-EXT-001 | `error_service.js:55` |
| 2 | 按 sequence 升序取 handler | WCR-EXT-002 | `:72`；`error_handlers.js:92,149` |
| 3 | 调用 handler(env,error,originalError) | WCR-EXT-001 | `error_handlers.js:40,104,138` |
| 4 | 返回 true 即停止分发 | WCR-EXT-002 | `error_service.js:72` 循环语义 |
| 5 | 内置 sequence 0/97/99/100 | WCR-EXT-001/002 | `error_handlers.js:92,116,149,176` |
| 6 | RPCError 经 exceptionName 选 dialog | WCR-EXT-002 | `error_handlers.js:40-58` |

**不变量**：内置 handler 按 sequence 升序分发（0 < 97 < 99 < 100，`error_handlers.js:92/116/149/176`）；首个返回 true 的 handler 终止链（WCR-EXT-002）。

---

## 校验自检

- 六张序列图：Master Prompt §6.5 列举的 Module loading / Service initialization / Action execution / View loading，加本批次补的 RPC request/response 与 Error propagation（均为多组件交互，有 OBSERVED 证据与 WCR 锚点）。
- 每张图附参与者表与步骤表，步骤回指 WCR ID 与实测 `path:line`。
- 无 PROPOSED、无版本差异结论；requirement 仍 OPEN。
- Form save / Onchange / Registry extension / Patch application（§6.5 其余举例）在本套件 Phase 4 无独立逐条取证，遵循「不发明行为」不单独成图；缺口已在 `README.md` §4 边界登记。
