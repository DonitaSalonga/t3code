import { useAtomValue } from "@effect/atom-react";
import type { ModelSelection, ServerProvider } from "@t3tools/contracts";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, GaugeIcon, PlusIcon } from "lucide-react";
import { memo } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useComposerProviderStore } from "../../composerProviderStore";
import { usePrimarySettings, useUpdatePrimarySettings } from "../../hooks/useSettings";
import { primaryServerProvidersAtom } from "../../state/server";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  buildUsageBarRows,
  nowFromMinute,
  switchAccount,
  toneForRemaining,
  type LimitReading,
  type UsageBarRow,
  type UsageTone,
} from "./SidebarUsageBar.logic";

const TONE_FILL: Record<UsageTone, string> = {
  plenty: "bg-success",
  moderate: "bg-warning",
  low: "bg-destructive",
  unknown: "bg-muted-foreground/40",
};

/** One labeled bar. The percentage and a tone word are text too, so color is never the only cue. */
function LimitBar({
  label,
  reading,
  now,
}: {
  readonly label: string;
  readonly reading: LimitReading;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  if (reading.kind === "notReported") {
    return (
      <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span>{label}</span>
        <span>{gt`Not reported`}</span>
      </div>
    );
  }
  const left = remainingPercent(reading.window);
  const stale = reading.kind === "stale";
  const tone = stale ? "unknown" : toneForRemaining(left);
  const toneWord =
    tone === "plenty"
      ? gt`plenty left`
      : tone === "moderate"
        ? gt`moderate`
        : tone === "low"
          ? gt`low`
          : gt`out of date`;
  const resets = formatResetsIn(reading.window, now, m);
  const summary = [label, gt`${{ left }}% left`, toneWord, resets].filter(Boolean).join(", ");
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center justify-between gap-2 text-2xs">
        <span className="truncate">{label}</span>
        <span className={stale ? "text-muted-foreground" : ""}>
          {gt`${{ left }}% left`}
          {stale ? ` · ${gt`out of date`}` : null}
        </span>
      </div>
      <div
        role="meter"
        aria-label={summary}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={left}
        aria-valuetext={summary}
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full ${TONE_FILL[tone]}`} style={{ width: `${left}%` }} />
      </div>
      {resets ? <span className="text-2xs text-muted-foreground">{resets}</span> : null}
    </div>
  );
}

function RowBars({ row, now }: { readonly row: UsageBarRow; readonly now: number }) {
  const gt = useGT();
  const { state } = row;
  if (state.kind === "readings") {
    const mainLabel = state.main.kind === "notReported" ? gt`Session` : state.main.window.label;
    return (
      <div className="flex flex-col gap-1.5">
        <LimitBar label={mainLabel} reading={state.main} now={now} />
        <LimitBar label={gt`Weekly`} reading={state.weekly} now={now} />
      </div>
    );
  }
  const text =
    state.kind === "needsAccess"
      ? gt`Allow usage access to see limits`
      : state.kind === "unavailable"
        ? (state.message ?? gt`Usage unavailable`)
        : gt`No usage data`;
  return <span className="text-2xs text-muted-foreground">{text}</span>;
}

function AccountRow({
  row,
  now,
  active,
  onSelect,
}: {
  readonly row: UsageBarRow;
  readonly now: number;
  readonly active: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className="flex w-full flex-col gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-2"
    >
      <span className="flex items-center gap-1.5 text-xs">
        {active ? <CheckIcon className="size-3.5 shrink-0" /> : <span className="size-3.5" />}
        <span className="truncate font-medium">{row.label}</span>
      </span>
      <RowBars row={row} now={now} />
    </button>
  );
}

export const SidebarUsageBar = memo(function SidebarUsageBar() {
  const providers = useAtomValue(primaryServerProvidersAtom);
  const now = nowFromMinute(useNowMinute());
  const defaultSelection = usePrimarySettings((settings) => settings.defaultModelSelection);
  const rows = buildUsageBarRows(providers, now);
  const composerId = useComposerProviderStore((state) => state.instanceId);
  const activeId = composerId ?? defaultSelection?.instanceId ?? null;
  const active = rows.find((row) => row.instanceId === activeId) ?? rows[0];
  if (!active) return null;
  return (
    <UsageBarBody
      rows={rows}
      active={active}
      now={now}
      providers={providers}
      defaultSelection={defaultSelection ?? null}
    />
  );
});

function UsageBarBody({
  rows,
  active,
  now,
  providers,
  defaultSelection,
}: {
  readonly rows: readonly UsageBarRow[];
  readonly active: UsageBarRow;
  readonly now: number;
  readonly providers: readonly ServerProvider[];
  readonly defaultSelection: ModelSelection | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const updateSettings = useUpdatePrimarySettings();

  const switchTo = (row: UsageBarRow) =>
    switchAccount({
      target: providers.find((provider) => provider.instanceId === row.instanceId),
      current: defaultSelection,
      setDefault: (selection) => updateSettings({ defaultModelSelection: selection }),
      setSticky: (selection) => useComposerDraftStore.getState().setStickyModelSelection(selection),
    });
  const onPick = (row: UsageBarRow) => {
    const selection = switchTo(row);
    if (selection)
      useComposerProviderStore.getState().select?.(selection.instanceId, selection.model);
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={gt`Agent usage and accounts`}
            className="flex w-full flex-col gap-1.5 rounded-md bg-sidebar-control-surface px-2 py-1.5 text-left text-xs text-sidebar-foreground hover:bg-sidebar-row-hover"
          />
        }
      >
        <span className="flex items-center gap-1.5">
          <GaugeIcon className="size-3.5 shrink-0" />
          <span className="truncate">{active.label}</span>
        </span>
        <RowBars row={active} now={now} />
      </PopoverTrigger>
      <PopoverPopup side="top" sideOffset={6} className="w-72">
        <div className="flex flex-col gap-1 p-1">
          {rows.map((row) => (
            <AccountRow
              key={row.instanceId}
              row={row}
              now={now}
              active={row.instanceId === active.instanceId}
              onSelect={() => onPick(row)}
            />
          ))}
          <div className="mt-1 flex flex-col border-t pt-1">
            <button
              type="button"
              onClick={() => void navigate({ to: "/settings/providers" })}
              className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs hover:bg-accent"
            >
              <PlusIcon className="size-3.5" />
              {gt`Add or sign in to an account`}
            </button>
            <button
              type="button"
              onClick={() => void navigate({ to: "/usage" })}
              className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs hover:bg-accent"
            >
              <GaugeIcon className="size-3.5" />
              {gt`All usage and limits`}
            </button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
