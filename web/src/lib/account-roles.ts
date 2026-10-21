export type AccountRole = "shipper" | "carrier" | "admin";

export const accountRoleDetails: Record<
  AccountRole,
  { label: string; organization: string; person: string; initials: string; summary: string }
> = {
  shipper: {
    label: "Shipper",
    organization: "Demo Contact 06",
    person: "Demo Contact 13",
    initials: "AB",
    summary: "Create shipments at the calculated price and review carrier decisions.",
  },
  carrier: {
    label: "Carrier",
    organization: "Demo Contact 22",
    person: "Demo Contact 08",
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
