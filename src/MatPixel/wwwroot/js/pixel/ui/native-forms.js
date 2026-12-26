/* The values of a layer and the dialogs of a window that the app around the editor draws (docs/HOST.md, "A form"): what they ask for, what stands in them, and what somebody does there. The orders have
   numbers like those of the tools (native-tools.js). */
import { dismiss, openCounts, openForm } from './card.js';
import { openDialogs } from './dialog.js';

const NAMES = ['all', 'red', 'green', 'blue'];
const described = f => f && { id: f.id, kind: f.kind, title: f.title, icon: f.icon, wide: !!f.wide, fields: f.fields, buttons: f.buttons.map(({ id, text, look = null }) => ({ id, text, look })) };
const filled = f => f && { id: f.id, values: f.values, hidden: f.hidden, problem: f.problem || '', busy: !!f.busy };

export class Forms {
  constructor(app, native, tools) { Object.assign(this, { app, native, tools }); }

  card() { return described(openForm()); }
  values() { return filled(openForm()); }
  /** In hundreds, so the message is short. */
  counts() { const form = openForm(), counts = openCounts(); return form && counts ? { id: form.id, heights: Object.fromEntries(NAMES.map(name => [name, counts[name].map(h => Math.round(h * 100))])) } : null; }

  dialogs() { return { dialogs: openDialogs().map(described) }; }
  answers() { return { answers: openDialogs().map(filled) }; }

  /** Carries out an order about a form that is still there: of the dialogs only the last one listens. */
  about(id, n, run) {
    const asked = openDialogs(), form = asked.length ? asked.at(-1) : openForm();
    this.tools.follow(n, () => { if (form?.id === id) { run(form, asked.length > 0); } }, asked.length > 0 || this.native.isFree);
  }

  value({ form: id, key, value, live, n }) {
    this.about(id, n, form => {
      const field = form.fields.find(f => f.key === key), fits = field && !form.hidden.includes(key) ? fitting(field, value) : undefined;
      if (fits !== undefined) { form.set(key, fits, live === true); }
    });
  }

  press({ form: id, button, n }) {
    this.about(id, n, (form, isDialog) => {
      if (!isDialog && button === 'close') { dismiss(); } else if (!isDialog && button === 'drop') { form.drop(); } else if (form.buttons.some(b => b.id === button)) { Promise.resolve(form.press(button)).catch(e => console.warn('form', e)); }
    });
  }
}

/** A value from outside, if it is one of this field. */
export function fitting({ kind, min, max, most = 120, options }, value) {
  switch (kind) {
    case 'slider': case 'number': return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : undefined;
    case 'toggle': case 'switch': return typeof value === 'boolean' ? value : undefined;
    case 'text': return typeof value === 'string' ? value.slice(0, most) : undefined;
    case 'colour': return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
    case 'choice': case 'steps': case 'sizes': case 'anchor': return options.some(o => o.value === value) ? value : undefined;
    case 'curve': return options.some(o => o.value === value?.channel) && Array.isArray(value.points) ? value : undefined;
    default: return undefined;
  }
}
