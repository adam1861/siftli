import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountWorkspaces } from "@/components/workspace/account-workspaces";
import { localizedHref, resolveLocalizedPath } from "@/lib/workspace-routes";

export const instant = false;

export const metadata: Metadata = {
  title: "Siftli | Interactive freight demo",
  description: "Explore a freight marketplace, cost-based pricing, and return-load matching with fictional browser-local data.",
};

export default async function WorkspaceRoutePage({ params }: { params: Promise<{ workspace: string[] }> }) {
  const { workspace } = await params;
  const route = resolveLocalizedPath(`/${workspace.join("/")}`);
  if (!route.language) redirect(localizedHref("fr", route.pathname));
  return <AccountWorkspaces pathname={route.pathname} language={route.language} />;
}
