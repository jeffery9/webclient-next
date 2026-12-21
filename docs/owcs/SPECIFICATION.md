# OWCS — Odoo Web Client Specification

> **Normative specification.** This document states what a conforming Odoo Web Client must do. It is written for implementers of a replacement client, not as an audit ledger, an evidence register, or a project plan. Legal/engineering provenance (source locators, evidence classes, maturity gates, conformance-test status, version-baseline evidence) lives in the companion files listed in §9 and is deliberately kept out of the normative clauses below.
>
> **Authority.** The normative grammar is `addons/webclient_next/doc/odoo-webclient-grammar.bnf`; the machine-readable normative instance is `addons/webclient_next/doc/odoo-webclient-spec.bnf` (the `requirement` layer added in this release carries the same 45 requirements as this document). Where this prose and the BNF instance differ, the BNF instance governs. This document is the human-readable rendering of that instance. The normative API type system, both normative grammars, and the normative data contracts are reproduced verbatim in §11–§13 so that this document is self-contained; the cited files remain the source of record.
>
> **Version baseline.** Odoo 20.0. Requirements are stated against the registered 20.0 baseline. Version differences in 16.0–19.0 are recorded in `COMPATIBILITY-MATRIX.md` and do not alter a requirement here.

---

## Preamble

### P1. Scope

This specification defines the compatibility contract between the Odoo backend and a Web Client. It covers the normative data contracts (§13, embedded from the BNF `data` layer), the semantics a client must read out of that data (the BNF `semantic` layer), the behavior a client must exhibit (§5 and the BNF `behavior` layer), and the runtime identity surface a replacement client must preserve so that shipped Odoo module bundles keep resolving and behaving (§1–§2, §6–§8).

It does **not** prescribe implementation mechanics: rendering frameworks, component trees, routing internals, service wiring code, or build tooling are out of scope. Only the contracted addressing points, signatures, and identity relations are normative.

### P2. Normative language

The key words **MUST**, **MUST NOT**, **REQUIRED**, **SHALL**, **SHALL NOT**, **SHOULD**, **SHOULD NOT**, **MAY**, and **OPTIONAL** are to be interpreted as described in RFC 2119 and RFC 8174. They are capitalized throughout. A requirement is normative only when it carries one of these key words.

### P3. Conformance

A client conforms to this specification when it satisfies every **MUST**/**MUST NOT** clause in §3–§8 that falls within the subset it claims to implement. **SHOULD** clauses are recommended but not mandatory; a client departing from a **SHOULD** must document the departure. **MAY** clauses are permitted options. Conformance is a per-requirement property; a client may declare a subset and must name the subset it claims.

### P4. Identity versus presentation

Two surfaces are distinguished throughout:

- **Identity surface** — registry keys, class objects, service instances, import symbols, method signatures, and event names by which module code addresses the client. This surface is **not replaceable**; a conforming client must preserve it.
- **Presentation surface** — the visual appearance of rendered views and shell chrome. This surface **is replaceable**; a conforming client may change it freely.

A requirement that says "preserve identity" constrains the former; it does not freeze the latter.

### P5. Data contracts are normative, not descriptive

The data contracts in §13 and their interpretation rules in the BNF `semantic` layer are **normative obligations of a conforming client**, not a passive description of backend output. A client **MUST** realize these data shapes and **MUST** read out the specified semantics — including value-to-display rules such as field formatting, relation labels, and action/session interpretation — because these semantics are what make the client express Odoo's functions and user experience correctly. A client that returns the right bytes but does not realize the contracted semantics does not conform: correctly expressing Odoo's features and UX is the purpose the data contracts serve, and a presentation that diverges from them is a conformance defect, not a cosmetic choice. The replaceable surface is visual styling (P4), never these data and semantic obligations.

---

## 1. Module System

The module loader establishes the `odoo.define` / `odoo.loader` binding that shipped module bundles rely on. It is an identity-bearing substrate: a conforming client must realize the same observable loader, not merely an equivalent one.

**WCR-MODULE-001 — duplicate definition ignored.** A client module loader **MUST** ignore a duplicate `define(name, ...)` call for a name already present in the module factory registry, without overwriting the existing factory.

**WCR-MODULE-002 — dependencies ready before execution.** A client module loader **MUST NOT** execute a module until every declared dependency is present in the loaded module map.

**WCR-MODULE-003 — singleton loader.** A client module loader **MUST** ignore any subsequent initialization of the loader and **MUST** expose a single `odoo.define` / `odoo.loader` binder for the lifetime of the page.

**WCR-MODULE-004 — `module-started` dispatch timing.** A client module loader **MUST** dispatch the `module-started` event only after the module value has been stored in the loaded module map, with `detail` carrying both `moduleName` and `module`.

**WCR-MODULE-005 — cycle detection and reporting.** A client module loader **MUST** detect dependency cycles among pending jobs and **MUST** report them rather than deadlocking.

**WCR-MODULE-006 — `define` argument validation.** A client module loader **MUST** reject a `define` call whose `name` is not a string, whose `deps` is not an array, or whose `factory` is not a function.

**WCR-MODULE-007 — classified error reporting.** A client module loader **MUST** classify load failures into the four categories `failed`, `missing`, `cycle`, and `unloaded` when reporting errors.

---

## 2. Registry

The registry is the central identity-bearing directory. Its ordering, key semantics, and change notifications are observed by module code and by dependent services.

**WCR-REGISTRY-001 — duplicate key rejected.** A client Registry **MUST** throw `DuplicatedKeyError` when `add` is called with a key already present, unless the `force` option is set.

**WCR-REGISTRY-002 — default sequence 50.** A client Registry **MUST** assign a default sequence of `50` when `add` is called without a `sequence` option and no previous sequence exists.

**WCR-REGISTRY-003 — `force` preserves prior sequence.** A client Registry **MUST** preserve the previous sequence when a `force` overwrite is performed without an explicit `sequence` option.

**WCR-REGISTRY-004 — ascending sequence order.** A client Registry **MUST** return entries from `getAll` and `getEntries` ordered by ascending sequence number.

**WCR-REGISTRY-005 — insertion order for ties.** A client Registry **MUST** preserve insertion order for entries sharing the same sequence number.

**WCR-REGISTRY-006 — missing key rejected.** A client Registry **MUST** throw `KeyNotFoundError` when `get` is called with a missing key and fewer than two arguments.

**WCR-REGISTRY-007 — stable category instance.** A client Registry **MUST** return the same sub-registry instance for repeated `category` calls with the same subcategory name.

**WCR-REGISTRY-008 — change notification and cache invalidation.** A client Registry **MUST** trigger an `UPDATE` event on every `add` and `remove`, and **MUST** invalidate its sorted-element and sorted-entry caches on that event.

---

## 3. Patch

The patch mechanism is the extension point by which module code modifies objects it does not own. Its ordering and descriptor semantics are identity-bearing.

**WCR-PATCH-001 — invocation-order application.** A client patch mechanism **MUST** apply patches to a target object in their invocation order, with each patch overwriting the corresponding property descriptor on the target.

**WCR-PATCH-002 — `super` resolves to prior version.** A client patch mechanism **MUST** make the `super` keyword inside a patched method resolve to the property version from the immediately preceding patch state.

**WCR-PATCH-003 — string second argument rejected.** A client patch mechanism **MUST** reject a string second argument to `patch` with an error.

**WCR-PATCH-004 — non-enumerable prototype properties.** A client patch mechanism **MUST** set patched properties to non-enumerable when the patch target is a class prototype.

**WCR-PATCH-005 — `unpatch` restoration and replay.** A client patch mechanism **MUST**, when the function returned by `patch` is called, restore the original property descriptors and re-apply the remaining patches in their insertion order.

**WCR-PATCH-006 — original descriptor recorded once.** A client patch mechanism **MUST** record a property's descriptor before its first patch and **MUST NOT** overwrite that record on subsequent patches of the same property.

---

## 4. Service and Environment

Service startup determines when module code can rely on `env.services`. The layering, injection, and dynamic-capture rules below are observable behavior, not internal scheduling mechanics.

**WCR-SERVICE-001 — dependency-topological startup.** A client service runtime **MUST** start services in dependency-topological layers, creating each service only when all of its declared dependencies are already present in `env.services`.

**WCR-SERVICE-002 — unsatisfied dependencies block startup.** A client service runtime **MUST NOT** start services whose dependencies cannot be satisfied, and **MUST** throw an error listing the unfinished services and their missing dependencies.

**WCR-SERVICE-003 — parallel within a layer, serial across layers.** A client service runtime **MUST** start all ready services of a layer concurrently via `Promise.all` and **MUST** defer the next layer until the current layer's promises settle.

**WCR-SERVICE-004 — dependencies injected by argument.** A client service runtime **MUST** pass each service's dependencies to its `start(env, dependencies)` call as an object keyed by dependency name, rather than requiring the service to read peer services from `env.services`.

**WCR-ENV-001 — `env.services` canonical entry point.** A client environment **MUST** expose started services through an `env.services` object, initialized to empty before service startup.

**WCR-SERVICE-005 — startup-time dynamic registration captured.** A client service runtime **MUST** capture services registered while startup is in progress by listening to the registry `UPDATE` event and enqueuing them for startup.

---

## 5. Action System

Action dispatch is the entry point from UI intent to backend calls and view transitions. Concurrency, type coverage, and extension routing are normative.

**WCR-ACTION-001 — last request wins.** A client action runtime **MUST** adopt only the result of the most recent `doAction` request when multiple requests are in flight, using last-request-wins semantics.

**WCR-ACTION-002 — unknown type rejected.** A client action runtime **MUST** throw an error for an action type that matches neither a built-in case nor a registered extension handler, and **MUST NOT** silently ignore it.

**WCR-ACTION-003 — built-in type coverage.** A client action runtime **MUST** dispatch each of the six built-in action types `act_url`, `act_window`, `act_window_close`, `client`, `server`, and `report` to its corresponding executor.

**WCR-ACTION-004 — uncommitted-changes check before navigation.** A client action runtime **MUST** check for uncommitted changes before executing an `ir.actions.act_window` action with `target !== "new"` and no `newWindow` option, and **MUST** abort if the check does not permit proceeding.

**WCR-ACTION-005 — client action resolution via registry tag.** A client action runtime **MUST** resolve client actions by their tag through the `actions` registry, and **MUST NOT** hard-code client action tags.

**WCR-ACTION-006 — extension types via handler registry.** A client action runtime **MUST** route extension action types through `actionHandlersRegistry` without modifying the built-in dispatch switch.

---

## 6. View System

The view chain (`View` → descriptor → `Controller` → search layer) is an identity-bearing stack. A client may replace how a view looks, but not how module code addresses the stack.

**WCR-VIEW-001 — four prop validations.** A client View **MUST** validate at setup that `resModel` and `type` props are present, that `arch` and `fields` are supplied together, and that `searchViewArch` and `searchViewFields` are supplied together, throwing on violation.

**WCR-VIEW-002 — initial load in `willStart`.** A client View **MUST** perform its initial view loading during the `willStart` phase via `loadView(props)`.

**WCR-VIEW-003 — reload on arch/type/resModel change.** A client View **MUST** re-run `loadView` when any of `arch`, `type`, or `resModel` props change, and **MUST NOT** re-run it for changes limited to search keys.

**WCR-VIEW-004 — descriptor `props` hook.** A client View **MUST** invoke the view descriptor's `props(viewProps, descr, config)` hook, when defined, to compute final controller props.

**WCR-VIEW-005 — Controller from descriptor.** A client View **MUST** obtain its Controller component from the view descriptor (`descr.Controller`) rather than importing a fixed Controller class, and **MUST** compose the search layer through the fixed `WithSearch` component.

**WCR-VIEW-006 — view-stack identity preserved.** A compatible client **MUST** preserve the view-stack identity surface — the `View` / descriptor chain, `js_class` registry keys, and `descr.props()` chain — as modules address these by identity; it **MAY** replace view presentation (renderer appearance).

---

## 7. RPC, ORM, and Error Handling

The RPC and ORM layer is the client's bridge to backend method calls. Error construction, event broadcasting, and URL construction are normative; the extension-handler ordering is identity-bearing.

**WCR-ORM-001 — server error becomes `RPCError`.** A client RPC layer **MUST** construct an `RPCError` with `name` set to `RPC_ERROR` from a server response's `error` field, carrying `code`, `message`, `data`, `exceptionName`, and `subType`.

**WCR-ORM-002 — outcome broadcast on `rpcBus`.** A client RPC layer **MUST** broadcast an `RPC:RESPONSE` event on `rpcBus` for every request outcome, carrying either `result` or the constructed `error`.

**WCR-ORM-003 — network failure becomes `ConnectionLostError`.** A client RPC layer **MUST** construct a `ConnectionLostError` and reject the request promise when the network layer emits an error event.

**WCR-ORM-004 — `call_kw` URL construction.** A client ORM layer **MUST** construct backend method-call URLs as `/web/dataset/call_kw/<model>/<method>` when invoking `call(model, method, ...)`.

**WCR-EXT-001 — error handlers in ascending sequence.** A client error handling layer **MUST** register handlers in the `error_handlers` category with a `sequence`, and **MUST** evaluate them in ascending sequence order.

**WCR-EXT-002 — `defaultHandler` as fallback.** A client error handling layer **MUST** keep `defaultHandler` as the last-resort handler by assigning it the highest sequence among built-in handlers.

---

## 8. Compatibility Boundaries

### 8.1 Replaceable versus preserved

A conforming client **MAY** replace the shell (chrome, layout including view presentation, theming, dialog framing) and **MAY** replace the runtime middle layer, provided the identity surface in §1–§7 is preserved. The following are **not** replaceable because module code addresses them by identity: the `odoo.define` / bundle loader binding, registry categories and keys (`views`, `fields`, `actions`, `actionHandlers`, `error_handlers`, `systray`, `services`), the `View`/`WithSearch`/`Controller`/`Renderer` class identities, the patch mechanism, the `env.services` entry point, and the `call_kw` URL contract.

### 8.2 Extension fidelity

A conforming client **MUST** preserve both extension mounts: append via `registry.add` and modify via `patch` on a stable, actually-rendered class identity. A client that removes or renames a patched class breaks the modify mount and does not conform.

### 8.3 Version applicability

Requirements in this document apply to the registered 20.0 baseline. Several constructs differ in 16.0–19.0 (for example `lazy` module loading, RPC as a service, action/Router as services, ORM as a service, and OWL compatibility layers). A client targeting those versions **MUST** consult `COMPATIBILITY-MATRIX.md` §3.1–§3.5; a version-specific difference does not weaken a 20.0 requirement.

---

## 9. Companion Documents

This document intentionally excludes provenance and status. The following companion files carry it:

The normative type system, the two normative grammars, and the normative data contracts are no longer pointer-only: they are reproduced verbatim in §11–§13 below. The source-of-record files are still listed so that any future change is made there first and then mirrored here. The machine-readable instance, state machines, sequence diagrams, conformance tests, and evidence ledgers remain external by design.

| Concern | File |
|---|---|
| Normative grammar (authoritative syntax) | `addons/webclient_next/doc/odoo-webclient-grammar.bnf` — reproduced in §12.1 |
| Normative machine-readable instance (governing clauses) | `addons/webclient_next/doc/odoo-webclient-spec.bnf` — remains external (machine-readable instance) |
| Requirement catalogue with evidence classes and status | `docs/owcs/REQUIREMENTS-INDEX.md`, `docs/owcs/contracts/` |
| Formal models (EBNF, IDL, state machines, sequence diagrams) | `docs/owcs/10-formal-models/` — IDL reproduced in §11, EBNF in §12.2; state machines and sequence diagrams remain external |
| Normative data contracts (observable backend data) | `addons/webclient_next/doc/odoo-webclient-spec.bnf` — `data` layer reproduced in §13 |
| Conformance test specifications | `docs/owcs/11-conformance/` |
| Version-difference evidence (16.0–20.0) | `docs/owcs/COMPATIBILITY-MATRIX.md`, `docs/owcs/15-version-baseline/` |
| Traceability from requirement to evidence and test | `docs/owcs/TRACEABILITY-MATRIX.md` |
| Governance, maturity model, and rules | `docs/owcs/SPECIFICATION-GOVERNANCE.md` |
| Native observable-facts baseline and layer documents | `addons/webclient_next/doc/odoo-webclient-native-spec.md` (entry) |

---

## 10. Requirement Index

The 45 requirements are distributed as follows. Each ID is defined exactly once in §1–§7 and mirrored in the `requirement` layer of `odoo-webclient-spec.bnf`.

| Section | Subsystem     | Requirement IDs                  | Count  |
| ------- | ------------- | -------------------------------- | ------ |
| §1      | MODULE        | WCR-MODULE-001…007               | 7     |
| §2      | REGISTRY      | WCR-REGISTRY-001…008             | 8     |
| §3      | PATCH         | WCR-PATCH-001…006                | 6     |
| §4      | SERVICE / ENV | WCR-SERVICE-001…005, WCR-ENV-001 | 6     |
| §5      | ACTION        | WCR-ACTION-001…006               | 6     |
| §6      | VIEW          | WCR-VIEW-001…006                 | 6     |
| §7      | ORM / EXT     | WCR-ORM-001…004, WCR-EXT-001…002 | 6     |
|         |               | **Total**                        | **45** |

---

## 11. Normative API Type System (Embedded)

The normative API surface is reproduced verbatim below from `docs/owcs/10-formal-models/02-types.ts`. It is a documentation format, not an implementation requirement: every declaration is derived from Odoo 20.0 native signatures evidenced in the formal-model phase and back-references a requirement ID defined in §1–§7. Version differences are UNVERIFIED. The cited file remains the source of record.

```typescript
/* ============================================================================
 * OWCS Phase 6 — Normative Type System (Master Prompt 6.2)
 *
 * TypeScript notation is a DOCUMENTATION FORMAT, not an implementation
 * requirement. Every declaration is derived from Odoo 20.0 native signatures
 * evidenced in Phase 4/5. Version differences: UNVERIFIED throughout.
 * Back-reference: // -> WCR-XXX-NNN on each declaration.
 * ========================================================================== */

