"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CircleHelp,
  Clock3,
  FileCheck,
  FileText,
  LayoutDashboard,
  MapPin,
  Menu,
  MoreHorizontal,
  Package,
  ShieldCheck,
  Truck,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { accountRoleDetails, type AccountRole } from "@/lib/account-roles";
import { AccountRoleSwitcher } from "@/components/workspace/account-role-switcher";
import { Button } from "@/components/ui/button";
import { currentLocale, LanguageToggle, t, useLanguage } from "@/lib/language";

type NavItem = { label: string; id: string; icon: LucideIcon; count?: string };

function Brand({ onGoHome }: { onGoHome: () => void }) {
  const { language } = useLanguage();
  return (
    <a className="brand-lockup" data-language={language} href="#workspace" aria-label={t("Siftli workspace home")} onClick={(event) => { event.preventDefault(); onGoHome(); }}>
      <img className="brand-mark" src="/brand/siftli-mark.svg" alt="" />
      <span className="brand-copy"><strong className="brand-name">{t("siftli")}</strong><span className="brand-descriptor">{t("FREIGHT, IN MOTION")}</span></span>
    </a>
  );
}

function WorkspaceLayout({
  role,
  onRoleChange,
  onBackToMarketplace,
  navItems,
  activePage,
  onNavigate,
  children,
}: {
  role: Exclude<AccountRole, "shipper">;
  onRoleChange: (role: AccountRole) => void;
  onBackToMarketplace: () => void;
  navItems: NavItem[];
  activePage: string;
  onNavigate: (page: string) => void;
  children: ReactNode;
}) {
  const { language } = useLanguage();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const details = accountRoleDetails[role];

  return (
    <div className="dashboard-shell" id={`workspace-${role}`} data-language={language}>
      <aside className={`sidebar ${role === "admin" ? "sidebar-admin" : ""} ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand-row">
          <Brand onGoHome={onBackToMarketplace} />
          <button className="icon-button mobile-close" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)}><X size={18} /></button>
        </div>
        <AccountRoleSwitcher activeRole={role} onChange={onRoleChange} />
        <div className="nav-label">{t("WORKSPACE")}</div>
        <nav className="side-nav" aria-label={`${t(details.label)} ${t("Navigation")}`}>
          {navItems.map(({ label, id, icon: Icon, count }) => (
            <button className={`nav-item nav-button ${activePage === id ? "nav-item-active" : ""}`} key={id} type="button" aria-current={activePage === id ? "page" : undefined} onClick={() => { onNavigate(id); setMobileNavOpen(false); }}>
              <Icon size={17} />{t(label)}{count && <span className="nav-count">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-help-card">
          <div className="help-icon"><CircleHelp size={17} /></div>
          <strong>{t("Need a hand?")}</strong>
          <p>{t("Talk to the Siftli team about your workspace.")}</p>
          <a href="mailto:hello@siftli.ma">{t("Contact support")} <ArrowRight size={13} /></a>
        </div>
        <button className={`nav-item nav-button sidebar-settings ${activePage === "profile" ? "nav-item-active" : ""}`} type="button" aria-current={activePage === "profile" ? "page" : undefined} onClick={() => { onNavigate("profile"); setMobileNavOpen(false); }}><Building2 size={17} />{t("Workspace profile")}</button>
        <div className="sidebar-profile" id={`workspace-profile-${role}`}>
          <div className="avatar">{details.initials}</div>
          <span className="profile-copy"><strong>{details.person}</strong><small>{t(details.label)}  {t("account")}</small></span>
          <MoreHorizontal size={18} aria-hidden="true" />
        </div>
      </aside>
      {mobileNavOpen && <button className="sidebar-scrim" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)} />}
      <main className="dashboard-main">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label={t("Open navigation")} onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumb"><span>{t(details.label)}</span><span className="breadcrumb-slash">/</span><strong>{t(navItems.find((item) => item.id === activePage)?.label ?? (activePage === "profile" ? "Workspace profile" : "Overview"))}</strong></div>
          <div className="topbar-actions">
            <span className="today-label"><CalendarDays size={15} />  {t("Sunday, 18 October 2026")}</span>
            <LanguageToggle />
            <div className="notice-wrap"><button className="icon-button notification-button" aria-label={t("Notifications")} aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((open) => !open)}><Bell size={18} /><span className="notification-dot" /></button>{notificationsOpen && <div className="notice-popover"><strong>{t(role === "admin" ? "Operations demo updates" : "You’re all caught up")}</strong><span>{t(role === "admin" ? "Carrier documents and shipment events are sample data." : "New load matches and shipper replies will appear here.")}</span></div>}</div>
            <span className="topbar-avatar" aria-label={details.person}>{details.initials}</span>
          </div>
        </header>
        <div className="dashboard-content">{children}</div>
      </main>
    </div>
  );
}

function Metric({ label, value, note, icon: Icon, color = "teal" }: { label: string; value: string; note: string; icon: LucideIcon; color?: string }) {
  const { language } = useLanguage();
  return (
    <article className="metric-card" data-language={language}>
      <div className="metric-top"><span>{t(label)}</span><span className={`metric-icon metric-icon-${color}`}><Icon size={17} /></span></div>
      <div className="metric-value">{t(value)}</div>
      <div className="metric-caption">{t(note)}</div>
    </article>
  );
}

function DemoBanner({ text }: { text: string }) {
  const { language } = useLanguage();
  return <div className="demo-banner" data-language={language}><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong> · {t(text)}</span></div>;
}

function PageHeading({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children?: ReactNode }) {
  const { language } = useLanguage();
  return <section className="welcome-row page-heading" data-language={language}><div><div className="eyebrow">{t(eyebrow)}</div><h1>{t(title)}</h1><p>{t(description)}</p></div>{children}</section>;
}

type CarrierLoad = { id: string; origin: string; destination: string; cargo: string; weight: string; pickup: string; range: string; truck: string };
const carrierLoads: CarrierLoad[] = [
  { id: "LOAD-5201", origin: "Casablanca", destination: "Marrakech", cargo: "Steel coils", weight: "18.5 t", pickup: "Today · 15:30", range: "3,500–4,250 MAD", truck: "20 t flatbed" },
  { id: "LOAD-5196", origin: "Tangier", destination: "Casablanca", cargo: "Wood crates", weight: "14 t", pickup: "Tomorrow · 08:00", range: "4,100–4,700 MAD", truck: "Curtainsider" },
  { id: "LOAD-5189", origin: "Rabat", destination: "Fès", cargo: "General cargo", weight: "8 t", pickup: "20 Oct · 10:00", range: "2,000–2,650 MAD", truck: "Any 10 t+ truck" },
];

type FleetVehicle = { id: string; name: string; type: string; city: string; status: "Available" | "On a job" };
const initialFleetVehicles: FleetVehicle[] = [
  { id: "truck-1", name: "Volvo FH · 20 t", type: "Flatbed", city: "Casablanca", status: "Available" },
  { id: "truck-2", name: "Mercedes Actros · 18 t", type: "Curtainsider", city: "Rabat", status: "Available" },
  { id: "truck-3", name: "Renault Trucks · 12 t", type: "Box truck", city: "Tangier", status: "On a job" },
];

function CarrierLoadCards({ offersSent, available, onSendOffer }: { offersSent: string[]; available: boolean; onSendOffer: (id: string) => void }) {
  const { language } = useLanguage();
  return (
    <div className="carrier-load-list" data-language={language}>
      {carrierLoads.map((load, index) => {
        const sent = offersSent.includes(load.id);
        return (
          <article className="carrier-load-card" key={load.id}>
            <div className="load-card-top"><span className="load-id">{load.id}</span><span className={`load-match ${index === 0 ? "load-match-high" : ""}`}><BadgeCheck size={12} />{t(index === 0 ? "Strong match" : "Good match")}</span></div>
            <div className="load-route"><span className="load-origin-dot" /><strong>{t(load.origin)}</strong><span className="load-route-rule" /><MapPin size={13} /><strong>{t(load.destination)}</strong></div>
            <div className="load-details"><span>{t(load.cargo)} · {t(load.weight)}</span><span><Clock3 size={12} />{t(load.pickup)}</span><span><Truck size={12} />{t(load.truck)}</span></div>
            <div className="load-card-bottom"><span className="load-range-label">{t("Indicative carrier range")}<strong>{t(load.range)}</strong></span><Button variant={sent || !available ? "secondary" : "primary"} disabled={sent || !available} onClick={() => onSendOffer(load.id)}>{sent ? <><Check size={14} />{t("Offer sent")}</> : available ? t("Send an offer") : t("Availability paused")}</Button></div>
          </article>
        );
      })}
    </div>
  );
}

export function CarrierWorkspace({ onRoleChange, onBackToMarketplace }: { onRoleChange: (role: AccountRole) => void; onBackToMarketplace: () => void }) {
  const [activePage, setActivePage] = useState("overview");
  const [available, setAvailable] = useState(true);
  const [offersSent, setOffersSent] = useState<string[]>([]);
  const [fleetVehicles, setFleetVehicles] = useState(initialFleetVehicles);
  const [newVehicleName, setNewVehicleName] = useState("");
  const [newVehicleType, setNewVehicleType] = useState("Flatbed");
  const [newVehicleCity, setNewVehicleCity] = useState("");
  const [fleetMessage, setFleetMessage] = useState("");
  const [profileSaved, setProfileSaved] = useState(false);
  const [companyName, setCompanyName] = useState("Beldi Move");
  const [contactName, setContactName] = useState("Youssef El Amrani");
  const [contactEmail, setContactEmail] = useState("youssef@beldimove.ma");
  const availableVehicles = fleetVehicles.filter((vehicle) => vehicle.status === "Available").length;
  const sendOffer = (loadId: string) => setOffersSent((current) => current.includes(loadId) ? current : [...current, loadId]);

  function addVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newVehicleName.trim() || !newVehicleCity.trim()) return;
    setFleetVehicles((current) => [...current, {
      id: `truck-${Date.now()}`,
      name: newVehicleName.trim(),
      type: newVehicleType,
      city: newVehicleCity.trim(),
      status: "Available",
    }]);
    setNewVehicleName("");
    setNewVehicleCity("");
    setFleetMessage("Vehicle added to this demo fleet.");
  }

  return (
    <WorkspaceLayout
      role="carrier"
      onRoleChange={onRoleChange}
      onBackToMarketplace={onBackToMarketplace}
      activePage={activePage}
      onNavigate={setActivePage}
      navItems={[
        { label: "Overview", id: "overview", icon: LayoutDashboard },
        { label: "Loads", id: "loads", icon: Package, count: String(carrierLoads.length) },
        { label: "My offers", id: "offers", icon: FileText, count: String(offersSent.length) },
        { label: "Fleet & availability", id: "fleet", icon: Truck },
        { label: "Earnings", id: "earnings", icon: Wallet },
      ]}
    >
      {activePage === "overview" && <>
      <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Example loads, carrier details and earnings")}</span><span className="demo-help" role="img" aria-label={t("More about demo data")} title={t("All data shown here is illustrative.")}><CircleHelp size={15} /></span></div>
      <section className="welcome-row" id="carrier-overview">
        <div><div className="eyebrow">{t("CARRIER WORKSPACE")}</div><h1>{t("Good morning, Youssef")} <span className="wave">✳</span></h1><p>{t("Manage your trucks and find loads that fit your routes.")}</p></div>
        <Button className={available ? "availability-button" : "availability-button availability-button-off"} onClick={() => setAvailable((value) => !value)}><span className="availability-dot" />{available ? t("Available for loads") : t("Set as available")}</Button>
      </section>

      <section className="metrics-grid" aria-label={t("Carrier summary")}>
        <Metric label="Fleet vehicles" value={String(fleetVehicles.length)} note={available ? `${availableVehicles} ${t("available today")}` : t("Availability paused")} icon={Truck} color="teal" />
        <Metric label="Loads that fit" value="3" note="Based on your fleet" icon={Package} color="amber" />
        <Metric label="Offers awaiting reply" value={String(offersSent.length)} note={offersSent.length === 0 ? "No offers sent yet" : "Waiting on shipper replies"} icon={FileText} color="lilac" />
        <Metric label="This month" value="24,600 MAD" note="Indicative earnings" icon={Wallet} color="green" />
      </section>

      <div className="dashboard-columns carrier-columns">
        <section className="panel loads-panel" id="loads" aria-labelledby="loads-title">
          <div className="panel-heading"><div><h2 id="loads-title">{t("Loads on your routes")}</h2><p>{t("Potential jobs matched to your truck types and availability.")}</p></div><button className="panel-link panel-link-button" onClick={() => setActivePage("loads")}>{t("Browse loads")} <ArrowRight size={14} /></button></div>
          <CarrierLoadCards offersSent={offersSent} available={available} onSendOffer={sendOffer} />
          <div className="carrier-demo-note"><CircleHelp size={14} />{t("Sending an offer here only changes this demo screen.")}</div>
        </section>

        <div className="right-column">
          <section className="panel fleet-panel" id="fleet" aria-labelledby="fleet-title">
          <div className="panel-heading"><div><h2 id="fleet-title">{t("Your fleet")}</h2><p>{t("Vehicles linked to Beldi Move.")}</p></div><button className="subtle-icon-button" aria-label={t("Open fleet management")} onClick={() => setActivePage("fleet")}><MoreHorizontal size={18} /></button></div>
            {fleetVehicles.slice(0, 3).map((vehicle) => <div className="fleet-row" key={vehicle.id}><span className={`fleet-truck-icon ${vehicle.status === "Available" ? "" : "fleet-truck-icon-muted"}`}><Truck size={17} /></span><span className="fleet-vehicle"><strong>{vehicle.name}</strong><small>{t(vehicle.type)} · {t(vehicle.city)}</small></span><span className={`fleet-state ${vehicle.status === "Available" ? "" : "fleet-state-busy"}`}><i />{t(vehicle.status)}</span></div>)}
            <button className="fleet-footer-link fleet-footer-button" onClick={() => setActivePage("fleet")}>{t("Manage fleet")} <ArrowRight size={13} /></button>
          </section>
          <section className="panel next-job-panel" aria-labelledby="next-job-title">
            <div className="panel-heading"><div><h2 id="next-job-title">{t("Next booked load")}</h2><p>{t("One trip confirmed.")}</p></div><span className="job-confirmed"><Check size={12} />{t("Confirmed")}</span></div>
            <div className="next-job-route"><div><span>{t("FROM")}</span><strong>{t("Casablanca")}</strong><small>{t("19 Oct · 07:30")}</small></div><span className="next-job-line"><Truck size={14} /></span><div><span>{t("TO")}</span><strong>{t("Rabat")}</strong><small>{t("19 Oct · before 11:00")}</small></div></div>
            <div className="next-job-footer"><span><Package size={13} />{t("Building materials · 10 t")}</span><strong>{t("2,450 MAD")}</strong></div>
          </section>
          <section className="earnings-strip" id="earnings"><Activity size={16} /><span><strong>{t("More return trips, less empty distance.")}</strong><small>{t("Siftli looks for backhaul opportunities along your routes.")}</small></span></section>
        </div>
      </div>
      </>}

      {activePage === "loads" && <>
        <DemoBanner text="Example loads and indicative carrier prices" />
        <PageHeading eyebrow="LOAD BOARD" title="Loads on your routes" description="Review suitable jobs and send an offer to the shipper.">
          <Button className={available ? "availability-button" : "availability-button availability-button-off"} onClick={() => setAvailable((value) => !value)}><span className="availability-dot" />{available ? t("Available for loads") : t("Set as available")}</Button>
        </PageHeading>
        {!available && <div className="inline-info-banner"><CircleHelp size={15} />{t("Your availability is paused. Turn it back on to appear in future matches.")}</div>}
        <section className="panel loads-panel page-panel"><div className="panel-heading"><div><h2>{t("Matched loads")}</h2><p>{t("Matches consider truck type, capacity and route direction.")}</p></div><span className="count-badge">{carrierLoads.length}  {t("open")}</span></div><CarrierLoadCards offersSent={offersSent} available={available} onSendOffer={sendOffer} /><div className="carrier-demo-note"><CircleHelp size={14} />{t("Sending an offer only changes this demo screen.")}</div></section>
      </>}

      {activePage === "offers" && <>
        <DemoBanner text="Offers are held in this browser session only" />
        <PageHeading eyebrow="CARRIER WORKSPACE" title="My offers" description="Track offers you’ve sent and see what needs a follow-up."><Button onClick={() => setActivePage("loads")}>{t("Find more loads")} <ArrowRight size={15} /></Button></PageHeading>
        <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("Sent offers")}</h2><p>{t(offersSent.length === 1 ? "{count} offer" : "{count} offers", { count: offersSent.length })}  {t("in this demo session.")}</p></div></div>
          {offersSent.length === 0 ? <div className="page-empty"><span className="empty-icon"><FileText size={19} /></span><strong>{t("No offers sent yet")}</strong><p>{t("Browse matched loads and send your first offer.")}</p><Button onClick={() => setActivePage("loads")}>{t("Browse loads")} <ArrowRight size={14} /></Button></div> : <div className="responsive-table-wrap"><table className="page-table"><thead><tr><th>{t("LOAD")}</th><th>{t("ROUTE")}</th><th>{t("INDICATIVE RANGE")}</th><th>{t("STATUS")}</th><th></th></tr></thead><tbody>{offersSent.map((id) => { const load = carrierLoads.find((item) => item.id === id); if (!load) return null; return <tr key={id}><td><strong>{id}</strong><small>{load.cargo} · {t(load.weight)}</small></td><td>{t(load.origin)} <ArrowRight size={12} /> {t(load.destination)}</td><td>{load.range}</td><td><span className="table-state state-pending">{t("Awaiting shipper")}</span></td><td><button className="text-action text-action-danger" onClick={() => setOffersSent((current) => current.filter((offerId) => offerId !== id))}>{t("Withdraw offer")}</button></td></tr>; })}</tbody></table></div>}
        </section>
      </>}

      {activePage === "fleet" && <>
        <DemoBanner text="Fleet updates are local to this session" />
        <PageHeading eyebrow="FLEET & AVAILABILITY" title="Your fleet" description="Keep truck type, capacity and availability up to date."><Button className={available ? "availability-button" : "availability-button availability-button-off"} onClick={() => setAvailable((value) => !value)}><span className="availability-dot" />{available ? t("Available for loads") : t("Set as available")}</Button></PageHeading>
        <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("Registered trucks")}</h2><p>{fleetVehicles.length}  {t("vehicles ·")} {availableVehicles}  {t("marked available")}</p></div></div>
          <div className="fleet-manage-list">{fleetVehicles.length === 0 && <p className="fleet-empty">{t("No vehicles in this fleet yet. Add your first truck below.")}</p>}{fleetVehicles.map((vehicle) => <div className="fleet-manage-row" key={vehicle.id}><span className="fleet-truck-icon"><Truck size={18} /></span><span className="fleet-vehicle"><strong>{vehicle.name}</strong><small>{t(vehicle.type)} · {t(vehicle.city)}</small></span><select aria-label={t("Availability for {name}", { name: vehicle.name })} value={vehicle.status} onChange={(event) => setFleetVehicles((current) => current.map((item) => item.id === vehicle.id ? { ...item, status: event.target.value as FleetVehicle["status"] } : item))}><option value="Available">{t("Available")}</option><option value="On a job">{t("On a job")}</option></select><button type="button" className="text-action text-action-danger" onClick={() => setFleetVehicles((current) => current.filter((item) => item.id !== vehicle.id))}>{t("Remove")}</button></div>)}</div>
          <form className="add-vehicle-form" onSubmit={addVehicle}><h3>{t("Add a truck")}</h3><div className="vehicle-form-grid"><label className="form-field"><span>{t("Truck name / payload")}</span><input value={newVehicleName} onChange={(event) => setNewVehicleName(event.target.value)} placeholder="e.g. DAF XF · 15 t" required /></label><label className="form-field"><span>{t("Truck type")}</span><select value={newVehicleType} onChange={(event) => setNewVehicleType(event.target.value)}><option value="Flatbed">{t("Flatbed")}</option><option value="Curtainsider">{t("Curtainsider")}</option><option value="Box truck">{t("Box truck")}</option><option value="Refrigerated">{t("Refrigerated")}</option><option value="Other">{t("Other")}</option></select></label><label className="form-field"><span>{t("Current city")}</span><input value={newVehicleCity} onChange={(event) => setNewVehicleCity(event.target.value)} placeholder="e.g. Fès" required /></label><div className="vehicle-form-submit"><Button type="submit">{t("Add vehicle")}</Button></div></div>{fleetMessage && <p className="form-success" role="status">{fleetMessage}</p>}</form>
        </section>
      </>}

      {activePage === "earnings" && <>
        <DemoBanner text="Earnings are illustrative, not accounting records" />
        <PageHeading eyebrow="CARRIER WORKSPACE" title={t("Earnings")} description="A simple view of completed loads and return-trip opportunities."><Button variant="secondary" onClick={() => window.print()}>{t("Print earnings summary")}</Button></PageHeading>
        <section className="metrics-grid"><Metric label="October earnings" value={t("24,600 MAD")} note="Illustrative total" icon={Wallet} color="teal" /><Metric label="Completed loads" value="8" note="This month" icon={Package} color="amber" /><Metric label="Return-trip bonus" value={t("1,850 MAD")} note="Across 3 matched returns" icon={Activity} color="green" /><Metric label="Awaiting payment" value={t("4,200 MAD")} note="One completed delivery" icon={Clock3} color="lilac" /></section>
        <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("Recent trips")}</h2><p>{t("Sample earnings history.")}</p></div></div><div className="responsive-table-wrap"><table className="page-table"><thead><tr><th>{t("TRIP")}</th><th>{t("ROUTE")}</th><th>{t("DELIVERED")}</th><th>{t("RETURN MATCH")}</th><th>{t("EARNED")}</th></tr></thead><tbody><tr><td><strong>{t("TRP-4108")}</strong><small>{t("Steel coils · 18.5 t")}</small></td><td>{t("Casablanca")} <ArrowRight size={12} />  {t("Marrakech")}</td><td>{t("16 Oct 2026")}</td><td><span className="table-state state-success">{t("Matched")}</span></td><td><strong>{t("3,850 MAD")}</strong></td></tr><tr><td><strong>{t("TRP-4091")}</strong><small>{t("Building materials · 10 t")}</small></td><td>{t("Casablanca")} <ArrowRight size={12} />  {t("Rabat")}</td><td>{t("12 Oct 2026")}</td><td><span className="table-state state-neutral">{t("No match")}</span></td><td><strong>{t("2,450 MAD")}</strong></td></tr><tr><td><strong>{t("TRP-4077")}</strong><small>{t("Wood crates · 14 t")}</small></td><td>{t("Tangier")} <ArrowRight size={12} />  {t("Casablanca")}</td><td>{t("08 Oct 2026")}</td><td><span className="table-state state-success">{t("Matched")}</span></td><td><strong>{t("4,360 MAD")}</strong></td></tr></tbody></table></div></section>
      </>}

      {activePage === "profile" && <>
        <DemoBanner text="Profile edits are not persisted" />
        <PageHeading eyebrow="CARRIER WORKSPACE" title="Workspace profile" description="Update the contact details for your carrier organization." />
        <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); setProfileSaved(true); }}><div className="panel-heading"><div><h2>{t("Organization details")}</h2><p>{t("These details are shown to shippers in the demo.")}</p></div></div><div className="settings-form-grid"><label className="form-field"><span>{t("Company name")}</span><input value={companyName} onChange={(event) => { setCompanyName(event.target.value); setProfileSaved(false); }} required /></label><label className="form-field"><span>{t("Contact name")}</span><input value={contactName} onChange={(event) => { setContactName(event.target.value); setProfileSaved(false); }} required /></label><label className="form-field"><span>{t("Contact email")}</span><input type="email" value={contactEmail} onChange={(event) => { setContactEmail(event.target.value); setProfileSaved(false); }} required /></label><div className="settings-form-actions"><Button type="submit">{t("Save profile")}</Button>{profileSaved && <span className="form-success" role="status">{t("Profile saved in this session.")}</span>}</div></div></form>
      </>}
    </WorkspaceLayout>
  );
}

type CarrierReview = { id: string; company: string; contact: string; submitted: string; status: string };
const carrierReviews: CarrierReview[] = [
  { id: "CAR-088", company: "Kenza Transit", contact: "Transport company · Casablanca", submitted: "Today, 09:12", status: "Documents received" },
  { id: "CAR-087", company: "Chamal Freight", contact: "Transport company · Tangier", submitted: "Yesterday", status: "Insurance check" },
  { id: "CAR-084", company: "Atlas Routes", contact: "Independent carrier · Rabat", submitted: "16 Oct", status: "Documents received" },
];

type OperationsShipment = { id: string; origin: string; destination: string; cargo: string; weight: number; carrier: string; status: "Matching" | "Booked" | "In transit" | "Delivered" | "Needs review" };
const initialOperationsShipments: OperationsShipment[] = [
  { id: "SFT-2048", origin: "Casablanca", destination: "Marrakech", cargo: "Steel coils", weight: 18.5, carrier: "Beldi Move", status: "Matching" },
  { id: "SFT-2045", origin: "Tangier", destination: "Rabat", cargo: "Building materials", weight: 12, carrier: "Atlas Transport", status: "Booked" },
  { id: "SFT-2039", origin: "Agadir", destination: "Casablanca", cargo: "Packaged produce", weight: 9.2, carrier: "Nord Route", status: "In transit" },
  { id: "SFT-2031", origin: "Rabat", destination: "Fès", cargo: "Furniture", weight: 4.8, carrier: "Unassigned", status: "Needs review" },
];

type ManagedOffer = { id: string; shipment: string; carrier: string; route: string; price: number; status: "Pending" | "Booked" | "Declined" };
const initialManagedOffers: ManagedOffer[] = [
  { id: "OFF-731", shipment: "SFT-2048", carrier: "Beldi Move", route: "Casablanca → Marrakech", price: 3850, status: "Pending" },
  { id: "OFF-730", shipment: "SFT-2048", carrier: "Atlas Transport", route: "Casablanca → Marrakech", price: 4120, status: "Pending" },
  { id: "OFF-729", shipment: "SFT-2045", carrier: "Atlas Transport", route: "Tangier → Rabat", price: 3100, status: "Booked" },
];

export function AdminWorkspace({ onRoleChange, onBackToMarketplace }: { onRoleChange: (role: AccountRole) => void; onBackToMarketplace: () => void }) {
  const [activePage, setActivePage] = useState("overview");
  const [reviewStatuses, setReviewStatuses] = useState<Record<string, "Approved" | "Info requested" | "Reviewed">>({});
  const [operationsShipments, setOperationsShipments] = useState(initialOperationsShipments);
  const [managedOffers, setManagedOffers] = useState(initialManagedOffers);
  const [pricing, setPricing] = useState({ fuel: "4.2", driver: "850", tolls: "350", fee: "8" });
  const [pricingSaved, setPricingSaved] = useState(false);
  const [adminEmail, setAdminEmail] = useState("ops@siftli.ma");
  const [adminPhone, setAdminPhone] = useState("+212 5 20 00 00 00");
  const [profileSaved, setProfileSaved] = useState(false);
  const reviewCount = carrierReviews.filter((carrier) => reviewStatuses[carrier.id] !== "Approved" && reviewStatuses[carrier.id] !== "Reviewed").length;
  const pendingOfferCount = managedOffers.filter((offer) => offer.status === "Pending").length;
  const openShipmentCount = operationsShipments.filter((shipment) => shipment.status !== "Delivered").length;

  return (
    <WorkspaceLayout
      role="admin"
      onRoleChange={onRoleChange}
      onBackToMarketplace={onBackToMarketplace}
      activePage={activePage}
      onNavigate={setActivePage}
      navItems={[
        { label: "Overview", id: "overview", icon: LayoutDashboard },
        { label: "Carrier verification", id: "verification", icon: ShieldCheck, count: String(reviewCount) },
        { label: "Shipments", id: "shipments", icon: Package, count: String(operationsShipments.length) },
        { label: "Offers & bookings", id: "offers", icon: FileText, count: String(pendingOfferCount) },
        { label: "Pricing settings", id: "pricing", icon: Wallet },
      ]}
    >
      {activePage === "overview" && <>
      <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Example operations data and review actions")}</span><span className="demo-help" role="img" aria-label={t("More about demo data")} title={t("All data shown here is illustrative.")}><CircleHelp size={15} /></span></div>
      <section className="welcome-row" id="admin-overview">
        <div><div className="eyebrow">{t("SIFTLI OPERATIONS")}</div><h1>{t("Marketplace overview")} <span className="wave">✳</span></h1><p>{t("Keep carrier onboarding and active freight moving.")}</p></div>
        <span className="button admin-date-button"><CalendarDays size={15} />{t("Today, 18 Oct")}</span>
      </section>

      <section className="metrics-grid" aria-label={t("Marketplace operations summary")}>
        <Metric label="Open shipments" value={String(openShipmentCount)} note="In this demo queue" icon={Package} color="teal" />
        <Metric label="Carrier checks" value={String(reviewCount)} note="Need operations review" icon={ShieldCheck} color="amber" />
        <Metric label="Offers to coordinate" value={String(pendingOfferCount)} note="Awaiting a decision" icon={FileText} color="lilac" />
        <Metric label="Exceptions" value="1" note="Pickup window needs review" icon={Activity} color="green" />
      </section>

      <div className="dashboard-columns admin-columns">
        <section className="panel review-panel" id="carrier-review" aria-labelledby="carrier-review-title">
          <div className="panel-heading"><div><div className="title-with-count"><h2 id="carrier-review-title">{t("Carrier checks")}</h2><span className="count-badge">{reviewCount}</span></div><p>{t("Review documents before carriers receive booking access.")}</p></div><button onClick={() => setActivePage("verification")} className="panel-link panel-link-button">{t("All applications")} <ArrowRight size={14} /></button></div>
          <div className="review-table-wrap"><table className="review-table"><thead><tr><th>{t("ORGANIZATION")}</th><th>{t("SUBMITTED")}</th><th>{t("CHECK")}</th><th>{t("ACTION")}</th></tr></thead><tbody>
            {carrierReviews.map((carrier) => {
              const status = reviewStatuses[carrier.id];
              const done = status === "Approved" || status === "Reviewed";
              return <tr key={carrier.id}><td><strong>{carrier.company}</strong><span>{t(carrier.contact)}</span></td><td>{t(carrier.submitted)}</td><td><span className={`review-status ${done ? "review-status-done" : ""}`}>{t(status ?? carrier.status)}</span></td><td><button className="review-action" disabled={done} onClick={() => setReviewStatuses((current) => ({ ...current, [carrier.id]: "Reviewed" }))}>{done ? <><Check size={13} />{t(status)}</> : t("Mark reviewed")}</button></td></tr>;
            })}
          </tbody></table></div>
          <div className="carrier-demo-note"><CircleHelp size={14} />{t("Review actions are local to this demo. Verification requires real document checks.")}</div>
        </section>

        <div className="right-column">
          <section className="panel ops-panel" id="operations-shipments" aria-labelledby="ops-title">
            <div className="panel-heading"><div><h2 id="ops-title">{t("Marketplace activity")}</h2><p>{t("Latest operational updates.")}</p></div><button className="subtle-icon-button" aria-label={t("Open shipments")} onClick={() => setActivePage("shipments")}><MoreHorizontal size={18} /></button></div>
            <div className="activity-item"><span className="activity-icon activity-icon-green"><FileCheck size={15} /></span><span><strong>{t("New carrier documents")}</strong><small>{t("Kenza Transit uploaded 3 files · 9:12")}</small></span></div>
            <div className="activity-item"><span className="activity-icon activity-icon-teal"><Package size={15} /></span><span><strong>{t("Shipment ready for matching")}</strong><small>{t("Casablanca → Marrakech · 8:45")}</small></span></div>
            <div className="activity-item"><span className="activity-icon activity-icon-amber"><Clock3 size={15} /></span><span><strong>{t("Pickup time changed")}</strong><small>{t("Rabat → Fès · 17 Oct, 16:40")}</small></span></div>
            <button className="fleet-footer-link fleet-footer-button" onClick={() => setActivePage("shipments")}>{t("Open shipment queue")} <ArrowRight size={13} /></button>
          </section>
          <section className="panel ops-offers-panel" id="operations-offers" aria-labelledby="ops-offers-title">
            <div className="panel-heading"><div><h2 id="ops-offers-title">{t("Needs attention")}</h2><p>{t("One item needs a manual follow-up.")}</p></div></div>
            <div className="attention-item"><span className="attention-marker" /><span><strong>{t("Casablanca → Fès")}</strong><small>{t("Pickup window overlap · SFT-2031")}</small></span><button aria-label={t("Review pickup window")} onClick={() => setActivePage("shipments")}><ArrowRight size={15} /></button></div>
            <div className="attention-foot"><Clock3 size={13} />{t("Updated 12 minutes ago")}</div>
          </section>
        </div>
      </div>
      </>}

      {activePage === "verification" && <>
        <DemoBanner text="Carrier review decisions are demo-only" />
        <PageHeading eyebrow="OPERATIONS" title="Carrier verification" description="Review submitted carrier information before enabling booking access." />
        <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("Carrier applications")}</h2><p>{t(reviewCount === 1 ? "{count} application still needs review." : "{count} applications still need review.", { count: reviewCount })}</p></div></div><div className="responsive-table-wrap"><table className="page-table"><thead><tr><th>{t("ORGANIZATION")}</th><th>{t("CONTACT")}</th><th>{t("SUBMITTED")}</th><th>{t("STATUS")}</th><th>{t("ACTION")}</th></tr></thead><tbody>{carrierReviews.map((carrier) => { const status = reviewStatuses[carrier.id]; const done = status === "Approved" || status === "Reviewed"; return <tr key={carrier.id}><td><strong>{carrier.company}</strong><small>{carrier.id}</small></td><td>{t(carrier.contact)}</td><td>{t(carrier.submitted)}</td><td><span className={`table-state ${done ? "state-success" : "state-pending"}`}>{t(status ?? carrier.status)}</span></td><td>{done ? <span className="table-state state-success">{t(status)}</span> : <span className="action-pair"><button className="text-action" onClick={() => setReviewStatuses((current) => ({ ...current, [carrier.id]: "Approved" }))}>{t("Approve")}</button><button className="text-action text-action-danger" onClick={() => setReviewStatuses((current) => ({ ...current, [carrier.id]: "Info requested" }))}>{t("Request info")}</button></span>}</td></tr>; })}</tbody></table></div><div className="carrier-demo-note"><CircleHelp size={14} />{t("This demo cannot verify identity or documents. Do a real compliance review before approval.")}</div></section>
      </>}

      {activePage === "shipments" && <>
        <DemoBanner text="Shipment statuses are sample operations data" />
        <PageHeading eyebrow="OPERATIONS" title="Shipment queue" description="Monitor marketplace shipments and flag anything that needs follow-up." />
        <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("All shipments")}</h2><p>{t("Update a status to reflect the demo operations queue.")}</p></div></div><div className="responsive-table-wrap"><table className="page-table"><thead><tr><th>{t("SHIPMENT")}</th><th>{t("ROUTE")}</th><th>{t("CARGO")}</th><th>{t("CARRIER")}</th><th>{t("STATUS")}</th></tr></thead><tbody>{operationsShipments.map((shipment) => <tr key={shipment.id}><td><strong>{shipment.id}</strong></td><td>{t(shipment.origin)} <ArrowRight size={12} /> {t(shipment.destination)}</td><td>{t(shipment.cargo)}&middot; {shipment.weight.toLocaleString(currentLocale())} t</td><td>{t(shipment.carrier)}</td><td><select aria-label={t("Status for {id}", { id: shipment.id })} value={shipment.status} onChange={(event) => setOperationsShipments((current) => current.map((item) => item.id === shipment.id ? { ...item, status: event.target.value as OperationsShipment["status"] } : item))}><option value="Matching">{t("Matching")}</option><option value="Booked">{t("Booked")}</option><option value="In transit">{t("In transit")}</option><option value="Delivered">{t("Delivered")}</option><option value="Needs review">{t("Needs review")}</option></select></td></tr>)}</tbody></table></div><div className="carrier-demo-note"><CircleHelp size={14} />{t("Changes only affect this local demo session.")}</div></section>
      </>}

      {activePage === "offers" && <>
        <DemoBanner text="Offer and booking decisions only affect this demo session" />
        <PageHeading eyebrow="OPERATIONS" title="Offers & bookings" description="Coordinate carrier offers and turn accepted bids into bookings." />
        <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("Marketplace offers")}</h2><p>{pendingOfferCount}  {t("waiting for an operations decision.")}</p></div></div><div className="responsive-table-wrap"><table className="page-table"><thead><tr><th>{t("OFFER")}</th><th>{t("SHIPMENT")}</th><th>{t("CARRIER")}</th><th>{t("PRICE")}</th><th>{t("STATUS")}</th><th>{t("ACTION")}</th></tr></thead><tbody>{managedOffers.map((offer) => <tr key={offer.id}><td><strong>{offer.id}</strong><small>{t(offer.route)}</small></td><td>{offer.shipment}</td><td>{offer.carrier}</td><td>{offer.price.toLocaleString(currentLocale())}  {t("MAD")}</td><td><span className={`table-state ${offer.status === "Booked" ? "state-success" : offer.status === "Declined" ? "state-neutral" : "state-pending"}`}>{t(offer.status)}</span></td><td>{offer.status === "Pending" ? <span className="action-pair"><button className="text-action" onClick={() => { setManagedOffers((current) => current.map((item) => item.shipment === offer.shipment && item.status === "Pending" ? { ...item, status: item.id === offer.id ? "Booked" : "Declined" } : item)); setOperationsShipments((current) => current.map((item) => item.id === offer.shipment ? { ...item, carrier: offer.carrier, status: "Booked" } : item)); }}>{t("Book")}</button><button className="text-action text-action-danger" onClick={() => setManagedOffers((current) => current.map((item) => item.id === offer.id ? { ...item, status: "Declined" } : item))}>{t("Decline")}</button></span> : "—"}</td></tr>)}</tbody></table></div></section>
      </>}

      {activePage === "pricing" && <>
        <DemoBanner text="Pricing parameters are editable sample values" />
        <PageHeading eyebrow="OPERATIONS" title="Pricing settings" description="Adjust the simple assumptions used in the demo price preview." />
        <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); setPricingSaved(true); }}><div className="panel-heading"><div><h2>{t("Route cost assumptions")}</h2><p>{t("These values are not connected to a live quote engine.")}</p></div></div><div className="settings-form-grid pricing-settings-grid"><label className="form-field"><span>{t("Fuel cost per km (MAD)")}</span><input type="number" min="0" step="0.1" value={pricing.fuel} onChange={(event) => { setPricing({ ...pricing, fuel: event.target.value }); setPricingSaved(false); }} required /></label><label className="form-field"><span>{t("Driver allowance per trip (MAD)")}</span><input type="number" min="0" step="50" value={pricing.driver} onChange={(event) => { setPricing({ ...pricing, driver: event.target.value }); setPricingSaved(false); }} required /></label><label className="form-field"><span>{t("Typical tolls (MAD)")}</span><input type="number" min="0" step="25" value={pricing.tolls} onChange={(event) => { setPricing({ ...pricing, tolls: event.target.value }); setPricingSaved(false); }} required /></label><label className="form-field"><span>{t("Platform fee (%)")}</span><input type="number" min="0" max="30" step="0.5" value={pricing.fee} onChange={(event) => { setPricing({ ...pricing, fee: event.target.value }); setPricingSaved(false); }} required /></label><div className="settings-form-actions"><Button type="submit">{t("Save pricing assumptions")}</Button>{pricingSaved && <span className="form-success" role="status">{t("Settings saved in this session.")}</span>}</div></div></form>
      </>}

      {activePage === "profile" && <>
        <DemoBanner text="Admin profile edits are not persisted" />
        <PageHeading eyebrow="SIFTLI OPERATIONS" title="Workspace profile" description="Update the operations contact for this demo workspace." />
        <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); setProfileSaved(true); }}><div className="panel-heading"><div><h2>{t("Operations contact")}</h2><p>{t("Contact information for internal marketplace support.")}</p></div></div><div className="settings-form-grid"><label className="form-field"><span>{t("Operations email")}</span><input type="email" value={adminEmail} onChange={(event) => { setAdminEmail(event.target.value); setProfileSaved(false); }} required /></label><label className="form-field"><span>{t("Operations phone")}</span><input value={adminPhone} onChange={(event) => { setAdminPhone(event.target.value); setProfileSaved(false); }} required /></label><div className="settings-form-actions"><Button type="submit">{t("Save profile")}</Button>{profileSaved && <span className="form-success" role="status">{t("Profile saved in this session.")}</span>}</div></div></form>
      </>}
    </WorkspaceLayout>
  );
}
