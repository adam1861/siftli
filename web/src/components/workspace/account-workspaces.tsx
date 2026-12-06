"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { PublicMarketplace } from "@/components/marketplace/public-marketplace";
import { PublicInfoPage } from "@/components/marketplace/public-info-page";
import { MarketplaceWorkspace } from "@/components/workspace/marketplace-workspace";
import { DemoHeader } from "@/components/workspace/demo-header";
import { localizedHref, resolvePublicInfoPage, resolveWorkspacePath, workspacePath, type AppLanguage } from "@/lib/workspace-routes";

export function AccountWorkspaces({ pathname, language }: { pathname: string; language: AppLanguage }) {
  const router = useRouter();
  const workspace = useMemo(() => resolveWorkspacePath(pathname), [pathname]);
  const infoPage = useMemo(() => resolvePublicInfoPage(pathname), [pathname]);

  useEffect(() => {
    if (pathname !== "/" && !workspace && !infoPage) router.replace(localizedHref(language, "/"));
  }, [infoPage, language, pathname, router, workspace]);

  return <div className="demo-app">
    <DemoHeader role={workspace?.role} language={language} />
    {!workspace && !infoPage && <div data-language={language}><PublicMarketplace onOpenWorkspace={(role) => router.push(workspacePath(role, "overview", language))} /></div>}
    {infoPage && <PublicInfoPage page={infoPage} />}
    {workspace && <div data-language={language}>
      <MarketplaceWorkspace
        key={workspace.role}
        role={workspace.role}
        activePage={workspace.page}
        onNavigate={(page) => router.push(workspacePath(workspace.role, page, language))}
        onBackToMarketplace={() => router.push(localizedHref(language, "/"))}
      />
    </div>}
  </div>;
}
