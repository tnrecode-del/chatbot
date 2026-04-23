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
  project_id?: string;
  id?: string;
};

const OPEN_EVENT = "stitch:connect-open";

export function openStitchConnectModal() {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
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

export function useStitchProjects(
  enabled: boolean,
  options?: { unboundOnly?: boolean }
): {
  data: { projects: StitchProject[] } | undefined;
  isLoading: boolean;
  mutate: KeyedMutator<{ projects: StitchProject[] }>;
} {
  const url = options?.unboundOnly
    ? `${BASE}/projects?unbound=1`
    : `${BASE}/projects`;
  const { data, isLoading, mutate } = useSWR<{ projects: StitchProject[] }>(
    enabled ? url : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 5 * 60 * 1000 }
  );
  return { data, isLoading, mutate };
}
