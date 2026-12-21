import type { CallScript } from "@infinite-canvas/shared/models";
import { createCallScriptSource } from "./template.js";

// 按协议分支匹配，具体变体先于通用系列。只识别名称边界，不改写发给上游的模型名。
const videoFamilies = [
    ["musePreset", /^muse[-_]video[-_]\d+p?[-_]\d+s(?:[-_]|$)/i],
    ["muse", /^muse[-_]video(?:[-_]|$)/i],
    ["h3fixed", /^minimax[-_]h3[-_]15s(?:[-_]|$)/i],
    ["h3twoK", /^minimax[-_]h3[-_]2k(?:[-_]|$)/i],
    ["grok15", /^grok[-_]imagine[-_]video[-_]1\.5(?:[-_]|$)/i],
    ["grok", /^grok[-_]imagine[-_]video(?:[-_]|$)/i],
    ["seedanceMini", /^(?:dreamina[-_])?seedance(?:[-_]?\d+(?:\.\d+)?)?[-_]mini(?:[-_]|$)/i],
    ["seedance", /^(?:dreamina[-_])?seedance(?:[-_]|\d|$)/i],
] as const;

export function lingyuVideoFamily(name: string) {
    const model = name.trim();
    return videoFamilies.find(([, pattern]) => pattern.test(model))?.[0];
}

// 调用脚本独立运行，从同一份静态规则生成匹配表。
const scriptFamilies = videoFamilies.map(([family, pattern]) => `["${family}", ${pattern}]`).join(",\n    ");

