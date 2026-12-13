import type { Plugin } from "vite";
import { workbenchViteConfig } from "../../packages/workbench/vite";

// 入口的动态导入只负责启动。提前下载它们的静态依赖，仍由 startBrowser 按原顺序执行。
const preloadStartup: Plugin = {
    name: "preload-web-startup",
    apply: "build",
    transformIndexHtml(html, { bundle, chunk }) {
        if (!bundle || !chunk) return;
        const files = new Set(chunk.dynamicImports);
        for (const file of files) {
            const part = bundle[file];
            if (part?.type !== "chunk") continue;
            for (const dep of part.imports) {
                if (dep !== chunk.fileName && bundle[dep]) files.add(dep);
            }
            for (const css of part.viteMetadata?.importedCss ?? []) files.add(css);
        }
        const base = (process.env.VITE_BASE || "/").replace(/\/?$/, "/");
        return [...files].filter(file => !html.includes(`href="${base}${file}"`)).map(file => ({
            tag: "link",
            attrs: {
                href: base + file,
                crossorigin: true,
                ...(file.endsWith(".css") ? { rel: "preload", as: "style" } : { rel: "modulepreload" }),
            },
            injectTo: "head" as const,
        }));
    },
};

const config = workbenchViteConfig(new URL("./", import.meta.url));
config.plugins?.push(preloadStartup);
export default config;
