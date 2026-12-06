"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Truck, ShieldCheck, RotateCcw, ArrowUpRight } from "lucide-react";
import type { AccountRole } from "@/lib/account-roles";
import { isDemoSessionOnly, readDemo, resetDemo, subscribeDemo } from "@/lib/demo-store";
import { localizedHref, workspacePath, type AppLanguage } from "@/lib/workspace-routes";

const labels = {
  en: { title: "Interactive demo", description: "Fictional data · saved in this browser", temporary: "Storage unavailable · changes last for this visit", nav: "Explore demo roles", reset: "Reset demo", confirm: "Reset all demo changes and restore the sample data?", credit: "Built by @adam1861", home: "Marketplace" },
  fr: { title: "Démo interactive", description: "Données fictives · enregistrées dans ce navigateur", temporary: "Stockage indisponible · modifications pour cette visite", nav: "Explorer les rôles", reset: "Réinitialiser", confirm: "Effacer les modifications et restaurer les exemples de la démo ?", credit: "Créé par @adam1861", home: "Marketplace" },
  ar: { title: "عرض تجريبي تفاعلي", description: "بيانات خيالية · محفوظة في هذا المتصفح", temporary: "التخزين غير متاح · التغييرات لهذه الزيارة فقط", nav: "استكشاف الأدوار", reset: "إعادة ضبط", confirm: "حذف التغييرات واستعادة البيانات التجريبية؟", credit: "تطوير @adam1861", home: "السوق" },
};

export function DemoHeader({ role, language }: { role?: AccountRole; language: AppLanguage }) {
  const copy = labels[language];
  const [temporary, setTemporary] = useState(false);
  const [resetNotice, setResetNotice] = useState(false);
  useEffect(() => {
    const refresh = () => { readDemo(); setTemporary(isDemoSessionOnly()); };
    refresh();
    return subscribeDemo(refresh);
  }, []);

  return <header className="demo-header" dir={language === "ar" ? "rtl" : "ltr"}>
    <div className="demo-header-copy"><Link href={localizedHref(language, "/")} className="demo-home">siftli<span> / {copy.title}</span></Link>
      <small role="status">{temporary ? copy.temporary : copy.description}</small></div>
    <nav className="demo-role-tabs" aria-label={copy.nav}>
      {([{ role: "shipper", label: "Shipper", icon: Building2 }, { role: "carrier", label: "Carrier", icon: Truck }, { role: "admin", label: "Admin", icon: ShieldCheck }] as const).map((option) =>
        <Link key={option.role} href={workspacePath(option.role, "overview", language)} aria-current={role === option.role ? "page" : undefined} className={role === option.role ? "demo-role-active" : ""}>
          <option.icon size={16} aria-hidden="true" />{({ en: { shipper: "Shipper", carrier: "Carrier", admin: "Admin" }, fr: { shipper: "Expéditeur", carrier: "Transporteur", admin: "Admin" }, ar: { shipper: "صاحب الشحنة", carrier: "الناقل", admin: "الإدارة" } })[language][option.role]}
        </Link>)}
    </nav>
    <div className="demo-header-actions">
      <a href="https://github.com/adam1861/siftli" target="_blank" rel="noreferrer" className="demo-credit" aria-label={copy.credit}><ArrowUpRight size={15} /><span>{copy.credit}</span></a>
      <button type="button" className="demo-reset" aria-label={copy.reset} title={copy.reset} onClick={() => {
        if (window.confirm(copy.confirm)) { resetDemo(); setResetNotice(true); window.setTimeout(() => setResetNotice(false), 2500); }
      }}><RotateCcw size={14} /><span>{copy.reset}</span></button>
      {resetNotice && <span className="demo-reset-notice" role="status">{language === "fr" ? "Démo réinitialisée" : language === "ar" ? "تمت إعادة الضبط" : "Demo reset"}</span>}
    </div>
  </header>;
}
