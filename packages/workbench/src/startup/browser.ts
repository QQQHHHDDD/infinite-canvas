import { initializePlugins } from "../services/plugins/runtime";
import { siteChannels } from "../services/lingyu";
import { createBrowserStorage } from "../services/storage/browser";
import { prepareBrowserStorage } from "../services/storage/browser-stores";
import { initializeStorage } from "../services/storage/runtime";
import { initializeChannels } from "../services/channels/runtime";
import { initializeModels } from "../services/api/models/runtime";
import { initializeNetwork } from "../services/network/runtime";
import { initializeWorkspaceConfig } from "../services/workspace-config/runtime";
import { createBrowserWorkspaceConfig } from "../services/workspace-config/browser";
import { loadWorkspaceConfig } from "../stores/use-workspace-config-store";
import { initializeStorageInspection } from "../services/storage-inspection/runtime";
import { createBrowserStorageInspection } from "../services/storage-inspection/browser";

export async function startBrowser() {
    const catalog = siteChannels();
    await Promise.all([prepareBrowserStorage(), catalog]);
    const storage = createBrowserStorage();
    initializeStorage(storage);
    initializeStorageInspection(createBrowserStorageInspection());
    initializeWorkspaceConfig(createBrowserWorkspaceConfig());
    await loadWorkspaceConfig();
    // 模型脚本库在导入时读取存储，必须等存储初始化后再加载。
    const [
        { createBrowserNetwork },
        { createBrowserModels },
        { createBrowserChannels },
        { loadChannelConfig },
        { createBrowserPlugins },
    ] = await Promise.all([
        import("../services/network/browser"),
        import("../services/api/models/browser"),
        import("../services/channels/browser"),
        import("../stores/use-config-store"),
        import("../services/plugins/browser"),
    ]);
    initializeNetwork(createBrowserNetwork());
    initializeChannels(createBrowserChannels());
    await loadChannelConfig(await catalog);
    initializeModels(createBrowserModels());
    initializePlugins(createBrowserPlugins());
}
