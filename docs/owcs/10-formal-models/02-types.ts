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
