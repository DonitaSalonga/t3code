import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelSelection,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { describe, expect, it } from "vite-plus/test";

import {
  USAGE_STALE_MS,
  buildUsageBarRows,
  nowFromMinute,
  selectionForAccount,
  switchAccount,
  tightestWindow,
  toneForRemaining,
} from "./SidebarUsageBar.logic";

const now = Date.parse("2026-12-20T12:00:00.000Z");
const fresh = new Date(now - 60_000).toISOString();
const old = new Date(now - USAGE_STALE_MS - 1).toISOString();

const win = (
  id: string,
  usedPercent: number,
  kind: ServerProviderUsageWindow["kind"] = "session",
): ServerProviderUsageWindow => ({
  id,
  kind,
  label: id,
  usedPercent,
  resetsAt: "2026-12-20T15:00:00.000Z",
});

function provider(id: string, usageLimits?: ServerProviderUsageLimits, models = ["m1", "m2"]) {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    auth: { status: "authenticated", email: `${id}@example.test` },
    models: models.map((slug) => ({ slug })),
    ...(usageLimits ? { usageLimits } : {}),
  } as unknown as ServerProvider;
}

const stateOf = (limits?: ServerProviderUsageLimits) =>
  buildUsageBarRows([provider("p", limits)], now)[0]!.state;

describe("nowFromMinute", () => {
  it("reads the UTC minute clock as UTC, whatever the viewer's timezone", () => {
    expect(nowFromMinute("2026-12-20T08:24")).toBe(Date.parse("2026-12-20T08:24:00.000Z"));
  });

  it("keeps a reset countdown exact: reset 2h36m away reads 2h 36m", () => {
    const reset = { ...win("primary", 54), resetsAt: "2026-12-20T11:00:00.000Z" };
    expect(formatResetsIn(reset, nowFromMinute("2026-12-20T08:24"))).toBe("resets in 2h 36m");
  });

  it("is NaN for garbage, so staleness fails closed", () => {
    expect(Number.isNaN(nowFromMinute("not-a-time"))).toBe(true);
  });
});

describe("toneForRemaining", () => {
  it("is green above 50, yellow above 20 through 50, red at 20 or less", () => {
    expect(toneForRemaining(100)).toBe("plenty");
    expect(toneForRemaining(51)).toBe("plenty");
    expect(toneForRemaining(50)).toBe("moderate");
    expect(toneForRemaining(21)).toBe("moderate");
    expect(toneForRemaining(20)).toBe("low");
    expect(toneForRemaining(1)).toBe("low");
    expect(toneForRemaining(0)).toBe("low");
  });

  it("is neutral, not green, when the value is unknown", () => {
    for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(toneForRemaining(value)).toBe("unknown");
    }
  });
});

describe("tightestWindow", () => {
  it("picks the window with the least left, and null when there is none", () => {
    expect(tightestWindow([win("a", 10), win("b", 80), win("c", 40)])?.id).toBe("b");
    expect(tightestWindow([])).toBeNull();
  });
});

describe("buildUsageBarRows", () => {
  it("shows session and weekly as separate readings", () => {
    const state = stateOf({
      checkedAt: fresh,
      windows: [win("five_hour", 25), win("seven_day", 60, "weekly")],
    });
    expect(state).toMatchObject({
      kind: "readings",
      main: { kind: "ok", window: { id: "five_hour" } },
      weekly: { kind: "ok", window: { id: "seven_day" } },
    });
  });

  it("says weekly is not reported when the provider reports none, never inventing it", () => {
    const state = stateOf({ checkedAt: fresh, windows: [win("monthly", 10, "monthly")] });
    expect(state).toMatchObject({ kind: "readings", weekly: { kind: "notReported" } });
  });

  it("says the session is not reported when only a weekly window exists", () => {
    const state = stateOf({ checkedAt: fresh, windows: [win("seven_day", 60, "weekly")] });
    expect(state).toMatchObject({ kind: "readings", main: { kind: "notReported" } });
  });

  it("ignores model-scoped weekly windows for the account's weekly bar", () => {
    const state = stateOf({
      checkedAt: fresh,
      windows: [win("five_hour", 25), win("seven_day_fable", 99, "weekly")],
    });
    expect(state).toMatchObject({ kind: "readings", weekly: { kind: "notReported" } });
  });

  it("marks both readings stale when old or from a failed probe", () => {
    const windows = [win("five_hour", 25), win("seven_day", 60, "weekly")];
    for (const limits of [
      { checkedAt: old, windows },
      { checkedAt: fresh, windows, unavailable: { reason: "probeFailed" as const } },
    ]) {
      expect(stateOf(limits)).toMatchObject({
        main: { kind: "stale" },
        weekly: { kind: "stale" },
      });
    }
  });

  it("reports unavailable, needsAccess and noData without a number", () => {
    expect(
      stateOf({ checkedAt: fresh, windows: [], unavailable: { reason: "unsupported" } }).kind,
    ).toBe("unavailable");
    expect(stateOf({ checkedAt: fresh, windows: [], needsUsageAccess: true }).kind).toBe(
      "needsAccess",
    );
    expect(stateOf(undefined).kind).toBe("noData");
  });

  it("treats an unreadable clock as stale", () => {
    const limits = { checkedAt: fresh, windows: [win("five_hour", 25)] };
    expect(buildUsageBarRows([provider("p", limits)], Number.NaN)[0]!.state).toMatchObject({
      main: { kind: "stale" },
    });
  });

  it("skips disabled or uninstalled instances", () => {
    const off = { ...provider("off"), enabled: false } as ServerProvider;
    expect(buildUsageBarRows([off], now)).toEqual([]);
  });
});

describe("selectionForAccount", () => {
  const current = { instanceId: ProviderInstanceId.make("a"), model: "m2" } as ModelSelection;
  it("keeps the model when the target has it, else uses its first", () => {
    expect(selectionForAccount(provider("b"), current)?.model).toBe("m2");
    expect(selectionForAccount(provider("b", undefined, ["x"]), current)?.model).toBe("x");
    expect(selectionForAccount(provider("b", undefined, []), current)).toBeNull();
  });
});

describe("switchAccount", () => {
  const current = { instanceId: ProviderInstanceId.make("a"), model: "m1" } as ModelSelection;

  it("sets both the default and the composer's remembered provider", () => {
    const calls: string[] = [];
    const selection = switchAccount({
      target: provider("b"),
      current,
      setDefault: (s) => calls.push(`default:${s.instanceId}:${s.model}`),
      setSticky: (s) => calls.push(`sticky:${s.instanceId}:${s.model}`),
    });
    expect(selection?.instanceId).toBe("b");
    expect(calls).toEqual(["default:b:m1", "sticky:b:m1"]);
  });

  it("changes nothing when the account is missing or has no model", () => {
    const calls: string[] = [];
    const sinks = { setDefault: () => calls.push("d"), setSticky: () => calls.push("s") };
    expect(switchAccount({ target: undefined, current, ...sinks })).toBeNull();
    expect(switchAccount({ target: provider("b", undefined, []), current, ...sinks })).toBeNull();
    expect(calls).toEqual([]);
  });
});
