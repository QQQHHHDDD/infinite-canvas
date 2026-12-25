// This page runs on the site origin. Only catalog metadata and model results cross the frame boundary.
const preview = location.origin === "http://localhost:52674";
const canvasOrigin = preview ? "http://localhost:52675" : "https://canvas.aitkpro.online";
const frame = document.querySelector("iframe");
const theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
document.body.classList.toggle("dark", theme === "dark");
const session = () => preview ? "local-only" : localStorage.getItem("auth_token");
const signedOut = "登录已失效，请返回灵屿 AI 重新登录。";
let owner;
let catalog = [];
const selected = new Map();

async function api(path, token, options = {}) {
    if (!token || session() !== token) throw new Error(signedOut);
    const reply = await fetch("/api/v1/" + path, {
        ...options, headers: { Authorization: "Bearer " + token, ...options.headers },
        cache: "no-store", redirect: "error",
    });
    if (reply.status === 401 || session() !== token) throw new Error(signedOut);
    const result = await reply.json();
    if (!reply.ok || result.code !== 0) throw new Error(result.message || "暂时无法读取灵屿数据，请刷新重试。");
    return result.data;
}

async function loadCatalog(token) {
    const [user, groups, plaza] = await Promise.all(["auth/me", "groups/available", "model-plaza"].map(path => api(path, token)));
    if (!Number.isSafeInteger(user.id) || (owner && owner !== user.id)) throw new Error("账号已切换，请刷新画布。");
    owner = user.id;
    const allowed = new Set(groups.map(group => group.id));
    catalog = plaza.groups.filter(group => allowed.has(group.id)).map(group => ({
        id: group.id, name: group.name,
        models: group.models.map(({ name, pricing }) => ({ name, billing: pricing?.billing_mode })),
    }));
    return { owner, groups: catalog, preview };
}

function usable(key, groupId) {
    const ids = key.group_ids?.length ? key.group_ids : [key.group_id];
    return key.user_id === owner && key.status === "active" && ids.length === 1 && ids[0] === groupId
        && (!key.expires_at || Date.parse(key.expires_at) > Date.now())
        && (!key.quota || key.quota_used < key.quota);
}

async function groupKeys(groupId, token) {
    const result = [];
    for (let page = 1; ; page++) {
        const { items, total, page_size } = await api(`keys?status=active&group_id=${groupId}&page=${page}&page_size=100`, token);
        result.push(...items.filter(item => usable(item, groupId)));
        if (!items.length || !(page * (page_size || items.length) < total)) return result;
    }
}

// Confirm in the trusted parent. A message from the canvas cannot authorize creation on its own.
function choose(group, keys, signal) {
    const dialog = document.querySelector("dialog");
    const select = dialog.querySelector("select");
    select.hidden = !keys.length;
    select.replaceChildren(...keys.map(key => new Option(key.name, String(key.id))));
    dialog.querySelector("h2").textContent = keys.length ? "选择「" + group.name + "」的密钥" : "首次使用「" + group.name + "」";
    dialog.querySelector("p").textContent = (keys.length
        ? "画布会记住该分组使用的密钥，可在设置中更换。"
        : "为这个分组创建一把画布专用密钥并继续生成。可在灵屿 AI 的「API 密钥」中管理或停用。")
        + (preview ? " 本地预览只模拟授权和生成，不会扣费。" : "");
    dialog.querySelector("[value=ok]").textContent = keys.length ? "确认使用" : "创建并继续";
    dialog.returnValue = "cancel";
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const cancel = () => dialog.close("cancel");
        dialog.onclose = () => {
            signal.removeEventListener("abort", cancel);
            frame.contentWindow.focus();
            if (dialog.returnValue !== "ok") reject(new Error("已取消授权，未提交生成。"));
            else resolve(keys.find(key => key.id === Number(select.value)));
        };
        signal.addEventListener("abort", cancel);
        dialog.showModal();
    });
}

