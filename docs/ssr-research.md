# WebClient Next SSR 研究（提案）

> **状态**：研究提案与方案评估，**仓库当前未实现任何 SSR 能力**。现有渲染路径为纯客户端渲染（CSR）：`views/webclient_bootstrap.xml` 只输出空的 `<div id="app-root"/>` 与引导 JSON，页面脚本加载后由 `web_start.js` → `boot()` → `mountComponent` 挂载 OWL 组件树。
> **目的**：界定 SSR 在本项目（Odoo 20 后端 SPA、OWL 3、shell 替换）中的可行边界、候选方案、风险与分阶段验证计划，供后续立项与排期决策。
> **口径**：本文不改变 `webclient_next/doc/webclient-next-spec.md` 的 shell 替换契约、L1/L2/L3 扩展分级与现有门禁；任何 SSR 落地必须以不破坏这些不变量为前提。

---

## 1. 结论摘要

1. **SSR 在后端 SPA 中不是单点技术开关**。它同时受限于三件事：服务端能否执行前端组件、服务端能否感知第三方扩展的运行时注册结果、客户端能否无冲突地接管服务端 DOM（hydration）。
2. **建议优先推进低风险的「SSR-lite」**：
   - 服务端静态壳骨架预渲染（QWeb 输出外壳布局、导航占位与加载态）；
   - 首屏数据预取（将已由纯判定层产出的菜单、动作描述符、公司上下文内联为初始数据，减少首屏 RPC 瀑布）。
   这两项不要求 OWL 组件在服务端执行，也不要求 hydration，可由现有 CSR 安静接管，风险与成本可控。
3. **完整同构 HTML SSR（服务端执行 OWL 渲染 + 客户端 hydration）当前不建议直接实施**：依赖 OWL 是否提供 hydration 契约、服务端能否加载编译后资产束、以及 `patch()`/`t-inherit` 等运行时扩展在服务端不可观测所导致的 DOM 不一致风险。
4. **视图片段岛屿（只读列表/看板卡片/表单只读区）可作为中期 PoC**，但必须验证与 `view_extensions`、`component_overrides` 及第三方 `fields` 注册的兼容性。

---

## 2. 现状基线

### 2.1 当前渲染链

```
GET /web · /odoo · /web/login
  └─ controllers/home.py::_shell()
       ├─ models/web_bootstrap_pure.py   生成有界 bootstrap / login wire
       ├─ views/webclient_bootstrap.xml  服务端 QWeb：空 #app-root + 内联 JSON + 资产束
       └─ 响应头：X-Frame-Options: DENY、Cache-Control: no-store
            └─ 浏览器加载 webclient_next.assets_web
                 └─ web_start.js：硬禁用原生 WebClient → 注册 RPCCache → boot()
                      └─ web_app.js::boot()：读 JSON、三分支选择、mountComponent
                           └─ OWL 组件树（App / PortalApp / LoginPage / StatusPage）
```

### 2.2 对 SSR 有利的现有条件

| 条件 | 说明 |
|---|---|
| 纯判定层与框架解耦 | `web_*_pure.js` 不导入 `@odoo/`/`@web/`，`models/*_pure.py` 不导入 Odoo，均可在浏览器外回放，具备服务端复用的前提 |
| 引导 wire 已在服务端生成且有界 | `web_bootstrap_pure.py` 已约束大小、公司上下文与重定向，服务端渲染所需的身份、公司、locale、配色等信息已具备 |
| shell 页面本身由 QWeb 服务端渲染 | 外壳骨架、`<head>`、资产束调用已在服务端模板中，可扩展输出首屏结构 |
| 纯函数门禁可保护回归 | 3567 条 Node 向量、587 条 Python 向量与 Hoot 套件可在 SSR 改造后作为不变量回归 |
| OWCS 规范基线已随仓库提供 | `docs/owcs/SPECIFICATION.md` 与 `docs/owcs/10-formal-models/` 构成单一事实源，DSL 校验 763 PASS / 0 FAIL，可作为服务端与客户端共享判定的契约基准 |

### 2.3 主要障碍

