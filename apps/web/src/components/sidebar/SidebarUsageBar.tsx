import { useAtomValue } from "@effect/atom-react";
import type { ModelSelection, ServerProvider } from "@t3tools/contracts";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, GaugeIcon, PlusIcon } from "lucide-react";
import { memo } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings, useUpdatePrimarySettings } from "../../hooks/useSettings";
import { primaryServerProvidersAtom } from "../../state/server";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { buildUsageBarRows, selectionForAccount, type UsageBarRow } from "./SidebarUsageBar.logic";

function useRowText(row: UsageBarRow, now: number) {
  const gt = useGT();
  const m = useMessages();
  const { state } = row;
  if (state.kind === "ok" || state.kind === "stale") {
    const left = remainingPercent(state.window);
    const resets = formatResetsIn(state.window, now, m);
    const stale = state.kind === "stale";
    return {
      percent: left,
      stale,
      text: gt`${{ left }}% left`,
      detail: [state.window.label, resets, stale ? gt`out of date` : null]
        .filter(Boolean)
        .join(" · "),
    };
  }
  const text =
    state.kind === "needsAccess"
      ? gt`Allow usage access`
      : state.kind === "unavailable"
        ? gt`Usage unavailable`
        : gt`No usage data`;
  return {
    percent: null,
    stale: false,
    text,
    detail: state.kind === "unavailable" ? (state.message ?? "") : "",
  };
}

function Meter({ percent, stale }: { readonly percent: number | null; readonly stale: boolean }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      {percent !== null ? (
        <div
          className={stale ? "h-full bg-muted-foreground/50" : "h-full bg-foreground/70"}
          style={{ width: `${percent}%` }}
        />
      ) : null}
    </div>
  );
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
  const text = useRowText(row, now);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className="flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-2"
    >
      <span className="flex items-center justify-between gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5">
          {active ? <CheckIcon className="size-3.5 shrink-0" /> : <span className="size-3.5" />}
          <span className="truncate font-medium">{row.label}</span>
        </span>
        <span className={text.stale ? "text-muted-foreground" : ""}>{text.text}</span>
      </span>
      <Meter percent={text.percent} stale={text.stale} />
      {text.detail ? (
        <span className="pl-5 text-2xs text-muted-foreground">{text.detail}</span>
      ) : null}
    </button>
  );
}

export const SidebarUsageBar = memo(function SidebarUsageBar() {
  const providers = useAtomValue(primaryServerProvidersAtom);
  const now = Date.parse(useNowMinute());
  const defaultSelection = usePrimarySettings((settings) => settings.defaultModelSelection);
  const rows = buildUsageBarRows(providers, now);
  const activeId = defaultSelection?.instanceId ?? null;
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
  const activeText = useRowText(active, now);

  const switchTo = (row: UsageBarRow) => {
    const target = providers.find((provider) => provider.instanceId === row.instanceId);
    const selection = target ? selectionForAccount(target, defaultSelection) : null;
    if (selection) updateSettings({ defaultModelSelection: selection });
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={gt`Agent usage and accounts`}
            className="flex w-full flex-col gap-1 rounded-md bg-sidebar-control-surface px-2 py-1.5 text-left text-xs text-sidebar-foreground hover:bg-sidebar-row-hover"
          />
        }
      >
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <GaugeIcon className="size-3.5 shrink-0" />
            <span className="truncate">{active.label}</span>
          </span>
          <span className={activeText.stale ? "text-muted-foreground" : ""}>{activeText.text}</span>
        </span>
        <Meter percent={activeText.percent} stale={activeText.stale} />
        {activeText.detail ? (
          <span className="text-2xs text-muted-foreground">{activeText.detail}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverPopup side="top" sideOffset={6} className="w-72">
        <div className="flex flex-col gap-1 p-1">
          <p className="px-2 pb-1 text-2xs text-muted-foreground">
            {gt`New threads use the checked account. Existing threads keep theirs.`}
          </p>
          {rows.map((row) => (
            <AccountRow
              key={row.instanceId}
              row={row}
              now={now}
              active={row.instanceId === active.instanceId}
              onSelect={() => switchTo(row)}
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
