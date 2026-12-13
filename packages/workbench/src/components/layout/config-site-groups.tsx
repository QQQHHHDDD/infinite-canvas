import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { modelCapabilityLabels } from "@workbench/constant/labels";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { chooseSiteKey } from "@workbench/services/lingyu";
import { refreshSiteGroups, useConfigStore } from "@workbench/stores/use-config-store";

export function ConfigSiteGroups({ signal }: { signal: AbortSignal }) {
    const groups = useConfigStore(state => state.config.channels[0]?.groups);
    const [pending, setPending] = useState(false);
    const run = async (groupId?: string) => {
        setPending(true);
        try {
            const message = groupId ? await chooseSiteKey(groupId, signal) : await refreshSiteGroups();
            if (!signal.aborted && message) toast.success(message, workbenchMessageOptions.success);
        } catch (error) {
            if (!signal.aborted) toast.error(error instanceof Error ? error.message : "暂时无法更新分组。", workbenchMessageOptions.error);
        } finally {
            if (!signal.aborted) setPending(false);
        }
    };
    return <>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">各创作模块只显示支持当前用途的分组。首次生成时会自动匹配可用密钥。</p>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => void run()}><RefreshCw />刷新分组</Button>
        </div>
        {groups?.map(group => <div className="flex items-center justify-between gap-2 border-t py-4" key={group.id}>
            <div className="min-w-0">
                <div className="truncate font-medium">{group.name}</div>
                <div className="mt-1 text-xs text-muted-foreground">
                    {[...new Set(group.models.map(model => modelCapabilityLabels[model.capability]))].join(" · ")} · {group.models.length} 个模型
                </div>
            </div>
            <Button variant="ghost" size="sm" className="shrink-0 text-primary" disabled={pending} onClick={() => void run(group.id)}>选择已有密钥</Button>
        </div>)}
        {!groups?.length && <p className="py-6 text-sm">暂无可用分组，请检查账号的分组权限。</p>}
    </>;
}
