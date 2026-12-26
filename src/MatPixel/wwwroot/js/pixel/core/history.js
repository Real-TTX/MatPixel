/* The history: a list of documents with the name of the step that made each of them. Undo and redo move along the list; a new step after an undo drops what was
   ahead. Documents share everything that did not change, so a step costs only the tiles it replaced. When all of them cost more than the budget the oldest go.
   Pure, no DOM. */
import { changes, planes, snapshots } from './document.js';

export class History {
  /** @param {object} doc the first document  @param {string} label the name of the first entry */
  constructor(doc, label, { budget = 512 * 1024 * 1024, limit = 200 } = {}) {
    this.entries = [{ doc, label, diff: [] }];
    this.index = 0;
    this.budget = budget;
    this.limit = limit;
    /** Goes up with everything that changes the picture (another active layer or selection does not). */
    this.revision = 0;
  }

  get doc() { return this.entries[this.index].doc; }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.entries.length - 1; }
  get labels() { return this.entries.map(e => e.label); }

  /** A step. Nothing happens when the document is the same. */
  commit(doc, label) {
    if (doc === this.doc) { return false; }
    this.entries.length = this.index + 1;
    if (!samePicture(this.doc, doc)) { this.revision++; }
    this.entries.push({ doc, label, diff: changes(this.doc, doc) });
    this.index++;
    this.trim();
    return true;
  }

  /** The last step ends somewhere else: a value that is still being changed is one step, not many. */
  amend(doc) {
    if (!this.index) { return false; }
    const { label } = this.entries[this.index];
    this.entries.length = this.index + 1;
    if (!samePicture(this.doc, doc)) { this.revision++; }
    this.entries[this.index] = { doc, label, diff: changes(this.entries[this.index - 1].doc, doc) };
    return true;
  }

  /** The same step with another document: which layer is active is no step of its own. */
  replace(doc) { this.entries[this.index] = { ...this.entries[this.index], doc }; }

  goTo(index) {
    const to = Math.max(0, Math.min(this.entries.length - 1, index));
    if (to === this.index) { return false; }
    if (!samePicture(this.doc, this.entries[to].doc)) { this.revision++; }
    this.index = to;
    return true;
  }

  undo() { return this.goTo(this.index - 1); }
  redo() { return this.goTo(this.index + 1); }

  /** What the steps cost beside the document that is shown. */
  get bytes() {
    let sum = 0;
    this.entries.forEach((e, i) => { for (const { before, after } of e.diff) { sum += (i <= this.index ? before : after)?.bytes ?? 0; } });
    return sum;
  }

  trim() {
    let bytes = this.bytes;
    while (this.index > 1 && (this.entries.length > this.limit || bytes > this.budget)) {
      for (const { before } of this.entries[1].diff) { bytes -= before?.bytes ?? 0; }
      this.entries.shift();
      this.entries[0] = { ...this.entries[0], diff: [] };
      this.index--;
    }
  }

  /** Packs the tiles of the steps that are more than `keep` away from the document shown (what the next undo needs stays at hand). */
  async shrink(keep = 2) {
    const shown = new Set(snapshots(this.doc));
    const work = [];
    this.entries.forEach((e, i) => {
      if (Math.abs(i - this.index) < keep) { return; }
      for (const { before, after } of e.diff) {
        if (i <= this.index && before && !shown.has(before)) { work.push([before, after ?? null]); }
        if (i > this.index && after && !shown.has(after)) { work.push([after, null]); }
      }
    });
    for (const [snapshot, against] of work) { if (snapshot.raw) { await snapshot.shrink(against); } }
    return work.length;
  }

  /** Every snapshot any step still needs. */
  reachable() {
    const all = new Set(), seen = new Set();
    for (const { doc } of this.entries) {
      for (const [, tiles] of planes(doc)) {
        if (seen.has(tiles)) { continue; }
        seen.add(tiles);
        for (const s of tiles.values()) { all.add(s); }
      }
    }
    return all;
  }
}

const samePicture = (a, b) => a.layers === b.layers && a.width === b.width && a.height === b.height;