/* ---------------------------------------------------------------------------
 * 1. Registry  (core/registry.js:95-191)
 * --------------------------------------------------------------------------- */

/** Options accepted by Registry.add. */
// -> WCR-REGISTRY-001, WCR-REGISTRY-002, WCR-REGISTRY-003
interface RegistryAddOptions {
  force?: boolean;      // overwrite an existing key; default false
  sequence?: number;    // sort key; default 50 when absent and no previous
}

/** A stored entry: [sequence, value]. (core/registry.js:110) */
// -> WCR-REGISTRY-002, WCR-REGISTRY-004
type RegistryEntry<T> = readonly [sequence: number, value: T];

/** Shape returned by getEntries(). (core/registry.js:157-162) */
// -> WCR-REGISTRY-004, WCR-REGISTRY-005
type RegistryEntryView<T> = readonly [key: string, value: T];

/** Registry public surface. Generic T is the category value type. */
// -> WCR-REGISTRY-001, WCR-REGISTRY-002, WCR-REGISTRY-004, WCR-REGISTRY-006, WCR-REGISTRY-007, WCR-REGISTRY-008
interface Registry<T = unknown> {
  add(key: string, value: T, options?: RegistryAddOptions): this;
  get(key: string): T;                       // throws KeyNotFoundError if absent
  get(key: string, defaultValue: T): T;      // with default: no throw
  contains(key: string): boolean;
  getAll(): T[];                             // ascending sequence copy
  getEntries(): RegistryEntryView<T>[];      // ascending sequence copy
  category<K extends string>(subcategory: K): Registry<unknown>;
  remove(key: string): this;
}

/** Registry error types. (core/registry.js:99-102, :122-125) */
// -> WCR-REGISTRY-001, WCR-REGISTRY-006
class DuplicatedKeyError extends Error { name: "DuplicatedKeyError"; }
class KeyNotFoundError extends Error { name: "KeyNotFoundError"; }

/* ---------------------------------------------------------------------------
 * 2. Module loader  (module_loader.js:47-243)
 * --------------------------------------------------------------------------- */

/** odoo.define signature. (module_loader.js:47) */
// -> WCR-MODULE-001, WCR-MODULE-006
type DefineFn = (
  name: string,
  deps: string[],
  factory: (require: (dep: string) => unknown) => unknown,
  lazy?: boolean
) => void;

/** The four error categories reported by findErrors(). (module_loader.js:126-140) */
// -> WCR-MODULE-005, WCR-MODULE-007
interface LoaderErrors {
  failed: string[];          // modules whose factory threw
  missing: string[];         // modules with missing dependencies
  cycle: string[] | null;    // modules participating in a dependency cycle
  ignoreMissingDeps: string[];
}

/** Payload of the module-started event. (module_loader.js:237-240) */
// -> WCR-MODULE-004
interface ModuleStartedDetail {
  moduleName: string;
  module: unknown;           // the value returned by the factory
}

/* ---------------------------------------------------------------------------
 * 3. Service runtime  (core/legacy_service_starter.js:12-135)
 * --------------------------------------------------------------------------- */

/** Legacy service descriptor. Validated at core/legacy_service_starter.js:14-19. */
// -> WCR-SERVICE-001, WCR-SERVICE-002, WCR-SERVICE-004
interface LegacyService {
  start(env: OdooEnv, dependencies: Record<string, unknown>): unknown | Promise<unknown>;
  dependencies?: string[];
  async?: true | string[];
}

/** env.services is filled with the resolved value of each started service. */
// -> WCR-ENV-001, WCR-SERVICE-004
type ServicesMap = Record<string, unknown>;

/* ---------------------------------------------------------------------------
 * 4. Action runtime  (webclient/actions/action_plugin.js:1541-1575)
 * --------------------------------------------------------------------------- */

/** Built-in action type enum — exactly six members. (:1546-1567) */
// -> WCR-ACTION-002, WCR-ACTION-003
type BuiltinActionType =
  | "ir.actions.act_url"
  | "ir.actions.act_window"
  | "ir.actions.act_window_close"
  | "ir.actions.client"
  | "ir.actions.server"
  | "ir.actions.report";

/** Extension action types are resolved through actionHandlersRegistry. (:1569) */
// -> WCR-ACTION-006
type ExtensionActionType = string & { readonly __extensionAction?: unique symbol };

type ActionType = BuiltinActionType | ExtensionActionType;

/** Minimal action descriptor shape consumed by doAction. */
// -> WCR-ACTION-002, WCR-ACTION-003, WCR-ACTION-004, WCR-ACTION-005
interface ActionDescriptor {
  type: ActionType;
  tag?: string;              // client actions: resolved via actions registry
  target?: "main" | "new" | "inline" | "fullscreen" | string;
  res_model?: string;
  views?: [viewId: number | false, viewType: string][];
}

/** doAction options. (action_plugin.js:1541-1545) */
// -> WCR-ACTION-001, WCR-ACTION-004
interface DoActionOptions {
  additionalContext?: Record<string, unknown>;
  clearBreadcrumbs?: boolean;
  forceLeave?: boolean;
  onClose?: () => void;
  onCloseInfo?: unknown;
  newWindow?: boolean;
}

/** Extension action handler signature. (:1571) */
// -> WCR-ACTION-006
type ActionHandler = (ctx: {
  env: OdooEnv;
  action: ActionDescriptor;
  options: DoActionOptions;
}) => unknown;

/* ---------------------------------------------------------------------------
 * 5. View system  (views/view.js:206-230, :439-449)
 * --------------------------------------------------------------------------- */

/** Per-field descriptor from fields_get(). OBSERVED: ir_ui_view.py:3230-3243
 *  (_get_view_field_attributes, 31 names) + fields.py:996-1010 (get_description
 *  emits only non-None attributes, so all but name/type are optional).
 *  Mirrored by schemas/field-metadata.schema.json (source-interface). */
// -> WCR-VIEW-001, WCR-VIEW-003
interface FieldMetadata {
  name: string;
  type: string;
  string?: string;
  help?: string;
  relation?: string;
  relation_field?: string;
  model_field?: string;
  related?: string;
  required?: boolean;
  readonly?: boolean;
  searchable?: boolean;
  sortable?: boolean;
  groupable?: boolean;
  store?: boolean;
  translate?: boolean;
  trim?: boolean;
  size?: number;
  digits?: [number, number];
  min_display_digits?: number;
  selection?: [string | number | boolean | null, string][];
  domain?: string;           // expression string; semantic layer owns interpretation (B4)
  context?: string;          // expression string; semantic layer owns interpretation (B4)
  groups?: string;
  currency_field?: string;
  definition_record?: string;
  definition_record_field?: string;
  aggregator?: string;
  change_default?: boolean;
  falsy_value_label?: string;
  group_expand?: boolean | string;
}

/** View props subject to setup validation. (view.js:218-230) */
// -> WCR-VIEW-001, WCR-VIEW-003
interface ViewProps {
  resModel: string;          // MUST be present
  type: string;              // MUST be present
  arch?: string;             // MUST be paired with fields
  fields?: Record<string, FieldMetadata>;   // MUST be paired with arch
  searchViewArch?: string;   // MUST be paired with searchViewFields
  searchViewFields?: Record<string, unknown>;
  context?: Record<string, unknown>;
  domain?: unknown[];
  groupBy?: string[];
  orderBy?: string;
}

/** View descriptor: supplies Controller and optional hooks. (view.js:439-441) */
// -> WCR-VIEW-004, WCR-VIEW-005, WCR-VIEW-006
interface ViewDescriptor {
  Controller: unknown;       // component class; view-stack identity surface
  SearchModel?: unknown;
  props?: (
    viewProps: ViewProps,
    descr: ViewDescriptor,
    config: unknown
  ) => ViewProps;
  hideCustomGroupBy?: boolean;
}

/** Custom arch parser: a registered type parses its own arch into archInfo.
 *  Documented from form_view.js:18-30 and the views-registry description shape
 *  (view.js:94-101); the arch element set is open and owned by this parser.
 *  The archInfo shape is deliberately opaque — a custom type defines it.
 *  Back-reference: WCR-VIEW-004, WCR-VIEW-006. Version: UNVERIFIED. */
// -> WCR-VIEW-004, WCR-VIEW-006
interface ArchParser {
  parse(
    arch: string,             // raw arch XML string
    relatedModels: Record<string, unknown>,
    resModel: string
  ): ArchInfo;                // open shape, defined by the registering type
}

/** Opaque product of a registered ArchParser; no closed schema is imposed. */
// -> WCR-VIEW-004, WCR-VIEW-006
type ArchInfo = Record<string, unknown>;

/** Full views-registry description for a (possibly custom) view type.
 *  Validation requires `type` in session.view_info and a component Controller
 *  (view.js:96-101); ArchParser/Renderer/Model/Compiler are optional and are
 *  supplied by a type that provides its own arch. */
// -> WCR-VIEW-004, WCR-VIEW-005, WCR-VIEW-006
interface ViewDescription {
  type: string;               // key in session.view_info
  Controller: unknown;        // component class — mandatory
  ArchParser?: ArchParser;    // custom arch parser for this type
  Renderer?: unknown;         // view presentation, replaceable
  Model?: unknown;
  Compiler?: unknown;         // present for QWeb-template hosts
  searchMenuTypes?: string[];
  props?: (
    genericProps: ViewProps,
    view: ViewDescription
  ) => ViewProps;             // calls new ArchParser().parse(...)
}

/* ---------------------------------------------------------------------------
 * 6. RPC / ORM error model  (core/network/rpc.js:29-72, :93-161)
 * --------------------------------------------------------------------------- */

/** RPC settings. (rpc.js:93-113) */
// -> WCR-ORM-001, WCR-ORM-002, WCR-ORM-003
interface RPCSettings {
  cache?: boolean | Record<string, unknown>;
  headers?: Record<string, string>;
  xhr?: XMLHttpRequestLike;
}

/** JSON-RPC envelope sent by rpc(). (rpc.js:108-113) */
// -> WCR-ORM-002
interface RPCRequestEnvelope {
  id: number;                // monotonically increasing rpcId
  jsonrpc: "2.0";
  method: "call";
  params: Record<string, unknown>;
}

/** Server error response fields. (rpc.js:65) */
// -> WCR-ORM-001
interface JsonRpcError {
  code: number;
  data: { name?: string; message?: string; context?: Record<string, unknown> } | null;
  message: string;
  type: string;              // becomes RPCError.subType
}

/** RPCError: name is fixed to RPC_ERROR. (rpc.js:29-38) */
// -> WCR-ORM-001
class RPCError extends Error {
  name: "RPC_ERROR";
  type: "server";
  code: number | null;
  data: { message?: string; context?: Record<string, unknown> } | null;
  exceptionName: string | null;
  subType: string | null;
  model?: string;            // filled at rpc.js:153
}

/** ConnectionLostError on network failure. (rpc.js:41-45) */
// -> WCR-ORM-003
class ConnectionLostError extends Error { url?: string; }

/** Events emitted on rpcBus. (rpc.js:118, :144, :149, :154, :160) */
// -> WCR-ORM-002
type RpcBusEvent =
  | { type: "RPC:REQUEST"; data: RPCRequestEnvelope; url: string; settings: RPCSettings }
  | { type: "RPC:RESPONSE"; data: RPCRequestEnvelope; settings: RPCSettings;
      result?: unknown; error?: RPCError | ConnectionLostError };

/** ORM call signature and call_kw URL contract. (orm_plugin.js:120-126) */
// -> WCR-ORM-004
interface ORMService {
  call(
    model: string,
    method: string,
    args?: unknown[],
    kwargs?: { context?: Record<string, unknown>; [key: string]: unknown }
  ): Promise<unknown>;
  // URL MUST equal `/web/dataset/call_kw/${model}/${method}`
}

/* ---------------------------------------------------------------------------
 * 7. Error handler registry  (core/errors/error_handlers.js:26-177)
 * --------------------------------------------------------------------------- */

/** Error handler signature. (error_handlers.js:40, :104, :138) */
// -> WCR-EXT-001, WCR-EXT-002
type ErrorHandler = (
  env: OdooEnv,
  error: UncaughtError,
  originalError?: Error
) => boolean | undefined;   // true = handled

/** Built-in handler sequence numbers — ascending dispatch order. */
// -> WCR-EXT-001, WCR-EXT-002
enum BuiltinHandlerSequence {
  swallowAllVisitorErrors = 0,     // :176-177
  rpcErrorHandler = 97,            // :92
  requestEntityTooLargeHandler = 99, // :116-117
  defaultHandler = 100,            // :149 (last resort)
}

/* ---------------------------------------------------------------------------
 * 8. Forward references (canonical definitions live in Phase 1 reference-model)
 * --------------------------------------------------------------------------- */

/** OdooEnv is canonical in 00-foundation/reference-model.md; not redefined here. */
interface OdooEnv {
  services: ServicesMap;
  [key: string]: unknown;
}
/** Opaque XHR shape is host-language; not redefined. */
interface XMLHttpRequestLike { [key: string]: unknown; }
/** UncaughtError categories are canonical in error_service (Phase 2 inventory). */
interface UncaughtError extends Error { traceback?: string; event?: unknown; }

/* ---------------------------------------------------------------------------
 * 9. [RC2/R1 PATCH — OI-001] Module loader singleton binder
 * ---------------------------------------------------------------------------
 * Incremental patch in the RC2/R1 maintenance batch. Does not rewrite any
 * Phase 6 declaration above. Evidence from Odoo 20.0 native source:
 * module_loader.js:10 (if (odoo.loader) return), :247-248 (single define/loader
 * binding). Closes the historical D3-Coverage gap 44/45 -> 45/45.
 */
/** Shape of the single page-lifetime loader binder. A client MUST install
 *  exactly one `odoo.define` / `odoo.loader` binding; subsequent loader
 *  initialization is ignored. Canonical obligation: WCR-MODULE-003.
 *  Version differences: UNVERIFIED throughout. */
// -> WCR-MODULE-003
interface OdooLoaderBinder {
  define: DefineFn;          // module_loader.js:247 — bound loader.define
  loader: OdooModuleLoader;  // module_loader.js:248 — the single loader instance
}
/** Marker interface for the singleton loader instance; its full behaviour is
 *  specified normatively by WCR-MODULE-001..007, not redefined here. */
// -> WCR-MODULE-003
interface OdooModuleLoader {
  define: DefineFn;
  [key: string]: unknown;    // other loader members are not redefined here
}

/* ---------------------------------------------------------------------------
 * 10. [D9 PATCH] Wire-payload interfaces mirrored by JSON Schema
 * ---------------------------------------------------------------------------
 * Incremental patch in the formalism-coverage batch. Does not rewrite any
 * declaration above. Two BNF data blocks that are themselves closed JSON wire
 * payloads (D8/D9 gates G1-G4) are mirrored by schemas/*.schema.json via
 * source-interface. Evidence from Odoo 20.0 native source; versions UNVERIFIED.
 */
/** Server-side get_view() result: a four-key descriptor consumed as
 *  get_views_result.views[type] (ir_ui_view.py:3150-3158). 'models' is a
 *  frozendict<model, tuple<field_name>> serialized as object-of-string-arrays.
 *  Mirrored by schemas/view-descriptor.schema.json (source-interface). */
