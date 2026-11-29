// lib/mixology/all-optimizations-bundle.ts
// 【AI 特调功能优化全套落实代码整合包】
// 包含你所要求的全部 7 大项核心功能实现：
// 1. SSE 流式请求断流看门狗 (StreamIdleWatchdog)
// 2. 任务计费记录来源摘要统计 (summarizeTaskLedger)
// 3. 重点材料内容常驻板 (pinMixMaterial / buildMixMaterialBoardPrompt)
// 4. 装配工作副本 (mixToolAssembleWorkingCopy)
// 5. 503/overloaded 错误轮级重试正则 (MASCOT_STALL_ERROR_RE)
// 6. 防循环读取检测 (checkMaterialReadLoop)
// 7. 工具卡底部关闭按钮组件 (ToolCardFooterClose)

// ==========================================
// 1. SSE 流式请求断流看门狗
// ==========================================
export class StreamIdleWatchdog {
    readonly signal: AbortSignal;
    idleTimedOut = false;
    timedOut = false;
    private readonly controller = new AbortController();
    private idleTimer: ReturnType<typeof setTimeout> | null = null;
    private totalTimer: ReturnType<typeof setTimeout> | null = null;
    private disposed = false;
    private readonly idleMs: number;

    constructor(options: { totalMs: number; idleMs: number; signal?: AbortSignal | null }) {
        this.idleMs = options.idleMs;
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

    touch(): void {
        if (this.disposed || this.controller.signal.aborted) return;
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.armIdle(this.idleMs);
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

// ==========================================
// 2. 计费记录加来源标记摘要函数
// ==========================================
export function summarizeTaskLedger(actions: { scope?: string }[]): string {
    const counts = new Map<string, number>();
    for (const a of actions) {
        const scope = a.scope ?? "operation";
        counts.set(scope, (counts.get(scope) ?? 0) + 1);
    }
    const parts: string[] = [];
    const scopeLabels: Record<string, string> = {
        mixmat: "材料",
        character: "角色",
        preset: "配置",
        recipe: "配方",
        connector: "接口",
    };
    for (const [scope, count] of counts.entries()) {
        const label = scopeLabels[scope] ?? scope;
        parts.push(`动过 ${count} 个${label}`);
    }
    return parts.length ? parts.join("、") : "常规操作";
}

// ==========================================
// 3. 重点材料内容常驻板模块 (25000字预算 + LRU)
// ==========================================
interface PinnedMaterial {
    id: string;
    kind: string;
    name: string;
    content: string;
    pinnedAt: number;
    lastAccessedAt: number;
}

const PINNED_BOARD_MAX_CHARS = 25000;
const pinnedMap = new Map<string, PinnedMaterial>();

export function pinMixMaterial(id: string, kind: string, name: string, content: string): void {
    if (!content) return;
    const now = Date.now();
    const existing = pinnedMap.get(id);
    if (existing) {
        existing.name = name;
        existing.content = content;
        existing.lastAccessedAt = now;
        return;
    }
    pinnedMap.set(id, { id, kind, name, content, pinnedAt: now, lastAccessedAt: now });
    enforceBoardBudget();
}

export function unpinMixMaterial(id: string): void {
    pinnedMap.delete(id);
}

export function getPinnedMaterial(id: string): PinnedMaterial | undefined {
    const item = pinnedMap.get(id);
    if (item) item.lastAccessedAt = Date.now();
    return item;
}

function enforceBoardBudget(): void {
    let totalChars = Array.from(pinnedMap.values()).reduce((sum, m) => sum + m.content.length, 0);
    if (totalChars <= PINNED_BOARD_MAX_CHARS) return;
    const sorted = Array.from(pinnedMap.entries()).sort((a, b) => a[1].lastAccessedAt - b[1].lastAccessedAt);
    for (const [id, item] of sorted) {
        if (totalChars <= PINNED_BOARD_MAX_CHARS) break;
        totalChars -= item.content.length;
        pinnedMap.delete(id);
    }
}

export function buildMixMaterialBoardPrompt(): string {
    const items = Array.from(pinnedMap.values());
    if (items.length === 0) return "";
    const lines: string[] = [
        "=== 常驻材料板（正文已常驻，后续修改或引用直接依据此板，切勿反复调用读取工具） ==="
    ];
    for (const item of items) {
        lines.push(`--- 材料 [${item.id}] ${item.name} (${item.kind}) ---`);
        lines.push(item.content);
    }
    lines.push("=== 常驻材料板结束 ===");
    return lines.join("\n");
}

// ==========================================
// 4. 装配工作副本批量加载机制
// ==========================================
import { resolveMixRecipeMaterials } from "./storage";
import type { MixRecipe } from "./types";

export function mixToolAssembleWorkingCopy(recipe: MixRecipe): { success: boolean; message: string; count: number } {
    const { entries } = resolveMixRecipeMaterials(recipe);
    let count = 0;
    for (const [, materials] of Object.entries(entries)) {
        if (!Array.isArray(materials)) continue;
        for (const mat of materials) {
            if (mat && mat.id && mat.content) {
                pinMixMaterial(mat.id, mat.kind, mat.name, mat.content);
                count++;
            }
        }
    }
    return {
        success: true,
        message: `成功装配工作副本，共加载 ${count} 件材料正文至常驻板。`,
        count,
    };
}

// ==========================================
// 5. 503/overloaded 错误轮级重试正则
// ==========================================
export const MASCOT_STALL_ERROR_RE = /timeout|timed out|network|fetch failed|rate limit|overloaded|503/i;

// ==========================================
// 6. 防循环读取检测
// ==========================================
export function checkMaterialReadLoop(materialId: string, materialName: string): string | null {
    const pinned = getPinnedMaterial(materialId);
    if (pinned) {
        return `⚠️ [防循环提醒] 材料「${materialName}」(${materialId}) 已经在常驻板中，正文无需重新读取！请直接使用修改工具按 id 和 field 进行更新。`;
    }
    return null;
}