let queue = Promise.resolve();
async function authorize(group, token, signal, task, manual) {
    signal.throwIfAborted();
    const name = "灵屿画布 - " + group.name;
    const slot = `lingyu:${owner}:${group.id}`;
    const taskSlot = task && slot + ":video:" + task;
    const savedId = Number(localStorage.getItem(taskSlot || slot));
    let key;
    if (task) {
        if (!savedId) throw new Error("找不到该视频任务的原授权，请使用提交任务的浏览器和账号查询。");
        key = selected.get(savedId) || await api("keys/" + savedId, token);
    } else {
        const keys = await groupKeys(group.id, token);
        if (manual && !keys.length) throw new Error("还没有可用的单分组密钥，首次生成时可确认创建。");
        if (!manual) {
            key = savedId ? keys.find(item => item.id === savedId) : keys.length === 1 ? keys[0] : undefined;
        }
        if (!key) key = await choose(group, keys, signal);
        signal.throwIfAborted();
        if (!key) {
            key = await api("keys", token, {
                method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
                body: JSON.stringify({ name, group_id: group.id, concurrency_limit: 0 }),
            });
        }
    }
    if (session() !== token) throw new Error(signedOut);
    if (!usable(key, group.id) || !key.key) throw new Error("该分组授权不可用，请在灵屿 AI 检查密钥状态。");
    selected.set(key.id, key);
    if (!task) localStorage.setItem(slot, String(key.id));
    return { key, slot };
}

const createPath = /^\/v1\/(?:images\/(?:generations|edits)|videos(?:\/generations)?|audio\/speech|responses|chat\/completions|messages)$/;
const geminiPath = /^\/v1beta\/models\/[^/]+:(?:generateContent|streamGenerateContent)$/;
const videoPath = /^\/v1\/videos\/([\w.-]+)(?:\/content)?$/;
const videoOutputs = new Map();

// 站内记录使用独立编号。按 Sub2API 的成片标识匹配，不按提交时间猜测，也不请求外部地址。
function videoIdentity(record, taskId) {
    const raw = record?.video?.url || record?.content?.video_url || record?.metadata?.url || record?.video_url || record?.url;
    if (typeof raw !== "string" || !URL.canParse(raw)) return;
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname.endsWith("/videos/" + taskId + "/content")) return;
    for (const name of [...url.searchParams.keys()]) {
        if (/^(x-amz-|x-goog-|(?:sig|signature|token|expires|policy|key-pair-id)$)/i.test(name)) url.searchParams.delete(name);
    }
    url.searchParams.sort();
    const query = url.searchParams.toString().replaceAll("%7E", "~").replaceAll("*", "%2A");
    // Match ParseVideoTaskReceipt's host:path:query, including the final colon for an empty query.
    return [url.hostname, url.pathname, query].join(":");
}

async function historyVideo(identity, keyId, model, token, signal) {
    const params = new URLSearchParams({ api_key_id: keyId, model, refresh: "1", page_size: "100" });
    let path;
    for (let page = 1; ; page++) {
        params.set("page", page);
        const { items, pages } = await api("video-tasks?" + params, token, { signal });
        for (const task of items) {
            if (task.api_key_id !== keyId || task.model !== model || task.status !== "completed" ||
                !/^[a-f0-9-]{36}$/.test(task.id) || task.outputs?.length !== 1) continue;
            const bytes = new TextEncoder().encode(task.id + ":0:" + identity);
            const hash = await crypto.subtle.digest("SHA-256", bytes);
            const id = Array.from(new Uint8Array(hash, 0, 12), byte => byte.toString(16).padStart(2, "0")).join("");
            if (task.outputs[0].id !== id) continue;
            if (path) return;
            path = "/api/v1/video-tasks/" + task.id + "/outputs/" + id + "/content";
        }
        if (!items.length || !(page < pages)) break;
    }
    signal.throwIfAborted();
    if (!path || session() !== token) return;
    const reply = await fetch(path, {
        signal, cache: "no-store", redirect: "error", credentials: "omit",
        headers: { Authorization: "Bearer " + token, Accept: "video/*" },
    });
    if (reply.status === 401) throw new Error(signedOut);
    if (reply.ok && reply.headers.get("Content-Type")?.startsWith("video/")) return reply;
    await reply.body?.cancel();
}

async function groupAccess(group, token, signal, task, manual = false) {
    const user = await api("auth/me", token, { signal });
    if (user.id !== owner) throw new Error("账号已切换，请刷新画布。");
    const run = queue.then(() => authorize(group, token, signal, task, manual));
    queue = run.catch(() => {});
    return run;
}

