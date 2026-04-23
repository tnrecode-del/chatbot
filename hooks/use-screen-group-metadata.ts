"use client";

import useSWR from "swr";
import type { Document } from "@/lib/db/schema";
import {
  categorizeDevice,
  DEVICE_PROFILES,
  type DeviceCategory,
} from "@/lib/screen-device";
import { fetcher } from "@/lib/utils";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export type ScreenMetadataLookup = Record<
  string,
  {
    deviceType?: string;
    category: DeviceCategory;
    title: string;
    hasContent: boolean;
    importError?: string;
  }
>;

/**
 * Batch-fetch document metadata for a group of screen IDs so callers can
 * group/sort the grid by device category without spawning N independent
 * `/api/document?id=…` requests. SWR is keyed on the full id list so a
 * later streamed sibling re-triggers the fetch.
 */
export function useScreenGroupMetadata(ids: string[]): {
  lookup: ScreenMetadataLookup;
  byCategory: Record<DeviceCategory, string[]>;
  isLoading: boolean;
} {
  const key =
    ids.length > 0
      ? `${BASE_PATH}/api/document?ids=${ids.join(",")}`
      : null;

  const { data, isLoading } = useSWR<Record<string, Document[]>>(key, fetcher, {
    // Poll until every doc has either content or an error marker — that's
    // the same stop condition each individual card already uses.
    refreshInterval: (latest) => {
      if (!latest) {
        return 1500;
      }
      const allSettled = Object.values(latest).every((docs) => {
        const doc = docs?.[0];
        if (!doc) {
          return false;
        }
        if ((doc.content ?? "").length > 0) {
          return true;
        }
        const meta = doc.metadata as { importError?: string } | null;
        return !!meta?.importError;
      });
      return allSettled ? 0 : 1500;
    },
    revalidateOnFocus: false,
  });

  const lookup: ScreenMetadataLookup = {};
  // Seed every requested id so the grouping loop below always has an
  // entry — missing ones default to mobile/placeholder and still render.
  for (const id of ids) {
    lookup[id] = {
      category: "mobile",
      title: "Screen",
      hasContent: false,
    };
  }
  if (data) {
    for (const id of ids) {
      const doc = data[id]?.[0];
      if (!doc) {
        continue;
      }
      const meta = doc.metadata as
        | { deviceType?: string; importError?: string }
        | null;
      lookup[id] = {
        deviceType: meta?.deviceType,
        category: categorizeDevice(meta?.deviceType),
        title: doc.title,
        hasContent: (doc.content ?? "").length > 0,
        importError: meta?.importError,
      };
    }
  }

  // Bucket ids by device category, preserving input order within a bucket.
  const byCategory = {
    desktop: [] as string[],
    tablet: [] as string[],
    mobile: [] as string[],
  } satisfies Record<DeviceCategory, string[]>;
  for (const id of ids) {
    byCategory[lookup[id].category].push(id);
  }

  // Sort keys by device ordering (desktop first), but skip empty buckets
  // at the render site — this object just carries the membership data.
  void DEVICE_PROFILES;

  return { lookup, byCategory, isLoading };
}
