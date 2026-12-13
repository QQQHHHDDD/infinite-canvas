import { lingyuVideoFamily, lingyuVideoScript } from "@infinite-canvas/model-runtime/call-scripts/lingyu";
import { computeVideoSize, inferVideoRatio } from "./media-size";
import type { ChannelModel, ModelChannel } from "@infinite-canvas/shared/channels";

const baseUrl = "https://aitkpro.online";

export function isLingyuVideo(name: string) {
    return lingyuVideoFamily(name) !== undefined;
}

export function unsupportedSiteVideo(model: ChannelModel) {
    return model.capability === "video" && !isLingyuVideo(model.name);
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
    const family = lingyuVideoFamily(name);
    if (!family) return;
    let { videoSeconds, vquality } = current;
    let ratio = inferVideoRatio(current.videoSize);
    const seconds = Number(videoSeconds);
    if (family === "h3twoK") {
        vquality = "1440";
        if (seconds < 5 || seconds > 15) videoSeconds = "6";
        if (!["16:9", "1:1", "9:16"].includes(ratio)) ratio = "16:9";
    } else if (family === "h3fixed") {
        videoSeconds = "15";
        ratio = "16:9";
        vquality = "720";
    } else if (family === "muse" || family === "musePreset") {
        vquality = "720";
        if (![5, 10, 15, 20, 30, 40, 50, 60].includes(seconds)) videoSeconds = "10";
        if (!["16:9", "1:1", "9:16"].includes(ratio)) ratio = "16:9";
    } else if (family === "seedanceMini") {
        vquality = "720";
        if (seconds < 4 || seconds > 15) videoSeconds = "6";
    } else {
        const fixed = family === "seedance" && name.match(/[-_](480|720|1080)[ps]?(?:[-_]|$)/i);
        if (fixed) vquality = fixed[1];
        else if (!["480", "720", "1080"].includes(vquality) || (family === "grok" && vquality === "1080")) vquality = "720";
    }
    const videoSize = vquality === current.vquality && ratio === inferVideoRatio(current.videoSize) ? current.videoSize : computeVideoSize(vquality, ratio);
    return { vquality, videoSize, videoSeconds };
}
