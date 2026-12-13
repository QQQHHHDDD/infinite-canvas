import { siteChannels } from "@workbench/services/lingyu";
import type { ChannelAdapter } from "./runtime";

// The web edition never reads or writes legacy user-configured channels.
export function createBrowserChannels(): ChannelAdapter {
    return {
        load: siteChannels,
        async save() { throw new Error("灵屿分组由主站管理。"); },
        async listModels(_channel, group) { return group.models.map(model => model.name); },
    };
}
