import type {
  ModelSelection,
  ProviderInstanceId,
  ServerProvider,
  ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { remainingPercent } from "@t3tools/shared/usageLimits";

/** Probes run on a schedule; a reading older than this no longer says what is left. */
export const USAGE_STALE_MS = 30 * 60_000;

export type UsageBarState =
  | { readonly kind: "ok"; readonly window: ServerProviderUsageWindow }
  | { readonly kind: "stale"; readonly window: ServerProviderUsageWindow }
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

function stateOf(provider: ServerProvider, now: number): UsageBarState {
  const limits = provider.usageLimits;
  if (!limits) return { kind: "noData" };
  if (limits.needsUsageAccess) return { kind: "needsAccess" };
  const window = tightestWindow(limits.windows);
  if (window === null) {
    return limits.unavailable
      ? { kind: "unavailable", message: limits.unavailable.message }
      : { kind: "noData" };
  }
  // A failed probe keeps the last good bars, so the reading can be old or marked unavailable.
  const checked = Date.parse(limits.checkedAt);
  // An unreadable clock or timestamp counts as stale: never show an unverified reading as fresh.
  const stale = limits.unavailable !== undefined || !(now - checked <= USAGE_STALE_MS);
  return { kind: stale ? "stale" : "ok", window };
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
