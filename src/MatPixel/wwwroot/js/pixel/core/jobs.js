/* A worker as a function: run(message) → the answer. Each job has a number; a worker may send parts before it answers. */
export class Jobs {
  constructor(url) { this.url = url; this.open = new Map(); this.next = 0; this.worker = null; }

  start() {
    this.worker = new Worker(this.url, { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      const job = this.open.get(data.job);
      if (!job) { return; }
      if (data.part !== undefined) { job.part?.(data.part); return; }
      this.open.delete(data.job);
      if (data.error) { job.reject(new Error(data.error)); } else { job.resolve(data.result); }
    };
    this.worker.onerror = e => {
      e.preventDefault();
      const jobs = [...this.open.values()];
      this.open.clear();
      this.worker.terminate();
      this.worker = null;
      for (const job of jobs) { job.reject(new Error('worker')); }
    };
  }

  run(message, { transfer = [], part = null } = {}) {
    if (!this.worker) { this.start(); }
    const job = ++this.next;
    return new Promise((resolve, reject) => {
      this.open.set(job, { resolve, reject, part });
      this.worker.postMessage({ job, ...message }, transfer);
    });
  }
}
