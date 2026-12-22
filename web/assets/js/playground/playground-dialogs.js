// WorkSpec Studio dialogs: in-page replacements for the browser's alert(),
// confirm() and prompt(), plus a small form dialog for several values at once.
//
//   await UAWDialogs.alert('Could not read the file.');
//   if (await UAWDialogs.confirm('Delete this layer?', { confirmLabel: 'Delete', danger: true })) { ... }
//   const name = await UAWDialogs.prompt('Layer name', { value: 'Layer 1' });   // string, or null if cancelled
//   const values = await UAWDialogs.form({ title, fields: [{ name, label, type, value, options }] });  // object, or null
//
// Dialogs open one at a time; a second request waits for the first to close.
(function () {
    'use strict';

    let queue = Promise.resolve();
    let fieldCounter = 0;

    function element(tag, attributes = {}, children = []) {
        const node = document.createElement(tag);
        Object.entries(attributes).forEach(([key, value]) => {
            if (value === undefined || value === null || value === false) return;
            if (key === 'text') node.textContent = value;
            else if (key === 'className') node.className = value;
            else node.setAttribute(key, value === true ? '' : String(value));
        });
        children.filter(Boolean).forEach((child) => node.appendChild(child));
        return node;
    }

    function buildField(field) {
        const id = `uaw-dialog-field-${++fieldCounter}`;
        let control;
        if (field.type === 'select') {
            control = element('select', { id, name: field.name });
            (field.options || []).forEach((option) => {
                const value = typeof option === 'object' ? option.value : option;
                const label = typeof option === 'object' ? (option.label ?? option.value) : option;
                const node = element('option', { value, text: label });
                if (String(value) === String(field.value ?? '')) node.selected = true;
                control.appendChild(node);
            });
        } else if (field.type === 'textarea') {
            control = element('textarea', { id, name: field.name, rows: field.rows || 4, placeholder: field.placeholder });
            control.value = field.value ?? '';
        } else {
            control = element('input', {
                id,
                name: field.name,
                type: field.type || 'text',
                placeholder: field.placeholder,
                min: field.min,
                max: field.max,
                step: field.step,
                autocomplete: 'off'
            });
            control.value = field.value ?? '';
        }
        if (field.required) control.required = true;
        const label = element('label', { for: id, className: 'uaw-dialog__field' }, [
            field.label ? element('span', { text: field.label }) : null,
            control,
            field.hint ? element('small', { text: field.hint }) : null
        ]);
        return { label, control };
    }

    function open(options) {
        return new Promise((resolve) => {
            const previousFocus = document.activeElement;
            const titleId = `uaw-dialog-title-${++fieldCounter}`;
            const copyId = `uaw-dialog-copy-${fieldCounter}`;
            const fields = (options.fields || []).map(buildField);
            const error = element('p', { className: 'uaw-dialog__error', role: 'alert', hidden: true });

            const cancelButton = options.cancelLabel === null ? null
                : element('button', { type: 'button', text: options.cancelLabel || 'Cancel' });
            const confirmButton = element('button', {
                type: 'submit',
                className: options.danger ? 'uaw-danger-button' : 'uaw-primary-button',
                text: options.confirmLabel || 'OK'
            });

            const card = element('form', {
                className: 'uaw-confirm-card uaw-dialog__card',
                role: options.fields ? 'dialog' : 'alertdialog',
                'aria-modal': 'true',
                'aria-labelledby': titleId,
                'aria-describedby': options.message ? copyId : undefined,
                novalidate: true
            }, [
                element('h2', { id: titleId, text: options.title || 'WorkSpec Studio' }),
                options.message ? element('p', { id: copyId, className: 'uaw-dialog__message', text: options.message }) : null,
                ...fields.map((field) => field.label),
                error,
                element('div', { className: 'uaw-dialog__actions' }, [cancelButton, confirmButton])
            ]);
            const backdrop = element('div', { className: 'uaw-command-palette__backdrop' });
            const host = element('div', { className: 'uaw-confirm-dialog uaw-dialog' }, [backdrop, card]);

            const close = (result) => {
                document.removeEventListener('keydown', onKeydown, true);
                host.remove();
                if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) {
                    previousFocus.focus({ preventScroll: true });
                }
                resolve(result);
            };
            const cancel = () => close(options.cancelValue);

            function onKeydown(event) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    cancel();
                    return;
                }
                if (event.key !== 'Tab') {
                    // Keep typing inside the dialog away from Studio's global shortcuts.
                    event.stopPropagation();
                    return;
                }
                const focusable = [...card.querySelectorAll('input, select, textarea, button')].filter((node) => !node.disabled);
                if (!focusable.length) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                } else if (!card.contains(document.activeElement)) {
                    event.preventDefault();
                    first.focus();
                }
            }

            card.addEventListener('submit', (event) => {
                event.preventDefault();
                const values = {};
                for (const [index, field] of (options.fields || []).entries()) {
                    const control = fields[index].control;
                    const value = control.value;
                    if (field.required && !String(value).trim()) {
                        error.textContent = `${field.label || 'This value'} is required.`;
                        error.hidden = false;
                        control.focus();
                        return;
                    }
                    values[field.name] = value;
                }
                const problem = options.validate ? options.validate(values) : null;
                if (problem) {
                    error.textContent = problem;
                    error.hidden = false;
                    return;
                }
                close(options.result ? options.result(values) : values);
            });
            cancelButton?.addEventListener('click', cancel);
            backdrop.addEventListener('click', cancel);
            document.addEventListener('keydown', onKeydown, true);

            document.body.appendChild(host);
            const initial = fields[0]?.control || confirmButton;
            initial.focus({ preventScroll: true });
            if (typeof initial.select === 'function' && initial.tagName !== 'SELECT') initial.select();
        });
    }

    // Run dialogs strictly one after another.
    function enqueue(options) {
        const result = queue.then(() => open(options));
        queue = result.catch(() => {});
        return result;
    }

    const UAWDialogs = {
        // Show a message with a single button. Resolves when it is dismissed.
        alert(message, options = {}) {
            return enqueue({
                title: options.title || 'WorkSpec Studio',
                message: String(message ?? ''),
                confirmLabel: options.confirmLabel || 'OK',
                cancelLabel: null,
                cancelValue: undefined,
                result: () => undefined
            });
        },

        // Ask a yes/no question. Resolves true (confirmed) or false (cancelled).
        confirm(message, options = {}) {
            return enqueue({
                title: options.title || 'Are you sure?',
                message: String(message ?? ''),
                confirmLabel: options.confirmLabel || 'Continue',
                cancelLabel: options.cancelLabel || 'Cancel',
                danger: Boolean(options.danger),
                cancelValue: false,
                result: () => true
            });
        },

        // Ask for one line of text. Resolves the text, or null if cancelled.
        prompt(message, options = {}) {
            return enqueue({
                title: options.title || 'WorkSpec Studio',
                fields: [{
                    name: 'value',
                    label: String(message ?? ''),
                    type: options.type || 'text',
                    value: options.value ?? '',
                    placeholder: options.placeholder,
                    hint: options.hint,
                    required: Boolean(options.required)
                }],
                confirmLabel: options.confirmLabel || 'OK',
                cancelLabel: options.cancelLabel || 'Cancel',
                danger: Boolean(options.danger),
                validate: options.validate ? (values) => options.validate(values.value) : null,
                cancelValue: null,
                result: (values) => values.value
            });
        },

        // Ask for several values at once. Resolves { name: value }, or null if cancelled.
        form(options = {}) {
            return enqueue({
                title: options.title || 'WorkSpec Studio',
                message: options.message,
                fields: options.fields || [],
                confirmLabel: options.confirmLabel || 'Save',
                cancelLabel: options.cancelLabel || 'Cancel',
                validate: options.validate || null,
                cancelValue: null
            });
        }
    };

    window.UAWDialogs = UAWDialogs;
})();
