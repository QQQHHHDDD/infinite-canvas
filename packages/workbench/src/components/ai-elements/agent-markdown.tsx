import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { lazy, Suspense } from "react";
import type { DiagramPlugin, StreamdownProps } from "streamdown";

const Streamdown = lazy(() => import("streamdown").then(({ Streamdown }) => ({ default: Streamdown })));

const lazyMermaid: DiagramPlugin = {
    name: "mermaid",
    type: "diagram",
    language: "mermaid",
    getMermaid(config) {
        return {
            initialize(nextConfig) {
                config = nextConfig;
            },
            async render(id, source) {
                const mermaid: DiagramPlugin = (await import("@streamdown/mermaid")).mermaid;
                return mermaid.getMermaid({ ...config, securityLevel: "strict" }).render(id, source);
            },
        };
    },
};

const markdownPlugins = { mermaid: lazyMermaid };

export function AgentMarkdown({ plugins, ...props }: StreamdownProps) {
    return <Suspense fallback={<div className={cn("whitespace-pre-wrap", props.className)}>{props.children}</div>}>
        <Streamdown {...props} plugins={plugins ? { ...markdownPlugins, ...plugins } : markdownPlugins} />
    </Suspense>;
}
