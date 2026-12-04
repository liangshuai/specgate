import type { AgentJob } from './host.js'
import type { RunResult } from './runner.js'

export interface JobQueue {
  /** 原子地取出一个可运行任务（同一需求同时只运行一个） */
  claim(): AgentJob | null
  finish(jobId: string, result: RunResult): void
  started(job: AgentJob): void
}

/** 轮询队列，控制并发与取消 */
export class Scheduler {
  private running = new Map<string, AbortController>()
  private timer: NodeJS.Timeout | null = null

  constructor(
    private queue: JobQueue,
    private run: (job: AgentJob, signal: AbortSignal) => Promise<RunResult>,
    private opts: { concurrency: number; intervalMs: number },
  ) {}

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), this.opts.intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    for (const c of this.running.values()) c.abort()
  }

  get active(): number {
    return this.running.size
  }

  tick(): void {
    while (this.running.size < this.opts.concurrency) {
      const job = this.queue.claim()
      if (!job) return
      const ctrl = new AbortController()
      this.running.set(job.id, ctrl)
      this.queue.started(job)
      this.run(job, ctrl.signal)
        .then((r) => this.queue.finish(job.id, r))
        .catch((e) => this.queue.finish(job.id, { status: 'failed', error: String(e), usage: { input: 0, output: 0 }, messageId: null, proposalIds: [] }))
        .finally(() => this.running.delete(job.id))
    }
  }

  cancel(jobId: string): boolean {
    const c = this.running.get(jobId)
    if (!c) return false
    c.abort()
    return true
  }
}
