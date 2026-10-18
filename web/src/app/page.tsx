import { Suspense } from "react";
import { AccountWorkspaces } from "@/components/workspace/account-workspaces";
import type { AccountRole } from "@/lib/account-roles";

type HomePageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

async function WorkspaceRoute({ searchParams }: HomePageProps) {
  const requestedDemo = (await searchParams).demo;
  const role = Array.isArray(requestedDemo) ? requestedDemo[0] : requestedDemo;
  const initialDemo: AccountRole | undefined = role === "shipper" || role === "carrier" || role === "admin" ? role : undefined;

  return <AccountWorkspaces initialDemo={initialDemo} />;
}

export default function HomePage({ searchParams }: HomePageProps) {
  return (
    <Suspense fallback={<AccountWorkspaces />}>
      <WorkspaceRoute searchParams={searchParams} />
    </Suspense>
  );
}
