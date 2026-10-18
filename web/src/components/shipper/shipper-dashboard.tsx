"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  CircleHelp,
  Clock3,
  FileText,
  Fuel,
  LayoutDashboard,
  MapPin,
  Menu,
  MoreHorizontal,
  Package,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { shipmentInputSchema } from "@/lib/schemas/shipment";
import { Button } from "@/components/ui/button";
import type { AccountRole } from "@/lib/account-roles";
import { AccountRoleSwitcher } from "@/components/workspace/account-role-switcher";
import { currentLocale, LanguageToggle, t, useLanguage } from "@/lib/language";

type ShipmentStatus = "Offers received" | "Matching" | "Booked" | "In transit" | "Delivered" | "Quote pending";
type Shipment = {
  id: string;
  origin: string;
  destination: string;
  cargo: string;
  weight: string;
  pickup: string;
  status: ShipmentStatus;
  offers: number;
  price?: string;
};

const initialShipments: Shipment[] = [
  {
    id: "SFT-2048",
    origin: "Casablanca",
    destination: "Marrakech",
    cargo: "Steel coils",
    weight: "18.5 t",
    pickup: "Today, 14:00",
    status: "Offers received",
    offers: 3,
    price: "3,877 MAD",
  },
  {
    id: "SFT-2045",
    origin: "Tangier",
    destination: "Rabat",
    cargo: "Building materials",
    weight: "12 t",
    pickup: "Tomorrow, 09:30",
    status: "Matching",
    offers: 1,
  },
  {
    id: "SFT-2039",
    origin: "Agadir",
    destination: "Casablanca",
    cargo: "Packaged produce",
    weight: "9.2 t",
    pickup: "16 Oct, 08:00",
    status: "In transit",
    offers: 0,
    price: "5,240 MAD",
  },
  {
    id: "SFT-2031",
    origin: "Rabat",
    destination: "Fès",
    cargo: "Furniture",
    weight: "4.8 t",
    pickup: "14 Oct, 11:00",
    status: "Delivered",
    offers: 0,
    price: "2,180 MAD",
  },
];

function formatPickup(value: string) {
  return /^\d{4}-\d{2}-\d{2}T/.test(value)
    ? new Date(value).toLocaleDateString(currentLocale(), { day: "numeric", month: "short" })
    : t(value);
}

const statusStyle: Record<ShipmentStatus, string> = {
  "Offers received": "status-offers",
  Matching: "status-matching",
  Booked: "status-booked",
  "In transit": "status-transit",
  Delivered: "status-delivered",
  "Quote pending": "status-matching",
};

type ShipperOffer = { id: string; carrier: string; initials: string; price: number; equipment: string; rating: string; shipmentId: string };
const initialCarrierOffers: ShipperOffer[] = [
  { id: "OFF-731", carrier: "Beldi Move", initials: "BM", price: 3850, equipment: "Flatbed · 20 t", rating: "4.8", shipmentId: "SFT-2048" },
  { id: "OFF-730", carrier: "Atlas Transport", initials: "AT", price: 4120, equipment: "Flatbed · 22 t", rating: "4.6", shipmentId: "SFT-2048" },
  { id: "OFF-729", carrier: "Nord Route", initials: "NR", price: 4300, equipment: "Flatbed · 20 t", rating: "4.5", shipmentId: "SFT-2048" },
];

function Brand({ onGoHome }: { onGoHome: () => void }) {
  const { language } = useLanguage();
  return (
    <a className="brand-lockup" data-language={language} href="#overview" aria-label={t("Siftli home")} onClick={(event) => { event.preventDefault(); onGoHome(); }}>
      <img className="brand-mark" src="/brand/siftli-mark.svg" alt="" />
      <span className="brand-copy">
        <strong className="brand-name">{t("siftli")}</strong>
        <span className="brand-descriptor">{t("FREIGHT, IN MOTION")}</span>
      </span>
    </a>
  );
}

function StatusPill({ status }: { status: ShipmentStatus }) {
  const { language } = useLanguage();
  return <span className={`status-pill ${statusStyle[status]}`} data-language={language}><span className="status-dot" />{t(status)}</span>;
}

