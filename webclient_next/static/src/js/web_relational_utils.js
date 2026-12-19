/** @odoo-module alias=@web/views/fields/relational_utils default=false **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Relational field helpers used by native business components (mail recipients,
// activity popovers, x2many widgets). Native `web/static/src/views/**/*` is
// removed from the replacement shell bundle; this module restores the public
// contract those components import on top of WebClient Next's own dialogs and
// services without copying the removed native implementation.
import { Component, onWillStart, onWillUpdateProps, proxy, t, useProps } from "@odoo/owl";
import { AutoComplete } from "@web/core/autocomplete/autocomplete";
import { Dialog } from "@web/core/dialog/dialog";
import { _t } from "@web/core/l10n/translation";
import { evaluateBooleanExpr } from "@web/core/py_js/py";
import { useOwnedDialogs, useService } from "@web/core/utils/hooks";

class NativeSelectCreateDialog extends Component {
    static template = "webclient_next.SelectCreateDialog";
    static components = { Dialog };
    props = useProps({
        close: t.function(),
        title: t.string().optional(""),
        resModel: t.string(),
        domain: t.array().optional([]),
        context: t.object().optional({}),
        multiSelect: t.boolean().optional(false),
        canCreate: t.boolean().optional(false),
        onSelected: t.function(),
        onCreate: t.function().optional(),
    });

    setup() {
        this.orm = useService("orm");
        this.state = proxy({
            loading: true,
            records: [],
            selected: [],
            error: "",
        });
        onWillStart(() => this.search(""));
    }

    async search(term) {
        this.state.loading = true;
        this.state.error = "";
        try {
            const domain = [...this.props.domain];
            if (term) {
                domain.push(["display_name", "ilike", term]);
            }
            const records = await this.orm.searchRead(this.props.resModel, domain, ["display_name"], {
                limit: 80,
                context: this.props.context,
            });
            this.state.records = Array.isArray(records) ? records : [];
        } catch (error) {
            this.state.records = [];
            this.state.error = error?.data?.message || String(error);
        } finally {
            this.state.loading = false;
        }
    }

    onSearchInput(ev) {
        void this.search(ev.target.value);
    }

    isSelected(id) {
        return this.state.selected.includes(id);
    }

    toggle(record) {
        if (!this.props.multiSelect) {
            this.state.selected = [record.id];
            return;
        }
        const index = this.state.selected.indexOf(record.id);
        if (index >= 0) {
            this.state.selected.splice(index, 1);
        } else {
            this.state.selected.push(record.id);
        }
    }

    async onSelect() {
        if (!this.state.selected.length) return;
        const ids = [...this.state.selected];
        await this.props.onSelected(this.props.multiSelect ? ids : ids[0]);
        this.props.close();
    }

    onCreate() {
        if (this.props.onCreate) {
            this.props.onCreate();
        }
        this.props.close();
    }
}

export function useSelectCreate({ resModel, activeActions = {}, onSelected, onCreateEdit, onUnselect }) {
    const addDialog = useOwnedDialogs();
    return function selectCreate({ domain, context, filters, title } = {}) {
        const extra = (filters || []).flatMap((filter) => filter?.domain || []);
        addDialog(NativeSelectCreateDialog, {
            title: title || _t("Select records"),
            resModel,
            domain: [...(domain || []), ...extra],
            context: context || {},
            multiSelect: "link" in activeActions ? Boolean(activeActions.link) : false,
            canCreate: Boolean(activeActions.create),
            onSelected,
            onCreate: onCreateEdit ? () => onCreateEdit({ context }) : null,
            onUnselect,
        });
    };
}

export function useActiveActions({
    fieldType,
    subViewActiveActions = {},
    crudOptions = {},
    getEvalParams = () => ({}),
} = {}) {
    const props = useProps();
    const isMany2Many = fieldType === "many2many";

    const compute = ({ evalContext = {}, readonly = true } = {}) => {
        const result = { type: fieldType, onDelete: null };
        const evalAction = (name) => {
            const action = crudOptions[name];
            if (action === undefined || action === null) return true;
            if (!action) return false;
            try {
                return Boolean(evaluateBooleanExpr(String(action), evalContext));
            } catch {
                return Boolean(action);
            }
        };
        result.create = !readonly && evalAction("create");
        result.createEdit = !readonly && result.create && Boolean(crudOptions.createEdit);
        result.edit = crudOptions.edit;
        result.delete = !readonly && evalAction("delete");
        result.write = (isMany2Many || !readonly) && evalAction("write");
        if (isMany2Many) {
            result.link = !readonly && evalAction("link");
            result.unlink = !readonly && evalAction("unlink");
        }
        if (result.unlink || (!isMany2Many && result.delete)) {
            result.onDelete = crudOptions.onDelete || null;
        }
        for (const name of [
            "create",
            "createEdit",
            "delete",
            "write",
            "link",
            "unlink",
        ]) {
            if (name in subViewActiveActions) {
                result[name] = Boolean(result[name] && subViewActiveActions[name]);
            }
        }
        return result;
    };

    const activeActions = compute(getEvalParams(props));
    onWillUpdateProps((nextProps) => {
        Object.assign(activeActions, compute(getEvalParams(nextProps)));
    });
    return activeActions;
}

export function useSpecialData(loadFn) {
    const props = useProps();
    const orm = useService("orm");
    const result = proxy({ data: {} });
    onWillStart(async () => {
        const data = await loadFn(orm, props);
        result.data = data && typeof data === "object" ? data : {};
    });
    return result;
}

export const many2XAutocompleteProps = {
    activeActions: t.object(),
    autoSelect: t.boolean().optional(),
    autofocus: t.boolean().optional(),
    context: t.object().optional({}),
    createAction: t.function().optional(),
    dropdown: t.boolean().optional(true),
    fieldString: t.string(),
    getDomain: t.function(),
    id: t.string().optional(),
    isToMany: t.boolean().optional(),
    nameCreateField: t.string().optional("name"),
    otherSources: t.array().optional([]),
    placeholder: t.string().optional(),
    quickCreate: t.or([t.function(), t.literal(null)]).optional(null),
    resModel: t.string(),
    searchLimit: t.number().optional(7),
    searchMoreLabel: t.string().optional(),
    searchMoreLimit: t.number().optional(1000),
    searchThreshold: t.number().optional(0),
    preventMemoization: t.boolean().optional(),
    setInputFloats: t.function().optional(() => () => {}),
    slots: t.any().optional(),
    specification: t.object().optional({}),
    update: t.function(),
    value: t.string().optional(""),
};

export class Many2XAutocomplete extends Component {
    static template = "webclient_next.Many2XAutocomplete";
    static components = { AutoComplete };
    props = useProps(many2XAutocompleteProps);

    setup() {
        this.orm = useService("orm");
        this.selectCreate = useSelectCreate({
            resModel: this.props.resModel,
            activeActions: this.props.activeActions || {},
            onSelected: (resIds) => {
                const ids = Array.isArray(resIds) ? resIds : [resIds];
                return this.props.update(ids.map((id) => ({ id })));
            },
        });
    }

    get autoCompleteProps() {
        return {
            autocomplete: "off",
            autoSelect: this.props.autoSelect,
            autofocus: this.props.autofocus,
            dropdown: this.props.dropdown,
            id: this.props.id,
            placeholder: this.props.placeholder || "",
            sources: this.sources,
            value: this.props.value || "",
        };
    }

    get sources() {
        return [
            {
                placeholder: _t("Loading..."),
                options: (term) => this.searchOptions(term),
                optionSlot: "option",
            },
            ...(this.props.otherSources || []),
        ];
    }

    async searchOptions(term) {
        let records = [];
        const domain = this.props.getDomain ? this.props.getDomain() : [];
        try {
            records = await this.orm.call(this.props.resModel, "web_name_search", [], {
                name: term || "",
                operator: "ilike",
                domain,
                limit: this.props.searchLimit + 1,
                context: this.props.context || {},
                specification: { display_name: {}, ...this.props.specification },
            });
        } catch {
            records = [];
        }
        if (!Array.isArray(records)) {
            records = [];
        }
        const options = records.slice(0, this.props.searchLimit).map((record) => ({
            label: record.__formatted_display_name || record.display_name || _t("Unnamed"),
            data: { record },
            onSelect: () => this.props.update([record]),
        }));
        options.push({
            cssClass: "o_m2o_dropdown_option o_m2o_dropdown_option_search_more",
            label: this.props.searchMoreLabel || _t("Search more..."),
            onSelect: () =>
                this.selectCreate({
                    domain,
                    context: this.props.context || {},
                    title: _t("Search: %s", this.props.fieldString),
                }),
        });
        return options;
    }
}

class NativeOpenRecordDialog extends Component {
    static template = "webclient_next.OpenRecordDialog";
    static components = { Dialog };
    props = useProps({
        close: t.function(),
        resModel: t.string(),
        resId: t.any().optional(false),
        title: t.string().optional(""),
        context: t.object().optional({}),
        nameField: t.string().optional("name"),
        activeActions: t.object().optional({}),
        onRecordSaved: t.function().optional(),
        onRecordDiscarded: t.function().optional(),
    });

    setup() {
        this.orm = useService("orm");
        this.state = proxy({ loading: Boolean(this.props.resId), value: "", saving: false });
        onWillStart(async () => {
            if (!this.props.resId) return;
            try {
                const records = await this.orm.read(
                    this.props.resModel,
                    [this.props.resId],
                    [this.props.nameField]
                );
                this.state.value = records?.[0]?.[this.props.nameField] || "";
            } finally {
                this.state.loading = false;
            }
        });
    }

    onInput(ev) {
        this.state.value = ev.target.value;
    }

    async onSave() {
        if (this.state.saving) return;
        this.state.saving = true;
        try {
            let resId = this.props.resId;
            const values = { [this.props.nameField]: this.state.value };
            if (resId) {
                await this.orm.write(this.props.resModel, [resId], values, {
                    context: this.props.context,
                });
            } else {
                resId = await this.orm.create(this.props.resModel, [values], {
                    context: this.props.context,
                });
            }
            if (this.props.onRecordSaved) {
                await this.props.onRecordSaved({ resId });
            }
            this.props.close();
        } finally {
            this.state.saving = false;
        }
    }

    onDiscard() {
        if (this.props.onRecordDiscarded) {
            this.props.onRecordDiscarded();
        }
        this.props.close();
    }
}

export function useOpenMany2XRecord({
    resModel,
    onRecordSaved,
    onRecordDiscarded,
    fieldString,
    activeActions = {},
    isToMany,
    onClose = () => {},
    component = NativeOpenRecordDialog,
    size = "lg",
}) {
    const addDialog = useOwnedDialogs();
    return async function openDialog({ resId = false, forceModel = null, title, context } = {}) {
        const model = forceModel || resModel;
        let resolve = () => {};
        addDialog(
            component,
            {
                resModel: model,
                resId,
                title:
                    title ||
                    (resId
                        ? _t("Open: %s", fieldString || model)
                        : _t("Create %s", fieldString || model)),
                context: context || {},
                activeActions,
                onRecordSaved,
                onRecordDiscarded,
            },
            {
                size,
                onClose: () => {
                    resolve();
                    onClose(!resId);
                },
            }
        );
        return new Promise((_resolve) => {
            resolve = _resolve;
        });
    };
}

export const x2ManyFieldDialogProps = {
    archInfo: t.object().optional({}),
    close: t.function(),
    record: t.object(),
    addNew: t.function(),
    save: t.function(),
    title: t.string(),
    delete: t.any().optional(),
    deleteButtonLabel: t.any().optional(),
    config: t.object().optional({}),
    controls: t.array().optional([]),
};

export class X2ManyFieldDialog extends Component {
    static template = "webclient_next.X2ManyFieldDialog";
    static components = { Dialog };
    props = useProps(x2ManyFieldDialogProps);

    async onSave() {
        await this.props.save(this.props.record);
        this.props.close();
    }

    async onDelete() {
        if (this.props.delete) {
            await this.props.delete();
        }
        this.props.close();
    }
}

export function useAddInlineRecord({ addNew }) {
    let creatingRecord = false;
    return async function addInlineRecord({ context, editable } = {}) {
        if (creatingRecord) return;
        creatingRecord = true;
        try {
            await addNew({ context, mode: "edit", position: editable });
        } finally {
            creatingRecord = false;
        }
    };
}

export function useOpenX2ManyRecord({
    activeField = {},
    activeActions = {},
    getList,
    updateRecord,
    saveRecord,
    isMany2Many,
}) {
    const addDialog = useOwnedDialogs();
    return async function openRecord({ record, context, title, onClose } = {}) {
        const list = getList();
        const params = isMany2Many
            ? { mode: activeActions.write ? "edit" : "readonly" }
            : { context };
        let rec = record;
        if (!rec && list && typeof list.extendRecord === "function") {
            rec = await list.extendRecord(params, record);
        }
        if (!rec) return;
        addDialog(
            X2ManyFieldDialog,
            {
                archInfo: {},
                config: {},
                controls: [],
                record: rec,
                title:
                    title ||
                    (record
                        ? _t("Open: %s", activeField.string || "")
                        : _t("Create %s", activeField.string || "")),
                addNew: () => list.extendRecord(params),
                save: (r) => {
                    if (record && r.id === record.id && updateRecord) {
                        return updateRecord(r);
                    }
                    return saveRecord ? saveRecord(r) : r.save();
                },
                delete:
                    record && activeActions.onDelete
                        ? () => activeActions.onDelete(record)
                        : null,
                deleteButtonLabel: activeFieldsLabel(activeActions),
            },
            { onClose }
        );
    };
}

function activeFieldsLabel(activeActions) {
    return activeActions?.type === "one2many" ? _t("Delete") : _t("Remove");
}

export function useX2ManyCrud(getList, isMany2Many) {
    const saveRecord = isMany2Many
        ? async (object) => {
              const list = getList();
              if (Array.isArray(object)) {
                  return list.addAndRemove({ add: object });
              }
              await object.save({ reload: false });
              return list.linkTo(object.resId);
          }
        : async (record) => getList().validateExtendedRecord(record);

    const updateRecord = async (record) => {
        if (isMany2Many) {
            await record.save();
        }
        return getList().validateExtendedRecord(record);
    };

    const removeRecord = (record) => {
        const list = getList();
        if (isMany2Many) {
            return list.forget(record);
        }
        return list.delete(record);
    };

    return { saveRecord, updateRecord, removeRecord };
}