// -> WCR-VIEW-001, WCR-VIEW-003
interface ServerViewDescriptor {
  arch: string;
  id: number;
  model: string;
  models: Record<string, string[]>;
}
/** Wire result of /web/action/load, /web/action/run and /web/dataset/call_button:
 *  clean_action(dict) if result else False (action.py:40-49/55-57,
 *  dataset.py:34-41). Mirrored by schemas/action-result.schema.json. */
// -> WCR-ACTION-002, WCR-ACTION-003
type ActionResult = ActionDescriptor | false;

/* ---------------------------------------------------------------------------
 * 11. [D12 PATCH] Boundary wire payloads mirrored by JSON Schema via BNF anchor
 * ---------------------------------------------------------------------------
 * Five closed JSON wire payloads with OBSERVED literal source construction but
 * no WCR anchor (no MODULE/REGISTRY/... requirement covers them). D12 relaxes
 * the schema anchor rule to "WCR OR canonical BNF data block". Each interface
 * below is the source-interface of a schema/*.schema.json and mirrors a BNF
 * data block. Versions UNVERIFIED outside the 20.0 baseline.
 */
/** /web/webclient/version_info literal result (webclient.py:92-97). Mirrored by
 *  schemas/version-info.schema.json (BNF version_info_payload L695). */
interface VersionInfoPayload {
  server_version: string;
  server_version_info: Array<number | string>;
  server_serie: string;
}
/** One menu entry of load_web_menus()'s web_menus map (ir_ui_menu.py:21-87).
 *  'backgroundImage' is root-only. Mirrored by schemas/menu-payload.schema.json
 *  (BNF menu_payload L900). */
interface MenuRecord {
  id: number | 'root';
  name: string;
  children: number[];
  appID: number | false;
  xmlid: string;
  actionID: number | false;
  actionModel: string | false;
  actionPath: string | false;
  webIcon: string | null;
  webIconData: string | null;
  webIconDataMimetype: string | null;
  backgroundImage?: string | null;
}
/** One entry of /web/action/load_breadcrumbs (action.py:59-109): either a
 *  display_name (possibly null) or an error string. Mirrored by
 *  schemas/breadcrumb-entry.schema.json (BNF action_breadcrumbs_result L981). */
type BreadcrumbEntry = { display_name: string | null } | { error: string };
/** /web/domain/validate result (domain.py:11-24): true/false; an invalid model
 *  is raised as a ValidationError via the RPC error channel, not returned.
 *  Mirrored by schemas/domain-validation-result.schema.json (BNF L1076). */
type DomainValidationResult = boolean;
/** One res.currency.read record consumed by currency.js:16-19 (fields
 *  [inverse_rate, rate_date] plus id). Mirrored by
 *  schemas/currency-rate.schema.json (BNF currency_rate_payload L1056). */
interface CurrencyRateRecord {
  id: number;
  inverse_rate: number;
  rate_date: string;
}
```

---

## 12. Normative Grammar (Embedded)

Two normative grammars are reproduced verbatim below. Both conform to ISO/IEC 14977 EBNF notation; lexical terminals of the host language are treated as pre-defined and are not redefined. The cited files remain the source of record.

### 12.1 OWSpec DSL Grammar

Reproduced verbatim from `addons/webclient_next/doc/odoo-webclient-grammar.bnf`. This is the authoritative syntax of the machine-readable instance `odoo-webclient-spec.bnf` named in the Authority note. The `requirement` section kind carries the same 45 obligations as §1–§7.

```bnf
(* =============================================================================
 * OWSpec — Odoo Webclient Specification DSL
 * Normative grammar, ISO/IEC 14977 EBNF
 * =============================================================================
 * This file is the authoritative definition of the surface syntax used by
 * odoo-webclient-spec.bnf. Notation conforms to ISO/IEC 14977:
 *   "="           defines a production
 *   ";"           terminates a production
 *   "..."         encloses a terminal string
 *   ? ... ?       encloses a special sequence (external / lexical convention)
 *   ,             concatenation
 *   |             alternation (choice)
 *   [ ... ]       optional (zero or one)
 *   { ... }       repetition (zero or more)
 *   ( ... )       grouping
 *   (* ... *)     comment
 *
 * Whitespace between grammar symbols is not significant and is not shown.
 * The instance document (odoo-webclient-spec.bnf) uses "//" line comments;
 * those are lexical trivia and are stripped before parsing.
 * ============================================================================= *)

(* ---------------------------- top level ---------------------------------- *)

file         = meta, { section } ;

meta         = "spec", identifier, "{", { field }, "}", [ ";" ] ;

section      = section_kind, identifier, "{", { field | block }, "}", [ ";" ] ;

section_kind = "spec" | "data" | "semantic" | "behavior" | "polymorph"
             | "invariant" | "requirement" ;

(* --------------------------- blocks / fields ----------------------------- *)

(* A block is an unnamed sub-structure (e.g. "select { ... }") or a named one
   (e.g. "dimension containment { ... }"). A field is a key=value binding,
   where value may itself be a list or a map. *)
block        = identifier, [ identifier ], "{", { field | block }, "}" ;

field        = key, "=", value, [ ";" ] ;

key          = identifier ;

(* ------------------------------ values ----------------------------------- *)

value        = string | number | boolean | identifier | list | map ;

list         = "[", [ value, { ",", value } ], "]" ;

map          = "{", [ key, "=", value, { ",", key, "=", value } ], "}" ;

string       = '"', { character }, '"' ;

number       = [ "-" ], digit, { digit } ;

boolean      = "true" | "false" ;

(* ------------------------------ lexemes ---------------------------------- *)

identifier   = letter, { letter | digit | "_" | "." | ":" | "-" } ;

letter       = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J"
             | "K" | "L" | "M" | "N" | "O" | "P" | "Q" | "R" | "S" | "T"
             | "U" | "V" | "W" | "X" | "Y" | "Z"
             | "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j"
             | "k" | "l" | "m" | "n" | "o" | "p" | "q" | "r" | "s" | "t"
             | "u" | "v" | "w" | "x" | "y" | "z" ;

digit        = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" ;

comment      = "//", { character }, end_of_line ;

end_of_line  = ? CR LF | LF | CR ? ;

character    = ? any character except line terminator ? ;

(* --------------------------- conventions --------------------------------- *)
(* The following key names carry normative meaning in the instance document
   and are constrained by invariant clauses there, not by this grammar:
     level    = "must" | "should" | "boundary"
     evidence = string | list
     given    = string
     must     = list
     dims     = list of identifiers drawn from the five-dimension vocabulary
   Open domains: the instance document declares some domains as open sets
   (key "nature" = "open_set", or a "*_domain" block). Their membership is
   resolved at runtime (e.g. view_type from session.view_info + views registry,
   search_item_type from the model's facet mapping, search_menu_type from config
   and the favoriteMenu registry, action_type from the actionHandlers registry,
   qweb_directive from the active view compiler's OWL_DIRECTIVE_WHITELIST, and
   qweb_template_host from the views registry's Compiler + t-name-collecting
   ArchParser declarations), so a finite list in the instance is always
   illustrative, never exhaustive. The grammar itself imposes no closed
   enumeration on such domains.
   Values shown as free text in "..." are prose within the specification and
   do not introduce further grammar productions. *)
```

### 12.2 Odoo Declarative Call-Surface Grammar

Reproduced verbatim from `docs/owcs/10-formal-models/01-grammar.ebnf`. It formalizes the Odoo 20.0 declarative call surfaces that carry OBSERVED evidence and back-references the corresponding requirement IDs in §1–§7. Version differences are UNVERIFIED; the complete QWeb view-architecture element set is deliberately left UNVERIFIED rather than invented.

```ebnf
(* ============================================================================
 * OWCS Phase 6 — Normative Grammar (ISO/IEC 14977 EBNF)
 *
 * Scope: Odoo 20.0 native declarative call surfaces that have OBSERVED
 *        evidence in Phase 4/5. This is NOT an ECMAScript grammar: lexical
 *        terminals of the host language (STRING, IDENT, FUNCTION, ...) are
 *        treated as pre-defined and are NOT redefined here (Master Prompt 6.1).
 *
 * Evidence classification: every production cites OBSERVED/DERIVED source;
 * version differences: UNVERIFIED throughout (governance 3.3).
 * Back-reference: each production ends with (* -> WCR-XXX-NNN *).
 * ============================================================================ *)

(* ---------------------------------------------------------------------------
 * 0. Pre-defined host-language terminals (NOT redefined, deliberately opaque)
 * --------------------------------------------------------------------------- *)
STRING      = '"', { character }, '"' ;  (* JS string literal; opaque *)
IDENT       = letter, { letter | digit | '_' | '$' } ;
FUNCTION    = (* a JS function expression; opaque to this grammar *) ;
NUMBER      = digit, { digit } ;
BOOLEAN     = 'true' | 'false' ;
character   = letter | digit | '_' | '-' | '.' | '/' | ':' | ' ' ;
letter      = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j'
            | 'k' | 'l' | 'm' | 'n' | 'o' | 'p' | 'q' | 'r' | 's' | 't'
            | 'u' | 'v' | 'w' | 'x' | 'y' | 'z'
            | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J'
            | 'K' | 'L' | 'M' | 'N' | 'O' | 'P' | 'Q' | 'R' | 'S' | 'T'
            | 'U' | 'V' | 'W' | 'X' | 'Y' | 'Z' ;
digit       = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' ;

(* ===========================================================================
 * 1. Module declaration — odoo.define
 *    Evidence: module_loader.js:47-60, :60 (duplicate ignored), :236-241
 *    Version differences: UNVERIFIED
 * =========================================================================== *)

module_declaration = 'odoo.define', '(', module_name, ',', dependency_list, ',',
                     module_factory, [ ',', lazy_flag ], ')' ;
                     (* -> WCR-MODULE-001, WCR-MODULE-006 *)

module_name        = STRING ;   (* MUST be a string; non-string throws *)
                     (* -> WCR-MODULE-006 *)

dependency_list    = '[', [ module_name, { ',', module_name } ], ']' ;
                     (* MUST be an array of strings; else throws *)
                     (* -> WCR-MODULE-006 *)

module_factory     = FUNCTION ; (* MUST be a function; else throws *)
                     (* -> WCR-MODULE-006 *)

lazy_flag          = BOOLEAN ;  (* optional 4th arg; default false *)
                     (* -> WCR-MODULE-004 *)

(* Constraints beyond grammar (OBSERVED, module_loader.js):
 *  C1. Repeating a module_name already present in factories is ignored;
 *      the original factory is NOT replaced.                    (:60)
 *      -> WCR-MODULE-001
 *  C2. A job executes only after every dependency in dependency_list
 *      is present in modules (findJob deps.every).              (:146)
 *      -> WCR-MODULE-002
 *  C3. On factory success the module value is stored to modules BEFORE
 *      the module-started event is dispatched.                  (:236-241)
 *      -> WCR-MODULE-004
 *  C4. A dependency cycle among pending jobs is detected and reported;
 *      cyclic modules are not executed.                         (:84-99,:127-128)
 *      -> WCR-MODULE-005 *)

(* Valid examples (OBSERVED surface, Odoo 20.0):
 *  odoo.define("web.foo", [], () => ({}));
 *  odoo.define("web.bar", ["web.foo"], (foo) => ({ foo }), true); *)
(* Invalid examples (MUST throw, module_loader.js:48-58):
 *  odoo.define(123, [], () => {});        -- name not a string
 *  odoo.define("web.foo", "web.bar", fn); -- deps not an array
 *  odoo.define("web.foo", [], "notfn");   -- factory not a function *)

(* ===========================================================================
 * 2. Registry declaration — registry.category(...).add(...)
 *    Evidence: core/registry.js:95-114, :122-128, :186-191
 *    Version differences: UNVERIFIED
 * =========================================================================== *)

registry_addition  = registry_base, [ category_selector ], '.add', '(',
                     registry_key, ',', registry_value, [ ',', add_options ], ')' ;
                     (* -> WCR-REGISTRY-001, WCR-REGISTRY-007 *)

registry_base      = 'registry' ;
category_selector  = '.category', '(', subcategory_name, ')' ;
subcategory_name   = STRING ;
registry_key       = STRING ;
registry_value     = FUNCTION | IDENT | NUMBER | BOOLEAN | STRING ;

add_options        = '{', [ force_option ], [ sequence_option ], '}' ;
                     (* optional object; both members optional *)
                     (* -> WCR-REGISTRY-002, WCR-REGISTRY-003 *)

force_option       = 'force', ':', BOOLEAN ;
                     (* -> WCR-REGISTRY-001, WCR-REGISTRY-003 *)

sequence_option    = 'sequence', ':', NUMBER ;
                     (* -> WCR-REGISTRY-002, WCR-REGISTRY-004 *)

(* Constraints beyond grammar (OBSERVED, core/registry.js):
 *  C1. add with an existing key and force=false/absent MUST throw
 *      DuplicatedKeyError.                                      (:99-102)
 *      -> WCR-REGISTRY-001
 *  C2. When sequence is absent, effective sequence = previousSequence
 *      for a force overwrite, else 50.                          (:104-109)
 *      -> WCR-REGISTRY-002, WCR-REGISTRY-003
 *  C3. getAll/getEntries MUST order by ascending sequence.       (:148,:161)
 *      -> WCR-REGISTRY-004
 *  C4. Repeated category(name) MUST return the same sub-registry
 *      instance.                                                (:186-191)
 *      -> WCR-REGISTRY-007
 *  C5. Equal-sequence entries keep insertion order (DERIVED:
 *      ES2019+ stable sort). Premise: host sort is stable.       (:148,:161)
 *      -> WCR-REGISTRY-005 *)

(* Valid examples:
 *  registry.category("views").add("form", FormView, { sequence: 10 });
 *  registry.add("rpcErrorHandler", handler, { sequence: 97 });
 * Invalid examples:
 *  registry.add("form", A); registry.add("form", B);
 *      -- second add throws unless { force: true }               (:99-102) *)

(* ===========================================================================
 * 3. Patch declaration — patch(objToPatch, extension)
 *    Evidence: core/utils/patch.js:71-98
 *    Version differences: UNVERIFIED
 * =========================================================================== *)

patch_declaration  = 'patch', '(', patch_target, ',', patch_extension, ')' ;
                     (* -> WCR-PATCH-001, WCR-PATCH-003 *)

patch_target       = IDENT ;      (* object or class prototype *)
patch_extension    = '{', { patch_member }, '}' ;
                     (* MUST be an object; a STRING second argument throws *)
                     (* -> WCR-PATCH-003 *)
patch_member       = IDENT, ':', FUNCTION ;

(* Constraints beyond grammar (OBSERVED, core/utils/patch.js):
 *  C1. A string second argument MUST throw with the new-signature message.
 *                                                               (:72-76)
 *      -> WCR-PATCH-003
 *  C2. Patches apply in invocation order; last one wins.         (:79,:111)
 *      -> WCR-PATCH-001
 *  C3. super inside a patched method resolves to the previous
 *      version via skeleton prototype chain.                     (:86,:116)
 *      -> WCR-PATCH-002
 *  C4. On a class prototype, patched properties are non-enumerable.
 *                                                               (:94-98)
 *      -> WCR-PATCH-004
 *  C5. The returned unpatch restores original and replays remaining
 *      extensions; original descriptor recorded only on first patch.
 *                                                               (:88-91,:118-137)
 *      -> WCR-PATCH-005, WCR-PATCH-006 *)

(* Valid example:
 *  patch(FormController.prototype, { setup() { super.setup(); ... } });
 * Invalid example:
 *  patch(FormController.prototype, "web.form");  -- string 2nd arg throws *)

(* ===========================================================================
 * 4. Action descriptors — built-in action type enum
 *    Evidence: webclient/actions/action_plugin.js:1546-1575
 *    Version differences: UNVERIFIED
 * =========================================================================== *)

action_type        = builtin_action_type | extension_action_type ;
                     (* -> WCR-ACTION-002, WCR-ACTION-003, WCR-ACTION-006 *)

builtin_action_type = 'ir.actions.act_url'
                    | 'ir.actions.act_window'
                    | 'ir.actions.act_window_close'
                    | 'ir.actions.client'
                    | 'ir.actions.server'
                    | 'ir.actions.report' ;
                     (* exactly six built-in types; MUST all dispatch *)
                     (* -> WCR-ACTION-003 *)

extension_action_type = IDENT ;
                     (* resolved via actionHandlersRegistry; unmatched throws *)
                     (* -> WCR-ACTION-002, WCR-ACTION-006 *)

(* Constraints beyond grammar (OBSERVED, action_plugin.js):
 *  C1. Each builtin_action_type MUST dispatch to its executor.   (:1546-1567)
 *      -> WCR-ACTION-003
 *  C2. An extension_action_type MUST be resolved through
 *      actionHandlersRegistry; if absent, throw.                 (:1568-1575)
 *      -> WCR-ACTION-002, WCR-ACTION-006
 *  C3. Concurrent doAction calls adopt only the most recent result
 *      (keepLast). This is a runtime constraint, not a token rule. (:1543)
 *      -> WCR-ACTION-001 *)

