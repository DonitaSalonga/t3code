import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelSelection,
  type ServerProvider,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  USAGE_STALE_MS,
  buildUsageBarRows,
  selectionForAccount,
  tightestWindow,
} from "./SidebarUsageBar.logic";

const now = Date.parse("2026-12-20T12:00:00.000Z");
const fresh = new Date(now - 60_000).toISOString();
const old = new Date(now - USAGE_STALE_MS - 1).toISOString();

const win = (id: string, usedPercent: number) => ({
  id,
  kind: "session" as const,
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

describe("tightestWindow", () => {
  it("picks the window with the least left, and null when there is none", () => {
    expect(tightestWindow([win("a", 10), win("b", 80), win("c", 40)])?.id).toBe("b");
    expect(tightestWindow([])).toBeNull();
  });
});

describe("buildUsageBarRows", () => {
  it("reports ok, stale, unavailable, needsAccess and noData without inventing numbers", () => {
    const rows = buildUsageBarRows(
      [
        provider("ok", { checkedAt: fresh, windows: [win("w", 25)] }),
        provider("stale", { checkedAt: old, windows: [win("w", 25)] }),
        provider("failed", {
          checkedAt: fresh,
          windows: [win("w", 25)],
          unavailable: { reason: "probeFailed" },
        }),
        provider("gone", { checkedAt: fresh, windows: [], unavailable: { reason: "unsupported" } }),
        provider("access", { checkedAt: fresh, windows: [], needsUsageAccess: true }),
        provider("none"),
      ],
      now,
    );
    expect(rows.map((row) => row.state.kind)).toEqual([
      "ok",
      "stale",
      "stale",
      "unavailable",
      "needsAccess",
      "noData",
    ]);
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
