import type { PluginAppearance } from "@infinite-canvas/plugin-sdk";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemeName = "light" | "dark";

type ThemeStore = {
    baseTheme: ThemeName;
    theme: ThemeName;
    appearance: PluginAppearance | null;
    selection: string | null;
    setTheme: (theme: ThemeName) => void;
};

// Web 入口已在首帧前解析主题。继承的主题只作初值，不写入用户偏好。
const initialTheme = typeof document !== "undefined" && document.documentElement.dataset.startupTheme === "light" ? "light" : "dark";

export const useThemeStore = create<ThemeStore>()(
    persist(
        (set) => ({
            baseTheme: initialTheme,
            theme: initialTheme,
            appearance: null,
            selection: null,
            setTheme: (baseTheme) => set({ baseTheme, selection: null }),
        }),
        { name: "infinite-canvas-v1:theme_store", version: 1, partialize: ({ baseTheme, selection }) => ({ baseTheme, selection }) },
    ),
);
