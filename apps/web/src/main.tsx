import { entryUrl } from "@infinite-canvas/workbench/services/lingyu";
import { startBrowser } from "@infinite-canvas/workbench/startup/browser";

// 已打开的主站标签页可能仍缓存着旧的子域名菜单。只保留主题，不传递用户信息。
const params = new URLSearchParams(location.search);
if (window.parent !== window && params.get("ui_mode") === "embedded" && params.get("src_host") === new URL(entryUrl).origin) {
    const entry = new URL("/lingyu-canvas/", entryUrl);
    entry.searchParams.set("theme", params.get("theme") === "dark" ? "dark" : "light");
    location.replace(entry);
} else void startBrowser().then(() => import("./bootstrap")).catch((error) => {
    console.error("[web] startup failed", error);
    const root = document.getElementById("root")!;
    root.style.cssText = "height:100dvh;display:grid;justify-items:center;align-content:center;gap:20px;font:15px system-ui";
    root.textContent = error instanceof Error ? error.message : "暂时无法打开画布，请稍后重试。";
    if (window.parent === window) {
        const link = document.createElement("a");
        link.textContent = "进入灵屿画布";
        link.href = entryUrl;
        root.append(link);
        return;
    }
    const button = document.createElement("button");
    button.textContent = "重试";
    button.onclick = () => location.reload();
    root.append(button);
});
