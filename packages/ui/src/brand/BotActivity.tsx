import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import type { ConversationPetActivity } from "./contract.js";

interface MotionStep {
  motion: string;
  duration?: number;
}

const sequences: Partial<Record<ConversationPetActivity, MotionStep[]>> = {
  working: [{ motion: "progress", duration: 2_400 }, { motion: "working" }],
  reading: [{ motion: "reading", duration: 3_800 }, { motion: "curious", duration: 2_100 }],
  thinking: [{ motion: "thinking", duration: 3_000 }, { motion: "curious", duration: 2_400 }],
  streaming: [{ motion: "streaming", duration: 9_500 }, { motion: "receiving", duration: 1_500 }],
  running: [{ motion: "running", duration: 4_500 }, { motion: "progress", duration: 2_400 }],
  computing: [{ motion: "computing", duration: 4_500 }, { motion: "progress", duration: 2_400 }],
  controlling: [{ motion: "controlling", duration: 4_500 }, { motion: "progress", duration: 2_400 }],
  coding: [{ motion: "coding", duration: 3_600 }, { motion: "writing", duration: 2_800 }],
  writing: [{ motion: "writing", duration: 3_800 }, { motion: "coding", duration: 2_800 }],
  searching: [{ motion: "searching", duration: 4_800 }, { motion: "curious", duration: 1_900 }],
  spawning: [{ motion: "spawning", duration: 2_400 }, { motion: "working", duration: 3_800 }],
  waiting: [{ motion: "waiting", duration: 4_500 }, { motion: "idle", duration: 3_000 }],
};

const WORK_ACTIVITY_STABLE_MS = 900;

interface ActivityPlayback {
  scope: string;
  activity: ConversationPetActivity;
  hasWorked: boolean;
  playIntro: boolean;
  step: number;
}

function isWorkActivity(activity: ConversationPetActivity) {
  return activity !== "waiting" && sequences[activity] !== undefined;
}

function startPlayback(scope: string, activity: ConversationPetActivity, previous?: ActivityPlayback): ActivityPlayback {
  const continuedWork = previous?.scope === scope && previous.hasWorked;
  return {
    scope,
    activity,
    hasWorked: isWorkActivity(activity) || (activity === "blocked" && continuedWork),
    playIntro: activity === "working" && !continuedWork,
    step: 0,
  };
}

const context = createContext<{ activity: ConversationPetActivity; motion: string } | null>(null);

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
    isWorkActivity(playback.activity) && isWorkActivity(activity);
  const keepPlayback = matchesActivity || waitForWorkActivity;
  const current = keepPlayback ? playback : startPlayback(scope, activity, playback);
  const sequence = enabled && (current.activity !== "working" || current.playIntro)
    ? sequences[current.activity]
    : undefined;
  const frame = sequence?.[current.step];
  const motion = frame?.motion ?? current.activity;
  const duration = frame?.duration;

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
    if (!keepPlayback || !sequence || duration === undefined) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden || media.matches) return;
      timer = window.setTimeout(() => {
        setPlayback((previous) => previous === playback
          ? { ...previous, step: (previous.step + 1) % sequence.length }
          : previous);
      }, duration);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    media.addEventListener("change", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      media.removeEventListener("change", schedule);
    };
  }, [duration, keepPlayback, playback, sequence]);

  const value = useMemo(() => ({ activity, motion }), [activity, motion]);
  return <context.Provider value={enabled ? value : null}>{children}</context.Provider>;
}

export function useBotActivity() {
  return useContext(context);
}