async function modelRequest(data, token, signal) {
    const { path, method, type, body, model } = data;
    const group = catalog.find(item => data.group === `ly-${owner}-${item.id}`);
    if (!group?.models.some(item => item.name === model)) throw new Error("分组或模型已不可用，请刷新画布。");
    const url = new URL(path, location.origin);
    const query = method === "GET" && url.pathname.match(videoPath);
    const isGemini = geminiPath.test(url.pathname);
    if (url.origin !== location.origin || (!query && !(method === "POST" && (createPath.test(url.pathname) || isGemini)))) {
        throw new Error("不支持这个模型接口。");
    }
    if (!query) {
        const actual = isGemini ? decodeURIComponent(url.pathname.split("/").pop().split(":")[0])
            : type.startsWith("multipart/form-data") ? (await new Response(body, { headers: { "Content-Type": type } }).formData()).get("model")
            : JSON.parse(await body.text()).model;
        if (actual !== model) throw new Error("提交模型与所选模型不一致。");
    }
    const { key, slot } = await groupAccess(group, token, signal, query?.[1]);
    if (session() !== token) throw new Error(signedOut);
    const headers = new Headers({ Authorization: "Bearer " + key.key });
    if (type) headers.set("Content-Type", type);
    if (isGemini) headers.set("x-goog-api-key", key.key);
    if (data.accept) headers.set("Accept", data.accept);
    const endpoint = url.pathname + (isGemini && url.searchParams.get("alt") === "sse" ? "?alt=sse" : "");
    const download = query && endpoint.endsWith("/content");
    const taskKey = query && key.id + ":" + query[1];
    if (download && videoOutputs.has(taskKey)) {
        const identity = videoOutputs.get(taskKey);
        videoOutputs.delete(taskKey);
        // 有直链的任务优先走站内成片接口；无匹配或读取失败时仍可走原下载接口。
        const video = await historyVideo(identity, key.id, model, token, signal).catch(error => {
            if (error.message === signedOut) throw error;
        });
        signal.throwIfAborted();
        if (session() !== token) throw new Error(signedOut);
        if (video) return video;
    }
    const reply = await fetch(endpoint, { method, body, headers, signal, credentials: "omit", redirect: "error" });
    if (query && !download && reply.ok) {
        const result = await reply.clone().json().catch(() => null);
        const record = result?.data || result;
        videoOutputs.delete(taskKey);
        if (["completed", "done", "succeeded"].includes(String(record?.status).toLowerCase())) {
            const identity = videoIdentity(record, query[1]);
            if (identity) videoOutputs.set(taskKey, identity);
        }
    }
    if (!query && reply.ok && url.pathname.startsWith("/v1/videos")) {
        const result = await reply.clone().json();
        const record = result.data || result;
        const id = /^grok/i.test(model) ? record.request_id || record.id || record.task_id : record.id || record.task_id || record.request_id;
        if (id) localStorage.setItem(slot + ":video:" + id, String(key.id));
    }
    return reply;
}

window.addEventListener("message", async (event) => {
    const port = event.ports[0];
    if (event.origin !== canvasOrigin || event.source !== frame.contentWindow || !port || event.data?.type !== "lingyu:canvas") return;
    const controller = new AbortController();
    port.onmessage = () => controller.abort();
    try {
        const token = session();
        if (event.data.action === "catalog") {
            port.postMessage({ data: await loadCatalog(token) });
        } else if (event.data.action === "choose") {
            const group = catalog.find(item => event.data.request?.group === `ly-${owner}-${item.id}`);
            if (!group) throw new Error("分组已不可用，请刷新分组。");
            await groupAccess(group, token, controller.signal, undefined, true);
            port.postMessage({ data: "已更新「" + group.name + "」的密钥选择" });
        } else if (event.data.action === "request") {
            const reply = await modelRequest(event.data.request, token, controller.signal);
            const type = reply.headers.get("Content-Type") || "";
            const stream = type.includes("text/event-stream") && reply.body;
            const body = stream || await reply.blob();
            if (session() !== token) throw new Error(signedOut);
            port.postMessage({ data: { status: reply.status, type, body } }, stream ? [stream] : []);
        }
    } catch (error) {
        port.postMessage({ error: error.message || "请求失败，请重试。" });
    } finally {
        port.close();
    }
});
frame.src = canvasOrigin + "/?theme=" + theme;
