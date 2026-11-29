
// ── StreamIdleWatchdog 方案 ─────────────────────────────
export class StreamIdleWatchdog {
    readonly signal: AbortSignal;
    idleTimedOut = false;
    timedOut = false;
    private readonly controller = new AbortController();
    private idleTimer: ReturnType<typeof setTimeout> | null = null;
    private totalTimer: ReturnType<typeof setTimeout> | null = null;
    private disposed = false;

    constructor(options: { totalMs: number; idleMs: number; signal?: AbortSignal | null }) {
        this.signal = this.controller.signal;
        if (options.signal) {
            if (options.signal.aborted) {
                this.controller.abort(options.signal.reason);
                this.disposed = true;
                return;
            }
            options.signal.addEventListener('abort', () => this.controller.abort(options.signal?.reason), { once: true });
        }
        this.armIdle(options.idleMs);
        this.totalTimer = setTimeout(() => {
            this.timedOut = true;
            this.controller.abort(new Error('流式回复超过总时长上限（' + Math.round(options.totalMs / 1000) + ' 秒）'));
        }, options.totalMs);
    }

    touch(idleMs = 180_000): void {
        if (this.disposed || this.controller.signal.aborted) return;
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.armIdle(idleMs);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.idleTimer) clearTimeout(this.idleTimer);
        if (this.totalTimer) clearTimeout(this.totalTimer);
    }

    private armIdle(idleMs: number): void {
        this.idleTimer = setTimeout(() => {
            this.timedOut = true;
            this.idleTimedOut = true;
            this.controller.abort(new Error(Math.round(idleMs / 1000) + ' 秒没有收到任何数据，流式回复中断'));
        }, idleMs);
    }
}
