# OWCS Phase 6 — Formal Models（形式化规格）

> Phase 6 交付物，对应 Master Prompt §13 **Phase F: Formal Specification**，落实 §6 Formal Specification Requirements。
>
> 唯一权威章程：`../SPECIFICATION-GOVERNANCE.md`。本目录所有文件受其约束，尤其是 §1 用词、§2 ID、§3 证据分类、§4 成熟度、§7 禁止事项。
>
> **阶段状态**：本阶段产出处于 **M3（Formalized）**。45 条 requirement 仍全部 `OPEN` / `M2`——conformance test 属 Phase 7，按章程 §4「写完 ≠ M4」，本阶段不把 requirement 标为 DONE。

## 1. 本阶段输入与边界

| 项 | 内容 |
|---|---|
| 输入 | Phase 5 `contracts/` 的 45 条 WCR requirement（每条含 DoD 六字段与 `path:line`） |
| 基线 | Odoo 20.0.0 FINAL；本轮实测源码树 `/Volumes/ssd-1tb/_repos/odoo` |
| 形式化方法 | Master Prompt §6.1 Grammar、§6.2 Type System、§6.3 State Machines、§6.4 Behavioral Semantics、§6.5 Sequence Diagrams |
| 不做什么 | 不发明新语法/类型/状态；不重定义 ECMAScript grammar（§6.1）；不把 PROPOSED 混入（章程 §7.6）；不逐元素重写 QWeb arch（无逐元素取证，见 §4 边界） |

## 2. 五类形式化产物与 §6.4 的处理

| §6 小节 | 方法 | 本阶段产物 | 覆盖的 requirement |
|---|---|---|---|
| §6.1 | Grammar (EBNF) | `01-grammar.ebnf` | MODULE 001/006、REGISTRY 001/002/003/007、PATCH 003、ACTION 003、EXT 001/002 |
| §6.2 | Type System (TypeScript IDL) | `02-types.ts` | REGISTRY 001/002/003/006、MODULE 001/002/007、ORM 001/003、EXT 001、ACTION 002/003/005、VIEW 001/005、SERVICE 004 |
| §6.3 | State Machines | `03-state-machines.md` | MODULE 001/002/004/005/007、SERVICE 001/002/003/005、ACTION 001/002/003/004/006、VIEW 001/002/003/004、ORM 001/003 |
| §6.4 | Behavioral Semantics | **不重复产出** | 已由 Phase 4 `behavioral-research/01`–`07` 按九维度逐条覆盖；Phase 5 每条 requirement 的「行为契约」字段已引用。本阶段只在其余产物中回指，不重建第二份行为语义 |
| §6.5 | Sequence Diagrams | `04-sequence-diagrams.md` | MODULE 002/004、SERVICE 001/002/003/004、ACTION 001/004、VIEW 002/003/004、ORM 001/002/003（含 D10 补 RPC request/response、Error propagation 两图） |
| §6 + profile §2.10 | UML Structural Models | `05-structural-models.md`（D10 补） | REGISTRY 001/002/004、MODULE 006、SERVICE 001/005、VIEW 002/004/005、ORM 001/003/004 |

> §6.4 不重复产出是刻意的：章程 §7.4「不在无证据情况下简化 Odoo 行为」与 Master Prompt §15「Do not silently simplify complex Odoo semantics」。重建第二份行为语义会产生两份可能漂移的副本，违反 canonical 定义原则（Master Prompt §10）。

## 3. 回指机制

每个形式化元素（EBNF 产生式、IDL 声明、状态、转换、序列步骤）以注释形式回指至少一条 WCR ID：

- EBNF：产生式行末 `(* → WCR-XXX-NNN *)`。
- IDL：声明上一行 `// → WCR-XXX-NNN`。
- 状态机：状态/转换表「依据 requirement」列。
- 序列图：步骤表「依据 requirement」列；Mermaid 代码内不嵌 ID 以保持可渲染。

`verify_formal.py` 校验所有回指 ID 在 `../REQUIREMENTS-INDEX.md` 与 `../contracts/` 中存在，且格式符合章程 §2。

## 4. 形式化边界与未覆盖登记（不隐瞒缺口）

1. **QWeb View Architecture 完整语法**：Master Prompt §6.1 列举「Odoo XML View Architecture」应形式化。但本套件 Phase 4 未对 view arch 做逐元素取证（JUnit 级证据仅 `arch`↔`fields` 成对校验，WCR-VIEW-001）。为避免「无证据简化」（章程 §7.4）与「发明缺失行为」（§15），`01-grammar.ebnf` 只形式化已取证的**成对约束面**，完整 QWeb arch 元素集标为 `UNVERIFIED` 边界，待后续源码取证后补。
2. **§6.4 Behavioral Semantics**：见 §2，不重复产出。
3. **TLA+ / Alloy**：Master Prompt §8 标为「选择性」，仅用于复杂状态/并发/不变量。本阶段 45 条需求中未出现需要跨子系统不变量证明的命题（依赖环检测 WCR-MODULE-005 已用状态机 + 序列图表达）；不为了形式化而形式化（§8 原话）。不产出 TLA+ 文件。
4. **Gherkin**：属 Master Prompt §11 Conformance Testing，归 Phase 7。本阶段不产出测试场景。
5. **7 个未取证子系统**：CORE/HOOK/OWL/COMPONENT/NAV/SHELL/FIELD 无 WCR ID（Phase 5 `contracts/README.md` §2 已登记），本阶段不为其形式化。
6. **版本差异**：全部 `UNVERIFIED`，本阶段不生成任何版本差异结论（章程 §3.3）。

## 5. 行号核对（本轮实测）

本阶段引用的全部 `path:line` 已在本轮对 Odoo 20.0 源码树实测，无重大漂移：

| 引用 | 实测结果 |
|---|---|
| `legacy_service_starter.js:58` `env.services = {}` | 有效（Phase 5 WCR-ENV-001 证据成立） |
| `orm_plugin.js:126` `call_kw` URL | 有效 |
| `core/registry.js:112` / `:176` UPDATE trigger | 有效 |
| `core/errors/error_handlers.js` sequence 97/99/100/0 | 有效，与 WCR-EXT-001/002 一致 |

> 与 Phase 4/5 的既有行号漂移登记（见 `../contracts/README.md` §3）不改写历史轨迹；本阶段若引用同一符号，一律用本轮实测值。

## 6. 阶段门禁自检

- [x] 五类形式化产物已产出或明确登记不重复/不产出的理由（§2、§4）
- [x] 每个形式化元素回指有效 WCR ID（§3，`verify_formal.py` 校验）
- [x] 无 PROPOSED 混入、无版本差异结论（章程 §3、§7.6）
- [x] 覆盖缺口显式登记（§4）
- [x] 所有 `path:line` 本轮实测有效（§5）
- [x] 不把 requirement 标为 DONE（M3，DONE 计数仍为 0）