(* Valid examples:
 *  { type: "ir.actions.act_window", res_model: "sale.order", views: ... }
 *  { type: "ir.actions.client", tag: "web.dashboard" }
 * Invalid example:
 *  { type: "ir.actions.unknown" }  -- no builtin case and no handler: throws *)

(* ===========================================================================
 * 5. Error handler registration — sequence tokens
 *    Evidence: core/errors/error_handlers.js:26, :92, :116-117, :149, :176-177
 *    Version differences: UNVERIFIED
 * =========================================================================== *)

handler_registration = 'errorHandlerRegistry', '.add', '(', handler_name, ',',
                       FUNCTION, ',', '{', 'sequence', ':', NUMBER, '}', ')' ;
                     (* -> WCR-EXT-001, WCR-EXT-002 *)
handler_name       = IDENT ;

(* Constraints beyond grammar (OBSERVED, error_handlers.js):
 *  C1. Handlers are dispatched by ascending sequence via Registry.getEntries:
 *      swallowAllVisitorErrors=0, rpcErrorHandler=97,
 *      requestEntityTooLargeHandler=99, defaultHandler=100.
 *                                                               (:92,:116-117,:149,:176-177)
 *      -> WCR-EXT-001
 *  C2. defaultHandler is the last-resort handler; its sequence (100) is
 *      the highest among built-in handlers.                      (:138-149)
 *      -> WCR-EXT-002 *)

(* Valid examples:
 *  errorHandlerRegistry.add("rpcErrorHandler", rpcErrorHandler, { sequence: 97 });
 *  errorHandlerRegistry.add("defaultHandler", defaultHandler, { sequence: 100 });
 * Invalid example:
 *  errorHandlerRegistry.add("x", fn, "97");  -- sequence must be numeric member *)

(* ===========================================================================
 * 6. Explicitly NOT formalized in this grammar (governance-compliant boundaries)
 *    - Odoo XML View Architecture full element set: no per-element evidence in
 *      Phase 4; only the arch<->fields and searchViewArch<->searchViewFields
 *      pairing is OBSERVED (view.js:225-230, WCR-VIEW-001). Full QWeb arch
 *      grammar is UNVERIFIED and deliberately not invented here.
 *    - ECMAScript expression/statement grammar: host language, not redefined.
 *    - View/Service/Action/RPC state machines: see 03-state-machines.md.
 *    - RPC payload / error object shapes: see 02-types.ts.
 * =========================================================================== *)
