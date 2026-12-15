import { env } from '../config/env.js';
import { withTimeout } from '../utils/timeout.js';

type Task<T> = () => Promise<T>;

class ConcurrencyPool {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrency: number) {}

  async run<T>(task: Task<T>, label = 'Image processing', timeoutMs = env.processingTimeoutMs): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }

    this.active += 1;
    try {
      return await withTimeout(task(), timeoutMs, label);
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  get stats() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrency: this.maxConcurrency,
    };
  }
}

export const processingPool = new ConcurrencyPool(env.maxConcurrentJobs);
