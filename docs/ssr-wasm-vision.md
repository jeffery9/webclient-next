# WebClient Next：SSR 与 WASM 协同演进设想

> **状态**：设想（vision），非承诺、非路线图定稿。本文把仓库中已有的两份研究提案——[`ssr-research.md`](ssr-research.md) 与 [`wasm-research.md`](wasm-research.md)——放在同一条演进主线上，说明二者共享的底座、协同关系、阶段划分与决策门。
>
> **口径**：不修改 `webclient_next/doc/webclient-next-spec.md` 的 shell 替换契约、L1/L2/L3 扩展分级与现有门禁；任何落地以不破坏这些不变量为前提。文中计数以当前仓库为准：Node 向量 3567、Python 向量 587、Hoot 18/18、DSL 763 PASS / 0 FAIL。

---

## 1. 为什么把 SSR 与 WASM 放在一起

SSR 与 WASM 通常被当作两个独立的性能话题，但在本项目中它们收敛到同一处：**纯判定层的可复用性**。

- SSR 需要服务端在浏览器之外解释菜单、动作、视图描述符与 bootstrap wire；现有 `models/*_pure.py` 与 `web_*_pure.js` 已经具备这一能力。
- WASM 需要把同一批纯判定函数编译为跨端内核，由浏览器、Node 与 Python 共同调用，消除「Python 一份、JS 一份」的手工移植漂移。
- 二者的共同前提是**判定与呈现分离**：判定是输入 → 输出的纯函数，呈现（OWL 组件、QWeb 模板、registry）留在各自宿主。

因此，设想不是「先做 SSR 还是先做 WASM」，而是**先固化共享判定契约，再沿两条消费路径分别推进**。

---

## 2. 共同底座

| 组成 | 现状 | 在设想中的角色 |
|---|---|---|
| 纯判定层（JS） | 无框架导入，Node 向量 3567 条 | 浏览器侧黄金基准；WASM 对拍目标 |
| 纯判定层（Python） | 无 Odoo 导入，Python 向量 587 条 | 服务端预取与门禁；SSR 首屏数据源 |
| OWCS 规范基线 | `docs/owcs/SPECIFICATION.md` + `10-formal-models/`，DSL 763 PASS | 三端共享的契约单一事实源 |
| 引导 wire | `web_bootstrap_pure.py` 有界生成 | SSR 与 CSR 的共同初始状态 |
| 门禁 | Node 3567 / Python 587 / Hoot 18 / DSL 763 | 不退化底线 |

**关键不变量**：判定函数在任何宿主（Python / JS / WASM）中对同一输入产出一致输出；呈现层差异不得反向污染判定契约。

---

## 3. 协同关系

```mermaid
flowchart TB
    C[OWCS 规范基线<br/>SPECIFICATION.md + 10-formal-models] --> D[共享判定契约<br/>纯函数与描述符]
    D --> P[Python 实现<br/>models/*_pure.py]
    D --> J[JS 实现<br/>web_*_pure.js]
    D --> W[WASM 内核<br/>Rust 到 wasm32]
    P --> S[SSR-lite<br/>首屏骨架与数据预取]
    J --> B[浏览器 CSR<br/>boot 挂载 OWL]
    W --> K[重计算 Worker<br/>arch 解析 / 列表排序 / x2many diff]
    W -.->|可选| P
    S --> B
    K --> B
```

要点：

- SSR-lite 消费 Python 判定结果，负责首屏可见性与减少 RPC 瀑布。
- WASM 消费同一契约的 Rust 实现，负责计算密集任务与跨端一致性。
- 浏览器 CSR 是最终呈现权威；两者都不得绕过 OWL 组件与 registry 身份。

---

## 4. 演进路线

| 阶段 | SSR 侧 | WASM 侧 | 共同出口 |
|---|---|---|---|
| **Phase 0 基线** | 实测 FCP/LCP/TBT、首屏 RPC 链、OWL hydration 能力 | profiling 热点，确认 CSP/MIME/工具链 | 约束清单与收益上限 |
| **Phase 1 最小闭环** | A 静态壳 + B 数据预取，失败回退 CSR | 选 1 个纯函数做 Rust→WASM，JS 回退与双路径对拍 | 同一契约下两端各自可独立回滚 |
| **Phase 2 扩展** | D 片段岛屿 PoC，扩展覆盖即降级 CSR | B 热点在 Worker 批处理；D 文件处理 | 证明共享判定在真实数据上一致 |
| **Phase 3 决策** | C 同构 SSR 立项或否决 | C 离线层 / F 服务端复用立项或否决 | 仅在指标与运维均达标时启动 |

Phase 1 是最小闭环：SSR-lite 与 WASM PoC 各自独立可回滚，不互相阻塞；两者通过共享判定契约耦合，而非通过代码调用耦合。

---

## 5. 决策门

1. **判定一致性门**：JS / WASM / Python 三路径在同一组向量上输出一致；任一路径失败即不得进入下一阶段。
2. **不退化门**：Node 3567、Python 587、Hoot 18/18、DSL 763 全量 PASS。
3. **回退门**：SSR 异常回退 CSR，WASM 加载或实例化失败回退 JS；回退路径必须可观测。
4. **运维门**：CSP、`application/wasm` MIME、缓存、COOP/COEP 等部署条件未确认前，不启用对应能力。
5. **收益门**：无量化改善（首屏指标或热点耗时）即终止该方向，不为了技术而技术。

---

## 6. 风险与边界

- 服务端不可观测的扩展（`patch()`、`t-inherit`、`assets_custom`）是 SSR 的天然盲区，必须降级 CSR。
- WASM 不持有 OWL 状态、不访问 DOM、不承担 registry 职责；逐字段调用通常慢于 JS，必须批量化。
- 个人化 HTML 不可跨用户缓存；预取数据必须复用现有 ACL 与有界转义。
- 共享内核不复制 Odoo 源码，不把 OWCS 规范正文当作可执行代码。
- 不引入需要修改 Odoo 核心或响应头才能工作的多线程方案。

---

## 7. 与现有文档的关系

- SSR 方案细节、候选对比与待决问题：见 [`ssr-research.md`](ssr-research.md)。
- WASM 落点、约束与 PoC 清单：见 [`wasm-research.md`](wasm-research.md)。
- 本文只负责把两者放入同一条主线，不替代上述两份提案，也不新增 WCR ID 或契约编号。

---

## 8. 非目标

- 不承诺 SSR 或 WASM 必然落地；本文是设想与决策框架。
- 不把 CSR 主路径替换为 SSR，不把 WASM 设为唯一实现。
- 不在本研究中改变 shell 替换契约、扩展分级与已知 L3 边界结论。
