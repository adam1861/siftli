import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountWorkspaces } from "@/components/workspace/account-workspaces";
import { localizedHref, resolveLocalizedPath } from "@/lib/workspace-routes";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ workspace: string[] }> }): Promise<Metadata> {
  const { workspace } = await params;
  const language = workspace[0] === "en" || workspace[0] === "ar" ? workspace[0] : "fr";
  return language === "ar"
    ? { title: "Siftli | الشحن في حركة", description: "اعثر على ناقل مناسب في المغرب، وقارن الناقلين، وجهّز شحنتك." }
    : language === "en"
      ? { title: "Siftli | Freight in motion", description: "Find a suitable carrier in Morocco, compare carriers, and plan your shipment." }
      : { title: "Siftli | Le fret en mouvement", description: "Trouvez un transporteur adapté au Maroc, comparez les offres et préparez votre expédition." };
}

export default async function WorkspaceRoutePage({ params }: { params: Promise<{ workspace: string[] }> }) {
  const { workspace } = await params;
  const route = resolveLocalizedPath(`/${workspace.join("/")}`);
  if (!route.language) redirect(localizedHref("fr", route.pathname));
  return <AccountWorkspaces pathname={route.pathname} language={route.language} />;
}
