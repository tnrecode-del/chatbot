// Device-type handling shared by thumbnail cards, the artifact panel, and
// the project grid. Stitch's `generate_screen_from_text` / `list_screens`
// tool returns a `deviceType` string per screen; its exact casing has
// varied across versions, so we normalize to a small enum here.

export type DeviceCategory = "desktop" | "tablet" | "mobile";

type DeviceProfile = {
  /** Native CSS width the design was authored for. */
  width: number;
  /** Grid/tile aspect ratio — portrait for mobile, landscape for desktop. */
  aspect: string;
  /** User-facing label rendered in badges and section headers. */
  label: string;
  /** Sort order when grouping a mixed project: desktop → tablet → mobile. */
  order: number;
};

export const DEVICE_PROFILES: Record<DeviceCategory, DeviceProfile> = {
  desktop: { width: 1440, aspect: "16 / 10", label: "Desktop", order: 0 },
  tablet: { width: 820, aspect: "4 / 3", label: "Tablet", order: 1 },
  mobile: { width: 390, aspect: "9 / 16", label: "Mobile", order: 2 },
};

export function categorizeDevice(
  deviceType: string | null | undefined
): DeviceCategory {
  if (!deviceType) {
    return "mobile";
  }
  const lower = deviceType.toLowerCase();
  if (lower.includes("desk")) {
    return "desktop";
  }
  if (lower.includes("tab")) {
    return "tablet";
  }
  return "mobile";
}

export function deviceProfile(
  deviceType: string | null | undefined
): DeviceProfile {
  return DEVICE_PROFILES[categorizeDevice(deviceType)];
}
