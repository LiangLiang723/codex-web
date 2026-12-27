import { useEffect, useState } from "react";
import type { z } from "zod";
import { useZCodeIntl } from "@zcode/ui/i18n";
import { Button } from "@zcode/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@zcode/ui/dialog";
import { WorkspaceAvatar } from "@zcode/ui/workspace-avatar";
import type { Gateway, Host } from "./gateway.js";
import {
  codexQuota,
  codexUpdate,
  codexVersions,
  type CodexQuota,
  type CodexUpdate,
  type CodexVersions,
} from "./codexManagement.js";

const endpoint = "/api/selfhost/codex";
type Target = { gateway: Gateway; host: Host };
type Available = Extract<CodexQuota, { status: "available" }>;

function useMessages() {
  const { intl, locale } = useZCodeIntl();
  return {
    locale,
    t: (key: string, values?: Record<string, string | number>) =>
      intl.formatMessage({ id: "selfhost.codex." + key }, values),
  };
}

function useCodexRead<T>(
  gateway: Gateway,
  hostId: number,
  operation: "quota" | "check",
  schema: z.ZodType<T>,
) {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{ value: T | null; readAt: number }>();
  useEffect(() => {
    const controller = new AbortController();
    const finish = (value: T | null) => {
      if (!controller.signal.aborted) setSnapshot({ value, readAt: Date.now() });
    };
    void gateway
      .request(endpoint, schema, "POST", { hostId, operation }, controller.signal)
      .then(finish, () => finish(null));
    return () => controller.abort();
  }, [gateway, hostId, operation, revision, schema]);
  return {
    value: snapshot?.value,
    readAt: snapshot?.readAt,
    refresh: () => {
      setSnapshot(undefined);
      setRevision((n) => n + 1);
    },
  };
}

function Meter({
  label,
  remaining,
  resetsAt,
}: {
  label: string;
  remaining: number | null;
  resetsAt?: number | null;
}) {
  const { t, locale } = useMessages();
  const when =
    resetsAt == null
      ? null
      : new Date(resetsAt * 1000).toLocaleString(locale, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span>{label}</span>
        {remaining !== null && (
          <span className="font-medium tabular-nums">{t("remaining", { percent: remaining })}</span>
        )}
      </div>
      {remaining !== null && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuenow={remaining}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className={`h-full rounded-full ${remaining <= 10 ? "bg-warning" : "bg-brand"}`}
            style={{ width: remaining + "%" }}
          />
        </div>
      )}
      {when && <span className="text-ui-xs text-foreground-subtle">{t("reset", { when })}</span>}
    </div>
  );
}

function duration(minutes: number, locale: string) {
  const unit = minutes % 1440 === 0 ? "day" : minutes % 60 === 0 ? "hour" : "minute";
  const amount = minutes / (unit === "day" ? 1440 : unit === "hour" ? 60 : 1);
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(amount);
}

function QuotaGroup({ bucket }: { bucket: Available["buckets"][number] }) {
  const { t, locale } = useMessages();
  const { credits, individualLimit: spend } = bucket;
  const unit = spend?.unit === "usd" ? "USD" : t("credits");
  return (
    <div className="grid min-w-0 gap-3 rounded-xl border border-card-border bg-card p-3">
      <h4 className="text-ui-base font-medium">{bucket.name}</h4>
      {(["primary", "secondary"] as const).map((key) => {
        const item = bucket[key];
        if (!item) return null;
        const label = item.windowDurationMins ? duration(item.windowDurationMins, locale) : t(key);
        return (
          <Meter
            key={key}
            label={label}
            remaining={Number((100 - item.usedPercent).toFixed(2))}
            resetsAt={item.resetsAt}
          />
        );
      })}
      {spend && (
        <Meter
          label={t("spent", {
            used: spend.used,
            limit: spend.limit === "unlimited" ? t("unlimited") : spend.limit,
            unit,
          })}
          remaining={spend.limit === "unlimited" ? null : spend.remainingPercent}
          resetsAt={spend.resetsAt}
        />
      )}
      {credits && (credits.unlimited || credits.balance != null) && (
        <div className="flex flex-wrap justify-between gap-1">
          <span>{t("balance")}</span>
          <span className="tabular-nums">
            {credits.unlimited ? t("unlimited") : credits.balance}
          </span>
        </div>
      )}
    </div>
  );
}

