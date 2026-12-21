import type { ModelChannel } from "@infinite-canvas/shared/channels";
import type { ModelExecutionConfig } from "@infinite-canvas/shared/model-execution";
import { defaultCallScriptId, guessCapability } from "@workbench/lib/model-utils";

const site = "https://aitkpro.online";
export const localPreview = typeof location !== "undefined" && location.origin === "http://localhost:52675";
const parentOrigin = localPreview ? "http://localhost:52674" : site;
export const entryUrl = localPreview ? parentOrigin + "/" : site + "/custom/b65c30f0713d8cd0";

type Catalog = {
    owner: number;
    groups: { id: number; name: string; models: { name: string; billing?: string }[] }[];
};

function relay<T>(action: "catalog" | "request" | "choose", request?: object, signal?: AbortSignal) {
    return new Promise<T>((resolve, reject) => {
        signal?.throwIfAborted();
        if (window.parent === window) throw new Error("请从灵屿 AI 的创作入口打开画布。");
        const { port1, port2 } = new MessageChannel();
        const cleanup = () => {
            window.clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
            port1.close();
        };
        const abort = () => {
            port1.postMessage("cancel");
            cleanup();
            reject(signal?.reason);
        };
        // Only catalog loading uses the existing 10s handshake timeout. Model requests retain their own deadlines.
        const timer = action === "catalog" ? window.setTimeout(() => {
            cleanup();
            reject(new Error("未收到分组信息，请重新打开灵屿画布。"));
        }, 10000) : undefined;
        signal?.addEventListener("abort", abort, { once: true });
        port1.onmessage = ({ data }) => {
            cleanup();
            if (data.error) reject(new Error(data.error));
            else resolve(data.data);
        };
        window.parent.postMessage({ type: "lingyu:canvas", action, request }, parentOrigin, [port2]);
    });
}

export function chooseSiteKey(group: string, signal: AbortSignal) {
    return relay<string>("choose", { group }, signal);
}

export async function siteChannels(): Promise<ModelChannel[]> {
    const { owner, groups } = await relay<Catalog>("catalog");
    return [{
        id: "lingyu-" + owner, name: "灵屿 AI", baseUrl: site,
        groups: groups.map(group => ({
            id: `ly-${owner}-${group.id}`, name: group.name, hasApiKey: true, apiKey: "",
            models: group.models.filter(({ name }) => !/embedding|rerank|moderation/i.test(name)).map(({ name, billing }) => {
                const capability = billing === "image" || billing === "video" ? billing : guessCapability(name);
                let scriptId = defaultCallScriptId(name, capability);
                if (capability === "audio" && /tts|speech/i.test(name)) scriptId = "openai-audio";
                if (capability === "text" && /claude/i.test(name)) scriptId = "anthropic-text";
                if (capability === "text" && /gemini/i.test(name)) scriptId = "gemini-text";
                return { name, capability, scriptId };
            }),
        })).filter(group => group.models.length),
    }];
}

// Rebuild a Request so the browser serializes JSON, multipart references and boundaries identically.
// Never forward headers containing authentication, cookies or a user-supplied destination.
export function siteFetch(config: ModelExecutionConfig, onVideoDownload?: () => void): typeof fetch {
    return async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.origin !== site || !config.groupId) throw new Error("仅支持灵屿站内模型。");
        if (request.method === "GET" && url.pathname.endsWith("/content")) onVideoDownload?.();
        const { status, type, body } = await relay<{ status: number; type: string; body: Blob | ReadableStream }>("request", {
            group: config.groupId, model: config.model, path: url.pathname + url.search, method: request.method,
            type: request.headers.get("content-type") || "", accept: request.headers.get("accept"),
            body: request.body ? await request.blob() : undefined,
        }, request.signal);
        return new Response(status === 204 ? null : body, { status, headers: { "Content-Type": type } });
    };
}
