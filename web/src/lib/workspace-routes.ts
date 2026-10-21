import type { AccountRole } from "@/lib/account-roles";

export type AppLanguage = "fr" | "en" | "ar";

export type WorkspacePage =
  | "overview"
  | "shipments"
  | "offers"
  | "reviews"
  | "profile"
  | "loads"
  | "fleet"
  | "documents"
  | "earnings"
  | "carriers"
  | "operations"
  | "transactions"
  | "pricing";

export type PublicInfoPageId = "how" | "carriers" | "about" | "contact";

const languages: AppLanguage[] = ["fr", "en", "ar"];

const publicInfoPages: Record<string, PublicInfoPageId> = {
  "/comment-ca-marche": "how",
  "/transporteurs": "carriers",
  "/a-propos": "about",
  "/contact": "contact",
};

const routePages: Record<AccountRole, Record<string, WorkspacePage>> = {
  shipper: {
    "": "overview",
    shipments: "shipments",
    offers: "offers",
    reviews: "reviews",
    profile: "profile",
  },
  carrier: {
    "": "overview",
    loads: "loads",
    offers: "offers",
    reviews: "reviews",
    fleet: "fleet",
    documents: "documents",
    earnings: "earnings",
    profile: "profile",
  },
  admin: {
    "": "overview",
    carriers: "carriers",
    operations: "operations",
    transactions: "transactions",
    pricing: "pricing",
  },
};

const pageSlugs: Record<AccountRole, Partial<Record<WorkspacePage, string>>> = {
  shipper: {},
  carrier: {},
  admin: {},
};

export function isAppLanguage(value: string | undefined): value is AppLanguage {
  return !!value && languages.includes(value as AppLanguage);
}

export function resolveLocalizedPath(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  const language = segments[0];
  if (!isAppLanguage(language)) return { language: null, pathname: `/${segments.join("/")}` || "/" };
  const rest = segments.slice(1);
  return { language, pathname: rest.length ? `/${rest.join("/")}` : "/" };
}

export function localizedHref(language: AppLanguage, href: string) {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const suffixIndex = href.search(/[?#]/);
  const path = suffixIndex < 0 ? href : href.slice(0, suffixIndex);
  const suffix = suffixIndex < 0 ? "" : href.slice(suffixIndex);
  const segments = path.split("/").filter(Boolean);
  if (isAppLanguage(segments[0])) segments.shift();
  const localizedPath = segments.length ? `/${segments.join("/")}` : "";
  return `/${language}${localizedPath}${suffix}`;
}

export function resolvePublicInfoPage(pathname: string): PublicInfoPageId | null {
  return publicInfoPages[pathname] ?? null;
}

export function workspacePath(role: AccountRole, page: WorkspacePage, language: AppLanguage = "fr") {
  const slug = page === "overview" ? "" : pageSlugs[role][page] ?? page;
  return localizedHref(language, `/${role}${slug ? `/${slug}` : ""}`);
}

export function resolveWorkspacePath(pathname: string): { role: AccountRole; page: WorkspacePage } | null {
  const [roleSegment, pageSegment, ...extraSegments] = pathname.split("/").filter(Boolean);
  if (extraSegments.length || !roleSegment || !Object.hasOwn(routePages, roleSegment)) return null;
  const role = roleSegment as AccountRole;
  if (!Object.hasOwn(routePages[role], pageSegment ?? "")) return null;
  const page = routePages[role][pageSegment ?? ""];
  return page ? { role, page } : null;
}
