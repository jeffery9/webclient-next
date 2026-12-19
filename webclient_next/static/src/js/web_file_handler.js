/** @odoo-module alias=@web/views/fields/file_handler default=false **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 file upload control used by mail and other native Odoo components.
// Native `web/static/src/views/**/*` is removed from the replacement shell
// bundle, so this module restores the import contract that Odoo components
// rely on: a FileUploader component with the `web.FileUploader` template.
import { Component, proxy, signal, t, useProps } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { useService } from "@web/core/utils/hooks";
import { checkFileSize } from "@web/core/utils/files";
import { getDataURLFromFile } from "@web/core/utils/urls";

export class FileUploader extends Component {
    static template = "web.FileUploader";

    props = useProps({
        onClick: t.function().optional(),
        onUploaded: t.function(),
        onUploadComplete: t.function().optional(),
        multiUpload: t.boolean().optional(),
        checkSize: t.boolean().optional(true),
        inputName: t.string().optional(),
        fileUploadClass: t.string().optional(),
        acceptedFileExtensions: t.string().optional(),
        showUploadingText: t.boolean().optional(true),
        allowedMIMETypes: t.string().optional(),
    });

    fileInputRef = signal.ref();

    setup() {
        this.notification = useService("notification");
        this.state = proxy({
            isUploading: false,
        });
    }

    validFileType(file) {
        const allowed = this.props.allowedMIMETypes;
        if (!allowed || allowed.includes(file.type)) {
            return true;
        }
        this.notification.add(
            _t("Oops! '%(fileName)s' didn’t upload since its format isn’t allowed.", {
                fileName: file.name,
            }),
            { type: "danger" }
        );
        return false;
    }

    async onFileChange(ev) {
        const target = ev.target;
        const files = [...target.files].filter((file) => this.validFileType(file));
        if (!files.length) {
            return;
        }
        for (const file of files) {
            if (this.props.checkSize && !checkFileSize(file.size, this.notification)) {
                return null;
            }
            this.state.isUploading = true;
            const data = await getDataURLFromFile(file);
            if (!file.size) {
                console.warn(`Error while uploading file : ${file.name}`);
                this.notification.add(_t("There was a problem while uploading your file."), {
                    type: "danger",
                });
            }
            try {
                await this.props.onUploaded({
                    name: file.name,
                    size: file.size,
                    type: file.type,
                    data: data.split(",")[1],
                    objectUrl: file.type === "application/pdf" ? URL.createObjectURL(file) : null,
                });
            } finally {
                this.state.isUploading = false;
            }
        }
        target.value = null;
        if (this.props.multiUpload && this.props.onUploadComplete) {
            this.props.onUploadComplete({});
        }
    }

    async onSelectFileButtonClick(ev) {
        if (this.props.onClick) {
            const ok = await this.props.onClick(ev);
            if (ok !== undefined && !ok) {
                return;
            }
        }
        this.fileInputRef()?.click();
    }
}
