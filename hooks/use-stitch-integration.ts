"use client";

import useSWR, { type KeyedMutator } from "swr";
import { fetcher } from "@/lib/utils";

const BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/integrations/stitch`;

export type StitchIntegrationStatus =
  | { connected: false }
  | { connected: true; keyHint: string; connectedAt: string };

export type StitchProject = {
  name: string;
  title?: string;
  createdAt?: string;
};

const OPEN_EVENT = "stitch:connect-open";

export function openStitchConnectModal() {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

export function useStitchConnectTrigger(onOpen: () => void) {
  if (typeof window === "undefined") {
    return;
  }
  // Callers wrap this in useEffect in their own components.
}

export const STITCH_CONNECT_OPEN_EVENT = OPEN_EVENT;

export function useStitchIntegration(): {
  data: StitchIntegrationStatus | undefined;
  isLoading: boolean;
  mutate: KeyedMutator<StitchIntegrationStatus>;
} {
  const { data, isLoading, mutate } = useSWR<StitchIntegrationStatus>(
    BASE,
    fetcher,
    { revalidateOnFocus: false }
  );
  return { data, isLoading, mutate };
}

export function useStitchProjects(enabled: boolean): {
  data: { projects: StitchProject[] } | undefined;
  isLoading: boolean;
  mutate: KeyedMutator<{ projects: StitchProject[] }>;
} {
  const { data, isLoading, mutate } = useSWR<{ projects: StitchProject[] }>(
    enabled ? `${BASE}/projects` : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 5 * 60 * 1000 }
  );
  return { data, isLoading, mutate };
}
