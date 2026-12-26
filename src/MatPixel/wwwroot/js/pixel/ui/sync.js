/* The tools with their settings, the two colours, the arrangement and the last export, the same everywhere: with the account on the server, in the program with its connection (docs/HOST.md,
   "settings"). The last one wins. Every value goes through App.take before it counts. */
import { later } from './dom.js';

const KEEP = 'mp-sync';

export class Sync {
  constructor(app, service) {
    Object.assign(this, { app, service, stamp: '', dirty: false, taking: false });
    try { const kept = JSON.parse(localStorage.getItem(KEEP) || '{}'); this.stamp = String(kept.stamp || ''); this.dirty = !!kept.dirty; } catch { /* starts anew */ }
    this.known = this.now();     // what the server has as far as this computer knows; only something else is a change
    this.send = later(2500, () => this.push());
    app.on('settings', () => { if (!this.taking && this.now() !== this.known) { this.dirty = true; this.keep(); this.send(); } });
    window.addEventListener('pagehide', () => { if (this.dirty) { this.send.now(); } });
  }

  now() { return JSON.stringify(this.app.told()); }
  /** Something was changed here that the server does not have, announced or not. */
  get isAhead() { return this.dirty || this.now() !== this.known; }

  keep() { try { localStorage.setItem(KEEP, JSON.stringify({ stamp: this.stamp, dirty: this.dirty })); } catch { /* private window */ } }

  async start() {
    try {
      const { value, stamp } = await this.service.json('settings');
      // what was changed here and never sent is newer
      if (this.isAhead || !value) { await this.push(); } else { this.take(value, stamp); }
    } catch (e) { console.info('settings', e.message); }
  }

  /** Somebody changed them on another computer. */
  take(value, stamp) {
    if (!value || typeof value !== 'object' || stamp === this.stamp || this.isAhead) { return; }
    this.taking = true;
    try { this.app.take(value); } finally { this.taking = false; }
    this.known = this.now(); this.stamp = stamp; this.keep();
  }

  async push() {
    this.dirty = false;
    const sent = this.now();
    try {
      const { stamp } = await this.service.json('settings', { method: 'PUT', json: { value: JSON.parse(sent) } });
      this.known = sent; this.stamp = stamp;
    } catch (e) { console.info('settings', e.message); this.dirty = true; }
    this.keep();
  }
}