export const lingyuVideoScript: CallScript = {
    id: "lingyu-site-video-v1",
    name: "灵屿视频",
    description: "适用于 aitkpro.online 的 Grok、MiniMax H3、Muse 与 Seedance 视频模型。",
    capability: "video",
    source: createCallScriptSource("video", String.raw`const {
    model,
    apiKey,
    prompt = "",
    images = [],
    videos = [],
    audios = [],
    taskId,
    options = {},
    utils,
} = params;

const failedStatuses = [
    "failed",
    "failure",
    "error",
    "canceled",
    "cancelled",
    "expired",
    "moderated",
    "rejected",
];
const completedStatuses = [
    "completed",
    "done",
    "succeeded",
    "success",
];

function canceled(error) {
    return error?.name === "AbortError" ||
        error?.name === "CanceledError" ||
        error?.code === "ERR_CANCELED";
}

function safeText(value) {
    if (typeof value !== "string") {
        return "";
    }
    let text = value;
    if (apiKey) {
        text = text.split(apiKey).join("[已隐藏]");
    }
    return text
        .replace(/Bearer\s+[^\s"'<>]+|\bsk-[\w.-]+/gi, "[已隐藏]")
        .replace(/https?:\/\/[^\s"'<>]+/gi, "[链接]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 400);
}

// 此版本画布从 cause.data.message 读取自定义错误详情。
function scriptError(message, status) {
    return new Error(message, {
        cause: {
            status,
            data: {
                message,
            },
        },
    });
}

function detail(reply, fallback) {
    const conflict = Array.isArray(reply?.conflicts)
        ? reply.conflicts.find((item) => typeof item?.detail === "string")
        : undefined;
    return [
        conflict?.detail,
        reply?.error?.message,
        reply?.error,
        reply?.message,
        reply?.msg,
        fallback,
    ].map(safeText).find(Boolean) || "渠道未返回错误详情";
}

function stateOf(reply) {
    return String(reply?.status || reply?.state || "")
        .trim()
        .toLowerCase();
}

function decode(reply) {
    if (typeof reply === "string") {
        try {
            reply = JSON.parse(reply);
        } catch {
            throw scriptError("渠道返回的内容不是 JSON，请检查渠道地址和调用记录");
        }
    }
    if (!reply || typeof reply !== "object" || Array.isArray(reply)) {
        throw scriptError("渠道没有返回有效的 JSON 对象");
    }
    const nested = reply.data;
    const state = nested && typeof nested === "object" && !Array.isArray(nested)
        ? nested
        : reply;
    if (taskId && failedStatuses.includes(stateOf(state))) {
        return state;
    }
    for (const item of [reply, state]) {
        if (
            item.error ||
            item.success === false ||
            (
                item.code != null &&
                ![0, "0", 200, "200", "success"].includes(item.code)
            )
        ) {
            throw scriptError(detail(item, "视频接口请求失败"));
        }
    }
    return state;
}

async function errorReply(error) {
    let reply = error?.response?.data || error?.cause?.data;
    if (reply instanceof Blob && reply.size <= 65536) {
        reply = await reply.text();
    }
    if (typeof reply === "string") {
        try {
            reply = JSON.parse(reply);
        } catch {
            return undefined;
        }
    }
    return reply;
}

async function requestFailure(error, context) {
    if (canceled(error)) {
        throw error;
    }
    const reply = await errorReply(error);
    const status = error?.response?.status || error?.cause?.status;
    const http = Number.isInteger(status) ? "（HTTP " + status + "）" : "";
    throw scriptError(
        context + http + "：" + detail(reply, error?.message),
        status,
    );
}

// 画布保存创建返回的 id，随后以 taskId 调用本分支。
// 一次调用只查询一次，不重新提交，也不在脚本里循环等待。
if (taskId != null && taskId !== "") {
    const path = "/videos/" + encodeURIComponent(String(taskId));
    let state;
    try {
        state = decode(await utils.http.get(path));
    } catch (error) {
        if (canceled(error)) {
            throw error;
        }
        const reply = await errorReply(error);
        const failed = reply?.data || reply;
        if (failedStatuses.includes(stateOf(failed))) {
            return {
                status: "failed",
                message: detail(failed, "视频生成失败"),
            };
        }
        return await requestFailure(error, "查询原视频任务失败");
    }

    const status = stateOf(state);
    if (failedStatuses.includes(status)) {
        return {
            status: "failed",
            message: detail(state, "视频任务已终止：" + status),
        };
    }
    const outputUrl = [
        state.video?.url,
        state.video_url,
        state.result_url,
        state.result?.url,
        state.content?.video_url,
        state.content?.url,
        state.output?.video_url,
        state.url,
    ].find((value) => typeof value === "string" && value.trim());
    // xAI 的部分完成响应只有 video.url；有处理中状态时继续等待。
    const completed = completedStatuses.includes(status) || (!status && outputUrl);
    if (!completed) {
        if (!status) {
            throw scriptError("查询响应缺少任务状态，请保留原任务号并检查调用记录");
        }
        return {
            status: "pending",
        };
    }

    // 服务器提供统一的鉴权下载接口，避免把渠道密钥发给成片 CDN。
    let blob;
    try {
        blob = await utils.http.get(path + "/content", {
            responseType: "blob",
        });
    } catch (error) {
        return await requestFailure(error, "任务已完成，下载成片失败；请继续查询原任务");
    }
    if (
        !(blob instanceof Blob) ||
        blob.size < 12 ||
        await blob.slice(4, 8).text() !== "ftyp"
    ) {
        throw scriptError("任务已完成，但下载接口未返回有效 MP4；请继续查询原任务");
    }
    return {
        status: "completed",
        result: blob.type === "video/mp4"
            ? blob
            : new Blob([blob], {
                type: "video/mp4",
            }),
    };
}

const name = String(model || "").trim();
const family = [
    ${scriptFamilies}
].find(([, pattern]) => pattern.test(name))?.[0];
if (!family) {
    throw scriptError("灵屿画布尚未适配该视频模型，请选择其他模型");
}
if (!String(apiKey || "").trim()) {
    throw scriptError("请在渠道设置里填写自己的 API Key");
}
const textPrompt = String(prompt);
if (!textPrompt.trim()) {
    throw scriptError("请填写视频提示词");
}
for (const inputs of [images, videos, audios]) {
    if (!Array.isArray(inputs)) {
        throw scriptError("参考素材参数必须是数组");
    }
}

const h3 = family === "h3fixed" || family === "h3twoK";
const grok = family === "grok" || family === "grok15";
const duration = Number(options.seconds ?? (family === "h3fixed" ? 15 : 10));
if (!Number.isInteger(duration) || duration < 1) {
    throw scriptError("视频时长必须是正整数秒");
}
const mode = options.mode || "frames";
if (!["frames", "reference"].includes(mode)) {
    throw scriptError("视频模式请选择首尾帧或多素材参考");
}
let aspect = String(options.ratio || "").trim();
if (!aspect || aspect === "auto") {
    const dimensions = String(options.size || "").match(/^(\d+)x(\d+)$/i);
    if (dimensions && Number(dimensions[1]) > 0 && Number(dimensions[2]) > 0) {
        const width = Number(dimensions[1]);
        const height = Number(dimensions[2]);
        let a = width;
        let b = height;
        while (b) {
            const remainder = a % b;
            a = b;
            b = remainder;
        }
        aspect = (width / a) + ":" + (height / a);
    } else {
        aspect = "16:9";
    }
}
if (!/^[1-9]\d*:[1-9]\d*$/.test(aspect)) {
    throw scriptError("视频比例格式应为 16:9、9:16 等宽高比");
}
const quality = String(options.resolution || "720p").trim().toLowerCase();
const resolution = /^\d+$/.test(quality) ? quality + "p" : quality;
const hasMedia = images.length + videos.length + audios.length > 0;
const reference = mode === "reference" ||
    images.length > 2 ||
    (!grok && (videos.length > 0 || audios.length > 0));
const generationMode = !hasMedia
    ? "text"
    : videos.length || audios.length ? "multimodal" : "reference";

async function inlineUrl(source) {
    if (typeof source === "string" && /^(?:https?:\/\/|data:)/i.test(source)) {
        return source;
    }
    return await utils.toDataUrl(source);
}

async function mediaItem(kind, source, role) {
    const url = await inlineUrl(source);
    const field = kind + "_url";
    if (!h3 && reference) {
        return {
            type: "input_" + kind,
            [field]: url,
        };
    }
    const item = {
        type: field,
        [field]: { url },
    };
    if (h3) {
        item.role = role;
    }
    return item;
}

async function contentItems() {
    const content = [];
    for (const [index, source] of images.entries()) {
        const role = reference
            ? "reference_image"
            : index === 0 ? "first_frame" : "last_frame";
        content.push(await mediaItem("image", source, role));
    }
    for (const source of videos) {
        content.push(await mediaItem("video", source, "reference_video"));
    }
    for (const source of audios) {
        content.push(await mediaItem("audio", source, "reference_audio"));
    }
    return content;
}

async function appendFrame(form, field, source, filename) {
    const blob = await utils.toBlob(source);
    const extensions = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/webp": "webp",
    };
    const extension = extensions[blob.type];
    form.append(field, blob, extension ? filename + "." + extension : filename);
}

async function publicUrls(inputs) {
    const urls = [];
    for (const source of inputs) {
        // 本地素材使用画布配置的 S3 公开链接；未配置时由工具明确提示。
        const url = new URL(await utils.toPublicUrl(source));
        if (url.protocol !== "https:" || url.username || url.password) {
            throw scriptError("参考素材需要可直接访问的 HTTPS 链接");
        }
        urls.push(url.href);
    }
    return urls;
}

let body;
if (h3) {
    if (Array.from(textPrompt).length > 7000) {
        throw scriptError("MiniMax-H3 提示词最多 7000 字");
    }
    if (family === "h3fixed" && duration !== 15) {
        throw scriptError("MiniMax-H3-15S 的当前计费分组要求 15 秒，请调整时长");
    }
    if (family === "h3fixed" && aspect !== "16:9") {
        throw scriptError("MiniMax-H3-15S 在本站只支持 16:9；竖屏请选择 MiniMax-H3-2K-武庚纪，并设为 1440p");
    }
    // 当前网关仍限制 H3 最多 15 秒，尽管 2K 分组说明写有 28 秒。
    if (family === "h3twoK" && (duration < 5 || duration > 15)) {
        throw scriptError("MiniMax-H3-2K 当前网关可用 5–15 秒，请调整时长");
    }
    if (!["16:9", "9:16", "1:1"].includes(aspect)) {
        throw scriptError("MiniMax-H3 请使用 16:9、9:16 或 1:1");
    }
    if (
        family === "h3twoK" &&
        options.resolution &&
        !["1440p", "2k", "2kp"].includes(resolution)
    ) {
        throw scriptError("MiniMax-H3-2K 请在画布选择 1440p，接口使用 2k 档位");
    }
    if (images.length > 9 || videos.length > 3 || audios.length > 3) {
        throw scriptError("MiniMax-H3 最多支持 9 张图、3 段视频、3 段音频");
    }
    body = {
        model: name,
        prompt: textPrompt,
        seconds: String(duration),
        ratio: aspect,
        metadata: {
            ratio: aspect,
        },
    };
    if (family === "h3twoK") {
        body.aspect_ratio = aspect;
        body.resolution = "2k";
        // frames 是画布的选项，通联通过首尾帧字段区分图片用途。
        body.generation_mode = generationMode;
        if (images.length) {
            const urls = await publicUrls(images);
            if (reference) {
                body.reference_images = urls;
            } else {
                body.first_frame = urls[0];
                if (urls[1]) body.last_frame = urls[1];
            }
            // 同一批图片仍交给站内网关做内容检查。
            body.metadata.content = urls.map((url) => ({
                type: "image_url",
                image_url: { url },
            }));
        }
        if (videos.length) body.reference_videos = await publicUrls(videos);
        if (audios.length) body.reference_audios = await publicUrls(audios);
    } else if (hasMedia) {
        body.mode = reference ? "reference" : "frames";
        body.metadata.content = await contentItems();
    }
} else if (grok) {
    if (videos.length || audios.length) {
        throw scriptError("Grok 视频生成支持文字和图片；参考视频编辑不属于本脚本的生成模式");
    }
    const v15 = family === "grok15";
    const guide = reference && images.length > 0;
    const limit = guide && !v15 ? 10 : 15;
    if (duration > limit) {
        throw scriptError("当前 Grok 模式最多 " + limit + " 秒");
    }
    const resolutions = v15 && !guide
        ? ["480p", "720p", "1080p"]
        : ["480p", "720p"];
    if (!resolutions.includes(resolution)) {
        throw scriptError("当前 Grok 模式支持 " + resolutions.join("、"));
    }
    if (guide && images.length > (v15 ? 14 : 7)) {
        throw scriptError("Grok 参考图数量超过当前模型上限");
    }
    if (!guide && images.length > 1 && !v15) {
        throw scriptError("同时使用首尾帧请选择 grok-imagine-video-1.5");
    }
    body = {
        model: name,
        prompt: textPrompt,
        duration,
        aspect_ratio: aspect,
        resolution,
    };
    if (guide) {
        body.reference_images = [];
        for (const source of images) {
            body.reference_images.push({
                url: await inlineUrl(source),
            });
        }
    } else if (images.length) {
        body.image = {
            url: await inlineUrl(images[0]),
        };
        if (images[1]) {
            body.last_frame = {
                url: await inlineUrl(images[1]),
            };
        }
    }
} else if (family === "muse" || family === "musePreset") {
    if (![5, 10, 15, 20, 30, 40, 50, 60].includes(duration)) {
        throw scriptError("Muse 可选 5、10、15、20、30、40、50、60 秒");
    }
    if (family === "musePreset" && resolution !== "720p") {
        throw scriptError("Muse 当前模型只支持 720p");
    }
    if (!["16:9", "9:16", "1:1"].includes(aspect)) {
        throw scriptError("Muse 请使用 16:9、9:16 或 1:1");
    }
    if (hasMedia && mode === "frames") {
        throw scriptError("Muse 不支持首尾帧；请将视频模式改为多素材参考");
    }
    if (images.length > 8 || videos.length > 1 || audios.length > 1) {
        throw scriptError("Muse 最多支持 8 张图、1 段视频、1 段音频");
    }
    // 基础接口只接受 aspect_ratio，规格型接口使用 ratio 和显式生成模式。
    body = { model: name, prompt: textPrompt, duration };
    if (family === "muse") {
        if (videos.length || audios.length) {
            throw scriptError("该 Muse 模型暂不支持视频或音频参考，请移除素材或切换模型");
        }
        body.aspect_ratio = aspect;
        if (images.length) body.images = await publicUrls(images);
    } else {
        body.ratio = aspect;
        body.resolution = resolution;
        body.generation_mode = generationMode;
        if (images.length) body.reference_images = await publicUrls(images);
        if (videos.length) body.reference_videos = await publicUrls(videos);
        if (audios.length) body.reference_audios = await publicUrls(audios);
    }
} else if (family === "seedanceMini") {
    if (duration < 4 || duration > 15) {
        throw scriptError("Seedance 2.0 Mini 可选 4–15 秒");
    }
    if (resolution !== "720p") {
        throw scriptError("Seedance 2.0 Mini 请使用 720p");
    }
    if (
        images.length > 9 ||
        videos.length > 3 ||
        audios.length > 3 ||
        images.length + videos.length + audios.length > 12
    ) {
        throw scriptError("Seedance Mini 最多 9 图、3 视频、3 音频，素材总数不超过 12");
    }
    body = {
        model: name,
        prompt: textPrompt,
        seconds: duration,
        resolution,
        aspect_ratio: aspect,
        metadata: {
            content: await contentItems(),
        },
    };
} else {
    // 多素材使用 JSON；首尾帧仍用各自的文件字段。
    if (!["480p", "720p", "1080p"].includes(resolution)) {
        throw scriptError("Seedance 请使用 480p、720p 或 1080p，具体档位由所选模型决定");
    }
    const [widthRatio, heightRatio] = aspect.split(":").map(Number);
    const pixels = parseInt(resolution, 10);
    const even = (value) => Math.max(2, Math.round(value / 2) * 2);
    const size = /^[1-9]\d*x[1-9]\d*$/i.test(options.size || "")
        ? options.size
        : even(pixels * widthRatio / Math.min(widthRatio, heightRatio)) +
            "x" + even(pixels * heightRatio / Math.min(widthRatio, heightRatio));
    const fields = { model: name, prompt: textPrompt, seconds: duration, size };
    const generate_audio = options.generateAudio !== false && options.generateAudio !== "false";
    const watermark = options.watermark === true || options.watermark === "true";
    if (reference && hasMedia) {
        body = {
            ...fields,
            metadata: {
                generate_audio,
                watermark,
                content: await contentItems(),
            },
        };
    } else {
        body = new FormData();
        for (const [key, value] of Object.entries({
            ...fields,
            ratio: aspect,
            resolution_name: resolution,
            generate_audio,
            watermark,
            mode: reference ? "reference" : "frames",
        })) {
            body.set(key, String(value));
        }
        for (const [index, source] of images.entries()) {
            const field = index === 0 ? "first_frame" : "last_frame";
            await appendFrame(body, field, source, "image_" + (index + 1));
        }
    }
}

// 站内各系列均提供 /v1/videos 创建入口，服务器负责转发对应协议。
// 创建失败不自动换格式重试，避免一次点击提交多笔付费任务。
let created;
try {
    created = decode(await utils.http.post("/videos", body));
} catch (error) {
    return await requestFailure(error, name + " 创建失败；如为断网或超时，请先核对渠道记录");
}
const candidates = grok
    ? [created.request_id, created.id, created.task_id]
    : [created.id, created.task_id, created.request_id];
const id = candidates.find((value) => {
    return typeof value === "string" && value.trim();
});
if (!id) {
    throw scriptError("创建响应没有任务编号，请先核对渠道记录，避免重复提交");
}
return {
    id: id.trim(),
};`) + "\n",
};
