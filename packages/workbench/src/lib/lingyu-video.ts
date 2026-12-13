import { lingyuVideoScript } from "@infinite-canvas/model-runtime/call-scripts/lingyu";
import { computeVideoSize, inferVideoRatio } from "./media-size";
import type { ModelChannel } from "@infinite-canvas/shared/channels";

const baseUrl = "https://aitkpro.online";
export const modelNames = [
    "grok-imagine-video", "grok-imagine-video-1.5",
    "MiniMax-H3-15S", "MiniMax-H3-2K-武庚纪", "Muse-Video-720-10S",
    "dreamina-seedance-2.0", "dreamina-seedance-2.0-fast", "dreamina-seedance-2.0-mini",
    "dreamina-seedance-2.5", "dreamina-seedance-2.5-flash",
    "seedance2.0-930", "seedance-2.0-933", "seedance-2.0-720p-933s",
    "seedance2.5-480s", "seedance2.5-720", "seedance2.5-720s",
];
const supported = new Set(modelNames.map((name) => name.toLowerCase()));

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

export type VideoPreset = { videoSize: string; videoSeconds: string; vquality: string };

// Apply only when selecting a model. Keep compatible choices, and still validate at submission.
export function siteVideoPreset(name: string, current: VideoPreset): VideoPreset | undefined {
    if (!isLingyuVideo(name)) return;
    const model = name.toLowerCase();
    let { videoSeconds, vquality } = current;
    let ratio = inferVideoRatio(current.videoSize);
    const seconds = Number(videoSeconds);
    if (model.includes("minimax-h3-2k")) {
        vquality = "1440";
        if (seconds < 5 || seconds > 15) videoSeconds = "6";
        if (!["16:9", "1:1", "9:16"].includes(ratio)) ratio = "16:9";
    } else if (model === "minimax-h3-15s") {
        videoSeconds = "15";
        ratio = "16:9";
        vquality = "720";
    } else if (model.startsWith("muse-")) {
        vquality = "720";
        if (![5, 10, 15, 20, 30, 40, 50, 60].includes(seconds)) videoSeconds = "10";
        if (!["16:9", "1:1", "9:16"].includes(ratio)) ratio = "16:9";
    } else {
        if (model === "seedance2.5-480s") vquality = "480";
        else if (!["480", "720", "1080"].includes(vquality) || /720|seedance-2.0-mini/.test(model)) vquality = "720";
        if (model === "dreamina-seedance-2.0-mini" && (seconds < 4 || seconds > 15)) videoSeconds = "6";
    }
    const videoSize = vquality === current.vquality && ratio === inferVideoRatio(current.videoSize) ? current.videoSize : computeVideoSize(vquality, ratio);
    return { vquality, videoSize, videoSeconds };
}
