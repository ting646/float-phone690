// lib/mascot-task-ledger.ts
// 小卷任务台账与计费来源摘要：统计单次任务中动过的材料、角色、预设、正则、CSS 等，
// 供任务结算流水 note 附加可读来源标记（如「任务结算 · 5 轮 · 动过 3 件材料、1 个角色」）。

export type MascotTaskScope =
    | "mixmat"
    | "recipe"
    | "connector"
    | "character"
    | "worldbook"
    | "preset"
    | "regex"
    | "css"
    | "image"
    | "widget"
    | "status_bar"
    | "meeting_invite"
    | "story_scheme"
    | "operation";

export interface MascotTaskAction {
    scope: MascotTaskScope | string;
    toolName?: string;
    targetId?: string;
    timestamp?: number;
}

const SCOPE_LABELS: Record<string, { unit: string; label: string }> = {
    mixmat: { unit: "件", label: "材料" },
    recipe: { unit: "个", label: "配方" },
    connector: { unit: "个", label: "连接器" },
    character: { unit: "个", label: "角色" },
    worldbook: { unit: "条", label: "世界书" },
    preset: { unit: "项", label: "预设" },
    regex: { unit: "条", label: "正则" },
    css: { unit: "处", label: "CSS" },
    image: { unit: "张", label: "图片素材" },
    widget: { unit: "个", label: "桌面组件" },
    status_bar: { unit: "个", label: "状态栏" },
    meeting_invite: { unit: "张", label: "邀请卡片" },
    story_scheme: { unit: "套", label: "剧情方案" },
};

const activeTaskActions: MascotTaskAction[] = [];

export function inferScopeFromToolName(toolName: string): MascotTaskScope {
    if (/材料|酒柜|制作说明/.test(toolName)) return "mixmat";
    if (/配方|装配工作副本/.test(toolName)) return "recipe";
    if (/连接器/.test(toolName)) return "connector";
    if (/角色|世界卷宗|关系/.test(toolName)) return "character";
    if (/世界书|词条/.test(toolName)) return "worldbook";
    if (/预设/.test(toolName)) return "preset";
    if (/正则/.test(toolName)) return "regex";
    if (/CSS/i.test(toolName)) return "css";
    if (/素材|图片|图床|九宫格/.test(toolName)) return "image";
    if (/组件|桌面布局/.test(toolName)) return "widget";
    if (/线上状态栏/.test(toolName)) return "status_bar";
    if (/邀请见面卡片/.test(toolName)) return "meeting_invite";
    if (/剧情方案/.test(toolName)) return "story_scheme";
    return "operation";
}

export function resetTaskLedger(): void {
    activeTaskActions.length = 0;
}

export function recordTaskAction(action: MascotTaskAction | string): void {
    if (typeof action === "string") {
        activeTaskActions.push({
            scope: inferScopeFromToolName(action),
            toolName: action,
            timestamp: Date.now(),
        });
        return;
    }
    activeTaskActions.push({
        ...action,
        scope: action.scope || (action.toolName ? inferScopeFromToolName(action.toolName) : "operation"),
        timestamp: action.timestamp ?? Date.now(),
    });
}

export function getTaskLedgerActions(): MascotTaskAction[] {
    return [...activeTaskActions];
}

/**
 * 按 scope 分组计数，返回人可读的短文本（如「动过 3 件材料、1 个角色」）。
 * 不传 actions 时默认汇总当前活跃任务台账。
 */
export function summarizeTaskLedger(actions: { scope?: string; toolName?: string }[] = activeTaskActions): string {
    const counts = new Map<string, number>();
    for (const a of actions) {
        const scope = a.scope || (a.toolName ? inferScopeFromToolName(a.toolName) : "operation");
        if (scope === "operation") continue;
        counts.set(scope, (counts.get(scope) ?? 0) + 1);
    }
    const parts: string[] = [];
    for (const [scope, count] of counts.entries()) {
        const info = SCOPE_LABELS[scope];
        if (info) {
            parts.push(`${count} ${info.unit}${info.label}`);
        } else {
            parts.push(`${count} 项${scope}`);
        }
    }
    return parts.length > 0 ? `动过 ${parts.join("、")}` : "";
}

export interface TaskBillingRecord {
    rounds: number;
    note: string;
    taskSummary?: string;
    settledAt: number;
}

/**
 * 任务级计费结算：接受可选 taskSummary 参数，拼到流水 note 里：
 * 「任务结算 · N 轮 · 动过 3 件材料、1 个角色」
 */
export function settleTaskBilling(
    config: { rounds?: number } | null | undefined,
    taskSummary?: string,
): TaskBillingRecord {
    const rounds = Math.max(1, config?.rounds ?? 1);
    const summary = (taskSummary ?? summarizeTaskLedger()).trim();
    const note = summary
        ? `任务结算 · ${rounds} 轮 · ${summary}`
        : `任务结算 · ${rounds} 轮`;
    return {
        rounds,
        note,
        taskSummary: summary || undefined,
        settledAt: Date.now(),
    };
}
