import { House, FileText, Images, Maximize2, MessageSquare } from "lucide-react";

export const navigationTools = [
    { slug: "", label: "首页", icon: House },
    {
        slug: "canvas",
        label: "我的画布",
        icon: Maximize2,
    },
    {
        slug: "create",
        label: "创作对话",
        icon: MessageSquare,
    },
    {
        slug: "assets",
        label: "我的资产",
        icon: Images,
    },
    {
        slug: "prompts",
        label: "提示词库",
        icon: FileText,
    },
] as const;
