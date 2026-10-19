import type { AccountRole } from "@/lib/account-roles";

export type WorkspacePage =
  | "overview"
  | "shipments"
  | "offers"
  | "prices"
  | "profile"
  | "loads"
  | "fleet"
  | "documents"
  | "earnings"
  | "carriers"
  | "operations"
  | "pricing";

const routePages: Record<AccountRole, Record<string, WorkspacePage>> = {
  shipper: {
    "": "overview",
    shipments: "shipments",
    offers: "offers",
    "price-guide": "prices",
    profile: "profile",
  },
  carrier: {
    "": "overview",
    loads: "loads",
    offers: "offers",
    fleet: "fleet",
    documents: "documents",
    earnings: "earnings",
    profile: "profile",
  },
  admin: {
    "": "overview",
    carriers: "carriers",
    operations: "operations",
    pricing: "pricing",
  },
};

const pageSlugs: Record<AccountRole, Partial<Record<WorkspacePage, string>>> = {
  shipper: { prices: "price-guide" },
  carrier: {},
  admin: {},
};

export function workspacePath(role: AccountRole, page: WorkspacePage) {
  const slug = page === "overview" ? "" : pageSlugs[role][page] ?? page;
  return `/${role}${slug ? `/${slug}` : ""}`;
}

export function resolveWorkspacePath(pathname: string): { role: AccountRole; page: WorkspacePage } | null {
  const [roleSegment, pageSegment, ...extraSegments] = pathname.split("/").filter(Boolean);
  if (extraSegments.length || !roleSegment || !Object.hasOwn(routePages, roleSegment)) return null;
  const role = roleSegment as AccountRole;
  if (!Object.hasOwn(routePages[role], pageSegment ?? "")) return null;
  const page = routePages[role][pageSegment ?? ""];
  return page ? { role, page } : null;
}
