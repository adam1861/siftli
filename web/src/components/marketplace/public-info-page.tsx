"use client";

import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, Mail, MapPinned, PackageCheck, Truck } from "lucide-react";
import { LanguageToggle, t, useLanguage } from "@/lib/language";
import { localizedHref } from "@/lib/workspace-routes";

export type InfoPage = "how" | "carriers" | "about" | "contact";

type InfoCard = {
  number: string;
  title: string;
  description: string;
  href?: string;
  linkLabel?: string;
};

type InfoPageCopy = {
  kicker: string;
  title: string;
  introduction: string;
  sectionKicker: string;
  sectionTitle: string;
  sectionDescription: string;
  cards: InfoCard[];
  noteTitle: string;
  noteDescription: string;
  ctaTitle: string;
  ctaDescription: string;
  ctaLabel: string;
  ctaHref: string;
};

const pageCopy: Record<InfoPage, InfoPageCopy> = {
  how: {
    kicker: "FROM REQUEST TO BOOKING",
    title: "From your shipment details to a suitable truck.",
    introduction: "Siftli brings the key details of a freight search together: route, merchandise, loading date, weight and truck type.",
    sectionKicker: "A SIMPLE THREE-STEP FLOW",
    sectionTitle: "You stay in control at every step.",
    sectionDescription: "Search first as a guest. Create a shipper account only when you are ready to make a booking request.",
    cards: [
      { number: "01", title: "Describe the shipment", description: "Enter pickup and delivery cities, then add the merchandise, date, weight and preferred truck type." },
      { number: "02", title: "Compare suitable trucks", description: "Review available fleet capacity, route preferences and a cost-based price estimate." },
      { number: "03", title: "Send a booking request", description: "Sign in or create a shipper account to send your selected carrier a real shipment request." },
    ],
    noteTitle: "Search freely. The price is clear before booking.",
    noteDescription: "Requests are saved with a fixed calculated price. Carriers can accept or decline. After reviewing the documents, the shipper pays the full total to the carrier in cash; the carrier remits Siftli's included commission periodically.",
    ctaTitle: "Ready to describe your load?",
    ctaDescription: "The search form is open to everyone, with no account required.",
    ctaLabel: "Find a truck",
    ctaHref: "/#find-truck",
  },
  carriers: {
    kicker: "FOR MOROCCAN CARRIERS",
    title: "Make more of your fleet and the routes it already travels.",
    introduction: "Siftli is designed to help freight carriers present their capacity to shippers and discover useful loads, including on return journeys.",
    sectionKicker: "A MARKETPLACE BUILT AROUND REAL NEEDS",
    sectionTitle: "Keep availability and fixed-price decisions easy to understand.",
    sectionDescription: "The carrier workspace connects fleet availability, fixed-price requests, carrier decisions and trip status in one place.",
    cards: [
      { number: "01", title: "Show your available trucks", description: "Keep vehicle type, capacity and availability visible so shippers can look for a suitable match." },
      { number: "02", title: "Review fixed-price requests", description: "See the route, merchandise, loading date, requested weight and calculated recommended price." },
      { number: "03", title: "Respond and wait for selection", description: "Accept the fixed price to send your response. The shipper reviews your company, driver and truck documents, then chooses a carrier to book." },
    ],
    noteTitle: "A practical starting point for a carrier pilot.",
    noteDescription: "Register your fleet and upload company documents. Siftli operations reviews carrier accounts before listings become visible to shippers.",
    ctaTitle: "Take a look at the carrier workspace.",
    ctaDescription: "Create a carrier account to register your vehicles and start verification.",
    ctaLabel: "Open Siftli",
    ctaHref: "/",
  },
  about: {
    kicker: "ABOUT SIFTLI",
    title: "A clearer way to organize freight in Morocco.",
    introduction: "Siftli is a freight marketplace concept built around a practical question: how can shippers find the right truck while carriers make better use of their journeys?",
    sectionKicker: "START SMALL, LEARN FROM THE ROUTES",
    sectionTitle: "Make freight easier to compare and coordinate.",
    sectionDescription: "The MVP focuses on a clear search and a simple workflow that can be reviewed with shippers and carriers.",
    cards: [
      { number: "01", title: "For shippers", description: "Bring route and cargo requirements together, compare suitable trucks and request a booking when ready." },
      { number: "02", title: "For carriers", description: "Present fleet capacity and respond to shipment requests through a focused web workspace." },
      { number: "03", title: "For the market", description: "Explore how matching freight in both directions could help make truck journeys more useful." },
    ],
    noteTitle: "An MVP built around live marketplace records.",
    noteDescription: "Requests are saved with a fixed calculated price. Carriers can accept or decline. After reviewing the documents, the shipper pays the full total to the carrier in cash; the carrier remits Siftli's included commission periodically.",
    ctaTitle: "See how the marketplace works.",
    ctaDescription: "Search current carrier availability, then sign in when you are ready to send a request.",
    ctaLabel: "How it works",
    ctaHref: "/comment-ca-marche",
  },
  contact: {
    kicker: "CONTACT",
    title: "Let’s talk about your freight needs.",
    introduction: "Whether you ship goods or run a carrier fleet, share what would make freight search and coordination more useful for your team.",
    sectionKicker: "START A CONVERSATION",
    sectionTitle: "Tell us what you would like to move forward.",
    sectionDescription: "For this MVP, email is the most direct way to get in touch. We welcome feedback from both sides of the marketplace.",
    cards: [
      { number: "01", title: "Shipper feedback", description: "Tell us about your routes, cargo requirements and what you need to compare before booking.", href: "mailto:demo@example.com?subject=Shipper%20feedback", linkLabel: "Email Siftli" },
      { number: "02", title: "Carrier feedback", description: "Share the vehicle types, availability and fixed-price response flow that would fit your operations.", href: "mailto:demo@example.com?subject=Carrier%20feedback", linkLabel: "Email Siftli" },
      { number: "03", title: "General questions", description: "Questions about using Siftli or getting your organization started are welcome too.", href: "mailto:demo@example.com?subject=Siftli%20question", linkLabel: "Write to us" },
    ],
    noteTitle: "Contact the Siftli team.",
    noteDescription: "Send a note to demo@example.com and include the best way to reach you.",
    ctaTitle: "Prefer to explore first?",
    ctaDescription: "Search current availability or create a shipper or carrier account.",
    ctaLabel: "Search freight",
    ctaHref: "/#find-truck",
  },
};

