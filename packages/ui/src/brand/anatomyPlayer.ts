import { useEffect, useState } from "react";
import type { BotMaterial, BotShape } from "./contract.js";

interface AnatomyPlayer {
  setState: (state: string) => void;
  poke: (motion: "bounce") => void;
  destroy: () => void;
}

export interface AnatomyProfile {
  clips: string[];
  lifecycleGroups: { label: string; states: string[] }[];
  shapes: BotShape[];
  states: Record<string, { clips: string[]; face?: string; morph?: string; next?: string; holdSeconds?: number }>;
  stateDurations?: Readonly<Record<string, number>>;
  materials?: Readonly<Record<Exclude<BotMaterial, "flat">, string>>;
  hasBakedAssets?: boolean;
  createBot: (
    container: SVGElement,
    options: {
      size: number;
      state: string;
      compact: boolean;
      seed: string;
      follow: boolean;
      isMirrored?: () => boolean;
      staticMode: boolean;
      reducedMotion: boolean;
      shape: BotShape;
      frontFacing: boolean;
      maxFps: number;
      firstPhase?: number;
      theme: { inkPaint: string; spotPaint: string; cutout: boolean };
    },
  ) => AnatomyPlayer;
}

let loaded: AnatomyProfile | null = null;
let pending: Promise<AnatomyProfile | null> | undefined;

function loadAnatomy() {
  const path = document.querySelector('meta[name="codex-bot-anatomy"]')?.getAttribute("content");
  if (!path?.match(/^assets\/codex-bot-anatomy-[a-f0-9]{12}\.mjs$/)) return;
  const url = new URL(path, window.location.origin + "/").href;
  pending ??= import(/* @vite-ignore */ url)
    .then((module: AnatomyProfile) => {
      loaded = module;
      return module;
    })
    .catch(() => {
      // 预烘焙构建在播放器加载期间隐藏纯色标志。请求失败后放行备用图形。
      document.documentElement.dataset.codexBotAnatomyUnavailable = "";
      return null;
    });
  return pending;
}

export function useBotAnatomy() {
  const [profile, setProfile] = useState(() => loaded);
  useEffect(() => {
    let active = true;
    void loadAnatomy()?.then((value) => {
      if (active) setProfile(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return profile;
}
