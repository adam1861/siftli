export const carrierDocumentTypes = [
  { value: "company_registration", label: "Company registration" },
  { value: "transport_license", label: "Transport license" },
  { value: "vehicle_registration", label: "Vehicle registration" },
  { value: "insurance", label: "Insurance" },
  { value: "driver_documents", label: "Driver documents" },
  { value: "technical_visit", label: "Technical inspection" },
  { value: "other", label: "Other required documents" },
] as const;

export type CarrierDocumentType = (typeof carrierDocumentTypes)[number]["value"];
export type CarrierDocumentDetail = { value: string; label: string };

export type CarrierDocumentReviewRecord = {
  document_type: string;
  document_detail: string;
  truck_id: string | null;
  driver_name?: string | null;
  document_issued_at: string | null;
  review_status: string;
};

export type CarrierTruckDocumentScope = { id: string; label?: string; vehicle_type: string };

const documentDetails: Record<CarrierDocumentType, readonly CarrierDocumentDetail[]> = {
  company_registration: [
    { value: "rc", label: "Commercial register (RC)" },
    { value: "ice", label: "ICE certificate" },
    { value: "if", label: "Tax identification (IF)" },
  ],
  transport_license: [
    { value: "transport_permit", label: "Goods transport authorization" },
  ],
  vehicle_registration: [
    { value: "registration_card", label: "Vehicle registration card" },
  ],
  insurance: [
    { value: "professional_liability", label: "Professional liability insurance (RC Pro)" },
    { value: "goods_cover_under_1m_mad", label: "Goods insurance (under 1M MAD)" },
  ],
  driver_documents: [
    { value: "cin", label: "Driver identity card (CIN)" },
    { value: "driving_license", label: "Driving license (C or EC)" },
  ],
  technical_visit: [
    { value: "technical_inspection", label: "Technical inspection certificate" },
    { value: "atp_certificate", label: "ATP certificate (refrigerated trucks)" },
  ],
  other: [
    { value: "truck_photo_front", label: "Truck photo — front" },
    { value: "truck_photo_back", label: "Truck photo — rear" },
    { value: "truck_photo_left", label: "Truck photo — left side" },
    { value: "truck_photo_right", label: "Truck photo — right side" },
    { value: "gps_proof", label: "GPS installation proof" },
    { value: "recent_kbis", label: "Kbis extract (under 3 months)" },
    { value: "cnss_certificate", label: "CNSS certificate" },
  ],
};

const truckSpecificOtherDetails = new Set([
  "truck_photo_front",
  "truck_photo_back",
  "truck_photo_left",
  "truck_photo_right",
  "gps_proof",
]);

export function getCarrierDocumentDetails(type: CarrierDocumentType, vehicleType?: string) {
  const options = documentDetails[type];
  if (type !== "technical_visit" || vehicleType === "Refrigerated") return options;
  return options.filter((option) => option.value !== "atp_certificate");
}

export function carrierDocumentTypeLabel(type: string) {
  return carrierDocumentTypes.find((option) => option.value === type)?.label ?? type;
}

export function carrierDocumentDetailLabel(type: string, detail: string) {
  if (!detail) return "";
  const category = carrierDocumentTypes.find((option) => option.value === type);
  if (!category) return detail;
  return documentDetails[category.value].find((option) => option.value === detail)?.label ?? detail;
}

export function carrierDocumentNeedsTruck(type: CarrierDocumentType, detail: string) {
  return type === "vehicle_registration"
    || type === "technical_visit"
    || (type === "other" && truckSpecificOtherDetails.has(detail));
}

export function carrierDocumentNeedsDriver(type: CarrierDocumentType) {
  return type === "driver_documents";
}

export function carrierDocumentNeedsIssueDate(type: CarrierDocumentType, detail: string) {
  return type === "other" && detail === "recent_kbis";
}

export function missingCarrierDocumentRequirements(
  trucks: CarrierTruckDocumentScope[],
  documents: CarrierDocumentReviewRecord[],
  today = new Date(),
) {
  const missing: string[] = [];
  const hasApproved = (type: string, detail: string, truckId: string | null = null, driverName?: string) =>
    documents.some((document) => document.review_status === "approved"
      && document.document_type === type
      && document.document_detail === detail
      && (truckId === null ? document.truck_id === null : document.truck_id === truckId)
      && (driverName === undefined || document.driver_name?.trim().toLocaleLowerCase() === driverName));

  const companyRequirements = [
    ["company_registration", "rc"], ["company_registration", "ice"], ["company_registration", "if"],
    ["transport_license", "transport_permit"], ["insurance", "professional_liability"],
    ["insurance", "goods_cover_under_1m_mad"], ["other", "cnss_certificate"],
  ] as const;
  for (const [type, detail] of companyRequirements) {
    if (!hasApproved(type, detail)) missing.push(`${type}:${detail}`);
  }

  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const targetMonth = new Date(today.getFullYear(), today.getMonth() - 3, 1);
  const targetMonthEnd = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
  const kbisCutoff = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), Math.min(todayStart.getDate(), targetMonthEnd));
  const hasRecentKbis = documents.some((document) => document.review_status === "approved"
    && document.document_type === "other"
    && document.document_detail === "recent_kbis"
    && document.truck_id === null
    && Boolean(document.document_issued_at)
    && new Date(`${document.document_issued_at}T00:00:00`) >= kbisCutoff
    && new Date(`${document.document_issued_at}T00:00:00`) <= todayStart);
  if (!hasRecentKbis) missing.push("other:recent_kbis");

  if (!trucks.length) missing.push("truck:none");
  for (const truck of trucks) {
    const truckRequirements = [
      ["vehicle_registration", "registration_card"], ["technical_visit", "technical_inspection"],
      ["other", "truck_photo_front"], ["other", "truck_photo_back"],
      ["other", "truck_photo_left"], ["other", "truck_photo_right"], ["other", "gps_proof"],
      ...(truck.vehicle_type === "Refrigerated" ? [["technical_visit", "atp_certificate"] as const] : []),
    ] as const;
    for (const [type, detail] of truckRequirements) {
      if (!hasApproved(type, detail, truck.id)) missing.push(`${truck.id}:${type}:${detail}`);
    }
  }

  const drivers = [...new Set(documents
    .filter((document) => document.document_type === "driver_documents" && document.driver_name?.trim())
    .map((document) => document.driver_name!.trim().toLocaleLowerCase()))];
  if (!drivers.length) missing.push("driver:none");
  for (const driver of drivers) {
    for (const detail of ["cin", "driving_license"]) {
      if (!hasApproved("driver_documents", detail, null, driver)) missing.push(`driver:${driver}:${detail}`);
    }
  }

  return missing;
}
