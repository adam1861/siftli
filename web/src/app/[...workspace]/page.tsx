import { Suspense } from "react";
import { AccountWorkspaces } from "@/components/workspace/account-workspaces";

export default function WorkspaceRoutePage() {
  return <Suspense fallback={null}><AccountWorkspaces /></Suspense>;
}