| 障碍 | 说明 |
|---|---|
| 模板双栈 | Odoo 服务端 QWeb（Python）与前端 OWL QWeb 模板（JS 模块，经 `registerTemplate` 注册）不是同一执行上下文，服务端无法直接渲染 OWL 模板 |
| 扩展运行时不可观测 | 业务模块通过 `registry.add`、`patch()`、`t-inherit`、资产束追加影响最终输出；服务端渲染进程看不到这些浏览器侧副作用，预渲染 HTML 可能与客户端首帧不一致 |
| hydration 未定义 | 仓库现有契约未声明 hydration 接口；`web_start.js` 通过 `mountComponent` 挂载，不接管既有 DOM。所用 `@odoo/owl` 版本是否提供 hydrate API 需在 Phase 0 实测 |
| 浏览器全局依赖 | `odoo`、`session`、`csrf`、`window`、`document`、`localStorage`、Service Worker 等在 Node 侧缺失；`web_start.js` 顶层即调用 `disableNativeWebclient()` |
| 资产束与构建链 | 服务端执行组件需加载经 Odoo 资产管线编译后的 bundle；构建链、缓存失效需与 `registry_sequence` / `registry_hash` 绑定 |
| 个性化与缓存 | 菜单、动作描述符、记录均按用户权限裁剪；认证页面 HTML 不可跨用户共享缓存，`Cache-Control: no-store` 与 SSR 缓存策略存在张力 |
| 安全面扩大 | 预渲染 HTML 与内联数据的转义、CSP、敏感字段过滤、预取数据的 ACL 一致性均需重新评审 |

---

## 3. 候选方案对比

| 方案 | 做法 | 首屏收益 | 改造成本 | 兼容风险 | 结论 |
|---|---|---|---|---|---|
| **A. 静态壳预渲染** | QWeb 在 `#app-root` 内输出外壳骨架（顶栏、应用启动器占位、加载态）；`boot()` 挂载时替换 | 中（FCP/LCP 提前，弱网更明显） | 低 | 低（不涉及 OWL 渲染与 hydration） | **建议先做** |
| **B. 首屏数据预取** | 服务端用纯判定层生成菜单树、动作描述符、公司/locale 上下文，作为初始状态内联，`boot()` 首帧消费，减少串行 RPC | 中（降低首屏接口瀑布与 TTI） | 低–中 | 中（需保证服务端裁剪与前端 ACL 语义一致） | **建议先做** |
| **C. 同构 HTML SSR** | Node 侧执行 OWL 组件渲染完整首屏 markup；客户端 hydration 或 DOM morph 接管 | 高（完整内容首屏） | 高（运行 OWL、资产加载、hydrate、构建链） | 高（扩展不可观测导致 mismatch；`patch()` 失效面扩大） | **条件触发，暂缓** |
| **D. 视图片段岛屿** | 服务端以纯 JS 描述符渲染只读列表/看板卡片/表单只读区为 HTML 片段，交互区域由 OWL 接管 | 中–高（内容区首屏） | 中–高 | 中–高（字段格式化、权限、第三方 widget 需有服务端等价实现） | **PoC 验证** |
| **E. 边缘/反向代理缓存壳 HTML** | 仅缓存不含个人数据的静态壳（方案 A 产物），个人化数据仍由客户端获取 | 中 | 低 | 低–中（需严格区分公共与个人片段） | 可与 A 组合 |

**推荐组合**：A + B（Phase 1）→ D 局部 PoC（Phase 2）→ 满足前置条件后再评估 C（Phase 3）。

---

## 4. 关键技术难点与约束

### 4.1 服务端如何运行前端代码

- 纯判定层（`web_*_pure.js`）可在 Node 直接执行，适合做数据预取（方案 B）与描述符投影（方案 D）。
- 编排层（`web_app.js`、`web_views.js`、`web_view_form.js`、`web_action_container.js` 等）依赖 `@odoo/owl`、`@web/*` 模块加载器与浏览器环境；服务端运行需要构建产物加载器与 shim，且必须保证与服务端 Python 侧对同一份描述符的解释一致，否则会出现双份事实源。

### 4.2 Hydration 与接管策略

- 若采用方案 C，必须确认 `@odoo/owl` 的 hydrate 能力；若只能 `mountComponent` 重新挂载，服务端 HTML 仅能作为瞬时骨架，不能带来完整 SSR 收益，且要防止内容闪烁（CLS）。
- 任何「服务端 HTML + 客户端重绘」组合都要明确：事件绑定归属、焦点保持、第三方组件初始化时序、失败回退到纯 CSR 的路径。

### 4.3 与扩展契约的关系

- `webclient_next` 的核心承诺是 shell 替换且保留模块扩展面。服务端渲染必须把「服务端不可观测的扩展」视为降级条件：检测到第三方注册/覆盖时，该区域退化为 CSR，而非输出可能与浏览器不一致的静态 HTML。
- `patch()`、`t-inherit web.*`、`assets_custom` 追加的组件在服务端渲染路径中没有等价物，属于 SSR 的天然盲区，需在方案设计阶段显式列为边界。

### 4.4 数据、权限与安全

- 预取数据必须复用服务端既有 ACL 与渲染上下文（`check_access`、公司上下文 `allowed_company_ids`），不得因 SSR 引入绕过客户端准入的数据通道。
- 内联 JSON 继续走 `encode_payload` 的有界与转义；预渲染 HTML 中的用户内容需服务端转义，禁止把未清洗的 HTML 字段直接拼入静态标记。
- CSP 与 `nonce` 策略、CSRF token 暴露位置、预取数据的缓存头需与现有 `wire.shell_headers()` 协调。