export function ShipperDashboard({ onRoleChange, onBackToMarketplace }: { onRoleChange: (role: AccountRole) => void; onBackToMarketplace: () => void }) {
  const { language } = useLanguage();
  const [shipments, setShipments] = useState(initialShipments);
  const [activePage, setActivePage] = useState("overview");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ShipmentStatus>("all");
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [formError, setFormError] = useState("");
  const [offerStatuses, setOfferStatuses] = useState<Partial<Record<string, "Accepted" | "Declined" | "Counter sent" | "Not selected">>>({});
  const [counterOfferId, setCounterOfferId] = useState<string | null>(null);
  const [counterOfferAmount, setCounterOfferAmount] = useState("");
  const [counterOfferPrices, setCounterOfferPrices] = useState<Record<string, number>>({});
  const [companyName, setCompanyName] = useState("Atlas Steel Trading");
  const [contactName, setContactName] = useState("Amine Berrada");
  const [contactEmail, setContactEmail] = useState("amine@atlassteel.ma");
  const [companyPhone, setCompanyPhone] = useState("+212 5 22 00 00 00");
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [priceDistance, setPriceDistance] = useState("300");
  const [priceWeight, setPriceWeight] = useState("20");
  const [priceTruck, setPriceTruck] = useState("flatbed");
  const [returnMatch, setReturnMatch] = useState(true);
  const [selectedShipmentId, setSelectedShipmentId] = useState<string | null>(null);
  const [minimumPickupDate, setMinimumPickupDate] = useState<string>();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const now = new Date();
    const localToday = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 10);
    setMinimumPickupDate(localToday);
  }, []);

  const filteredShipments = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return shipments.filter((shipment) => {
      const matchesQuery = !normalizedQuery ||
        [shipment.id, shipment.origin, shipment.destination, shipment.cargo, shipment.status]
          .some((value) => value.toLowerCase().includes(normalizedQuery));
      const matchesStatus = statusFilter === "all" || shipment.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [query, shipments, statusFilter]);
  const activeShipments = shipments.filter((shipment) => shipment.status !== "Delivered");
  const activeRouteCount = new Set(activeShipments.map((shipment) => `${t(shipment.origin)}→${t(shipment.destination)}`)).size;
  const pendingOffers = initialCarrierOffers.filter((offer) => !offerStatuses[offer.id]);
  const selectedShipment = shipments.find((shipment) => shipment.id === selectedShipmentId);
  const distance = Math.max(1, Number(priceDistance) || 1);
  const loadWeight = Math.max(0.1, Number(priceWeight) || 0.1);
  const costEstimate = Math.round(distance * (5.1 + loadWeight * 0.11) + (priceTruck === "flatbed" ? 620 : 780));
  const returnSaving = returnMatch ? Math.round(costEstimate * 0.08) : 0;
  const estimatedLow = Math.max(0, costEstimate - returnSaving);
  const estimatedHigh = Math.round(estimatedLow * 1.2);

  function decideOffer(offer: ShipperOffer, decision: "Accepted" | "Declined") {
    setOfferStatuses((current) => {
      const next = { ...current, [offer.id]: decision };
      if (decision === "Accepted") {
        initialCarrierOffers.filter((item) => item.shipmentId === offer.shipmentId && item.id !== offer.id && !current[item.id]).forEach((item) => { next[item.id] = "Not selected"; });
      }
      return next;
    });
    if (decision === "Accepted") {
      setShipments((current) => current.map((shipment) => shipment.id === offer.shipmentId ? { ...shipment, status: "Booked", price: `${offer.price.toLocaleString(currentLocale())} MAD` } : shipment));
    }
  }

  function openShipmentDialog() {
    setFormError("");
    dialogRef.current?.showModal();
  }

  function addShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const parsed = shipmentInputSchema.safeParse({
      origin: formData.get("origin"),
      destination: formData.get("destination"),
      cargoType: formData.get("cargoType"),
      weightKg: Number(formData.get("weightTonnes")) * 1000,
      pickupAt: formData.get("pickupAt"),
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Please review the shipment details.");
      return;
    }

    const cargoLabels: Record<string, string> = {
      general: "General cargo",
      steel: "Steel",
      wood: "Wood",
      construction: "Construction materials",
      other: "Other cargo",
    };
    const created: Shipment = {
      id: `SFT-${Math.floor(2050 + Math.random() * 900)}`,
      origin: parsed.data.origin,
      destination: parsed.data.destination,
      cargo: cargoLabels[parsed.data.cargoType],
      weight: `${(parsed.data.weightKg / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })} t`,
      pickup: `${parsed.data.pickupAt}T12:00:00`,
      status: "Quote pending",
      offers: 0,
    };

    setShipments((current) => [created, ...current]);
    setQuery("");
    setStatusFilter("all");
    setFormError("");
    dialogRef.current?.close();
    event.currentTarget.reset();
    setToast("Shipment added to this demo workspace.");
    window.setTimeout(() => setToast(""), 3200);
  }

  return (
    <div className="dashboard-shell" id="workspace-shipper" data-language={language}>
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand-row">
          <Brand onGoHome={onBackToMarketplace} />
          <button className="icon-button mobile-close" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <AccountRoleSwitcher activeRole="shipper" onChange={onRoleChange} />

        <div className="nav-label">{t("WORKSPACE")}</div>
        <nav className="side-nav" aria-label={t("Main navigation")}>
          <button className={`nav-item nav-button ${activePage === "overview" ? "nav-item-active" : ""}`} type="button" aria-current={activePage === "overview" ? "page" : undefined} onClick={() => { setActivePage("overview"); setMobileNavOpen(false); }}><LayoutDashboard size={17} />{t("Overview")}</button>
          <button className={`nav-item nav-button ${activePage === "shipments" ? "nav-item-active" : ""}`} type="button" aria-current={activePage === "shipments" ? "page" : undefined} onClick={() => { setActivePage("shipments"); setMobileNavOpen(false); }}><Package size={17} />{t("Shipments")}<span className="nav-count">{activeShipments.length}</span></button>
          <button className={`nav-item nav-button ${activePage === "offers" ? "nav-item-active" : ""}`} type="button" aria-current={activePage === "offers" ? "page" : undefined} onClick={() => { setActivePage("offers"); setMobileNavOpen(false); }}><FileText size={17} />{t("Offers")}<span className="nav-count">{pendingOffers.length}</span></button>
          <button className={`nav-item nav-button ${activePage === "price-guide" ? "nav-item-active" : ""}`} type="button" aria-current={activePage === "price-guide" ? "page" : undefined} onClick={() => { setActivePage("price-guide"); setMobileNavOpen(false); }}><Wallet size={17} />{t("Price guide")}</button>
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-help-card">
          <div className="help-icon"><CircleHelp size={17} /></div>
          <strong>{t("Need a hand?")}</strong>
          <p>{t("Our team can help with your first shipment.")}</p>
          <a href="mailto:hello@siftli.ma">{t("Talk to Siftli")} <ArrowRight size={13} /></a>
        </div>
        <button className={`nav-item nav-button sidebar-settings ${activePage === "company" ? "nav-item-active" : ""}`} type="button" aria-current={activePage === "company" ? "page" : undefined} onClick={() => { setActivePage("company"); setMobileNavOpen(false); }}><Settings2 size={17} />{t("Company settings")}</button>
        <div className="sidebar-profile">
          <div className="avatar">{t("AB")}</div>
          <span className="profile-copy"><strong>{t("Amine Berrada")}</strong><small>{t("Logistics manager")}</small></span>
          <MoreHorizontal size={18} aria-hidden="true" />
        </div>
      </aside>

      {mobileNavOpen && <button className="sidebar-scrim" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)} />}

      <main className="dashboard-main">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label={t("Open navigation")} onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumb"><span>{t("Shipper")}</span><span className="breadcrumb-slash">/</span><strong>{t(({ overview: "Overview", shipments: "Shipments", offers: "Offers", "price-guide": "Price guide", company: "Company settings" } as Record<string, string>)[activePage])}</strong></div>
          <div className="topbar-actions">
            <span className="today-label"><CalendarDays size={15} />  {t("Sunday, 18 October 2026")}</span>
            <LanguageToggle />
            <div className="notice-wrap">
              <button className="icon-button notification-button" aria-label={t("Notifications")} aria-expanded={noticeOpen} onClick={() => setNoticeOpen((open) => !open)}>
                <Bell size={18} /><span className="notification-dot" />
              </button>
              {noticeOpen && <div className="notice-popover"><strong>{t("You’re all caught up")}</strong><span>{t("New carrier offers will appear here.")}</span></div>}
            </div>
            <span className="topbar-avatar" aria-label="Amine Berrada">{t("AB")}</span>
          </div>
        </header>

        <div className="dashboard-content">
          {activePage === "overview" && <>
          <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Example shipments and indicative figures")}</span><span className="demo-help" role="img" aria-label={t("More about demo data")} title={t("All data shown here is illustrative.")}><CircleHelp size={15} /></span></div>

          <section className="welcome-row" aria-labelledby="welcome-title">
            <div>
              <div className="eyebrow">{t("SUNDAY, 18 OCTOBER 2026")}</div>
              <h1 id="welcome-title">{t("Good morning, Amine")} <span className="wave">✳</span></h1>
              <p>{t("Here’s what’s moving across your shipments today.")}</p>
            </div>
            <Button className="new-shipment-button" onClick={openShipmentDialog}><Plus size={17} />{t("New shipment")}</Button>
          </section>

          <section className="metrics-grid" aria-label={t("Shipment summary")}>
            <article className="metric-card">
              <div className="metric-top"><span>{t("Active shipments")}</span><span className="metric-icon metric-icon-teal"><Truck size={17} /></span></div>
              <div className="metric-value">{activeShipments.length}<span className="metric-trend"><ArrowUpRight size={13} />  {t("2 this week")}</span></div>
              <div className="metric-caption">{t("Across")} {activeRouteCount}  {t("open")} {t(activeRouteCount === 1 ? "route" : "routes")}</div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span>{t("Offers to review")}</span><span className="metric-icon metric-icon-amber"><FileText size={17} /></span></div>
              <div className="metric-value">{pendingOffers.length}<span className="metric-trend metric-trend-amber">{pendingOffers.length ? t("Needs your attention") : t("All offers reviewed")}</span></div>
              <button className="metric-link metric-link-button" onClick={() => setActivePage("offers")}>{t("Review offers")} <ArrowRight size={13} /></button>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span>{t("Estimated spend")}</span><span className="metric-icon metric-icon-lilac"><Wallet size={17} /></span></div>
              <div className="metric-value">{(18_420).toLocaleString(currentLocale())} <small>{t("MAD")}</small></div>
              <div className="metric-caption">{t("Across this month")} <span className="metric-neutral">{t("· indicative")}</span></div>
            </article>
            <article className="metric-card metric-card-route">
              <div className="metric-top"><span>{t("Best return match")}</span><span className="metric-icon metric-icon-green"><ArrowDownLeft size={17} /></span></div>
              <div className="metric-value route-match-value">{t("Marrakech")} <ArrowRight size={16} />  {t("Casablanca")}</div>
              <div className="metric-caption">{t("Potential carrier return leg")} <span className="match-chip">{t("Matched")}</span></div>
            </article>
          </section>

          <div className="dashboard-columns">
            <section className="panel shipments-panel" id="shipments" aria-labelledby="shipments-title">
              <div className="panel-heading">
                <div><h2 id="shipments-title">{t("Your shipments")}</h2><p>{t("Track loads, compare offers and see what’s next.")}</p></div>
                <button className="panel-link panel-link-button" onClick={() => setActivePage("shipments")}>{t("All shipments")} <ArrowRight size={14} /></button>
              </div>
              <div className="shipment-toolbar">
                <label className="search-field"><Search size={15} /><span className="sr-only">{t("Search shipments")}</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search shipments")} /></label>
                <label className="filter-control"><Settings2 size={14} /><span className="sr-only">{t("Filter shipments by status")}</span><select aria-label={t("Filter shipments by status")} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | ShipmentStatus)}><option value="all">{t("All")}</option><option value="Offers received">{t("Offers")}</option><option value="Matching">{t("Matching")}</option><option value="Booked">{t("Booked")}</option><option value="In transit">{t("In transit")}</option><option value="Delivered">{t("Delivered")}</option><option value="Quote pending">{t("Quote pending")}</option></select></label>
              </div>
              <div className="shipment-table-wrap">
                <table className="shipment-table">
                  <thead><tr><th>{t("SHIPMENT")}</th><th>{t("ROUTE")}</th><th>{t("PICKUP")}</th><th>{t("STATUS")}</th><th>{t("OFFERS")}</th><th>{t("PRICE")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead>
                  <tbody>
                    {filteredShipments.map((shipment) => (
                      <tr key={shipment.id}>
                        <td><strong className="shipment-id">{shipment.id}</strong><span className="shipment-cargo">{t(shipment.cargo)} · {t(shipment.weight)}</span></td>
                        <td><span className="table-route"><span>{t(shipment.origin)}</span><ArrowRight size={13} /><span>{t(shipment.destination)}</span></span></td>
                        <td><span className="pickup-date">{formatPickup(shipment.pickup)}</span></td>
                        <td><StatusPill status={shipment.status} /></td>
                         <td><button className={`offers-count offers-count-button ${shipment.offers === 0 ? "offers-none" : ""}`} disabled={shipment.offers === 0} onClick={() => setActivePage("offers")}>{shipment.offers > 0 ? t(shipment.offers === 1 ? "{count} offer" : "{count} offers", { count: shipment.offers }) : "—"}</button></td>
                        <td><span className="shipment-price">{shipment.price ? t(shipment.price) : t("Pending")}</span></td>
                        <td><button className="row-more" aria-label={t("View {id}", { id: shipment.id })} title={t("View shipment")} onClick={() => setSelectedShipmentId(shipment.id)}><MoreHorizontal size={17} /></button></td>
                      </tr>
                    ))}
                    {filteredShipments.length === 0 && <tr><td className="empty-state" colSpan={7}>{t("No shipments match {query}. Try another route or ID.", { query })}</td></tr>}
                  </tbody>
                </table>
              </div>
                <div className="table-footer"><span>{t("Showing")} {filteredShipments.length}  {t("of")} {shipments.length}  {t("shipments")}</span><button onClick={openShipmentDialog}><Plus size={14} />{t("Add shipment")}</button></div>
            </section>

            <div className="right-column">
              <section className="panel offers-panel" id="offers" aria-labelledby="offers-title">
                <div className="panel-heading panel-heading-compact">
                  <div><div className="title-with-count"><h2 id="offers-title">{t("Offers to review")}</h2><span className="count-badge">{pendingOffers.length}</span></div><p>{t("Carriers interested in your loads.")}</p></div>
                  <button className="subtle-icon-button" aria-label={t("Review all offers")} title={t("Review all offers")} onClick={() => setActivePage("offers")}><MoreHorizontal size={18} /></button>
                </div>
                {initialCarrierOffers.map((offer) => {
                  const status = offerStatuses[offer.id] ?? "Pending";
                  const avatarTone = offer.initials === "BM" ? "teal" : offer.initials === "AT" ? "amber" : "blue";
                  const displayPrice = counterOfferPrices[offer.id] ?? offer.price;
                  return <div className="offer-item" key={offer.id}><div className={`carrier-avatar carrier-avatar-${avatarTone}`}>{offer.initials}</div><div className="offer-main"><div className="offer-name">{offer.carrier} <span className="verified-icon"><ShieldCheck size={13} /></span></div><div className="offer-route">{t("Casablanca")} <ArrowRight size={12} />  {t("Marrakech")}</div><div className="offer-meta">{t(offer.equipment)} · {offer.rating} <span>★</span></div></div><div className="offer-price"><strong>{displayPrice.toLocaleString(currentLocale())}</strong><small>{status === "Pending" ? t("MAD") : status === "Counter sent" ? t("Your counter") : t(status)}</small></div></div>;
                })}
                <div className="offer-summary"><span><Clock3 size={14} />  {t("Reply by 16:30 today")}</span><button onClick={() => setActivePage("offers")}>{t("Compare offers")}</button></div>
              </section>

              <section className="price-card" id="price-guide" aria-labelledby="price-guide-title">
                <div className="price-card-header"><div><span className="price-eyebrow">{t("ROUTE PRICE GUIDE")}</span><h2 id="price-guide-title">{t("A clearer view of cost.")}</h2></div><span className="price-card-icon"><Wallet size={17} /></span></div>
                <div className="price-route"><span className="price-route-dot" /><span>{t("Casablanca")}</span><span className="price-route-line" /><MapPin size={13} /><span>{t("Marrakech")}</span></div>
                <div className="price-estimate"><span>{t("Indicative price range")}</span><strong>{(3_500).toLocaleString(currentLocale())}–{(4_250).toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong><span>{t("For a 20-tonne flatbed · 300 km")}</span></div>
                <div className="price-breakdown">
                  <div><span><Fuel size={13} />{t("Fuel &amp; tolls")}</span><strong>{t("1,552 MAD")}</strong></div>
                  <div><span><Truck size={13} />{t("Vehicle &amp; driver")}</span><strong>{t("1,550 MAD")}</strong></div>
                  <div><span><ArrowDownLeft size={13} />{t("Return match potential")}</span><strong className="saving-value">{t("− 320 MAD")}</strong></div>
                </div>
                <div className="price-card-foot"><span><ShieldCheck size={13} />{t("Estimate for planning only")}</span><button onClick={() => setActivePage("price-guide")}>{t("View details")} <ArrowRight size={12} /></button></div>
              </section>
            </div>
          </div>

          <footer className="dashboard-footer"><span>{t("© 2026 Siftli Logistics")}</span><span><button onClick={() => setActivePage("company")}>{t("Company settings")}</button><a href="mailto:hello@siftli.ma"><CircleHelp size={13} />{t("Help centre")}</a></span></footer>
          </>}

          {activePage === "shipments" && <>
            <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Sample shipment records")}</span></div>
            <section className="welcome-row page-heading"><div><div className="eyebrow">{t("SHIPPER WORKSPACE")}</div><h1>{t("Shipments")}</h1><p>{t("Search loads, review their status and check shipment details.")}</p></div><Button className="new-shipment-button" onClick={openShipmentDialog}><Plus size={17} />{t("New shipment")}</Button></section>
            {selectedShipment && <section className="panel shipment-detail-panel"><div className="panel-heading"><div><div className="eyebrow">{selectedShipment.id}</div><h2>{t(selectedShipment.origin)} <ArrowRight size={14} /> {t(selectedShipment.destination)}</h2><p>{t(selectedShipment.cargo)} · {t(selectedShipment.weight)}  {t("· Pickup")} {selectedShipment.pickup}</p></div><button className="icon-button" aria-label={t("Close shipment details")} onClick={() => setSelectedShipmentId(null)}><X size={18} /></button></div><div className="shipment-detail-footer"><StatusPill status={selectedShipment.status} /><span>{t("Current price:")} <strong>{selectedShipment.price ?? "Waiting for offers"}</strong></span><button className="text-action" onClick={() => setActivePage("offers")}>{t("Review offers")}</button></div></section>}
            <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("All shipments")}</h2><p>{shipments.length}  {t("shipment records in this demo workspace.")}</p></div></div><div className="shipment-toolbar"><label className="search-field"><Search size={15} /><span className="sr-only">{t("Search shipments")}</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search by route, cargo or ID")} /></label><label className="filter-control"><Settings2 size={14} /><span className="sr-only">{t("Filter shipment status")}</span><select aria-label={t("Filter shipment status")} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | ShipmentStatus)}><option value="all">{t("All status")}</option><option value="Offers received">{t("Offers")}</option><option value="Matching">{t("Matching")}</option><option value="Booked">{t("Booked")}</option><option value="In transit">{t("In transit")}</option><option value="Delivered">{t("Delivered")}</option><option value="Quote pending">{t("Quote pending")}</option></select></label></div><div className="shipment-table-wrap"><table className="shipment-table"><thead><tr><th>{t("SHIPMENT")}</th><th>{t("ROUTE")}</th><th>{t("PICKUP")}</th><th>{t("STATUS")}</th><th>{t("OFFERS")}</th><th>{t("PRICE")}</th><th></th></tr></thead><tbody>{filteredShipments.map((shipment) => <tr key={shipment.id}><td><strong className="shipment-id">{shipment.id}</strong><span className="shipment-cargo">{t(shipment.cargo)} · {t(shipment.weight)}</span></td><td><span className="table-route">{t(shipment.origin)}<ArrowRight size={13} />{t(shipment.destination)}</span></td><td>{formatPickup(shipment.pickup)}</td><td><StatusPill status={shipment.status} /></td><td>{shipment.offers}</td><td>{shipment.price ? t(shipment.price) : t("Pending")}</td><td><button className="text-action" onClick={() => setSelectedShipmentId(shipment.id)}>{t("View details")}</button></td></tr>)}{filteredShipments.length === 0 && <tr><td className="empty-state" colSpan={7}>{t("No shipments match the current search and filter.")}</td></tr>}</tbody></table></div><div className="table-footer"><span>{t("Showing")} {filteredShipments.length}  {t("of")} {shipments.length}</span><button onClick={openShipmentDialog}><Plus size={14} />{t("Add shipment")}</button></div></section>
          </>}

          {activePage === "offers" && <>
            <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Offer decisions are local to this session")}</span></div>
            <section className="welcome-row page-heading"><div><div className="eyebrow">{t("SHIPPER WORKSPACE")}</div><h1>{t("Carrier offers")}</h1><p>{t("Compare carrier quotes for your shipments and choose what happens next.")}</p></div></section>
            <section className="panel page-panel"><div className="panel-heading"><div><h2>{t("Offers for SFT-2048")}</h2><p>{pendingOffers.length}  {t("waiting for your decision · Casablanca → Marrakech")}</p></div><span className="count-badge">{pendingOffers.length}  {t("pending")}</span></div><div className="offer-page-list">{initialCarrierOffers.map((offer) => { const status = offerStatuses[offer.id] ?? "Pending"; const displayPrice = counterOfferPrices[offer.id] ?? offer.price; return <article className="offer-page-card" key={offer.id}><div className={`carrier-avatar carrier-avatar-${offer.initials === "BM" ? "teal" : offer.initials === "AT" ? "amber" : "blue"}`}>{offer.initials}</div><div className="offer-page-main"><div className="offer-name">{offer.carrier}<span className="verified-icon"><ShieldCheck size={13} /></span></div><div className="offer-meta">{t(offer.equipment)}  {t("· rating")} {offer.rating} ★</div><span className={`table-state ${status === "Accepted" ? "state-success" : status === "Pending" ? "state-pending" : "state-neutral"}`}>{t(status)}</span></div><strong className="offer-page-price">{displayPrice.toLocaleString(currentLocale())} <small>{counterOfferPrices[offer.id] ? t("MAD counter") : t("MAD")}</small></strong>{status === "Pending" && <div className="offer-page-actions"><Button onClick={() => decideOffer(offer, "Accepted")}>{t("Accept")}</Button><button className="text-action text-action-danger" onClick={() => decideOffer(offer, "Declined")}>{t("Decline")}</button><button className="text-action" onClick={() => { setCounterOfferId(counterOfferId === offer.id ? null : offer.id); setCounterOfferAmount(String(offer.price - 150)); }}>{t("Counter")}</button></div>}{counterOfferId === offer.id && status === "Pending" && <form className="counter-form" onSubmit={(event) => { event.preventDefault(); if (Number(counterOfferAmount) <= 0) return; setCounterOfferPrices((current) => ({ ...current, [offer.id]: Number(counterOfferAmount) })); setOfferStatuses((current) => ({ ...current, [offer.id]: "Counter sent" })); setCounterOfferId(null); }}><label className="form-field"><span>{t("Your counter price (MAD)")}</span><input type="number" min="1" value={counterOfferAmount} onChange={(event) => setCounterOfferAmount(event.target.value)} required /></label><Button type="submit">{t("Send counter")}</Button></form>}</article>; })}</div><div className="carrier-demo-note"><CircleHelp size={14} />{t("Accepting an offer marks the shipment booked in this demo. It does not contact a carrier.")}</div></section>
          </>}

          {activePage === "price-guide" && <>
            <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Calculator uses illustrative assumptions only")}</span></div>
            <section className="welcome-row page-heading"><div><div className="eyebrow">{t("SHIPPER WORKSPACE")}</div><h1>{t("Route price guide")}</h1><p>{t("Adjust a few shipment details to see how a planning estimate changes.")}</p></div></section>
            <div className="calculator-layout"><section className="panel settings-form"><div className="panel-heading"><div><h2>{t("Shipment assumptions")}</h2><p>{t("This simple estimate is not a carrier quote.")}</p></div></div><div className="settings-form-grid"><label className="form-field"><span>{t("Route distance (km)")}</span><input type="number" min="1" max="3000" value={priceDistance} onChange={(event) => setPriceDistance(event.target.value)} /></label><label className="form-field"><span>{t("Cargo weight (tonnes)")}</span><input type="number" min="0.1" max="100" step="0.1" value={priceWeight} onChange={(event) => setPriceWeight(event.target.value)} /></label><label className="form-field"><span>{t("Truck type")}</span><select value={priceTruck} onChange={(event) => setPriceTruck(event.target.value)}><option value="flatbed">{t("Flatbed")}</option><option value="curtainsider">{t("Curtainsider")}</option><option value="refrigerated">{t("Refrigerated")}</option></select></label><label className="return-match-control"><input type="checkbox" checked={returnMatch} onChange={(event) => setReturnMatch(event.target.checked)} /><span>{t("Include a potential return-trip match")}</span></label></div></section><section className="price-card calculator-result"><div className="price-card-header"><div><span className="price-eyebrow">{t("INDICATIVE ESTIMATE")}</span><h2>{t("Planning range")}</h2></div><span className="price-card-icon"><Wallet size={17} /></span></div><div className="price-estimate"><span>{t("Estimated shipper price")}</span><strong>{estimatedLow.toLocaleString(currentLocale())}–{estimatedHigh.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong><span>{priceDistance || 0}  {t("km ·")} {priceWeight || 0}  {t("t ·")} {t(priceTruck === "flatbed" ? "Flatbed" : priceTruck === "curtainsider" ? "Curtainsider" : "Refrigerated")}</span></div><div className="price-breakdown"><div><span><Fuel size={13} />{t("Fuel estimate")}</span><strong>{Math.round(distance * 5.1).toLocaleString(currentLocale())}  {t("MAD")}</strong></div><div><span><Truck size={13} />{t("Vehicle &amp; driver")}</span><strong>{Math.round(distance * loadWeight * 0.11 + 620).toLocaleString(currentLocale())}  {t("MAD")}</strong></div><div><span><ArrowDownLeft size={13} />{t("Return match")}</span><strong className={returnMatch ? "saving-value" : ""}>{returnMatch ? `− ${returnSaving.toLocaleString(currentLocale())} MAD` : t("Not included")}</strong></div></div><div className="price-card-foot"><span><ShieldCheck size={13} />{t("For planning only")}</span></div></section></div>
          </>}

          {activePage === "company" && <>
            <div className="demo-banner"><span className="demo-banner-dot" /><span><strong>{t("Demo workspace")}</strong>  {t("· Profile edits are not persisted yet")}</span></div>
            <section className="welcome-row page-heading"><div><div className="eyebrow">{t("SHIPPER WORKSPACE")}</div><h1>{t("Company settings")}</h1><p>{t("Update the shipper and contact details used in this demo workspace.")}</p></div></section>
            <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); setSettingsSaved(true); }}><div className="panel-heading"><div><h2>{t("Company profile")}</h2><p>{t("These details would be shared with carriers after booking.")}</p></div></div><div className="settings-form-grid"><label className="form-field"><span>{t("Company name")}</span><input value={companyName} onChange={(event) => { setCompanyName(event.target.value); setSettingsSaved(false); }} required /></label><label className="form-field"><span>{t("Contact person")}</span><input value={contactName} onChange={(event) => { setContactName(event.target.value); setSettingsSaved(false); }} required /></label><label className="form-field"><span>{t("Email")}</span><input type="email" value={contactEmail} onChange={(event) => { setContactEmail(event.target.value); setSettingsSaved(false); }} required /></label><label className="form-field"><span>{t("Phone")}</span><input value={companyPhone} onChange={(event) => { setCompanyPhone(event.target.value); setSettingsSaved(false); }} required /></label><div className="settings-form-actions"><Button type="submit">{t("Save company profile")}</Button>{settingsSaved && <span className="form-success" role="status">{t("Profile saved for this session.")}</span>}</div></div></form>
          </>}
        </div>
      </main>

      <dialog className="shipment-dialog" ref={dialogRef} onClick={(event) => { if (event.target === dialogRef.current) dialogRef.current?.close(); }}>
        <form className="shipment-form" onSubmit={addShipment}>
          <div className="dialog-heading"><div><span className="dialog-kicker">{t("SHIPMENT DETAILS")}</span><h2>{t("Create a shipment")}</h2><p>{t("Start with the basics. We’ll add it to your demo workspace.")}</p></div><button type="button" className="icon-button" aria-label={t("Close dialog")} onClick={() => dialogRef.current?.close()}><X size={19} /></button></div>
          <div className="form-grid">
            <label className="form-field"><span>{t("Pickup city")}</span><input name="origin" required minLength={2} maxLength={120} placeholder={t("e.g. Casablanca")} /></label>
            <label className="form-field"><span>{t("Delivery city")}</span><input name="destination" required minLength={2} maxLength={120} placeholder={t("e.g. Marrakech")} /></label>
            <label className="form-field"><span>{t("Cargo type")}</span><select name="cargoType" defaultValue="general"><option value="general">{t("General cargo")}</option><option value="steel">{t("Steel")}</option><option value="wood">{t("Wood")}</option><option value="construction">{t("Construction materials")}</option><option value="other">{t("Other cargo")}</option></select></label>
            <label className="form-field"><span>{t("Weight")} <small>{t("(tonnes)")}</small></span><input name="weightTonnes" type="number" min="0.1" max="100" step="0.1" required placeholder={t("e.g. 12")} /></label>
            <label className="form-field form-field-wide"><span>{t("Preferred pickup date")}</span><input name="pickupAt" type="date" required min={minimumPickupDate} /></label>
          </div>
          {formError && <p className="form-error" role="alert">{t(formError)}</p>}
          <div className="dialog-footnote"><CircleHelp size={14} /><span>{t("This prototype adds shipments locally. No carrier is contacted.")}</span></div>
          <div className="dialog-actions"><Button type="button" variant="secondary" onClick={() => dialogRef.current?.close()}>{t("Cancel")}</Button><Button type="submit"><Plus size={15} />{t("Add shipment")}</Button></div>
        </form>
      </dialog>
      {toast && <div className="toast-message" role="status"><span><Check size={15} /></span>{t(toast)}</div>}
    </div>
  );
}
