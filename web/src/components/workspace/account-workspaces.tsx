"use client";

import { useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PublicMarketplace } from "@/components/marketplace/public-marketplace";
import { MarketplaceWorkspace } from "@/components/workspace/marketplace-workspace";
import { useLanguage } from "@/lib/language";
import { resolveWorkspacePath, workspacePath } from "@/lib/workspace-routes";

export function AccountWorkspaces() {
  const { language } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();
  const workspace = useMemo(() => resolveWorkspacePath(pathname), [pathname]);

  useEffect(() => {
    const isRoot = pathname === "/";
    if (!isRoot && !workspace) router.replace("/");
  }, [pathname, router, workspace]);

  return <>
    {!workspace && <div data-language={language}><PublicMarketplace onOpenWorkspace={(role) => router.push(`/${role}`)} /></div>}
    {workspace && <div data-language={language}>
      <MarketplaceWorkspace
        role={workspace.role}
        activePage={workspace.page}
        onNavigate={(page) => router.push(workspacePath(workspace.role, page))}
        onBackToMarketplace={() => router.push("/")}
      />
    </div>}
  </>;
}
