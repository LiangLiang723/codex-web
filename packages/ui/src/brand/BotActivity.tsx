import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import type { ConversationPetActivity } from "./contract.js";
import { isPetWorkActivity } from "./petPersonality.js";

// 工作行展示会话事实。可选动作由桌宠统一抽取，避免两套计时器叠加切换。
const WORK_INTRO_MS = 2_400;
const WORK_ACTIVITY_STABLE_MS = 900;

interface ActivityPlayback {
  scope: string;
  activity: ConversationPetActivity;
  hasWorked: boolean;
  playIntro: boolean;
}

function startPlayback(scope: string, activity: ConversationPetActivity, previous?: ActivityPlayback): ActivityPlayback {
  const continuedWork = previous?.scope === scope && previous.hasWorked;
  return {
    scope,
    activity,
    hasWorked: isPetWorkActivity(activity) || (activity === "blocked" && continuedWork),
    playIntro: activity === "working" && !continuedWork,
  };
}

const context = createContext<{
  activity: ConversationPetActivity;
  shownActivity: ConversationPetActivity;
  motion: string;
} | null>(null);

export function BotActivityProvider({
  enabled,
  scope,
  activity,
  children,
}: {
  enabled: boolean;
  scope: string;
  activity: ConversationPetActivity;
  children: ReactNode;
}) {
  const [playback, setPlayback] = useState(() => startPlayback(scope, activity));
  const sameScope = playback.scope === scope;
  const matchesActivity = sameScope && playback.activity === activity;
  // 短工具之间的通用工作是投影间隙。保留正在播放的动作，避免进度环和工具姿态反复重播。
  const waitForWorkActivity = enabled && sameScope && !matchesActivity &&
    isPetWorkActivity(playback.activity) && isPetWorkActivity(activity);
  const keepPlayback = matchesActivity || waitForWorkActivity;
  const current = keepPlayback ? playback : startPlayback(scope, activity, playback);
  const showIntro = enabled && current.playIntro;
  const shownActivity = current.activity;
  const motion = showIntro ? "progress" : shownActivity;

  const acceptActivity = useEffectEvent((nextScope: string, nextActivity: ConversationPetActivity) => {
    if (!enabled || scope !== nextScope || activity !== nextActivity) return;
    setPlayback((previous) => previous.scope === nextScope && previous.activity === nextActivity
      ? previous
      : startPlayback(nextScope, nextActivity, previous));
  });

  useEffect(() => {
    if (!enabled || matchesActivity) return;
    if (!waitForWorkActivity) {
      acceptActivity(scope, activity);
      return;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden || media.matches) acceptActivity(scope, activity);
      else timer = window.setTimeout(() => acceptActivity(scope, activity), WORK_ACTIVITY_STABLE_MS);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    media.addEventListener("change", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      media.removeEventListener("change", schedule);
    };
  }, [activity, enabled, matchesActivity, scope, waitForWorkActivity]);

  useEffect(() => {
    if (!keepPlayback || !showIntro) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden || media.matches) return;
      timer = window.setTimeout(() => {
        setPlayback((previous) => previous === playback
          ? { ...previous, playIntro: false }
          : previous);
      }, WORK_INTRO_MS);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    media.addEventListener("change", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      media.removeEventListener("change", schedule);
    };
  }, [keepPlayback, playback, showIntro]);

  const value = useMemo(() => ({ activity, shownActivity, motion }), [activity, shownActivity, motion]);
  return <context.Provider value={enabled ? value : null}>{children}</context.Provider>;
}

export function useBotActivity() {
  return useContext(context);
}
