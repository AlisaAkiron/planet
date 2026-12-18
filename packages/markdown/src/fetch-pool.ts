// FIFO admission for actual network operations. A queued render can
// disappear before a slot opens, without consuming one.
export class FetchPool {
  private active = 0
  private readonly queue = new Set<() => void>()
  private readonly limit: number
  constructor(limit: number) {
    this.limit = limit
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError('Invalid concurrency')
  }
  get waiting() {
    return this.queue.size
  }
  async run<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    if (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const cancel = () => {
          this.queue.delete(start)
          reject(signal.reason)
        }
        const start = () => {
          signal.removeEventListener('abort', cancel)
          this.queue.delete(start)
          resolve()
        }
        this.queue.add(start)
        signal.addEventListener('abort', cancel, { once: true })
      })
    } else this.active++
    try {
      signal.throwIfAborted()
      return await task()
    } finally {
      const next = this.queue.values().next().value
      if (next) next()
      else this.active--
    }
  }
}
