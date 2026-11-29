// lib/mixology/material-board.ts
// 独家特调 · 重点材料内容常驻板：读取/创建/更新材料时把正文 pin 进常驻板，
// 小卷引擎每轮注入系统提示词，不折叠、不占历史窗口。总预算 25000 字，超了按 LRU 淘汰最旧。

export interface PinnedMaterial {
    id: string;
    kind: string;
    name: string;
    content: string;
    pinnedAt: number;
    lastAccessedAt: number;
}

export const PINNED_BOARD_MAX_CHARS = 25_000;
const pinnedMap = new Map<string, PinnedMaterial>();

export function pinMixMaterial(id: string, kind: string, name: string, content: string): void {
    if (!id || !content) return;
    const now = Date.now();
    const existing = pinnedMap.get(id);
    if (existing) {
        existing.kind = kind;
        existing.name = name;
        existing.content = content;
        existing.lastAccessedAt = now;
        enforceBoardBudget();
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

export function clearMixMaterialBoard(): void {
    pinnedMap.clear();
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
        "=== 重点材料内容常驻板（正文已常驻，后续修改或引用直接依据此板，切勿重复调用读取材料） ===",
    ];
    for (const item of items) {
        lines.push(`--- 材料 [${item.id}] ${item.name} (${item.kind}) ---`);
        lines.push(item.content);
    }
    lines.push("=== 常驻材料板结束 ===");
    return lines.join("\n");
}
