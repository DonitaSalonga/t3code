import type {
  ModelSelection,
  ProviderInstanceId,
  ServerProvider,
  ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { claudeScopedWindowId, remainingPercent } from "@t3tools/shared/usageLimits";

/** Probes run on a schedule; a reading older than this no longer says what is left. */
export const USAGE_STALE_MS = 30 * 60_000;

/**
 * `useNowMinute()` is UTC text like `2026-12-20T08:24` with no zone. `Date.parse` reads zoneless
 * text as local time, which skews every countdown by the viewer's UTC offset, so pin it to UTC.
 */
export function nowFromMinute(minute: string): number {
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(minute) ? Date.parse(`${minute}:00Z`) : Number.NaN;
}

export type UsageTone = "plenty" | "moderate" | "low" | "unknown";

/** Green above 50% left, yellow above 20% through 50%, red at 20% or less. */
export function toneForRemaining(percent: number | null | undefined): UsageTone {
  if (typeof percent !== "number" || !Number.isFinite(percent)) return "unknown";
  if (percent > 50) return "plenty";
  if (percent > 20) return "moderate";
  return "low";
}

export type LimitReading =
  | { readonly kind: "ok" | "stale"; readonly window: ServerProviderUsageWindow }
  | { readonly kind: "notReported" };

export type UsageBarState =
  | { readonly kind: "readings"; readonly main: LimitReading; readonly weekly: LimitReading }
  | { readonly kind: "needsAccess" }
  | { readonly kind: "unavailable"; readonly message: string | undefined }
  | { readonly kind: "noData" };

export interface UsageBarRow {
  readonly instanceId: ProviderInstanceId;
  readonly driver: ServerProvider["driver"];
  readonly label: string;
  readonly email: string | undefined;
  readonly checkedAt: string | undefined;
  readonly state: UsageBarState;
}

/** The window with the least left is the one that stops work first. Never invents a value. */
export function tightestWindow(
  windows: readonly ServerProviderUsageWindow[],
): ServerProviderUsageWindow | null {
  let tightest: ServerProviderUsageWindow | null = null;
  for (const window of windows) {
    if (tightest === null || remainingPercent(window) < remainingPercent(tightest)) {
      tightest = window;
    }
  }
  return tightest;
}

// A model-scoped weekly allowance blocks one model only, so it is not the account's weekly bar.
const isScopedWindow = (window: ServerProviderUsageWindow) =>
  window.id.startsWith(claudeScopedWindowId(""));

function readingOf(window: ServerProviderUsageWindow | null, stale: boolean): LimitReading {
  return window === null ? { kind: "notReported" } : { kind: stale ? "stale" : "ok", window };
}

function stateOf(provider: ServerProvider, now: number): UsageBarState {
  const limits = provider.usageLimits;
  if (!limits) return { kind: "noData" };
  if (limits.needsUsageAccess) return { kind: "needsAccess" };
  if (limits.windows.length === 0) {
    return limits.unavailable
      ? { kind: "unavailable", message: limits.unavailable.message }
      : { kind: "noData" };
  }
  // A failed probe keeps the last good bars, so a reading can be old or marked unavailable.
  // An unreadable clock or timestamp counts as stale: never show an unverified reading as fresh.
  const checked = Date.parse(limits.checkedAt);
  const stale = limits.unavailable !== undefined || !(now - checked <= USAGE_STALE_MS);
  const weekly = limits.windows.filter((w) => w.kind === "weekly" && !isScopedWindow(w));
  const main = limits.windows.filter((w) => w.kind !== "weekly");
  return {
    kind: "readings",
    main: readingOf(tightestWindow(main), stale),
    weekly: readingOf(tightestWindow(weekly), stale),
  };
}

export function buildUsageBarRows(
  providers: readonly ServerProvider[],
  now: number,
): readonly UsageBarRow[] {
  return providers
    .filter((provider) => provider.enabled && provider.installed)
    .map((provider) => ({
      instanceId: provider.instanceId,
      driver: provider.driver,
      label: provider.displayName?.trim() || String(provider.instanceId),
      email: provider.auth.email,
      checkedAt: provider.usageLimits?.checkedAt,
      state: stateOf(provider, now),
    }));
}

/** Keep the current model when the target offers it; otherwise its first model. Null when it has none. */
export function selectionForAccount(
  target: ServerProvider,
  current: ModelSelection | null,
): ModelSelection | null {
  const model =
    target.models.find((entry) => entry.slug === current?.model)?.slug ?? target.models[0]?.slug;
  return model === undefined ? null : ({ instanceId: target.instanceId, model } as ModelSelection);
}

/**
 * Make `target` the account new threads and fresh drafts use. The composer remembers the last
 * provider picked (sticky) ahead of the saved default, so both are set or the click seems ignored.
 * A thread that already started keeps its own provider.
 */
export function switchAccount(input: {
  readonly target: ServerProvider | undefined;
  readonly current: ModelSelection | null;
  readonly setDefault: (selection: ModelSelection) => void;
  readonly setSticky: (selection: ModelSelection) => void;
}): ModelSelection | null {
  const selection = input.target ? selectionForAccount(input.target, input.current) : null;
  if (selection) {
    input.setDefault(selection);
    input.setSticky(selection);
  }
  return selection;
}
