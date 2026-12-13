// Run after building the web app. Both listeners bind to loopback and never proxy to a real service.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(process.argv[2] || resolve(here, "../dist"));
const samples = resolve(here, "assets");
const entry = resolve(here, "../lingyu-entry");
const groups = [
    [1, "小红豆 生图", ["gpt-image-2.5", "gpt-image-2"]],
    [2, "Gemini 绘图", ["gemini-3-pro-image-preview", "gemini-2.5-flash-image"]],
    [3, "Seedance", ["dreamina-seedance-2.0-fast", "dreamina-seedance-2.0", "seedance2.5-720s"]],
    [4, "MiniMax", ["MiniMax-H3-2K-武庚纪", "MiniMax-H3-15S"]],
    [5, "灵屿全能", ["gpt-image-2.5", "gpt-image-2", "dreamina-seedance-2.0-fast", "gpt-6.3-astra", "tts-1"]],
    [6, "ChatGPT", ["gpt-6.3-astra", "gpt-6.2"]],
    [7, "语音合成", ["tts-1", "tts-1-hd"]],
    [8, "未授权分组", ["gpt-image-2"]],
].map(([id, name, models]) => ({ id, name, models: models.map(name => ({ name, pricing: { billing_mode: "token" } })) }));
const makeKey = (id, group, name) => ({
    id, user_id: 42, name, key: "preview-" + id, group_id: group, group_ids: [group], status: "active", quota: 0, quota_used: 0,
});
const keys = [
    makeKey(1, 1, "设计部"), makeKey(2, 3, "视频制作"), makeKey(3, 6, "对话"), makeKey(4, 7, "配音"),
    makeKey(5, 5, "日常创作"), makeKey(6, 5, "项目专用"),
    { ...makeKey(7, 2, "多分组"), group_ids: [2, 4] },
    { ...makeKey(8, 2, "过期"), expires_at: "2020-01-01" },
    { ...makeKey(9, 4, "用尽"), quota: 5, quota_used: 5 },
];
const tasks = new Map();
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webp": "image/webp", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".wasm": "application/wasm" };
async function file(res, root, path) {
    const name = resolve(root, "." + path);
    if (!name.startsWith(root + sep)) throw Error();
    const data = await readFile(name);
    res.writeHead(200, { "Content-Type": mime[extname(name)] || "application/octet-stream" });
    res.end(data);
}

async function serve(req, res, parent) {
    res.setHeader("Cache-Control", "no-store");
    const { pathname: path, searchParams } = new URL(req.url, "http://localhost");
    if (!parent) {
        if (path.startsWith("/samples/")) return file(res, samples, path.slice(8));
        return file(res, web, extname(path) ? path : "/index.html");
    }
    if (["/", "/entry.css", "/entry.js"].includes(path)) return file(res, entry, path === "/" ? "/index.html" : path);
    const send = (data, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
    };
    const success = data => send({ code: 0, data });
    const deny = () => send({ message: "模拟请求未通过分组校验。" }, 403);
    const auth = req.headers.authorization;
    if (path.startsWith("/api/v1/")) {
        if (auth !== "Bearer local-only") return deny();
        if (path === "/api/v1/auth/me") return success({ id: 42 });
        if (path === "/api/v1/groups/available") return success(groups.slice(0, -1));
        if (path === "/api/v1/model-plaza") return success({ groups });
        if (path === "/api/v1/keys") {
            if (req.method === "POST") {
                const { group_id, name } = await new Response(req).json();
                if (!groups.slice(0, -1).some(item => item.id === group_id)) return deny();
                const key = makeKey(keys.length + 1, group_id, name);
                keys.push(key);
                return success(key);
            }
            const items = keys.filter(key => key.group_ids.includes(Number(searchParams.get("group_id"))));
            return success({ items, page_size: 100, total: items.length });
        }
        if (path.startsWith("/api/v1/keys/")) return success(keys.find(key => key.id === Number(path.split("/").pop())));
        return deny();
    }
    const key = keys.find(item => auth === "Bearer " + item.key);
    if (!key || key.group_ids.length > 1 || key.expires_at || key.quota) return deny();
    if (path.startsWith("/v1/videos/")) {
        if (tasks.get(path.split("/")[3]) !== key.id) return deny();
        if (path.endsWith("/content")) return file(res, samples, "/sail.mp4");
        return send({ status: "completed" });
    }
    if (req.method !== "POST") return deny();
    const type = req.headers["content-type"] || "";
    const content = new Response(req, { headers: { "Content-Type": type } });
    const data = type.includes("multipart/") ? Object.fromEntries(await content.formData()) : await content.json();
    const model = data.model || path.split("/").pop().split(":")[0];
    if (!groups.find(group => group.id === key.group_id)?.models.some(item => item.name === model)) return deny();
    await wait(650);
    if (path === "/v1/videos") {
        const id = crypto.randomUUID();
        tasks.set(id, key.id);
        return send({ id, status: "queued" });
    }
    if (path === "/v1/audio/speech") return file(res, samples, "/chime.mp3");
    if (path === "/v1/responses") {
        const text = "可以试试三个连续的镜头。先从海平面慢慢推向灯塔，再跟随鲸鱼掠过云层，最后让画面停在落日下的白帆上。";
        const response = { id: "resp_demo", object: "response", created_at: 1800000000, model, status: "completed", output: [], usage: { input_tokens: 8, output_tokens: 12, total_tokens: 20 } };
        const item = { id: "msg_demo", type: "message", role: "assistant", content: [{ type: "output_text", text, annotations: [] }] };
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const event = (type, data) => res.write("event: " + type + "\ndata: " + JSON.stringify({ type, ...data }) + "\n\n");
        event("response.created", { response });
        event("response.output_item.added", { output_index: 0, item: { ...item, content: [] } });
        event("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: text });
        event("response.output_item.done", { output_index: 0, item });
        event("response.completed", { response: { ...response, output: [item] } });
        return res.end();
    }
    const image = (await readFile(resolve(samples, "whale.png"))).toString("base64");
    if (path.includes(":generateContent")) return send({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: image } }] } }] });
    return send({ data: [{ b64_json: image }] });
}

for (const port of [52674, 52675]) {
    createServer((req, res) => {
        if (req.headers.host !== "localhost:" + port) return res.writeHead(403).end();
        serve(req, res, port === 52674).catch(() => res.writeHead(404).end());
    }).listen(port, "127.0.0.1", () => console.log("http://localhost:" + port));
}
