export type CarrierDocumentScope = "company" | "truck";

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

export type CarrierTruckDocumentScope = {
  id: string;
  label?: string;
  vehicle_type: string;
  driver_name?: string | null;
  driver_phone?: string | null;
};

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

const companyOtherDetails = new Set(["recent_kbis", "cnss_certificate"]);
const truckOtherDetails = new Set([
  "truck_photo_front", "truck_photo_back", "truck_photo_left", "truck_photo_right", "gps_proof",
]);

export const companyDocumentTypesForUpload: readonly CarrierDocumentType[] = [
  "company_registration", "transport_license", "insurance", "other",
];

export const truckDocumentTypesForUpload: readonly CarrierDocumentType[] = [
  "vehicle_registration", "technical_visit", "driver_documents", "other",
];

export const companyDocumentRequirementNotes = [
  "Company registration: RC, ICE and IF, each uploaded separately.",
  "Goods transport authorization (agrément transport de marchandises).",
  "Professional liability insurance (RC Pro) and goods insurance under 1M MAD.",
  "Kbis extract dated within the last 3 months and CNSS certificate.",
] as const;

export const truckDocumentRequirementNotes = [
  "For every truck: registration card and technical inspection. Refrigerated trucks also need an ATP certificate.",
  "For the assigned driver: CIN and driving license C or EC.",
  "For every truck: four photos (front, rear and both sides) plus GPS installation proof.",
] as const;

export function getCarrierDocumentTypes(scope: CarrierDocumentScope) {
  const allowed = scope === "company" ? companyDocumentTypesForUpload : truckDocumentTypesForUpload;
  return carrierDocumentTypes.filter((option) => allowed.includes(option.value));
}

export function getCarrierDocumentDetails(
  type: CarrierDocumentType,
  vehicleType?: string,
  scope?: CarrierDocumentScope,
) {
  let options = documentDetails[type];
  if (type === "other" && scope === "company") {
    options = options.filter((option) => companyOtherDetails.has(option.value));
  } else if (type === "other" && scope === "truck") {
    options = options.filter((option) => truckOtherDetails.has(option.value));
  }
  if (type === "technical_visit" && vehicleType !== "Refrigerated") {
    options = options.filter((option) => option.value !== "atp_certificate");
  }
  return options;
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
    || type === "driver_documents"
    || (type === "other" && truckOtherDetails.has(detail));
}

export function carrierDocumentScope(type: CarrierDocumentType, detail: string): CarrierDocumentScope {
  return carrierDocumentNeedsTruck(type, detail) ? "truck" : "company";
}

export function carrierDocumentNeedsDriver(type: CarrierDocumentType) {
  return type === "driver_documents";
}

export function carrierDocumentNeedsIssueDate(type: CarrierDocumentType, detail: string) {
  return type === "other" && detail === "recent_kbis";
}

const companyRequirements = [
  ["company_registration", "rc"], ["company_registration", "ice"], ["company_registration", "if"],
  ["transport_license", "transport_permit"], ["insurance", "professional_liability"],
  ["insurance", "goods_cover_under_1m_mad"], ["other", "recent_kbis"], ["other", "cnss_certificate"],
] as const;

export function missingCompanyDocumentRequirements(
  documents: CarrierDocumentReviewRecord[],
  today = new Date(),
) {
  const approvedCompanyFile = (type: string, detail: string) => documents.some((document) =>
    document.truck_id === null
    && document.review_status === "approved"
    && document.document_type === type
    && document.document_detail === detail);

  const missing = companyRequirements
    .filter(([type, detail]) => detail !== "recent_kbis" && !approvedCompanyFile(type, detail))
    .map(([type, detail]) => `${type}:${detail}`);

  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const targetMonth = new Date(today.getFullYear(), today.getMonth() - 3, 1);
  const targetMonthEnd = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
  const kbisCutoff = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), Math.min(todayStart.getDate(), targetMonthEnd));
  const hasRecentKbis = documents.some((document) => document.truck_id === null
    && document.review_status === "approved"
    && document.document_type === "other"
    && document.document_detail === "recent_kbis"
    && Boolean(document.document_issued_at)
    && new Date(`${document.document_issued_at}T00:00:00`) >= kbisCutoff
    && new Date(`${document.document_issued_at}T00:00:00`) <= todayStart);
  if (!hasRecentKbis) missing.push("other:recent_kbis");
  return missing;
}

export function missingTruckDocumentRequirements(
  truck: CarrierTruckDocumentScope,
  documents: CarrierDocumentReviewRecord[],
) {
  const assignedDriver = truck.driver_name?.trim().toLocaleLowerCase() ?? "";
  const hasApprovedTruckFile = (type: string, detail: string) => documents.some((document) =>
    document.truck_id === truck.id
    && document.review_status === "approved"
    && document.document_type === type
    && document.document_detail === detail);
  const hasApprovedDriverFile = (detail: string) => documents.some((document) =>
    document.truck_id === truck.id
    && document.review_status === "approved"
    && document.document_type === "driver_documents"
    && document.document_detail === detail
    && Boolean(assignedDriver)
    && document.driver_name?.trim().toLocaleLowerCase() === assignedDriver);

  const requiredTruckFiles: readonly (readonly [string, string])[] = [
    ["vehicle_registration", "registration_card"], ["technical_visit", "technical_inspection"],
    ["other", "truck_photo_front"], ["other", "truck_photo_back"],
    ["other", "truck_photo_left"], ["other", "truck_photo_right"], ["other", "gps_proof"],
    ...(truck.vehicle_type === "Refrigerated" ? [["technical_visit", "atp_certificate"] as const] : []),
  ];
  const missing = requiredTruckFiles
    .filter(([type, detail]) => !hasApprovedTruckFile(type, detail))
    .map(([type, detail]) => `${truck.id}:${type}:${detail}`);
  if (!assignedDriver) missing.push(`${truck.id}:driver:name`);
  if (!truck.driver_phone?.trim()) missing.push(`${truck.id}:driver:phone`);
  for (const detail of ["cin", "driving_license"]) {
    if (!hasApprovedDriverFile(detail)) missing.push(`${truck.id}:driver_documents:${detail}`);
  }
  return missing;
}

export function isTruckDocumentEligible(
  truck: CarrierTruckDocumentScope,
  documents: CarrierDocumentReviewRecord[],
) {
  return missingTruckDocumentRequirements(truck, documents).length === 0;
}