export function PublicInfoPage({ page }: { page: InfoPage }) {
  const { language } = useLanguage();
  const copy = pageCopy[page];
  const contactPage = page === "contact";

  return (
    <main className="public-marketplace public-info-page" data-language={language}>
      <header className="public-header">
        <Link className="public-brand" href={localizedHref(language, "/")} aria-label={t("Siftli marketplace home")}>
          <Image src="/brand/siftli-mark.svg" alt="" width={40} height={40} priority />
          <span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span>
        </Link>
        <nav className="public-nav" aria-label={t("Main navigation")}>
          <Link href={localizedHref(language, "/#find-truck")}>{t("Find a truck")}</Link>
          <Link href={localizedHref(language, "/transporteurs")}>{t("For carriers")}</Link>
          <Link href={localizedHref(language, "/comment-ca-marche")}>{t("How it works")}</Link>
        </nav>
        <div className="public-header-actions">
          <LanguageToggle />
          <Link className="button button-secondary" href={localizedHref(language, "/#find-truck")}>{t("Search trucks")}</Link>
        </div>
      </header>

      <div className="public-info-content">
        <section className="public-info-hero">
          <div className="public-info-hero-copy">
            <span className="public-kicker"><span />{t(copy.kicker)}</span>
            <h1>{t(copy.title)}</h1>
            <p>{t(copy.introduction)}</p>
            <div className="public-info-hero-links">
              <Link className="button button-primary" href={localizedHref(language, copy.ctaHref)}>{t(copy.ctaLabel)}<ArrowRight size={15} /></Link>
              {page !== "how" && page !== "about" && <Link className="public-text-link" href={localizedHref(language, "/comment-ca-marche")}>{t("See how it works")}<ArrowUpRight size={14} /></Link>}
            </div>
          </div>
          <div className="public-info-visual" aria-hidden="true">
            <div className="info-visual-orbit info-visual-orbit-one" />
            <div className="info-visual-orbit info-visual-orbit-two" />
            <span className="info-visual-node info-visual-node-start"><MapPinned size={18} /></span>
            <span className="info-visual-route" />
            <span className="info-visual-node info-visual-node-end"><Truck size={19} /></span>
            <span className="info-visual-card"><PackageCheck size={17} /><strong>{t("A clearer freight journey")}</strong></span>
          </div>
        </section>

        <section className="public-info-details">
          <div className="public-info-section-heading"><span className="public-section-kicker">{t(copy.sectionKicker)}</span><h2>{t(copy.sectionTitle)}</h2><p>{t(copy.sectionDescription)}</p></div>
          <div className={`public-info-cards${contactPage ? " public-info-contact-cards" : ""}`}>
            {copy.cards.map((card) => <article className="public-info-card" key={card.number}>
              <span className="public-info-card-number">{card.number}</span>
              <h3>{t(card.title)}</h3>
              <p>{t(card.description)}</p>
              {card.href && <a className="public-info-card-link" href={card.href}>{t(card.linkLabel ?? "Email Siftli")}<ArrowUpRight size={14} /></a>}
            </article>)}
          </div>
        </section>

        <section className="public-info-note"><span className="public-info-note-icon">{contactPage ? <Mail size={19} /> : <PackageCheck size={19} />}</span><div><h2>{t(copy.noteTitle)}</h2><p>{t(copy.noteDescription)}</p></div>{contactPage && <a href="mailto:demo@example.com">demo@example.com<ArrowUpRight size={14} /></a>}</section>

        <section className="public-cta-section"><div><span className="public-section-kicker">{t("SIFTLI FREIGHT MARKETPLACE")}</span><h2>{t(copy.ctaTitle)}</h2><p>{t(copy.ctaDescription)}</p></div><Link className="button button-primary" href={localizedHref(language, copy.ctaHref)}>{t(copy.ctaLabel)}<ArrowRight size={15} /></Link></section>
      </div>

      <footer className="public-footer public-info-footer">
        <Link className="public-brand public-brand-footer" href={localizedHref(language, "/")}><Image src="/brand/siftli-mark.svg" alt="" width={32} height={32} /><span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span></Link>
        <span>{t("Freight that moves both ways.")}</span>
        <div className="public-footer-links"><Link href={localizedHref(language, "/a-propos")}>{t("About Siftli")}</Link><Link href={localizedHref(language, "/contact")}>{t("Contact")}</Link><Link href={localizedHref(language, "/comment-ca-marche")}>{t("How it works")}</Link></div>
      </footer>
    </main>
  );
}
