import { useEffect, useRef, useState } from "react";
import type { AnatomyProfile } from "./anatomyPlayer.js";
import { AnatomyAvatar } from "./BotAvatar.js";
import { botStateGuide } from "./botStateGuide.js";
import type { BotStudioProps } from "./contract.js";

interface GalleryView {
  group: string;
  started: ReadonlySet<string>;
}

export function BotStateGallery({
  profile,
  preferences,
  scrollRoot,
  locale,
  format,
}: Pick<BotStudioProps, "preferences" | "scrollRoot" | "locale" | "format"> & {
  profile: AnatomyProfile;
}) {
  const [{ group, started }, setView] = useState<GalleryView>(() => ({
    group: "all",
    started: new Set(),
  }));
  const [motion, setMotion] = useState("idle");
  const [replay, setReplay] = useState(0);
  const [poke, setPoke] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const observeCards = typeof IntersectionObserver !== "undefined";

  useEffect(() => {
    const grid = cards.current;
    if (!observeCards || !grid) return;

    let active = true;
    // 原版播放器在判断离屏之前就画首帧。图鉴先判断卡片是否接近设置页视口。
    const observer = new IntersectionObserver((entries) => {
      if (!active) return;
      const names: string[] = [];
      for (const entry of entries) {
        const name = entry.target.getAttribute("data-bot-state-card");
        if (!entry.isIntersecting || !name) continue;
        names.push(name);
        observer.unobserve(entry.target);
      }
      if (names.length === 0) return;
      setView((current) => {
        if (current.group !== group || names.every((name) => current.started.has(name))) {
          return current;
        }
        return { group, started: new Set([...current.started, ...names]) };
      });
    }, { root: scrollRoot?.current, rootMargin: "112px 0px" });
    grid.querySelectorAll("[data-bot-state-card]").forEach((card) => observer.observe(card));
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [group, observeCards, scrollRoot]);

  const all = profile.lifecycleGroups.flatMap((entry) => entry.states);
  const visible = group === "all"
    ? all
    : profile.lifecycleGroups.find((entry) => entry.label === group)?.states ?? [];
  const chinese = locale.startsWith("zh");
  const label = (name: string) => chinese ? botStateGuide[name]?.[1] ?? name : name.replaceAll("-", " ");
  const [use, , zh, english] = botStateGuide[motion] ?? [];
  const autonomous = use === "manual" && preferences.spontaneous && preferences.allActions;
  const details = profile.states[motion];
  const select = (name: string) => {
    setPoke(0);
    setMotion(name);
    setReplay((value) => value + 1);
  };
  const selectGroup = (entry: AnatomyProfile["lifecycleGroups"][number]) => {
    setView((current) => current.group === entry.label ? current : {
      group: entry.label,
      started: new Set(entry.states.filter((name) => current.started.has(name))),
    });
  };
  const control = "rounded-lg border border-border px-3 py-1.5 text-ui-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <div className="space-y-4" data-testid="bot-state-gallery">
      <div ref={stage} className="grid gap-3 rounded-xl border border-border bg-background-alt p-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <div data-testid="bot-studio-avatar" className="grid place-items-center">
          <AnatomyAvatar
            key={replay}
            profile={profile}
            motion={motion}
            shape={preferences.shape}
            renderSize={128}
            animated
            explicitPlayback
            mirrored={preferences.facing === "mirrored"}
            pokeCount={poke}
            className="size-32"
          />
        </div>
        <div className="min-w-0 space-y-2 self-center">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-ui-lg font-semibold">{motion === "all" ? format("playAll") : label(motion)}</h3>
            {motion === "all" ? null : <code className="text-ui-xs text-foreground-subtle">{motion}</code>}
          </div>
          {use ? (
            <p data-testid="bot-studio-trigger" className="text-ui-sm text-foreground-subtle">
              <span className="mr-2 font-medium text-foreground">{format(autonomous ? "use.automatic" : `use.${use}`)}</span>
              {autonomous ? format("allActionsDescription") : chinese ? zh : english}
            </p>
          ) : null}
          {details ? (
            <p className="break-words text-ui-caption text-foreground-subtle">
              {format("tracks")} {Array.from(new Set(details.clips)).join(" · ")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="bot-studio-poke" className={control} onClick={() => setPoke((value) => value + 1)}>
              {format("poke")}
            </button>
            <button type="button" data-testid="bot-studio-replay" className={control} onClick={() => select(motion)}>
              {format("replay")}
            </button>
            <button type="button" className={control} onClick={() => select("all")}>
              {format("playAll")}
            </button>
          </div>
        </div>
      </div>

      <p className="text-ui-sm text-foreground-subtle">
        {format("counts", { states: all.length, clips: profile.clips.length })}
      </p>
      <div className="flex flex-wrap gap-2" aria-label={format("groups")}>
        {[{ label: "all", states: all }, ...profile.lifecycleGroups].map((entry) => (
          <button
            key={entry.label}
            type="button"
            data-bot-group={entry.label}
            aria-pressed={group === entry.label}
            className={`${control} aria-pressed:border-brand aria-pressed:bg-accent`}
            onClick={() => selectGroup(entry)}
          >
            {format(`group.${entry.label}`)} {entry.states.length}
          </button>
        ))}
      </div>
      <div ref={cards} className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-2">
        {visible.map((name) => (
          <button
            key={name}
            type="button"
            data-bot-state-card={name}
            title={chinese ? botStateGuide[name]?.[2] : botStateGuide[name]?.[3]}
            aria-pressed={motion === name}
            className="flex min-w-0 flex-col items-center rounded-xl border border-border p-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-brand aria-pressed:bg-accent"
            onClick={() => {
              select(name);
              stage.current?.scrollIntoView({ block: "nearest" });
            }}
          >
            {!observeCards || started.has(name) ? (
              <AnatomyAvatar
                profile={profile}
                motion={name}
                shape={preferences.shape}
                renderSize={96}
                seed={`gallery-${name}`}
                animated
                mirrored={preferences.facing === "mirrored"}
                className="size-14"
              />
            ) : (
              <span className="block size-14 shrink-0" aria-hidden="true" />
            )}
            <span className="max-w-full truncate text-ui-sm font-medium">{label(name)}</span>
            <code className="max-w-full truncate text-ui-xs text-foreground-subtle">{name}</code>
          </button>
        ))}
      </div>
    </div>
  );
}
