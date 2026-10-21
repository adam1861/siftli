export type AccountRole = "shipper" | "carrier" | "admin";

export const accountRoleDetails: Record<
  AccountRole,
  { label: string; organization: string; person: string; initials: string; summary: string }
> = {
  shipper: {
    label: "Shipper",
    organization: "Atlas Steel Trading",
    person: "Amine Berrada",
    initials: "AB",
    summary: "Create shipments at the calculated price and review carrier decisions.",
  },
  carrier: {
    label: "Carrier",
    organization: "Beldi Move",
    person: "Youssef El Amrani",
    initials: "YE",
    summary: "Manage your fleet and find suitable loads.",
  },
  admin: {
    label: "Admin",
    organization: "Siftli Operations",
    person: "Siftli Admin",
    initials: "SA",
    summary: "Review carriers and coordinate the marketplace.",
  },
};
