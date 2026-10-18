import { z } from "zod";

export const shipmentInputSchema = z
  .object({
    origin: z.string().trim().min(2).max(120),
    destination: z.string().trim().min(2).max(120),
    cargoType: z.enum(["general", "steel", "wood", "construction", "other"]),
    weightKg: z.coerce.number().positive().max(100_000),
    pickupAt: z.string().min(1),
  })
  .refine((shipment) => shipment.origin.toLowerCase() !== shipment.destination.toLowerCase(), {
    message: "Pickup and delivery locations must be different.",
    path: ["destination"],
  });

export type ShipmentInput = z.infer<typeof shipmentInputSchema>;
