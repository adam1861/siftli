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
