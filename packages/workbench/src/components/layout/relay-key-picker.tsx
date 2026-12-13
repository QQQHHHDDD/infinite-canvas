import { useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { importChannelKey } from "@workbench/stores/use-config-store";

const relayEntry: string | undefined = import.meta.env.VITE_CANVAS_RELAY_ENTRY;
const relay = relayEntry ? new URL(relayEntry) : null;
const relayName = "灵屿AI";

type KeyListing = { keys: { id: number; name: string; group?: string }[]; page: number; more: boolean };
type KeyRequest = { action: "list"; page: number } | { action: "import"; id: number };

function requestRelay<T>(origin: string, request: KeyRequest, signal: AbortSignal) {
    return new Promise<T>((resolve, reject) => {
        signal.throwIfAborted();
        const { port1, port2 } = new MessageChannel();
        const cleanup = () => {
            window.clearTimeout(timeout);
            signal.removeEventListener("abort", abort);
            port1.close();
        };
        const abort = () => {
            cleanup();
            reject(signal.reason);
        };
        const timeout = window.setTimeout(() => {
            cleanup();
            reject(new Error("中转站响应超时"));
        }, 10000);
        signal.addEventListener("abort", abort, { once: true });
        port1.onmessage = ({ data }) => {
            cleanup();
            if (data?.ok === true) resolve(data.data);
            else reject(new Error("中转站未能提供所选密钥"));
        };
        window.parent.postMessage({ type: "canvas:relay-keys-v1", ...request }, origin, [port2]);
    });
}

export function RelayKeyPicker({ signal }: { signal: AbortSignal }) {
    const [listing, setListing] = useState<KeyListing | null>(null);
    const [selected, setSelected] = useState("");
    const [pending, setPending] = useState<"list" | "import" | null>(null);
    if (!relay) return null;
    const { origin, host, href } = relay;

    async function loadKeys(page = 1) {
        setPending("list");
        try {
            const keys = await requestRelay<KeyListing>(origin, { action: "list", page }, signal);
            if (signal.aborted) return;
            setListing(keys);
            setSelected("");
        } catch {
            if (!signal.aborted) toast.error("无法读取密钥，请确认已登录灵屿AI后重试。", workbenchMessageOptions.error);
        } finally {
            if (!signal.aborted) setPending(null);
        }
    }

    async function importKey() {
        if (!selected) return;
        setPending("import");
        try {
            const result = await requestRelay<{ key: string; name: string }>(origin, { action: "import", id: Number(selected) }, signal);
            if (signal.aborted) return;
            await importChannelKey(origin, result.key, result.name, relayName);
            setListing(null);
            setSelected("");
            toast.success("密钥已导入画布", workbenchMessageOptions.success);
        } catch {
            if (!signal.aborted) toast.error("密钥导入失败，请确认密钥仍可用后重试。", workbenchMessageOptions.error);
        } finally {
            if (!signal.aborted) setPending(null);
        }
    }

    return <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-(--channel-line) px-4 py-3">
        <div className="flex items-center gap-2.5">
            <img src="/lingyu-ai.png" alt="" className="size-8 rounded-md object-contain" />
            <div className="flex flex-col">
                <span className="text-sm font-semibold">{relayName}</span>
                <span className="text-xs text-(--channel-secondary)">{host}</span>
            </div>
        </div>
        {window.parent === window ? (
            <Button asChild variant="outline" size="sm">
                <a href={href}>前往灵屿AI选择密钥</a>
            </Button>
        ) : <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
            <Select value={selected} onValueChange={setSelected} disabled={pending === "import"}
                onOpenChange={(open) => { if (open && !listing && !pending) void loadKeys(); }}>
                <SelectTrigger aria-label="选择灵屿密钥" className="min-w-0 flex-1 sm:w-52 sm:flex-none">
                    <SelectValue placeholder="选择灵屿密钥" />
                </SelectTrigger>
                <SelectContent align="start" className="max-w-[calc(100vw-2rem)]">
                    {pending === "list" ? <SelectItem value="loading" disabled>正在读取密钥…</SelectItem>
                        : !listing ? <SelectItem value="failed" disabled>读取失败，请重新展开</SelectItem>
                        : !listing.keys.length ? <SelectItem value="empty" disabled>没有可用的灵屿密钥</SelectItem>
                        : listing.keys.map((key) => <SelectItem key={key.id} value={String(key.id)}>
                            {key.group ? `${key.name} · ${key.group}` : key.name}
                        </SelectItem>)}
                </SelectContent>
            </Select>
            <Button type="button" size="sm" disabled={!!pending || !selected} onClick={() => void importKey()}>
                {pending === "import" ? "正在导入…" : "导入密钥"}
            </Button>
            {listing && listing.page > 1 && <Button type="button" variant="ghost" size="sm" disabled={!!pending} onClick={() => void loadKeys(listing.page - 1)}>上一页</Button>}
            {listing?.more && <Button type="button" variant="ghost" size="sm" disabled={!!pending} onClick={() => void loadKeys(listing.page + 1)}>下一页</Button>}
        </div>}
    </div>;
}
