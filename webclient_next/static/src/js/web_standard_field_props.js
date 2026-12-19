/** @odoo-module alias=@web/views/fields/standard_field_props default=false **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Shell host contract for the removed native field base props module. Business
// field widgets extend these props through `useProps`; only the contract shape
// is restored here (the shell's own form adapter supplies the values).
import { t } from "@odoo/owl";

export const standardFieldProps = {
    id: t.string().optional(),
    name: t.string(),
    readonly: t.boolean().optional(),
    record: t.object(),
};
