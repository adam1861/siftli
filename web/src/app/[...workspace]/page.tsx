import { AccountWorkspaces } from "@/components/workspace/account-workspaces";

export const instant = false;

export default async function WorkspaceRoutePage({ params }: { params: Promise<{ workspace: string[] }> }) {
  const { workspace } = await params;
  return <AccountWorkspaces pathname={`/${workspace.join("/")}`} />;
}
