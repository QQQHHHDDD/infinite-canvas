import { lingyuVideoScript } from "@infinite-canvas/model-runtime/call-scripts/lingyu";
import type { ModelChannel } from "@infinite-canvas/shared/channels";

const baseUrl = "https://aitkpro.online";
const modelNames = [
    "grok-imagine-video", "grok-imagine-video-1.5",
    "MiniMax-H3-15S", "MiniMax-H3-2K-武庚纪", "Muse-Video-720-10S",
    "dreamina-seedance-2.0", "dreamina-seedance-2.0-fast", "dreamina-seedance-2.0-mini",
    "dreamina-seedance-2.5", "dreamina-seedance-2.5-flash",
    "seedance2.0-930", "seedance-2.0-933", "seedance-2.0-720p-933s",
    "seedance2.5-480s", "seedance2.5-720", "seedance2.5-720s",
];
const supported = new Set(modelNames.map((name) => name.toLowerCase()));

export const defaultSiteChannel: ModelChannel = {
    id: "lingyu-site-channel",
    name: "灵屿 AI",
    baseUrl,
    groups: [{
        id: "lingyu-site-videos",
        name: "视频模型（填写密钥后使用）",
        apiKey: "",
        hasApiKey: false,
        models: modelNames.map((name) => ({ name, capability: "video", scriptId: lingyuVideoScript.id })),
    }],
};

export function isLingyuVideo(name: string) {
    return supported.has(name.toLowerCase());
}

// 仅在本站替换预选脚本，保留自定义绑定和其他渠道的同名模型。
export function bindSiteModels(channel: ModelChannel): ModelChannel {
    let url: URL;
    try {
        url = new URL(channel.baseUrl);
    } catch {
        return channel;
    }
    if (url.origin !== baseUrl || !["/", "/v1", "/v1/"].includes(url.pathname)) return channel;

    return {
        ...channel,
        groups: channel.groups.map((group) => ({
            ...group,
            models: group.models.map((model) => {
                if (!isLingyuVideo(model.name)) return model;
                const genericVideo = model.capability === "video" && [undefined, "openai-video", "grok-video-generations"].includes(model.scriptId);
                const misdetectedH3 = /^minimax-h3-/i.test(model.name) && model.capability === "text" && [undefined, "openai-text"].includes(model.scriptId);
                if (!genericVideo && !misdetectedH3) return model;
                return { ...model, capability: "video", scriptId: lingyuVideoScript.id };
            }),
        })),
    };
}
