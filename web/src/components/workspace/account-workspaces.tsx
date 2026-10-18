"use client";

import { useState } from "react";
import type { AccountRole } from "@/lib/account-roles";
import { PublicMarketplace } from "@/components/marketplace/public-marketplace";
import { MarketplaceWorkspace } from "@/components/workspace/marketplace-workspace";
import { useLanguage } from "@/lib/language";

export function AccountWorkspaces() {
  const { language } = useLanguage();
  const [activeRole, setActiveRole] = useState<AccountRole>("shipper");
  const [activeSurface, setActiveSurface] = useState<"marketplace" | "workspace">("marketplace");

  function openWorkspace(role: AccountRole) {
    setActiveRole(role);
    setActiveSurface("workspace");
  }

  return <>
    <div data-language={language} hidden={activeSurface !== "marketplace"}><PublicMarketplace onOpenWorkspace={openWorkspace} /></div>
    <div data-language={language} hidden={activeSurface !== "workspace"}>
      <MarketplaceWorkspace role={activeRole} onBackToMarketplace={() => setActiveSurface("marketplace")} />
    </div>
  </>;
}
