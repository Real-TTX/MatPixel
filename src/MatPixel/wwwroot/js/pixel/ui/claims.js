/* Which window of the editor has which picture. Two windows that write the same picture would spoil it.
   With HTTPS the browser keeps the list itself (Web Locks). Over plain HTTP, as in many home networks, there are no locks: there the windows ask each other. */

const PATIENCE = 250;   // how long a window waits for an answer, in ms

export class Claims {
  constructor({ locks = globalThis.navigator?.locks, channel = 'matpixel-pictures' } = {}) {
    this.locks = locks;
    this.me = Math.random();
    this.mine = new Map();     // picture → what to do when another window took it
    this.asking = new Map();   // picture → stops the asking: another window has it
    if (locks || !globalThis.BroadcastChannel) { return; }
    this.channel = new BroadcastChannel(channel);
    this.channel.onmessage = ({ data: { type, id, from } }) => {
      // two windows that ask at the same moment: the smaller number gets it
      if (type === 'ask' && (this.mine.has(id) || (this.asking.has(id) && this.me < from))) { this.say('held', id); }
      if (type === 'held' || type === 'taken') { this.asking.get(id)?.(); }
      // this window was asleep and did not answer in time
      if (type === 'taken' && this.mine.has(id)) { const lost = this.mine.get(id); this.mine.delete(id); lost(); }
    };
  }

  say(type, id) { this.channel.postMessage({ type, id, from: this.me }); }

  /** Takes a picture for this window: a function that gives it back, or null when another window has it.
      lost() is called when another window took it although this one had it. */
  take(id, lost = () => {}) {
    if (this.locks) {
      return new Promise(resolve => {
        this.locks.request(`mp-picture-${id}`, { ifAvailable: true }, lock => (lock ? new Promise(release => resolve(release)) : resolve(null))).catch(() => resolve(() => {}));
      });
    }
    if (!this.channel) { return Promise.resolve(() => {}); }
    return new Promise(resolve => {
      const end = has => {
        clearTimeout(timer);
        this.asking.delete(id);
        if (!has) { resolve(null); return; }
        this.mine.set(id, lost);
        this.say('taken', id);
        resolve(() => { this.mine.delete(id); });
      };
      const timer = setTimeout(() => end(true), PATIENCE);
      this.asking.set(id, () => end(false));
      this.say('ask', id);
    });
  }

  close() { this.channel?.close(); }
}
