/* The requests of docs/HOST.md: in the program they go to the app around the editor (/host/), in the browser to the server (/api/apps/v1/). */
const HEAD = { 'X-MatPixel': '1' };

export class Service {
  /** base: '/host/' or '/api/apps/v1/' */
  constructor(base) { this.base = base; }

  /** The answer; one that is not good becomes an Error with its code: gone, away, denied, changed (with `file`), unreadable, signin, full, address, mail, failed. told: a sentence for people, when there is one. */
  async ask(path, { method = 'GET', json, body, headers } = {}) {
    let answer;
    try {
      answer = await fetch(this.base + path, { method, body: json === undefined ? body : JSON.stringify(json), headers: { ...HEAD, ...(json === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } });
    } catch { throw new Error(this.base === '/host/' ? 'failed' : 'away'); }
    if (answer.ok) { return answer; }
    const told = await answer.json().catch(() => ({}));
    throw Object.assign(new Error(typeof told.error === 'string' ? told.error : 'failed'), { file: told.file, told: typeof told.message === 'string' ? told.message.slice(0, 300) : '' });
  }

  async json(path, options) { const answer = await this.ask(path, options); return answer.status === 204 ? null : answer.json(); }
  post(path, value) { return this.json(path, { method: 'POST', json: value ?? {} }); }
}
