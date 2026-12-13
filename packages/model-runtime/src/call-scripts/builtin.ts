import { openaiScripts } from "./openai.js";
import { anthropicScripts } from "./anthropic.js";
import { geminiScripts } from "./gemini.js";
import { agnesScripts } from "./agnes.js";
import { seedanceScripts } from "./seedance.js";
import { wanScripts } from "./wan.js";
import { klingScripts } from "./kling.js";
import { viduScripts } from "./vidu.js";
import { hailuoScripts } from "./hailuo.js";
import { xaiScripts } from "./xai.js";
import { grok2apiScripts } from "./grok2api.js";
import { lingyuVideoScript } from "./lingyu.js";
import type { CallScript } from "@infinite-canvas/shared/models";

// 灵屿视频置顶，其余协议保持原有顺序。
export const builtinCallScripts: CallScript[] = [
    lingyuVideoScript,
    ...openaiScripts,
    ...anthropicScripts,
    ...geminiScripts,
    ...agnesScripts,
    ...seedanceScripts,
    ...wanScripts,
    ...klingScripts,
    ...viduScripts,
    ...hailuoScripts,
    ...xaiScripts,
    ...grok2apiScripts,
];
