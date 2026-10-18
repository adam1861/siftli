"use client";

import { useState } from "react";
import type { AccountRole } from "@/lib/account-roles";
import { PublicMarketplace } from "@/components/marketplace/public-marketplace";
import { ShipperDashboard } from "@/components/shipper/shipper-dashboard";
import { AdminWorkspace, CarrierWorkspace } from "@/components/workspace/role-workspaces";
import { useLanguage } from "@/lib/language";

export function AccountWorkspaces({ initialDemo }: { initialDemo?: AccountRole }) {
  const { language } = useLanguage();
  const [activeRole, setActiveRole] = useState<AccountRole>(initialDemo ?? "shipper");
  const [activeSurface, setActiveSurface] = useState<"marketplace" | "workspace">(initialDemo ? "workspace" : "marketplace");

  function openDemo(role: AccountRole = "shipper") {
    setActiveRole(role);
    setActiveSurface("workspace");
  }

  return (
    <>
      <div data-language={language} hidden={activeSurface !== "marketplace"}><PublicMarketplace onOpenWorkspace={() => openDemo("shipper")} onOpenDemo={openDemo} /></div>
      <div data-language={language} hidden={activeSurface !== "workspace"}>
        <div hidden={activeRole !== "shipper"}><ShipperDashboard onRoleChange={setActiveRole} onBackToMarketplace={() => setActiveSurface("marketplace")} /></div>
        <div hidden={activeRole !== "carrier"}><CarrierWorkspace onRoleChange={setActiveRole} onBackToMarketplace={() => setActiveSurface("marketplace")} /></div>
        <div hidden={activeRole !== "admin"}><AdminWorkspace onRoleChange={setActiveRole} onBackToMarketplace={() => setActiveSurface("marketplace")} /></div>
      </div>
    </>
  );
}
