"use client";

import { useState } from "react";
import { Building2, Check, ChevronDown, ShieldCheck, Truck, type LucideIcon } from "lucide-react";
import { accountRoleDetails, type AccountRole } from "@/lib/account-roles";
import { t, useLanguage } from "@/lib/language";

const options: { role: AccountRole; icon: LucideIcon }[] = [
  { role: "shipper", icon: Building2 },
  { role: "carrier", icon: Truck },
  { role: "admin", icon: ShieldCheck },
];

export function AccountRoleSwitcher({
  activeRole,
  onChange,
}: {
  activeRole: AccountRole;
  onChange: (role: AccountRole) => void;
}) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const active = accountRoleDetails[activeRole];

  return (
    <div className="role-switcher-wrap" data-language={language}>
      <button
        className="workspace-switcher"
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        <span className={`company-monogram company-monogram-${activeRole}`}>{active.initials.slice(0, 1)}</span>
        <span className="workspace-copy"><strong>{active.organization}</strong><small>{t(active.label)}  {t("workspace · Demo")}</small></span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <div className="role-menu" aria-label={t("Switch demo account type")}>
          <span className="role-menu-label">{t("SWITCH DEMO ACCOUNT")}</span>
          {options.map(({ role, icon: Icon }) => {
            const details = accountRoleDetails[role];
            const selected = role === activeRole;
            return (
              <button
                key={role}
                className={`role-option ${selected ? "role-option-active" : ""}`}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onChange(role);
                  setOpen(false);
                }}
              >
                <span className={`role-option-icon role-option-icon-${role}`}><Icon size={16} /></span>
                <span className="role-option-copy"><strong>{t(details.label)}</strong><small>{t(details.summary)}</small></span>
                {selected && <Check className="role-option-check" size={15} />}
              </button>
            );
          })}
          <p className="role-menu-note">{t("Demo switching only. Sign-in and permissions come later.")}</p>
        </div>
      )}
    </div>
  );
}