### 4.5 缓存与失效

- 个人化 HTML 必须 `Cache-Control: no-store`（现状已如此）；方案 E 仅缓存去除个人数据后的壳。
- 若引入服务端模板/片段缓存，失效键至少应包含 `registry_sequence`、模块版本与用户权限集合，避免升级后出现旧结构。

---

## 5. 分阶段研究计划

| 阶段 | 内容 | 交付物 | 进入下一阶段的条件 |
|---|---|---|---|
| **Phase 0：基线与约束实测** | 在真实 Odoo 20 实例上测当前 FCP/LCP/TBT/HTML 字节；实测所用 `@odoo/owl` 是否暴露 SSR/hydration API；验证 Node 能否加载编译后的资产束；盘点首屏 RPC 串行链 | 基线报告、约束清单、API 实测结论 | 确认 A/B 的收益上限与 C 的可行性前提 |
| **Phase 1：SSR-lite** | 实现 A（静态壳骨架预渲染）+ B（首屏数据预取）；SSR 不可用或异常时自动回退现有 CSR | 实现 PR、回归门禁结果、对照指标 | 首屏指标改善且全部门禁不退化 |
| **Phase 2：片段岛屿 PoC** | 选取 1–2 个只读区域（如列表首屏行、看板卡片）做服务端片段渲染与客户端接管；检测到扩展覆盖时降级 CSR | PoC 报告、兼容性边界清单 | 证明片段输出与现有字段/权限/样式一致且可安全降级 |
| **Phase 3：同构 SSR 决策** | 仅当 OWL 提供 hydration 契约、扩展挂载点具备服务端可观测表达、且 Phase 1/2 指标仍不足时启动 | 立项或否决结论 | — |

### Phase 1 验收清单（草案）

- 首屏 HTML 包含可见的外壳骨架与加载态，且在有/无 JS 下均不出现布局崩坏或不可读白屏。
- 登录分支、门户分支、内部 App 分支三类页面均覆盖；SSR 构造失败时返回与当前一致的 CSR 页面。
- `boot()` 接管后 DOM 结构与改造前一致；无重复渲染闪烁（CLS 不劣化）。
- 既有门禁全部保持：Node 3567 条、Python 587 条、Hoot 18/18、DSL 763 项；`webclient_next.assets_web` 顺序与安全响应头不变。
- 预取数据大小有上限并纳入测试；未登录与登录用户均不出现跨用户数据泄漏。

---

## 6. 度量指标

| 指标 | 说明 | 目标（Phase 1，待基线确定） |
|---|---|---|
| FCP / LCP | 首屏绘制与最大内容绘制 | 相对当前 CSR 基线可测量改善 |
| TBT / TTI | 主线程阻塞与可交互时间 | 不劣化 |
| 首屏串行 RPC 次数 | `boot()` 到首屏可用的关键请求链 | 方案 B 下减少 |
| 首屏 HTML 字节 | 包含骨架与预取数据 | 设定硬上限，超限降级 |
| hydration mismatch / 控制台错误 | 视图接管一致性 | 必须为 0（方案 C/D 适用） |
| 失败回退率 | SSR 异常触发 CSR 回退的比例 | 可观测并告警 |
| 门禁回归 | 离线向量与 Hoot | 全量 PASS，无跳过 |

---

## 7. 非目标与不承诺

- 不将 CSR 主路径替换为 SSR；SSR 作为可选增强，任何页面在 SSR 不可用时保持现有行为。
- 不承诺对需要登录的后端业务页面实现全量内容 SSR；第一阶段只覆盖外壳骨架与首屏数据。
- 不复制 Odoo 服务端 QWeb 模板或原生组件来模拟前端渲染。
- 不以 SSR 替代其他性能手段（资产拆分、缓存、查询优化）。
- 不在本研究中改变 shell 替换契约、扩展分级与已知 L3 边界结论。

---

## 8. 待决问题

1. 目标 `@odoo/owl` 版本是否提供官方 SSR/hydration API，行为与限制是什么？
2. 是否接受在 Odoo 进程之外引入 Node 运行时（依赖、部署、监控成本）？
3. 方案 B 的菜单/动作预取应落在现有 `app_load_web_menus` / `app_load_web_action` 之内，还是新增只读投影端点？权限如何复用？
4. 第三方扩展覆盖与 `patch()` 存在时的降级策略：整页回退、区域回退，还是启动时探测？
5. CSP / `nonce` 与内联预取数据的兼容方案；是否需要迁移到外链 JSON 或 `<script type="application/json">` 的 nonce 化？
6. 多公司切换、多语言切换与 `registry_sequence` 变化时缓存与预取数据的失效粒度。