function QuotaSection({ gateway, host }: Target) {
  const { t, locale } = useMessages();
  const { value, refresh, readAt } = useCodexRead(gateway, host.id, "quota", codexQuota);
  return (
    <section className="grid gap-2.5" aria-busy={value === undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-ui-base font-medium">{t("quota")}</h3>
        {value?.status === "available" && value.plan && (
          <span className="rounded-md bg-secondary px-1.5 py-0.5 text-ui-xs font-medium capitalize">
            {value.plan}
          </span>
        )}
        <Button
          className="ml-auto"
          size="sm"
          variant="ghost"
          disabled={value === undefined}
          onClick={refresh}
        >
          {t("refresh")}
        </Button>
      </div>
      {value?.status === "available" ? (
        <>
          {value.buckets.map((bucket) => (
            <QuotaGroup key={bucket.id} bucket={bucket} />
          ))}
          <div className="flex flex-wrap justify-between gap-x-2 text-ui-xs text-foreground-subtle">
            {value.resetCredits != null && (
              <span>{t("resetCredits", { count: value.resetCredits })}</span>
            )}
            {readAt && (
              <span>{t("asOf", { when: new Date(readAt).toLocaleTimeString(locale) })}</span>
            )}
          </div>
        </>
      ) : (
        <p role="status" className="text-foreground-subtle">
          {t(value === undefined ? "loading" : (value?.status ?? "error"))}
        </p>
      )}
    </section>
  );
}

function VersionRows({ versions }: { versions: CodexVersions }) {
  const { t } = useMessages();
  const { cli, server, latest, managed, action } = versions;
  const current = latest === cli && server === cli;
  return (
    <>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 tabular-nums">
        <dt className="text-foreground-subtle">Codex CLI</dt>
        <dd className="text-right">{cli}</dd>
        <dt className="text-foreground-subtle">App Server</dt>
        <dd className="text-right">{server ?? "—"}</dd>
        <dt className="text-foreground-subtle">{t("latest")}</dt>
        <dd className="text-right">{latest ?? "—"}</dd>
      </dl>
      {!latest && <p className="text-foreground-subtle">{t("offline")}</p>}
      {server && !managed && <p className="text-foreground-subtle">{t("external")}</p>}
      {latest && !action && (
        <p className="text-foreground-subtle">{t(current ? "current" : "manual")}</p>
      )}
    </>
  );
}

function VersionSection({ gateway, host }: Target) {
  const { t } = useMessages();
  const { intl } = useZCodeIntl();
  const { value, refresh } = useCodexRead(gateway, host.id, "check", codexVersions);
  const [phase, setPhase] = useState<"ready" | "confirm" | "writing">("ready");
  const [result, setResult] = useState<CodexUpdate["status"] | "serverUpdated">();
  const daemon = value?.action === "daemon";
  async function submit() {
    if (phase !== "confirm" || !value?.confirmation) return;
    setPhase("writing");
    try {
      const response = await gateway.request(endpoint, codexUpdate, "POST", {
        operation: "update",
        hostId: host.id,
        confirmation: value.confirmation,
      });
      setResult(response.status === "updated" && daemon ? "serverUpdated" : response.status);
    } catch {
      setResult("unverified");
    } finally {
      setPhase("ready");
      refresh();
    }
  }
  return (
    <section
      className="grid gap-2.5 border-t border-border pt-3"
      aria-busy={phase === "writing" || value === undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-ui-base font-medium">{t("versions")}</h3>
        <Button
          variant="ghost"
          size="sm"
          disabled={phase !== "ready" || value === undefined}
          onClick={() => {
            setResult(undefined);
            refresh();
          }}
        >
          {t("check")}
        </Button>
      </div>
      {value ? (
        <VersionRows versions={value} />
      ) : (
        <p className="text-foreground-subtle">{t(value === null ? "versionError" : "loading")}</p>
      )}
      {result && (
        <p
          role="status"
          className={
            result === "updated" || result === "serverUpdated"
              ? "text-success"
              : "text-foreground-subtle"
          }
        >
          {t(result)}
        </p>
      )}
      {phase === "writing" ? (
        <p role="status">{t("writing")}</p>
      ) : phase === "confirm" && value ? (
        <div className="grid gap-3 rounded-xl border border-border bg-surface p-3">
          <p>
            {t(daemon ? "confirmDaemon" : "confirmCli", {
              host: host.name,
              version: (daemon ? value.cli : value.latest) ?? "",
            })}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setPhase("ready")}>
              {intl.formatMessage({ id: "common.cancel" })}
            </Button>
            <Button size="sm" onClick={() => void submit()}>
              {t("confirm")}
            </Button>
          </div>
        </div>
      ) : value?.action && value.confirmation ? (
        <Button
          className="justify-self-end"
          size="sm"
          onClick={() => {
            setResult(undefined);
            setPhase("confirm");
          }}
        >
          {t(daemon ? "sync" : "update")}
        </Button>
      ) : null}
    </section>
  );
}

export default function CodexManager({ host, gateway, close }: Target & { close: () => void }) {
  const { t } = useMessages();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        data-testid="selfhost-codex-manager"
        className="max-h-[90dvh] overflow-y-auto break-words sm:max-w-md"
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription className="flex min-w-0 items-center gap-2">
            <WorkspaceAvatar value={host.avatar} size="sm" />
            <span className="min-w-0 break-words">{host.name}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-4 text-ui-sm">
          <QuotaSection gateway={gateway} host={host} />
          <VersionSection gateway={gateway} host={host} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
