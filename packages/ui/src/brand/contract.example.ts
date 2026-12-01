import { normalizePetPreferences, type BotAvatarProps } from "./contract.js";

export const reasoningAvatar: BotAvatarProps = { mood: "thinking", className: "size-4" };
export const restoredGlassPet = normalizePetPreferences({ material: "glass", renderer: "baked-material" });
