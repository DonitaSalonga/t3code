import { useEffect } from "react";
import type { ProviderInstanceId } from "@t3tools/contracts";
import { create } from "zustand";

interface ComposerProviderState {
  readonly instanceId: ProviderInstanceId | null;
  readonly select: ((instanceId: ProviderInstanceId, model: string) => void) | null;
}

/** The provider the open chat composer is using, so the sidebar usage bar can follow the model picker. */
export const useComposerProviderStore = create<ComposerProviderState>(() => ({
  instanceId: null,
  select: null,
}));

export function usePublishComposerProvider(
  instanceId: ProviderInstanceId | null,
  select: (instanceId: ProviderInstanceId, model: string) => void,
) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the composer's provider to a store the sidebar reads, and clears it when the chat unmounts
  useEffect(() => {
    useComposerProviderStore.setState({ instanceId, select });
    return () => useComposerProviderStore.setState({ instanceId: null, select: null });
  }, [instanceId, select]);
}