```

---

---

---

## 13. Normative Data Contracts (Embedded)

The data contracts are reproduced verbatim below from the `data` layer of `addons/webclient_next/doc/odoo-webclient-spec.bnf`. These are the observable data the backend returns and that a conforming client must read; they are grouped by domain, with view, action, and menu data listed first. Each block carries its `level`, `origin`, `evidence`, and interpretation notes. The cited file remains the source of record; the `requirement` clauses in §1–§7 state the obligations that attach to these data. In particular, `custom_arch` is the open extension contract: a new view type contributes its own arch through a registered description with a custom `ArchParser`, so the XML element set is never closed by this specification.

### 13.1 View Data

```bnf
data get_views_result {
  level = must
  origin = "odoo/addons/base/models/ir_ui_view.py:2931"
  shape = {
    views  = "map<view_type, view_descriptor>"
    models = "map<model, { fields: map<field_name, field_metadata> }>"
  }
  optional = {
    toolbar = "map<action_type, list<action>> per view when options.toolbar"
    filters = "list<filter> on views.search when options.load_filters"
  }
  dependency = "return may depend only on requested view types, access rights, view access rules, options, context.lang and TYPE_view_ref"
  evidence = "odoo/addons/base/models/ir_ui_view.py:2931-2996"
}
```

```bnf
data view_descriptor {
  level = must
  origin = "odoo/addons/base/models/ir_ui_view.py:3150"
  shape = {
    arch   = "string — combined view architecture XML (inherited views merged)"
    id     = "int — view id"
    model  = "string — model name"
    models = "map<model, tuple<field_name>> — related models and their fields"
  }
  note = "client pops 'models' out of each view and aggregates into get_views_result.models; get_view() at 3164 returns the same descriptor after access/debug post-processing"
  evidence = ["odoo/addons/base/models/ir_ui_view.py:3150-3158", "odoo/addons/base/models/ir_ui_view.py:2963-2976", "odoo/addons/base/models/ir_ui_view.py:3164-3203"]
}
```

```bnf
data get_views_options {
  level = must
  origin = "addons/web/static/src/views/view_service.js:68"
  flags = {
    toolbar               = "bool — include contextual actions (action / print bindings)"
    load_filters          = "bool — include ir.filters on the search view"
    action_id             = "int|false — action whose filters to load"
    embedded_action_id    = "int|false — embedded action whose filters to load"
    embedded_parent_res_id = "int|false — parent record id for embedded filters"
    mobile                = "bool — responsive mode; use kanban instead of list for x2many"
    debug                 = "bool — debug mode"
  }
  context_projection = "only context.lang and *_view_ref keys are forwarded to get_views"
  evidence = ["addons/web/static/src/views/view_service.js:68-106", "odoo/addons/base/models/ir_ui_view.py:2931-2999"]
}
```

```bnf
data view_description {
  level = must
  origin = "addons/web/static/src/views/view_service.js:107"
  shape = {
    fields        = "map<field_name, field_metadata> — fields of the primary model"
    relatedModels = "map<model, { fields }> — all models used by the views"
    views         = "map<view_type, { arch, id, custom_view_id?, actionMenus?, irFilters? }>"
  }
  note = "toolbar renamed actionMenus; filters renamed irFilters on the client side"
  evidence = "addons/web/static/src/views/view_service.js:107-123"
}
```

```bnf
data field_metadata {
  level = must
  origin = "odoo/addons/base/models/ir_ui_view.py:3230"
  attributes = [
    "name", "string", "help", "type", "relation", "relation_field",
    "model_field", "related", "required", "readonly", "searchable",
    "sortable", "groupable", "store", "translate", "trim", "size", "digits",
    "min_display_digits", "selection", "domain", "context", "groups",
    "currency_field", "definition_record", "definition_record_field",
    "aggregator", "change_default", "falsy_value_label", "group_expand"
  ]
  note = "field type drives widget family; relation/selection drive value rendering; groups gates field visibility"
  evidence = "odoo/addons/base/models/ir_ui_view.py:3230-3243"
}
```

```bnf
data field_format_registry {
  level = must
  origin = "addons/web/static/src/views/fields/formatters.js:521-544"
  registry = "registry.category('formatters')"
  keys = [
    "binary", "boolean", "char", "date", "datetime", "float", "float_factor",
    "float_time", "html", "integer", "json", "many2one", "many2one_reference",
    "one2many", "many2many", "monetary", "percentage", "properties",
    "properties_definition", "reference", "selection", "text"
  ]
  export_functions = [
    "formatBinary", "formatBoolean", "formatChar", "formatDate", "formatDateTime",
    "formatFloat", "formatFloatFactor", "formatDuration", "formatFloatTime",
    "formatInteger", "formatMany2one", "formatX2many", "formatMonetary",
    "formatPercentage", "formatReference", "formatMany2oneReference",
    "formatSelection", "formatText", "formatHtml", "formatJson"
  ]
  option_contract = "a formatter may expose extractOptions({attrs, options}) to derive display options from arch attributes and field metadata"
  note = "22 registry keys, 20 exported format functions; one2many and many2many share formatX2many, properties and properties_definition share formatProperties"
  evidence = "addons/web/static/src/views/fields/formatters.js:30-544"
}
```

```bnf
data arch_form {
  level = must
  origin = "addons/web/static/src/views/form/form_arch_parser.js:6"
  root_attributes = ["js_class", "disable_autofocus", "create", "edit", "delete", "duplicate", "string"]
  nodes = {
    field  = "<field name=... widget=... readonly=... required=... invisible=... domain=... context=... options=... groups=... force_save=... />"
    widget = "<widget name=... .../> collected into widgetNodes"
    button = "<button name=... type=... string=... icon=... class=... />"
    sheet  = "layout container"
    group  = "layout container"
    notebook = "page container"
  }
  outputs = ["activeActions", "autofocusFieldIds", "disableAutofocus", "fieldNodes", "widgetNodes", "xmlDoc"]
  evidence = "addons/web/static/src/views/form/form_arch_parser.js:6-49"
}
```

```bnf
data arch_list {
  level = must
  origin = "addons/web/static/src/views/list/list_arch_parser.js:232"
  root_attributes = [
    "editable", "multi_edit", "limit", "count_limit", "groups_limit",
    "default_order", "export_xlsx", "group_create", "group_edit", "group_delete",
    "decoration-*", "create", "edit", "delete", "duplicate", "class"
  ]
  active_actions = ["edit", "create", "delete", "duplicate", "exportXlsx", "createGroup", "editGroup", "deleteGroup"]
  evidence = ["addons/web/static/src/views/list/list_arch_parser.js:232-273", "addons/web/static/src/views/utils.js:160-170"]
}
```

```bnf
data arch_field_expression {
  level = must
  origin = "odoo/addons/base/models/ir_ui_view.py:2937"
  rule = "Python expressions in views or domains are evaluated by the client using all context values plus the record values it has"
  carriers = ["domain", "context", "filter domain", "invisible", "readonly", "required"]
  evidence = "odoo/addons/base/models/ir_ui_view.py:2937-2939"
}
```

```bnf
data view_type_domain {
  level = must
  origin = "odoo/addons/base/models/ir_ui_view.py:157"
  nature = "open_set — membership is resolved at runtime, never a fixed enumeration in this contract"
  authoritative_set = "session.view_info keys — built by ir.ui.view.get_view_info() from the type selection plus every module's _get_view_info() extension"
  backend_origin = "ir.ui.view.type selection (base) + module _get_view_info() overrides; each installed module may contribute new type keys"
  transport = "get_views_result.views is a map keyed by the requested view_type; the backend does not enumerate allowed types in its return value"
  membership_rule = "a view_type is valid iff its key appears in session.view_info AND a views-registry description exists (possibly after lazy bundle load)"
  examples = ["form", "list", "kanban", "graph", "pivot", "calendar", "search", "activity", "hierarchy"]
  examples_level = "should — illustrative only; these are the keys present in session.view_info in the registered baseline; a type absent from this list is still valid when membership_rule holds"
  excluded_from_client = {
    card = "backend ir.ui.view.type selection value that is absent from _view_info(), therefore filtered out of session.view_info; never a client view_type"
    qweb = "backend selection value explicitly excluded by get_view_info() (type_ != 'qweb'); a QWeb template, not a client-renderable view"
  }
  enterprise_or_external = ["grid", "gantt", "cohort", "map"]
  enterprise_note = "EE 20.0 source evidenced (G1, 2026-12-20): grid/map/cohort register via registry.category('views').add(type, descr) (web_grid/static/src/views/grid_view.js:28, web_map/static/src/map_view/map_view.js:53, web_cohort/static/src/cohort_view.js:52); gantt via viewRegistry.add('gantt', ganttView) (web_gantt/static/src/gantt_view.js:64). Each description declares type plus Controller/Renderer/Model/ArchParser, satisfying view.js:96-101 validation. This is now a validated open-domain instance, not merely illustrative; their ArchParser.parse signatures vary per type (gantt/map parse(arch), cohort parse(arch, fields)), corroborating custom_arch.arch_info as an open shape."
  extensibility = "adding a view_type requires no edit to this contract: a module extends _get_view_info() and registers a view description"
  evidence = ["odoo/addons/base/models/ir_ui_view.py:157-165", "addons/web/models/ir_ui_view.py:9-31", "addons/web/static/src/views/view.js:96-101", "odoo/addons/base/models/ir_ui_view.py:2959-2965", "enterprise:web_gantt/static/src/gantt_view.js:11,64", "enterprise:web_grid/static/src/views/grid_view.js:8,28", "enterprise:web_map/static/src/map_view/map_view.js:8,53", "enterprise:web_cohort/static/src/cohort_view.js:8,52"]
}
```

```bnf
data view_type_family {
  level = should
  origin = "derived from session.view_info.multi_record + view registry descriptions"
  nature = "open_set of classifiers — a type may join an existing family or declare a new one"
  families = {
    record    = "form / list / kanban / calendar / grid / gantt / hierarchy — record set + field metadata; may carry embedded containment"
    aggregate = "graph / pivot / cohort — group-by + measure; no per-field CRUD; no embedded containment"
    auxiliary = "search — search panel and control panel; no record rendering of its own; drives filters/groupBy/favorites for a host record view"
    technical = "backend-only selection values (see view_type_domain.excluded_from_client: card / qweb) that never reach session.view_info; no client family obligations"
  }
  family_semantics = "family predicts which orthogonal dimensions a type instantiates; it never restricts membership in view_type_domain"
  extensibility = "a new type declares its family at registration; unknown family defaults to the record family obligations until specified"
  fallback_for_behavior = "an undeclared family never blocks resolution: the client derives dimensions from the registry description itself (see behavior resolve_view_type)"
  evidence = ["addons/web/models/ir_ui_view.py:22-31", "addons/web/static/src/views/view.js:78-91", "addons/web/static/src/views/view.js:96-101"]
}
```

```bnf
data custom_arch {
  level = must
  origin = "addons/web/static/src/views/view.js:94-101, addons/web/static/src/views/form/form_view.js:8-33"
  nature = "open extension — a new view_type contributes its own arch structure by registering a view description with a custom ArchParser; this contract does not close the XML element set of any arch"
  registration = {
    registry = "registry.category('views')"
    key = "the js_class on the arch root, else props.jsClass, else the view_type (view.js:361)"
    validation = "each description must declare type in session.view_info and a component Controller (view.js:96-101)"
  }
  description_shape = {
    type = "the view_type key; must be in session.view_info"
    Controller = "component class — mandatory on every description"
    ArchParser = "parser class — optional in validation but required whenever the type parses a custom arch"
    Renderer = "renderer class — optional; view presentation, replaceable"
    Model = "model class — optional"
    Compiler = "compiler class — optional; present for QWeb-template hosts"
    props = "hook (genericProps, view) -> viewProps; calls new ArchParser().parse(arch, relatedModels, resModel) and returns archInfo (form_view.js:18-30)"
  }
  parse_contract = "new ArchParser().parse(arch, relatedModels, resModel) -> archInfo; a client must call the registered ArchParser rather than a fixed built-in parser, passing the raw arch string, the relatedModels map and the resModel"
  arch_info = "open shape — defined by the registering type's ArchParser; this contract fixes no closed schema for archInfo, and a client must not assume a built-in archInfo shape for a custom type"
  element_set = "open — the XML elements, attributes and QWeb directives of a custom arch are owned by its ArchParser and compiler; the arch_form / arch_list / arch_search blocks are should-level examples of the registered baseline, not a closed grammar"
  selection = "js_class attribute on the arch root, else props.jsClass, else the view_type, selects the viewRegistry description; if the registry lacks it, load the lazy backend bundle once, then re-resolve before declaring the type unsupported (view.js:358-368)"
  backend_extension = "a module overrides ir.ui.view._get_view_info() to contribute a new type key; get_view_info() filters the selection to keys present in _get_view_info() and not qweb (addons/web/models/ir_ui_view.py:9-31)"
  conformance = "a custom type is valid iff its key is in session.view_info and a description is resolvable from the views registry; the client must not carry a closed allow-list of arch shapes or view types"
  evidence = ["addons/web/static/src/views/view.js:94-101", "addons/web/static/src/views/view.js:358-368", "addons/web/static/src/views/form/form_view.js:8-33", "addons/web/models/ir_ui_view.py:9-31"]
}
```

```bnf
data embedded_view_spec {
  level = must
  origin = "addons/web/static/src/views/fields/field.js:288"
  produced_by = "x2many / many2one field node carrying child view elements"
  shape = {
    views      = "map<view_type, archInfo> — one parsed subview per child element; keys are open (view_type_domain)"
    viewMode   = "string — active subview type; any key from view_type_domain (list/kanban/form are examples) or 'default'"
    relatedFields = "map<field_name, field_metadata> — fields of the target model"
    limit      = "int, default 40 for embedded subviews"
  }
  arch_isolation = "each child arch is cloned before parsing so the subview tree is autonomous and CSS selectors work normally"
  source = "views come from arch child elements (<tree>/<form>/<kanban>) or from field.relatedFields when useSubView is false"
  evidence = ["addons/web/static/src/views/fields/field.js:288-341", "addons/web/static/src/views/fields/x2many/x2many_field.js:28-40"]
}
```

```bnf
data subview_flags {
  level = must
  origin = "addons/web/static/src/views/fields/field.js:97"
  useSubView = "bool on the field definition: true -> full embedded subview; false -> relatedFields default view only"
  examples = {
    "one2many"               = "useSubView true — X2ManyField renders a full subview"
    "many2many"              = "useSubView true — X2ManyField renders a full subview"
    "list.one2many"          = "useSubView false — formatted value only, no subview"
    "list.many2many"         = "useSubView false — formatted value only, no subview"
  }
  evidence = ["addons/web/static/src/views/fields/field.js:97", "addons/web/static/src/views/fields/x2many/x2many_field.js:327-353", "addons/web/static/src/views/fields/x2many/list_x2many_field.js:18-24"]
}
```

```bnf
data arch_search {
  level = must
  origin = "addons/web/static/src/search/search_arch_parser.js:36"
  nodes = {
    search      = "<search/> root; children are the search items and groups"
    field       = "<field name=... widget=... operator=... filter_domain=... domain=... context=... invisible=.../> — free-text autocomplete source"
    filter      = "<filter name=... domain=... context=... date=... default_period=... invisible=... string=.../> — facet source"
    group       = "<group/> — visual separator between search item groups"
    separator   = "<separator/> — visual separator between search item groups"
    searchpanel = "<searchpanel class=... view_types=...><field .../></searchpanel> — sidebar sections"
  }
  outputs = {
    labels          = "list of deferred label-resolvers (e.g. many2one default autocomplete display_name)"
    preSearchItems  = "list of groups of pre-items before enrichment"
    searchPanelInfo = "{ className, viewTypes, loaded, shouldReload }"
    sections        = "list of <sectionId, section> for the search panel"
  }
  defaults = {
    label       = "All"
    limit       = "200"
    viewTypes   = "['kanban', 'list'] — default hosts of the search panel"
  }
  evidence = ["addons/web/static/src/search/search_arch_parser.js:36-100", "addons/web/static/src/search/search_arch_parser.js:115-216", "addons/web/static/src/search/search_arch_parser.js:218-334", "addons/web/static/src/search/search_arch_parser.js:366-453"]
}
```

```bnf
data search_view_result {
  level = must
  origin = "addons/web/static/src/search/search_model.js:296"
  produced_by = "viewService.loadViews([[searchViewId, 'search']], { actionId, embeddedActionId, loadIrFilters })"
  shape = {
    arch      = "string — search view architecture XML, default '<search/>'"
    fields    = "map<field_name, field_metadata> — fields available to search items"
    filters   = "list<ir_filter_record> — saved favorites, present when load_filters/loadIrFilters is set"
    viewId    = "int — search view id"
  }
  backend_origin = "ir_ui_view.get_views attaches views.search.filters = ir.filters.get_filters(model, action_id, embedded_action_id, embedded_parent_res_id)"
  evidence = ["addons/web/static/src/search/search_model.js:291-329", "odoo/addons/base/models/ir_ui_view.py:2996-2999", "odoo/addons/base/models/ir_filters.py:100-126"]
}
```

```bnf
data search_item {
  level = must
  origin = "addons/web/static/src/search/search_model.js:1674"
  identity = { id = "int", groupId = "int", groupNumber = "int" }
  type_domain = "open_set — see search_item_type_domain; a module may register a new item type"
  common_fields = [
    "type", "description", "domain", "context", "invisible", "isDefault", "defaultRank",
    "name", "fieldName", "fieldType", "operator", "groupNumber", "groupId"
  ]
  type_specific = {
    field        = "filterDomain | operator; autocompleteValues; defaultAutocompleteValue {label, operator, value}"
    filter       = "domain string; optionsParams {customOptions, limit, count, toBeLoaded, fieldName, fieldType}"
    dateFilter   = "fieldName, fieldType, defaultGeneratorIds, defaultRelativeOptionId, relativeFilterId"
    dateGroupBy  = "fieldName, fieldType, defaultIntervalId"
    parentFilter = "fieldName, fieldType, optionsParams.customOptions"
    relativeFilter = "fieldName, fieldType, options, defaultOptionId, dateFilterId"
    groupBy      = "fieldName, fieldType, custom"
    favorite     = "domain, context, groupBys, orderBy, userIds, isDefault, serverSideId, removable"
    field_property = "propertyFieldDefinition, propertyDomain, propertyItemId"
  }
  evidence = ["addons/web/static/src/search/search_model.js:1674-1714", "addons/web/static/src/search/search_model.js:1722-1772", "addons/web/static/src/search/search_model.js:2626-2660"]
}
```

```bnf
data search_item_type_domain {
  level = must
  origin = "addons/web/static/src/search/search_model.js:203"
  nature = "open_set — item types are reduced/mapped in the client; new types register a facet mapping"
  members = [
    "field", "field_property", "filter", "dateFilter", "parentFilter", "lazyParentFilter",
    "relativeFilter", "innerFilter", "groupBy", "dateGroupBy", "favorite"
  ]
  members_level = "should — illustrative of the registered baseline; a type absent from the list is still valid when the model supplies its facet mapping"
  reduce_map = {
    dateFilter   = "filter"
    parentFilter = "filter"
    dateGroupBy  = "groupBy"
  }
  extensibility = "a module extends the parser/model with a new item type; no edit to this contract is required"
  evidence = ["addons/web/static/src/search/search_arch_parser.js:26-34", "addons/web/static/src/search/search_model.js:203-213", "addons/web/static/src/search/search_model.js:1738-1770"]
}
```

```bnf
data search_query_state {
  level = must
  origin = "addons/web/static/src/search/search_model.js:56"
  shape = {
    query        = "list<queryElem>; elem = { searchItemId, generatorId? | intervalId? | optionId? | offset? | autocompleteValue? }"
    facets       = "list<facet>; facet = { type, groupId, values, separator?, title?, domain? }"
    domain       = "DomainListRepr — AND of the active item domains"
    context      = "Context — merge of user.context and the active item contexts"
    groupBy      = "list<string> — active group-by terms"
    orderBy      = "list<OrderTerm> — active order terms (may include __count)"
    searchDomain = "DomainListRepr — domain without the search-panel contribution"
  }
  export_state = "query + searchItems, serialised for state restore (searchModel in globalState)"
  url_state    = "domain + groupBy + orderBy encoded into the query string by generateQueryString()"
  evidence = ["addons/web/static/src/search/search_model.js:56-72", "addons/web/static/src/search/search_model.js:732-759", "addons/web/static/src/search/search_model.js:1473-1488", "addons/web/static/src/search/search_model.js:1944-1956"]
}
```

```bnf
data search_panel_section {
  level = must
  origin = "addons/web/static/src/search/search_arch_parser.js:393"
  shape = {
    id              = "int — 1-based section id"
    type            = "category (select != multi) | filter (select = multi)"
    fieldName       = "string — section field"
    description     = "string — label"
    values          = "map<valueId, value> — fetched range; value carries checked/activeValueId"
    enableCounters  = "bool — show record counts"
    expand          = "bool — expand values initially"
    limit           = "int, default 200"
    icon            = "string; category default folder, filter default filter_alt"
    hierarchize     = "bool (category only, default 1); depth = int"
    domain          = "string (filter only, default '[]'); groupBy = string|null"
    activeValueId   = "value id (category only, default false = All)"
  }
  incompatibility = "if any category has counters and any filter has a domain, all category counters are disabled with a warning"
  backend_methods = {
    category = "search_panel_select_range(field, category_domain, context, enable_counters, expand, filter_domain, hierarchize, limit, search_domain)"
    filter   = "search_panel_select_multi_range(field, category_domain, comodel_domain, context, enable_counters, filter_domain, expand, group_by, group_domain, limit, search_domain)"
  }
  evidence = ["addons/web/static/src/search/search_arch_parser.js:366-453", "addons/web/static/src/search/search_model.js:76-104", "addons/web/static/src/search/search_model.js:1814-1904"]
}
```

```bnf
data ir_filter_record {
  level = must
  origin = "odoo/addons/base/models/ir_filters.py:9"
  fields = [
    "name", "is_default", "domain", "context", "sort", "user_ids",
    "action_id", "embedded_action_id", "embedded_parent_res_id"
  ]
  visibility = "private when user_ids holds exactly the current user; shared when user_ids is empty or holds several users"
  selection = "model_id = model AND action_id in (action, NULL) AND embedded scoping AND user_ids in (uid, NULL)"
  evidence = ["odoo/addons/base/models/ir_filters.py:9-30", "odoo/addons/base/models/ir_filters.py:100-126"]
}
```

```bnf
data search_menu_types {
  level = must
  origin = "addons/web/static/src/search/search_model.js:287"
  nature = "open_set — the menu type set is supplied by config.searchMenuTypes"
  default = ["filter", "groupBy", "favorite"]
  builtin = ["filter", "groupBy", "favorite"]
  extension_point = "favoriteMenu registry contributes extra items (e.g. the community 'custom favorite' item, enterprise 'compare' / 'add to dashboard')"
  compare_scope = "boundary — 'compare' is not registered in the community baseline; it is an enterprise/extension menu item and has no community source locator"
  evidence = ["addons/web/static/src/search/search_model.js:266-287", "addons/web/static/src/search/search_bar_menu/search_bar_menu.js:22", "addons/web/static/src/search/search_bar_menu/search_bar_menu.js:209-218", "addons/web/static/src/search/custom_favorite_item/custom_favorite_item.js:94-97"]
}
```

```bnf
data arch_card {
  level = must
  origin = "addons/web/static/src/views/card/card_arch_parser.js:6"
  carrier = "any qweb_template_host view arch returned by get_views may embed named QWeb templates as <t t-name=...> nodes; card/kanban are should-level examples of the open host set"
  shape = {
    templateDocs = "map<template_name, xml_node> — every arch node carrying t-name is collected by that name"
    card         = "the template named 'card' is mandatory; its absence is an error, not a silent fallback"
    templateNodes = "field / widget / button / t-call / arbitrary markup inside a template subtree"
  }
  outputs = ["templateDocs", "cardClassName", "fieldNodes", "widgetNodes", "activeActions"]
  note = "this is arch DATA the client must interpret; framework component templates remain a non-goal"
  evidence = ["addons/web/static/src/views/card/card_arch_parser.js:10-18", "addons/web/static/src/views/card/card_arch_parser.js:48-58"]
}
```

```bnf
data qweb_directive_set {
  level = must
  origin = "addons/web/static/src/views/card/card_compiler.js:187"
  nature = "open_set — membership is the compiler's OWL_DIRECTIVE_WHITELIST, extended by compiler subclasses"
  authoritative_set = "the active view compiler's OWL_DIRECTIVE_WHITELIST (base whitelist plus each compiler's additions)"
  examples = ["t-name", "t-esc", "t-out", "t-set", "t-value", "t-if", "t-else", "t-elif", "t-foreach", "t-as", "t-key", "t-att.*", "t-call"]
  examples_level = "should — illustrative of the registered baseline; a directive admitted by a compiler extension is valid with no edit to this contract"
  extensibility = "a compiler subclass adds directives via its OWL_DIRECTIVE_WHITELIST; no edit to this contract is required"
  boundary = "a t- attribute outside the whitelist is warned about ('Forbidden directive ... used in arch'), not silently promoted to a contract obligation"
  evidence = ["addons/web/static/src/views/card/card_compiler.js:187-202", "addons/web/static/src/views/view_compiler.js:217-219", "addons/web/static/src/views/view_compiler.js:468"]
}
```

```bnf
data compiled_template {
  level = must
  origin = "addons/web/static/src/views/view_compiler.js:478"
  shape = {
    compiledTemplates = "map<template_name, compiled OWL template> — one compiled template per templateDocs entry"
    cacheKey = "compiler name + the template's outerHTML; identical arch payloads compile once"
  }
  note = "the datum is produced by compile_arch_templates; it is not returned by the backend"
  evidence = ["addons/web/static/src/views/view_compiler.js:478-487", "addons/web/static/src/views/view_compiler.js:470"]
}
```

```bnf
data qweb_template_host {
  level = must
  origin = "addons/web/static/src/views/view_compiler.js:478"
  nature = "open_set — membership is resolved at runtime by the views registry: a view type is a host iff its description declares a Compiler and its ArchParser collects t-name nodes into templateDocs"
  authoritative_set = "the views registry: a view description with a Compiler field whose ArchParser emits templateDocs"
  examples = ["card", "kanban"]
  examples_level = "should — illustrative of the registered baseline; any view type satisfying membership_rule is a host with no edit to this contract"
  membership_rule = "a view type is a QWeb-template host iff (a) its registry description declares a Compiler and (b) its ArchParser collects t-name nodes; card and kanban satisfy both"
  extensibility = "a module registers a view type with a Compiler and a t-name-collecting ArchParser to become a host; no edit to this contract is required"
  distinct_from_arch_as_template = "a host compiles many named templates from t-name nodes; a form instead compiles its whole arch as one template (data.arch_form_template) and is NOT a host"
  evidence = ["addons/web/static/src/views/view_compiler.js:478-487", "addons/web/static/src/views/form/form_view.js:15", "addons/web/static/src/views/kanban/kanban_view.js:15", "addons/web/static/src/views/card/card_arch_parser.js:16-20"]
}
```

```bnf
data arch_form_template {
  level = must
  origin = "addons/web/static/src/views/form/form_renderer.js:67"
  carrier = "a form view arch returned by get_views is itself compiled as ONE OWL template named 'FormRenderer'; no t-name nodes are collected"
  shape = {
    formTemplate    = "the annotated archInfo.xmlDoc registered as template 'FormRenderer' — the whole form arch, not a named sub-template"
    buttonBox       = "an optional div[name='button_box'] outside a field, compiled as a 'ButtonBox' sub-template with isSubView=true"
    compiler        = "the active form Compiler (FormCompiler in the registered baseline), overridable by props.Compiler"
  }
  outputs = ["formTemplate", "buttonBox", "compiler"]
  no_tname = "FormArchParser has no t-name branch: it emits fieldNodes / widgetNodes / xmlDoc only, so a t-name attribute in a form arch creates no named template"
  note = "arch DATA the client must compile and interpret; framework component templates remain a non-goal"
  evidence = ["addons/web/static/src/views/form/form_renderer.js:66-69", "addons/web/static/src/views/form/form_controller.js:260-269", "addons/web/static/src/views/form/form_view.js:15", "addons/web/static/src/views/form/form_arch_parser.js:17-48"]
}
```

```bnf
data arch_graph {
  level = must
  origin = "addons/web/static/src/views/graph/graph_arch_parser.js:9"
  root_attributes = ["type", "order", "string", "disable_linking", "stacked", "cumulated", "cumulated_start"]
  modes = ["bar", "line", "pie"]
  orders = ["ASC", "DESC", "asc", "desc", null]
  field_rules = {
    type_measure = "type='measure' -> field becomes a measure; the last measure field wins, else __count"
    groupable    = "a groupable field becomes a groupBy term; an interval attribute appends ':interval'"
    invisible    = "invisible field is marked isInvisible and skipped"
    options      = "options attribute evaluated by evaluateExpr"
  }
  outputs = ["fields", "fieldAttrs", "groupBy", "measures", "measure", "mode", "order", "title", "disableLinking", "stacked", "cumulated", "cumulatedStart"]
  evidence = ["addons/web/static/src/views/graph/graph_arch_parser.js:6-7", "addons/web/static/src/views/graph/graph_arch_parser.js:9-90", "addons/web/static/src/views/graph/graph_arch_parser.js:69-83"]
}
```

```bnf
data arch_pivot {
  level = must
  origin = "addons/web/static/src/views/pivot/pivot_arch_parser.js:5"
  root_attributes = ["disable_linking", "default_order", "string", "display_quantity"]
  field_rules = {
    measure = "type='measure' OR presence of operator -> activeMeasures"
    col     = "type='col' -> colGroupBys"
    row     = "type='row' -> rowGroupBys"
    interval = "interval attribute appends ':interval' to the field name"
    widget  = "widget attribute recorded in widgets map"
    invisible = "invisible 'True'/'1' -> isInvisible and skipped"
  }
  outputs = ["activeMeasures", "colGroupBys", "rowGroupBys", "defaultOrder", "fieldAttrs", "widgets", "disableLinking", "displayQuantity", "title"]
  evidence = ["addons/web/static/src/views/pivot/pivot_arch_parser.js:5-14", "addons/web/static/src/views/pivot/pivot_arch_parser.js:16-83", "addons/web/static/src/views/pivot/pivot_arch_parser.js:68-76"]
}
```

```bnf
data arch_calendar {
  level = must
  origin = "addons/web/static/src/views/calendar/calendar_arch_parser.js:11"
  field_attribute_names = ["date_start", "date_stop", "all_day", "create_name_field", "color"]
  scales = ["day", "week", "month", "year"]
  root_attributes = [
    "date_start", "date_stop", "all_day", "create_name_field", "color", "aggregate",
    "scales", "mode", "create", "delete", "edit", "schedule", "event_limit",
    "form_view_id", "event_open_popup", "hide_date", "hide_time", "js_class",
    "month_overflow", "multi_create_view", "quick_create", "quick_create_view_id",
    "show_date_picker", "show_unusual_days"
  ]
  mapping = {
    date_start = "mandatory event-start field; absence is a CalendarParseArchError"
    date_stop  = "optional; defaults to date_start when absent"
    color      = "color field for event tinting"
    aggregate  = "aggregate field, 'field:operator' form"
    display_name = "requested automatically when the model has a display_name field"
  }
  outputs = ["fieldMapping", "fieldNames", "filtersInfo", "scale", "scales", "eventLimit", "formViewId", "canCreate", "canDelete", "canEdit", "canSchedule", "hasEditDialog", "isDateHidden", "isTimeHidden", "monthOverflow", "quickCreate", "showDatePicker", "showUnusualDays", "popoverNode", "popoverFieldNodes"]
  errors = "date_start missing, mode not in scales, or non-integer event_limit -> CalendarParseArchError"
  evidence = ["addons/web/static/src/views/calendar/calendar_arch_parser.js:6-7", "addons/web/static/src/views/calendar/calendar_arch_parser.js:11-61", "addons/web/static/src/views/calendar/calendar_arch_parser.js:112-124", "addons/web/static/src/views/calendar/calendar_arch_parser.js:126-150"]
}
```

### 13.2 Action Data

```bnf
data action_act_window {
  level = must
  origin = "odoo/addons/base/models/ir_actions.py:293"
  fields = {
    type            = "constant 'ir.actions.act_window'"
    res_model       = "required(string) — destination model"
    view_mode       = "required(string, default 'list,form') — comma-separated ordered view modes"
    views           = "computed(list<pair<view_id, view_mode>>) — ordered enabled views"
    target          = "enum(current, new, fullscreen, main; default current)"
    res_id          = "int — record to open, only meaningful when view_mode is form"
    domain          = "string — Python expression, optional filter of destination data"
    context         = "string — Python expression, default '{}'"
    search_view_id  = "int — search view reference"
    limit           = "int, default 80 — list view default limit"
    view_id         = "int — explicit view reference"
    view_ids        = "list<view_id, view_mode> — explicit ordered views"
    mobile_view_mode = "string, default 'kanban' — first mode on small screens"
    group_ids       = "list<int> — groups allowed to see the action"
    cache           = "bool, default true — cache list/kanban/form data"
    filter          = "bool"
    usage           = "string — filter menu/home actions on user form"
    embedded_action_ids = "list<int>"
  }
  evidence = ["odoo/addons/base/models/ir_actions.py:293-318", "odoo/addons/base/models/ir_actions.py:280-291"]
}
```

```bnf
data action_views_ordering {
  level = must
  origin = "odoo/addons/base/models/ir_actions.py:260"
  rule = "views = explicit view_ids pairs first; then missing view_mode entries appended as (False, mode); view_id's mode moved to front of the missing list"
  constraints = [
    "view_mode must not contain duplicate modes",
    "view_mode must not contain spaces"
  ]
  evidence = ["odoo/addons/base/models/ir_actions.py:260-278", "odoo/addons/base/models/ir_actions.py:283-291"]
}
```

```bnf
data action_type_union {
  level = must
  origin = "addons/web/static/src/webclient/actions/action_plugin.js:1541"
  nature = "open_set — the actionHandlers registry accepts any action type keyed by type"
  members = [
    "ir.actions.act_url",
    "ir.actions.act_window",
    "ir.actions.act_window_close",
    "ir.actions.client",
    "ir.actions.server",
    "ir.actions.report"
  ]
  members_level = "should — illustrative built-ins of the registered baseline; a type absent from this list is still valid when a handler is registered"
  catch_all = "action_handlers registry keyed by type; unmatched type is an error"
  note = "no '*' wildcard branch in the registered baseline; the six built-ins are fixed branches, not a closed allow-list"
  extensibility = "adding an action type requires one handler registration; no edit to this contract"
  evidence = "addons/web/static/src/webclient/actions/action_plugin.js:1541-1595"
}
```

```bnf
data action_context_keys {
  level = must
  origin = "addons/web/static/src/webclient/actions/action_plugin.js:140"
  forward_exclusion = "CTX_KEY_REGEX excludes default_*, search_default_*, show_*, *_view_ref, group_by, active_id(s), orderedBy when forwarding action to action"
  embedded_keys = [
    "current_embedded_action_id", "parent_action_embedded_actions",
    "parent_action_id", "from_embedded_action"
  ]
  rule = "embedded_keys are stripped unless the request is itself flagged isEmbeddedAction, to avoid infinite recursion"
  evidence = ["addons/web/static/src/webclient/actions/action_plugin.js:140-149", "addons/web/static/src/webclient/actions/action_plugin.js:1595-1604"]
}
```

```bnf
data action_load_result {
  level = must
  origin = "addons/web/controllers/action.py:22"
  produced_by = "/web/action/load(action_id, context?) — accepts an int id, a dotted xmlid, or a path string; resolves to one id, reads the action and normalises it through clean_action"
  request = {
    action_id = "int|string — numeric id, dotted xmlid ('module.name'), or an action path"
    context   = "optional map — merged into the request context before resolution"
  }
  resolution = "an int is used directly; a dotted string resolves via env.ref; an undotted string is searched on ir.actions.actions.path; a missing action raises MissingActionError"
  shape = {
    result = "a clean_action dict when the action exists, otherwise False; act_window uses _get_action_dict(), other action types use plain read()"
  }
  note = "client side: a string naming an action-registry key short-circuits the RPC to a local { target:'current', tag, type:'ir.actions.client' }; a loaded action has help upgraded to markup and is copied before dispatch; the RPC is disk-cached"
  evidence = ["addons/web/controllers/action.py:22-49", "addons/web/static/src/webclient/actions/action_plugin.js:402-432"]
}
```

```bnf
data action_run_result {
  level = must
  origin = "addons/web/controllers/action.py:51"
  produced_by = "/web/action/run(action_id, context?) — ir.actions.server.run() result normalised through clean_action"
  request = {
    action_id = "int — id of an ir.actions.server record"
    context   = "optional map — merged into the request context"
  }
  shape = {
    result = "a clean_action dict when the server action returns one, otherwise False"
  }
  note = "a falsy result is replaced client-side by ir.actions.act_window_close; help is upgraded to markup; a missing path is inherited from the invoking action before the result re-enters dispatch"
  evidence = ["addons/web/controllers/action.py:51-57", "addons/web/static/src/webclient/actions/action_plugin.js:1500-1521"]
}
```

```bnf
data action_breadcrumbs_result {
  level = must
  origin = "addons/web/controllers/action.py:59"
  produced_by = "/web/action/load_breadcrumbs(actions) — one result entry per submitted controller descriptor, in order"
  request_item = {
    action = "optional int|string|dict — an action id, xmlid or path to resolve"
    model  = "optional string — model used when no action is given; must be paired with resId"
    resId  = "optional int|string — a record id, or the literal 'new'"
  }
  shape = {
    entry = "{ display_name: string } on success, or { error: string } on MissingActionError, MissingError or AccessError"
  }
  rules = [
    "a server action without a path yields an error entry",
    "a client action repeated across consecutive multi-record controllers yields an error entry",
    "resId == 'new' yields display_name 'New'; resId with a res_model yields that record's display_name",
    "without resId, a model with at least one non-form/non-search view yields the action display_name, otherwise null",
    "a model without resId, or a descriptor with neither action nor model, is a BadRequest"
  ]
  note = "client side: results are cached by JSON.stringify of the picked {action,model,resId}; entries carrying display_name merge into controllers, entries without it mark the controller for removal"
  evidence = ["addons/web/controllers/action.py:59-109", "addons/web/static/src/webclient/actions/action_plugin.js:288-321"]
}
```

### 13.3 Menu Data

```bnf
data menu_payload {
  level = must
  origin = "addons/web/models/ir_ui_menu.py:12"
  produced_by = "ir.ui.menu.load_web_menus(debug) via /web/webclient/load_menus (GET, fetch, check_identity=False); built on load_menus(debug)"
  shape = {
    web_menus = "map<menu_id|'root', menu_record> — every visible menu keyed by id, plus a synthetic 'root' entry"
    menu_record = {
      id = "int|'root' — menu id; root uses the literal 'root'"
      name = "string — translated menu label"
      children = "list<menu_id> — child menu ids; root.children is the app list"
      appID = "int|false — the top-level app id this menu belongs to; false on the synthetic root"
      xmlid = "string — external xml id; empty string on root"
      actionID = "int|false — action to execute on selection; an app inherits the first child that has one (recursive)"
      actionModel = "string|false — model of actionID (e.g. ir.actions.act_window)"
      actionPath = "string|false — resolved action path"
      webIcon = "string|null — icon tokens 'icon,color[,backgroundColor]' or ''"
      webIconData = "string|null — data URI (base64) or the default icon path '/web/static/img/default_icon_app.png'"
      webIconDataMimetype = "string|null — mimetype of webIconData"
      backgroundImage = "string|null — root-only background image"
    }
  }
  derivation = "load_menus filters blacklisted and invisible menus, assigns app_id recursively to every descendant of a root, then load_web_menus lifts the first actionable descendant action to the app node"
  note = "appID is carried on every node; selectMenu uses actionID only, and setCurrentMenu uses appID to switch the active app; the client caches the whole map in IndexedDB keyed by {debug}"
  evidence = ["addons/web/models/ir_ui_menu.py:12-87", "addons/web/controllers/home.py:92-105", "odoo/addons/base/models/ir_ui_menu.py:228-290", "addons/web/static/src/webclient/menus/menu_service.js:13-70"]
}
```

### 13.4 Session, ORM and Ancillary Data

```bnf
data session_info {
  level = must
  origin = "addons/web/models/ir_http.py:87"
  produced_by = "ir.http.session_info() via /web/session/get_session_info; lazy_session_info() supplies is_demo"
  shape = {
    uid              = "int|false — session user id; false for a public session"
    is_system        = "bool — superuser flag (false for public)"
    is_admin         = "bool — admin flag (false for public)"
    is_public        = "bool — public user flag"
    is_internal_user = "bool — gates the user_companies block"
    user_context     = "map — res.users.context_get(), becomes the base client context"
    db               = "string — database name"
    server_version   = "string — release.version"
    name             = "string — user display name"
    username         = "string — user login"
    partner_id       = "int|null — user partner id"
    active_ids_limit = "int, default 20000 — cap on importable/selectable ids"
    max_file_upload_size = "int — upload gate"
    home_action_id   = "int — user's home action"
    view_info        = "map<view_type, view_info> — authoritative view_type domain (see data.view_type_domain)"
    groups           = "map<group_xmlid, bool> — named capability flags (base.group_allow_export)"
    currencies       = "list — all currencies, for monetary widgets"
    user_settings    = "map — res.users.settings for the current user"
    bundle_params    = "{ lang, debug? } — lazy assets bundle parameters"
  }
  conditional = {
    user_companies = "present only for internal users: { current_company, ...company hierarchy }"
    debug_bundle   = "bundle_params.debug added when the session is in debug mode"
  }
  note = "the client reads capabilities from this payload; it must not infer admin/system from uid alone"
  evidence = ["addons/web/models/ir_http.py:87-147", "addons/web/models/ir_http.py:82-85", "addons/web/models/ir_http.py:148-159", "addons/web/controllers/session.py:30-34"]
}
```

```bnf
data version_info_payload {
  level = must
  origin = "addons/web/controllers/webclient.py:92"
  produced_by = "two read paths for the same server version facts: (1) the standalone jsonrpc endpoint /web/webclient/version_info (auth=none), used as a reachability ping and a home-action reload gate; (2) the version fields embedded in session_info (server_version, server_version_info) read at startup before any RPC"
  shape = {
    server_version      = "string — release.version, e.g. 20.0"
    server_version_info = "list — release.version_info tuple serialized as a list; numeric major/minor/... followed by stage strings such as final; the enterprise build appends a trailing 'e' (see enterprise_marker)"
    server_serie        = "string — release.serie, e.g. 20.0"
  }
  derived = {
    odoo_info = "start.js:27-33 builds odoo.info = { db, server_version, server_version_info, isEnterprise } from session fields during startWebClient, before whenReady"
    isEnterprise = "bool — session.server_version_info.slice(-1)[0] === 'e' (start.js:32); true for an Enterprise build, false for Community"
    documentation_url = "urls.js:172-176 maps server_version_info: if it contains 'final' the docs path is major.minor with '~' replaced by '-', else 'master'"
    reachability = "core/offline/offline_plugin.js:182-186 pings /web/webclient/version_info; the RPC:RESPONSE event updates offline status on failure"
    home_reload = "webclient/actions/client_actions.js:63-76 polls /web/webclient/version_info after a home action, then location.assign('/') once the server answers"
  }
  enterprise_marker = "in the Enterprise tree, web_enterprise/version.py:9 sets odoo.release.version_info = odoo.release.version_info[:5] + ('e',), so the trailing 'e' consumed by start.js:32 is the authoritative edition discriminator; web_enterprise/version.py:14-15 reseats server_version and server_version_info on odoo.release"
  note = "boundary datum with a must-level startup derivation: the version facts themselves are observably returned by the backend, and a replacement client must reproduce the odoo.info and isEnterprise derivation because shipped modules branch on it; the standalone endpoint is a ping, not a view-rendering contract"
  evidence = ["addons/web/controllers/webclient.py:92-97", "addons/web/static/src/start.js:27-33", "addons/web/static/src/core/utils/urls.js:172-176", "addons/web/static/src/core/offline/offline_plugin.js:182-186", "addons/web/static/src/webclient/actions/client_actions.js:63-76", "enterprise:web_enterprise/version.py:9", "enterprise:web_enterprise/version.py:14-15"]
}
```

```bnf
data error_dispatch_payload {
  level = must
  origin = "addons/web/static/src/core/errors/error_handlers.js:27-28"
  produced_by = "the error_handlers, error_dialogs and error_notifications registries plus the RPCError / UncaughtPromiseError objects dispatched through rpcErrorHandler"
  registries = {
    error_handlers = "category of handler functions with a numeric sequence; built-ins register rpcErrorHandler (97), requestEntityTooLarge (99), defaultHandler (100), swallowAllVisitor (0) — see WCR-EXT-001/002"
    error_notifications = "category keyed by exceptionName; each value is a notification descriptor { title, message?, type?, sticky?, buttons? } rendered via the notification service"
    error_dialogs = "category keyed by exceptionName or exception class; each value is a dialog Component rendered via the dialog service"
  }
  notification_keys = {
    odoo_exception_titles = "every key of odooExceptionTitleMap is registered as a warning+sticky notification (public/error_notifications.js:7-13)"
    session_expired = "'odoo.http.session.SessionExpiredException' and 'werkzeug.exceptions.Forbidden' map to a sessionExpired notification with a reload button (public/error_notifications.js:15-30)"
    timeout = "'504' maps to a Request timeout notification (public/error_notifications.js:31-36)"
  }
  dialog_keys = {
    warning = "odoo.exceptions.AccessDenied / AccessError / MissingError / UserError / ValidationError, plus MissingActionError / ServerActionWithWarningsError -> WarningDialog"
    redirect = "odoo.exceptions.RedirectWarning -> RedirectWarningDialog"
    unlink_blocked = "odoo.addons.web.models.models.UnlinkBlockedError -> UnlinkBlockedErrorDialog"
    session_expired = "SessionExpiredException / Forbidden -> SessionExpiredDialog; 504 -> Error504Dialog"
    extensibility = "open set — a backend error may add a key via registry.category('error_dialogs').add(exceptionName, Component); no closed allow-list"
  }
  rpc_error_shape = "the RPCError carried by the original error supplies code, message, data, exceptionName, subType (WCR-ORM-001); rpcErrorHandler additionally reads data.context.exception_class and the Component property"
  note = "identity-bearing registry surface: shipped modules register exception-name keys here; a replacement client must preserve the category names and key types even though the dialog components are presentation and replaceable"
  evidence = ["addons/web/static/src/core/errors/error_handlers.js:27-28", "addons/web/static/src/core/errors/error_handlers.js:40-92", "addons/web/static/src/core/errors/error_dialogs.js:317-327", "addons/web/static/src/public/error_notifications.js:7-36", "addons/web/static/src/core/network/rpc.js:29-72"]
}
```

```bnf
data plugin_service_resource {
  level = must
  origin = "addons/web/static/src/core/services.js:1-10 (Owl @odoo/owl Resource/Plugin mechanism)"
  container = "services is a single Resource named 'services' with validation t.constructor(Plugin); the framework starts every Plugin registered in it"
  resource_api = "Resource<T> holds reactive items sorted by ascending sequence (default 50); add/delete/clear/has/use; validation asserts each added item matches the configured type"
  plugin_contract = "a Plugin subclass declares static id (string) and static sequence (number), implements setup(), and may define static scoped(plugin, scope) to return a lifetime-guarded view for usePlugin"
  manager_api = "PluginManager (a Scope) exposes config, plugins, ready, getPluginById(id), getPlugin(Ctor), startPlugin(Ctor), startPlugins(list); starting is sequence-ordered"
  consumption = "components call usePlugin(PluginClass) to obtain the scoped instance during setup; providePlugins(list, config) injects a fresh plugin scope for a subtree"
  registration = "a shipped module registers a global service with services.add(PluginClass); use(item) adds the item and binds it to the caller scope's onDestroy for automatic removal"
  compat_bridge = "the Owl 2 -> 3 compatibility layer provides EnvPlugin via providePlugins so legacy useService/env consumers keep working (owl3_compatibility_layer.js:147,296)"
  note = "identity-bearing Framework addressing surface: plugin classes and the 'services' resource name are reused at their addressing points; presentation inside a Plugin is replaceable but the registration/sequence/scoped contract is not"
  evidence = ["addons/web/static/src/core/services.js:1-10", "addons/web/static/lib/owl/owl.d.ts:312-337", "addons/web/static/lib/owl/owl.d.ts:338-384", "addons/web/static/lib/owl/owl.d.ts:708-710", "addons/web/static/lib/owl/owl.d.ts:1022", "addons/web/static/lib/owl/owl.js:1434-1470", "addons/web/static/lib/owl/owl.js:1553", "addons/web/static/lib/owl/owl.js:4938", "addons/web/static/src/owl2/owl3_compatibility_layer.js:147", "addons/web/static/src/owl2/owl3_compatibility_layer.js:296", "addons/web/static/src/core/notifications/notification_plugin.js:1-45"]
}
```

```bnf
data event_bus_payload {
  level = must
  origin = "addons/web/static/src/core/global_bus_plugin.js:1-25 (GlobalBusPlugin / EnvBusBridgePlugin)"
  carrier = "the global bus is one EventBus instance exposed as GlobalBusPlugin.bus; useConfig('bus', instanceOf(EventBus).optional(() => new EventBus())) lets a host inject a substitute instance"
  bridge = "EnvBusBridgePlugin (static sequence = 1) assigns env.bus = GlobalBusPlugin.bus in setup(), bridging legacy env.bus consumers to the global bus"
  use_bus_api = "useBus(target, type, listener) registers the listener on target.addEventListener(type, listener) at onMounted and removes it at onWillUnmount; target is an EventTarget (typically the global bus)"
  event_names = "event types are an open string namespace; shipped modules use colon/slash-qualified names (ACTION_MANAGER:UPDATE, MENUS:APP-CHANGED, WEB_CLIENT_READY, mail.message/delete, discuss.channel/new_message) with no closed allow-list"
  payload = "an emitted event carries a CustomEvent-like detail object decided by the emitter; the bus contract fixes the channel and lifecycle, not the per-event payload shape"
  scope = "subscribe_event_bus binds subscription lifetime to the component; the global bus instance itself outlives any single component"
  note = "identity-bearing cross-module addressing surface: many business modules call useBus on the shared bus; a replacement client must expose one stable global EventBus and the same useBus lifecycle, while event names and payloads remain open"
  evidence = ["addons/web/static/src/core/global_bus_plugin.js:1-25", "addons/web/static/src/core/utils/hooks.js:111-115", "addons/web/static/src/core/dialog/dialog_plugin.js:118", "addons/web/static/src/webclient/actions/action_plugin.js:1020", "addons/web/static/src/core/errors/error_handlers.js:40-92"]
}
```

```bnf
data user_feedback_payload {
  level = must
  origin = "addons/web/static/src/core/notifications/notification_plugin.js:24-101 and core/dialog/dialog_plugin.js:29-132"
  registration = "each service has a dual registration: the Plugin class is registered via services.add(NotificationPlugin/DialogPlugin), and a legacy service alias is registered at registry.category('services').add('notification'/'dialog', service) whose start() returns usePlugin(...)"
  notification_api = "NotificationPlugin.add(message, options) returns a closeFn; options carry type (warning/danger/success/info), title, sticky, buttons, autocloseDelay and onClose; same-message notifications are de-duplicated by closing the earlier one"
  notification_schema = "NotificationSchema validates a message plus notification options; the internal notifications Resource holds { id, props, onClose } wrappers and applys NotificationOptionWrapperSchema"
  dialog_api = "DialogPlugin.add(dialogClass, props, options) returns a remove function; options are DialogOptionSchema { onClose, rootRef, scope }; dialogs are held in a LIFO stack with deactivate/activate and a modal-open body class"
  dialog_overlay = "each dialog is rendered through OverlayPlugin with subComponent/subProps/subEnv; the subEnv exposes id, close and isActive and carries close(params) back to the remove function"
  consumption = "components call useService('notification') / useService('dialog') (legacy alias) or usePlugin(NotificationPlugin/DialogPlugin); the alias start() returns the plugin instance so both styles share one state"
  note = "identity-bearing runtime surface: notification/dialog semantics are explicitly not part of shell_surface (shell owns only dialog framing); a replacement client must reproduce the service keys, add/close signatures and stacking so shipped modules keep working"
  evidence = ["addons/web/static/src/core/notifications/notification_plugin.js:24-101", "addons/web/static/src/core/dialog/dialog_plugin.js:29-132", "addons/web/static/src/core/ui/ui_plugin.js:208", "addons/web/static/src/core/overlay/overlay_plugin.js:70"]
}
```

```bnf
data onchange_result {
  level = must
  origin = "addons/web/models/models.py:2186"
  produced_by = "model.onchange(values, field_names, fields_spec) via /web/dataset/call_kw/<model>/onchange; onchange_batch for a batch of new records"
  shape = {
    value   = "map<field_name, value> — changed field values in web_read format; x2many values are command lists to apply to the caller's field, not plain records"
    warning = "optional { title, message, type } — type is 'dialog' by default; multiple onchange warnings concatenate into one dialog"
  }
  empty_result = "an empty dict means no field changed; the client applies nothing"
  first_call = "when field_names is empty the backend adds defaults and returns every field in fields_spec; used when creating from scratch"
  domain_note = "domain is NOT a return key of onchange in the registered baseline; field domains are carried by field_metadata / dynamic_expression, not by the onchange result"
  evidence = ["addons/web/models/models.py:2186-2242", "addons/web/models/models.py:2384-2403", "addons/web/models/models.py:2174-2184", "addons/web/static/src/model/relational_model/relational_model.js:830-858"]
}
```

```bnf
data orm_crud_payload {
  level = must
  origin = "addons/web/static/src/core/orm_plugin.js:120"
  transport = "every CRUD call is an ORM.call(model, method, args, kwargs) to /web/dataset/call_kw/<model>/<method>; context is merged from user.context and kwargs.context"
  methods = {
    create   = "create(model, records) -> created record id(s)"
    read     = "read(model, ids, fields) -> list of dicts; empty ids short-circuit to []"
    write    = "write(model, ids, data) -> bool"
    unlink   = "unlink(model, ids) -> bool; empty ids short-circuit to true"
    web_unlink = "webUnlink(model, ids) -> bool; client-confirmed delete with non-deletable recovery"
    web_save = "webSave(model, ids, data, spec) -> list of websaved dicts; create on empty recordset else write"
    web_save_multi = "webSaveMulti(model, ids, data_list, spec) -> list of websaved dicts"
    web_read = "webRead(model, ids, spec) -> list of dicts; nested relational fields via spec.fields"
    web_search_read = "webSearchRead(model, domain, kwargs) -> { records, length }"
    web_read_group = "webReadGroup(model, domain, groupby, aggregates, kwargs) -> { groups, length }"
  }
  server_origin = "web.models.web_save / web_save_multi / web_unlink / web_read / web_read_group; dataset.DataSet.call_kw / call_button is the RPC entry"
  evidence = ["addons/web/static/src/core/orm_plugin.js:120-139", "addons/web/static/src/core/orm_plugin.js:147-167", "addons/web/static/src/core/orm_plugin.js:265-322", "addons/web/static/src/core/orm_plugin.js:348-394", "addons/web/controllers/dataset.py:28-41", "addons/web/models/models.py:192-232", "addons/web/models/models.py:315-374", "addons/web/models/models.py:567-626"]
}
```

```bnf
data relation_label {
  level = must
  origin = "odoo/orm/models.py:1503"
  produced_by = "display_name computed field; name_create and name_search RPCs; no name_get method exists in the registered baseline"
  methods = {
    display_name = "compute from _rec_name via convert_to_display_name; falls back to '<model>,<id>' when no _rec_name"
    name_create  = "create({_rec_name: name}) -> (id, display_name) pair"
    name_search  = "name_search(name, domain, operator, limit=100) -> list of (id, display_name) pairs"
    web_read     = "read display_name for known ids -> list of dicts"
  }
  pair_shape = "(id, display_name) — a 2-tuple; used as the canonical relational label value on the client"
  evidence = ["odoo/orm/models.py:1503-1518", "odoo/orm/models.py:1574-1589", "odoo/orm/models.py:1591-1622", "addons/web/static/src/model/relational_model/record.js:579-645"]
}
```

```bnf
data translation_payload {
  level = boundary
  origin = "addons/web/controllers/webclient.py:50"
  produced_by = "/web/webclient/translations(hash, mods, lang) — HTTP GET returning JSON; bootstrap_translations is the PO-derived companion"
  shape = {
    lang = "string|null — requested language code, null when not installed"
    hash = "string — translation revision; an identical hash means no modules payload is returned"
    modules = "map<addon, { messages: list<{ id, string }> }> — translation terms per module; present only when hash differs"
    lang_parameters = "map — date_format, time_format, decimal_point, thousands_sep, direction, grouping, week_start; present only when hash differs"
    multi_lang = "bool — whether more than one language is installed; present only when hash differs"
  }
  conditional = "when the client sends a matching hash, only lang and hash are returned and the cached payload is reused"
  note = "boundary datum: i18n/l10n delivery is adjacent to the declared non-goals (chrome/module loader); it is recorded as data so the client interpretation contract can name it, not as a hard view obligation"
  evidence = ["addons/web/controllers/webclient.py:50-89", "addons/web/controllers/webclient.py:22-47", "addons/web/static/src/core/l10n/localization_plugin.js:74-149"]
}
```

```bnf
data call_button_result {
  level = must
  origin = "addons/web/controllers/dataset.py:34"
  produced_by = "/web/dataset/call_button/<model>/<method> — invokes an object button method and normalises its return"
  request = {
    model  = "string — target model"
    method = "string — button method name"
    args   = "list — positional arguments, typically the record ids"
    kwargs = "map — keyword arguments carrying the context"
  }
  shape = {
    result = "a clean_action dict when the method returns a dict with a non-empty 'type', otherwise False"
  }
  note = "an empty-string type is treated as no action; a non-dict return such as None is likewise no action"
  evidence = ["addons/web/controllers/dataset.py:34-41", "addons/web/static/src/webclient/actions/action_plugin.js:1627-1640"]
}
```

```bnf
data access_query_result {
  level = must
  origin = "addons/web/static/src/core/user.js:118"
  produced_by = "res.users.has_group and <model>.has_access via /web/dataset/call_kw/<model>/<method> — runtime capability queries"
  queries = {
    has_group  = "rpc('/web/dataset/call_kw/res.users/has_group', { model:'res.users', method:'has_group', args:[userId, group], kwargs:{context} }) -> bool"
    has_access = "rpc('/web/dataset/call_kw/<model>/has_access', { model, method:'has_access', args:[ids, operation], kwargs:{context} }) -> bool"
  }
  caching = "both are disk-cached; has_group is keyed by group xmlid, has_access by JSON.stringify([model, operation, ids])"
  seeds = "has_group is pre-seeded from session flags — isInternalUser -> base.group_user, isSystem -> base.group_system, isAdmin -> base.group_erp_manager, isPublic -> base.group_public — plus every session_info.groups entry"
  note = "session flags and groups are snapshots; these queries are the runtime extension that gates views and controls, e.g. base.group_allow_export gates export"
  evidence = ["addons/web/static/src/core/user.js:118-165", "addons/web/static/src/views/list/list_controller.js:106", "addons/web/models/ir_http.py:87-147"]
}
```

```bnf
data export_payload {
  level = boundary
  origin = "addons/web/controllers/export.py:292"
  produced_by = "/web/export/formats, /web/export/get_fields(model, domain, ...), /web/export/namelist(model, export_id) — export UI metadata"
  shape = {
    formats  = "list<{ tag, label, error? }> — valid export formats; tag in {xlsx, csv}; error is set when xlsxwriter is missing"
    fields   = "list<{ id, string, value, children, field_type, required, relation_field, default_export, translate, params? }> — ordered, hierarchical exportable field tree"
    namelist = "{ fields: list, export_languages: list<string> } — a saved export definition expanded to field info and active language codes"
  }
  note = "boundary datum: export is a tool action adjacent to the declared non-goals; activeActions.exportXlsx gates its visibility and this payload supplies the selection tree, but it is not a view-rendering contract"
  evidence = ["addons/web/controllers/export.py:292-307", "addons/web/controllers/export.py:309-385", "addons/web/controllers/export.py:387-393"]
}
```

```bnf
data currency_rate_payload {
  level = boundary
  origin = "addons/web/static/src/core/currency.js:17"
  produced_by = "res.currency.read via /web/dataset/call_kw/res.currency/read — rates for the currencies named in session_info.currencies"
  request = {
    ids     = "list<int> — currency ids taken from session.currencies"
    fields  = "[inverse_rate, rate_date]"
    context = "map — to_currency set to the active company currency"
  }
  shape = {
    record = "{ id, inverse_rate, rate_date } per currency"
    rates  = "client map<currencyId, { rate: inverse_rate, date: parseDate(rate_date) }>"
  }
  caching = "disk cache with update:'once'; a changed result reassigns the rates map"
  note = "boundary datum: session.currencies supplies the static currency records (consumed and deleted from session by currency.js); this read supplies the dynamic rate table used by monetary fields"
  evidence = ["addons/web/static/src/core/currency.js:9-58", "addons/web/models/ir_http.py:87-147"]
}
```

```bnf
data domain_validation_result {
  level = boundary
  origin = "addons/web/controllers/domain.py:11"
  produced_by = "/web/domain/validate(model, domain) — parses a domain and checks it can search the given model"
  shape = {
    result = "true when Domain(domain).validate(Model.sudo()) succeeds; false on ValueError/TypeError; ValidationError when the model is invalid"
  }
  note = "boundary datum: a validation probe rather than a view-rendering input; recorded so the contract can name the client's domain-authoring validation channel"
  evidence = ["addons/web/controllers/domain.py:11-24"]
}
```

```bnf
data field_translation_payload {
  level = boundary
  origin = "addons/web/controllers/webclient.py:147"
  produced_by = "/web/translations/get_translation_for_field and /web/translations/save_translation_for_field — per-field translation editor payload"
  request = {
    res_model   = "string — record model"
    field_name  = "string — translated field"
    res_id      = "int — record id"
    target_lang = "optional string — preferred language; falls back to the first non-base active language"
    changes     = "map<lang, value> — save side only"
  }
  shape = {
    languages        = "map<code, { name, direction, code, is_base }> — active languages"
    translation_mode = "enum(text, html, structured_html, xml) — decides how terms are displayed and edited"
    target_lang      = "string — resolved target language"
    terms            = "list<dict> — present for text/html modes (get_field_translations)"
    xml_values       = "map<lang, value> — present for xml/structured_html modes"
  }
  note = "boundary datum: an extension of translation_payload into field-level editing; adjacent to the declared non-goals, recorded but not a hard view obligation"
  evidence = ["addons/web/controllers/webclient.py:147-201", "addons/web/controllers/webclient.py:203-214"]
}
```

### 13.5 Shell-Replacement Data

```bnf
data shell_surface {
  level = must
  origin = "the replaceable presentation shell around the client runtime"
  shape = {
    chrome     = "top bar, navigation menu, app switcher, systray, status and branding frame"
    layout     = "placement and visual arrangement of the shell around view/action content, including view presentation (the visual appearance of form/list/kanban and other rendered view content); this visual layer is replaceable here"
    dialog_framing = "the visual frame of dialogs; not the dialog service contract or action semantics"
    theming    = "colors, typography and iconography applied to the shell"
  }
  boundary = "only the surface above is replaceable; view presentation (form/list/kanban visual appearance) belongs to shell_surface.layout, while the view stack behind it — view/field rendering semantics, the View/WithSearch/Controller/Renderer classes, js_class registry keys, descriptor props chains and patch targets — is runtime substrate or replaceable middle, not shell; action dispatch, dialog/notification semantics and the runtime substrate are likewise not part of the shell surface"
  note = "a desktop client may host this surface in a webview (Electron/Tauri); the host window is outside the contract and does not change the substrate rules"
  specification = "doc/odoo-webclient-shell-spec.md carries the shell surface contract, boundary, evidence and acceptance gates"
  evidence = ["addons/web/static/src/webclient/user_menu/user_menu.js:17", "addons/web/static/src/webclient/switch_company_menu/switch_company_menu.js:189", "addons/web/static/src/webclient/actions/action_dialog.js:9"]
}
```

```bnf
data runtime_substrate {
  level = must
  origin = "the client runtime whose contract identity must be preserved verbatim when the shell is replaced; the framework realizing it is an engineering choice"
  shape = {
    owl         = "the @odoo/owl component-model contract: exported Component symbol, reactivity and template compilation semantics; these are addressing points, not a mandate to use the OWL framework"
    registry    = "the registry category system (views, fields, actions, action_handlers, services, view_widgets, ...) and its validation rules"
    patch_tool  = "@web/core/utils/patch used to modify an existing class in place"
    services    = "the service container and registered service identities consumed via useService"
    qweb_compiler = "the QWeb-to-OWL compiler and its directive whitelist"
    orm_plugin  = "the relational-model ORM plugin that realizes the data contract"
    view_field_classes = "Odoo's own view and field classes, kept loaded and identity-stable"
  }
  rule = "none of these may be replaced, removed or re-identified when only the shell is replaced; a changed class identity silently breaks patch-based extensions"
  implementation = "framework-neutral under no_engineering and specification_goal: a non-OWL framework may realize these substrate components if the contracted addressing points, signatures and identity relations keep holding; the OWL implementation recorded in the baseline is evidence, not a requirement"
  evidence = ["addons/web/static/src/core/registry.js:60", "addons/web/static/src/core/registry.js:205", "addons/web/static/src/core/utils/patch.js:71", "addons/web/static/src/views/view.js:94-101", "addons/web/static/src/views/fields/field.js:115-136", "addons/web/static/src/webclient/actions/action_plugin.js:67-68"]
}
```

```bnf
data extension_mount {
  level = must
  origin = "the two ways Odoo modules attach UX extensions, both sourced from shipped bundle code"
  shape = {
    append_mount  = "registry.category(kind).add(name, impl): contributes a new key without replacing an existing class (views, fields, view_widgets, services, actions)"
    modify_mount  = "patch(ImportedClass.prototype, ...): modifies a class in place; requires the imported class identity to be the one actually rendered"
  }
  examples = {
    append = ["registry.category('views').add('sale_onboarding_list', ...)", "registry.category('fields').add('labeled_float_field', ...)", "registry.category('view_widgets').add('discount_menu', ...)", "registry.category('services').add('portal.chatter', ...)"]
    modify = ["patch(AttendeeCalendarController.prototype, ...)", "patch(SaleOrderLineProductField.prototype, ...)", "patch(Chatter.prototype, ...)"]
  }
  evidence = ["addons/web/static/src/webclient/actions/client_actions.js:26", "addons/sale/static/src/js/labeled_float_field/labeled_float_field.js:24", "addons/sale/static/src/js/discount_menu_widget.js:37", "addons/portal/static/src/chatter/portal/portal_chatter_service.js:83", "addons/google_calendar/static/src/views/google_calendar/google_calendar_controller.js:2-10", "addons/sale/static/src/js/sale_product_field/sale_product_field.js:115", "addons/portal/static/src/chatter/portal/chatter_patch.js:8"]
}
```

```bnf
data runtime_interface {
  level = must
  origin = "the callable surface each runtime_substrate component must expose, witnessed by the module code that consumes it"
  shape = {
    owl     = "Component base class with reactivity (proxy/signal) and lifecycle hooks (useProps, onMounted, onWillStart); module classes import these symbols from @odoo/owl"
    registry = "category(name) returning a category with add(key, value, {force, sequence}), get(key, defaultValue), addValidation(schema) and an UPDATE event fired on mutation"
    patch   = "patch(objToPatch, extension) from @web/core/utils/patch, applied to a prototype or class object"
    services = "the services Resource (OWL 3 Resource/Plugin, validated with t.constructor(Plugin)); service instances are reached by useService(name) reading env.services"
    qweb_compiler = "the QWeb-to-OWL compiler with an open directive whitelist (data.qweb_directive_set) and t-name template collection"
    orm     = "the orm service registered in category('services') exposing the async method set call/create/nameGet/read/formattedReadGroup/webReadGroup/search/searchRead/unlink/webResequence/webSearchRead/write"
  }
  boundary = "this contracts the exposed call signatures and resolution rules at the registered-baseline; the internal implementation of each component remains an engineering choice under no_engineering"
  note = "nameGet here is a client-side orm service method; it is distinct from the backend name_get method that data.relation_label records as absent in the registered baseline"
  evidence = ["addons/web/static/src/webclient/webclient.js:1", "addons/web/static/src/views/graph/graph_controller.js:11", "addons/web/static/src/core/registry.js:95", "addons/web/static/src/core/registry.js:122", "addons/web/static/src/core/registry.js:186", "addons/web/static/src/core/registry.js:193", "addons/web/static/src/core/utils/patch.js:71", "addons/web/static/src/core/services.js:1-8", "addons/web/static/src/core/utils/hooks.js:157-163", "addons/web/static/src/core/orm_plugin.js:413-433"]
}
```

```bnf
data runtime_identity {
  level = must
  origin = "the identity surface by which module bundle code addresses runtime components"
  shape = {
    module_path = "the import path and exported symbol name (e.g. @odoo/owl Component, @web/core/utils/patch patch) must resolve to the same symbol"
    registry_key = "a (category name, entry key) pair must address the same entry; category('views').get(key) and category('services') lookups must remain stable"
    class_identity = "an imported class object must be identical to the object later rendered and patched; identity is object reference, not name or shape"
    service_identity = "a service name passed to useService must resolve to the same service instance registered in the services Resource"
  }
  rule = "identity is decided by reference at each addressing point: a rename, a re-export under a different symbol, an entry moved to another category, or a replaced class object breaks module code even when an equivalent implementation exists"
  evidence = ["addons/web/static/src/core/registry.js:95", "addons/web/static/src/core/registry.js:122", "addons/web/static/src/core/registry.js:186", "addons/web/static/src/core/utils/patch.js:71", "addons/web/static/src/core/utils/hooks.js:157-163", "addons/web/static/src/views/fields/field.js:115-136"]
}
```

```bnf
data runtime_lifecycle {
  level = should
  origin = "the time-ordered stages at which module code touches the runtime, from bundle evaluation to rendering"
  shape = {
    load    = "bundle code is evaluated and imports resolve to runtime symbols (layer 6 data.runtime_identity.module_path)"
    register = "module code calls registry.category(kind).add(...) to contribute append_mount entries before the registry is consumed"
    consume = "components call useService/usePlugin and registry.get to obtain instances during setup and rendering"
    mutate  = "patch() rewrites a class prototype after import but before the patched class is instantiated"
  }
  note = "level should: the stages are a conformance aid for ordering checks, not a hard invariant that fixes internal startup mechanics (no_engineering)"
  evidence = ["addons/web/static/src/core/registry.js:77", "addons/web/static/src/core/utils/patch.js:71", "addons/web/static/src/core/utils/hooks.js:157-163", "addons/web/static/src/core/orm_plugin.js:413-433"]
}
```

```bnf
data module_substrate {
  level = must
  origin = "the modularity layer shipped module bundle code addresses by identity; it is reused, not replaced"
  shape = {
    asset_bundles = "ir.asset include/prepend/append/replace, bundle compilation and the odoo.define wrapper decide which module code is evaluated and in which order"
    module_loader = "odoo.define/odoo.loader, dependency-ordered jobs and the module-started event"
    registry = "category(name), add/get/addValidation, sequence and UPDATE as addressing points for append_mount"
    patch_tool = "@web/core/utils/patch as the addressing point for modify_mount"
    services_resource = "the services Resource and useService(name) as service addressing points"
    template_hooks = "getTemplate/registerTemplate/registerTemplateExtension and the QWeb compiler directive whitelist as template addressing points"
    lifecycle = "load -> register -> consume -> mutate ordering at the addressing points"
  }
  rule = "every entry is identity-referenced by shipped module bundle code; it must be reused as addressing points, while its framework realization stays free under specification_goal and no_engineering"
  specification = "doc/odoo-webclient-modular-spec.md carries the modularity layer contract, addressing-point inventory, lifecycle and acceptance gates"
  evidence = ["addons/web/__manifest__.py:141-145", "addons/web/static/src/module_loader.js:47-70", "addons/web/static/src/module_loader.js:217-248", "addons/web/static/src/core/registry.js:60-205", "addons/web/static/src/core/utils/patch.js:71", "addons/web/static/src/core/services.js:1-10", "addons/web/static/src/core/utils/hooks.js:157-175", "addons/web/static/src/core/templates.js:38-77", "addons/web/static/src/core/templates.js:143-229", "odoo/tools/js_transpiler.py:98-106"]
}
```

```bnf
data asset_bundle_contract {
  level = must
  origin = "the asset-bundle surface that decides which shipped module code is evaluated and in what order; it is a module_substrate addressing point and is reused, not replaced"
  shape = {
    declaration = "a bundle is declared as an ordered directive list in an Odoo manifest; ir.asset resolves include/prepend/append/replace over addon paths; a bundle name is a two-part <addon>.<name> token"
    compilation = "assetsbundle compiles the resolved directive list into a flat css/js file set; a nested include is expanded recursively before the outer bundle's own entries"
    serving = "the compiled set is served at /web/bundle/<name> with session.bundle_params appended as query parameters; getBundle(name) keys on the bundle name, returns cssLibs/jsLibs and caches the promise in globalCache"
    failure = "a failed fetch deletes the cache entry and throws AssetsLoadingError with the failing URL; retries are count 3, base delay 5000ms, extra delay 2500ms at the registered baseline"
    lazy_loading = "loadBundle(name, options) accepts only a string bundle name, loads css and js under options.css / options.js (default true) and resolves on Promise.all of the loaded targets"
    bootstrap = "the page entry calls one asset-bundle entry whose main module invokes startWebClient(WebClient); main.js is a replaceable seam within the bundle, not a second loader protocol"
  }
  rule = "every observable above is contracted: directive order, recursive include, bundle_params propagation, cache-by-name, css/js split, named failure and the single-entry bootstrap; a conforming client must preserve them so shipped module code is evaluated with the same set and order, while framework realization stays free under specification_goal and no_engineering"
  immutable_identity = "the bundle name, the directive vocabulary and the /web/bundle/<name> addressing point are substrate identity; re-identifying them changes which module code runs and is not a compatible implementation"
  specification = "doc/odoo-webclient-modular-spec.md §3 and doc/odoo-webclient-native-spec.md §4 carry the evidence and addressing-point inventory"
  evidence = ["addons/web/__manifest__.py:141-145", "addons/web/controllers/home.py:49-105", "addons/web/static/src/main.js:1-10", "odoo/addons/base/models/ir_asset.py:111-112,146,181-183,203-205", "odoo/addons/base/models/assetsbundle.py:351-380,426-465,467-520", "odoo/tools/js_transpiler.py:98-106", "addons/web/static/src/core/assets.js:95-143,156-178,204-208"]
}
```

```bnf
data module_loader_contract {
  level = must
  origin = "the odoo.define / odoo.loader module system that evaluates transpiled module code and exposes it by name; it is a module_substrate addressing point and is reused, not replaced"
  shape = {
    define_signature = "define(name, deps, factory, lazy = false) requires a string name, an array-of-strings deps and a function factory; a wrong type throws; a duplicate name is ignored without overwriting the first registration"
    registration = "a non-lazy module is queued with addJob immediately; a lazy module is queued only when requested; factories are stored keyed by name with their deps and ignoreMissingDeps flag"
    dependency_order = "startModules drains findJob until no job remains; a factory runs only after its dependencies are ready; findErrors detects dependency cycles and missing dependencies"
    execution = "startModule deletes the job, calls the factory with require bound to the loader, records the result in modules and dispatches a module-started CustomEvent with detail.moduleName and detail.module"
    failure = "a factory throw adds the name to the failed set and rethrows an Error while loading <name>; reportErrors surfaces the failure set; odoo.loader.failed is the observable failure surface"
    export = "odoo.define is loader.define.bind(loader) and odoo.loader is the loader instance; both are global addressing points consumed by shipped module code"
  }
  rule = "every observable above is contracted: signature and type errors, duplicate-name rule, dependency-ready ordering, module-started event, failed set and the two global exports; a conforming client must preserve them so shipped module code resolves and runs with the same identity, while framework realization stays free"
  immutable_identity = "module names, the define signature, the module-started event and the odoo.define / odoo.loader globals are substrate identity; a look-alike loader registered under a different symbol or with different ordering is not compatible even if the code executes"
  specification = "doc/odoo-webclient-modular-spec.md §3 and doc/odoo-webclient-native-spec.md §4 carry the evidence and addressing-point inventory"
  evidence = ["addons/web/static/src/module_loader.js:47-70,70-90,217-248", "odoo/tools/js_transpiler.py:98-106"]
}
```

```bnf
data replaceable_runtime_middle {
  level = must
  origin = "the runtime part between data.module_substrate and LAYER 5 shell_surface"
  shape = {
    env_services = "env/service instances, session capabilities and service consumption by components"
    action_dispatch = "doAction/doActionButton, controller stacks, breadcrumbs, target modes and client actions"
    router_state = "router.current, stateToUrl/urlToState, makeState/loadState and URL sharing"
    view_chain = "view service/get_views, view descriptors, View/Controller/Renderer and props chains"
    field_chain = "fields, Record, formatters, widget resolution and field value rendering"
    search_chain = "search model config, items, facets, panels, favorites and menu dispatch"
    template_chain = "arch compilation, form/card/QWeb templates and directive interpretation"
    dialog_and_events = "dialog/notification/error/command services and cross-module bus events"
    orm_payloads = "orm service calls, CRUD/onchange/access/relation/aggregate payloads"
    menu_i18n = "menu payload, translations and company/session switches"
  }
  rule = "this middle may be implemented with another technology only when its ENTIRE observable contract (LAYER 1-4 data/semantic/behavior/polymorph, LAYER 6 runtime surface, dual extension mounts and conformance gates) is specified and honored; identity-referenced addressing points belong to module_substrate, not here"
  specification = "doc/odoo-webclient-runtime-spec.md carries the chapter-by-chapter contract, evidence anchors and gate inventory for every facet in shape; its section 11 specifies the K01-K39 extension-grading contract (L1/L2/L3 levels, acceptance surface and conformance gate) merged from the retired extension-spec, and the entrance doc/odoo-webclient-native-spec.md section 13.1 carries the full module expansion-surface inventory"
  evidence = ["addons/web/static/src/webclient/actions/action_plugin.js:154-190", "addons/web/static/src/core/browser/router.js:10-12", "addons/web/static/src/views/view_service.js:45-125", "addons/web/static/src/views/view.js:206-250", "addons/web/static/src/views/fields/field.js:115-136", "addons/web/static/src/core/dialog/dialog_plugin.js:29-132"]
}
```

```bnf
data patch_target_identity {
  level = must
  origin = "the identity surface a non-OWL middle must provide so modify_mount extensions still work"
  shape = {
    import_symbol = "the symbol imported by module code resolves to an object that can be patched"
    patched_object = "patch(Class.prototype, ...) modifies the same object that is later instantiated and rendered"
    class_identity = "view/field/controller classes keep their addressing identity even when their implementation is re-hosted"
    service_identity = "service instances addressed by useService keep their addressing identity"
  }
  rule = "a look-alike implementation registered under a new key does not satisfy modify_mount: the patched object must be the rendered object; a replaced, removed or re-identified target silently severs module patches"
  baseline_gap = "physically removing Odoo's own view/field classes leaves no patch target; that route is registered as an L3 boundary in doc/webclient-next-spec.md section 1.8, not as full compatibility"
  evidence = ["addons/web/static/src/core/utils/patch.js:71", "addons/web/static/src/views/fields/field.js:115-136", "addons/web/static/src/views/view.js:94-101", "addons/google_calendar/static/src/views/google_calendar/google_calendar_controller.js:2-10", "addons/sale/static/src/js/sale_product_field/sale_product_field.js:115-134"]
}
```
