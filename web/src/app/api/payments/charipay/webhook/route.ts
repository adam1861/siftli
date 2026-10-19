import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_WEBHOOK_BYTES = 64 * 1024;

function validSignature(rawBody: Uint8Array, signature: string | null, timestamp: string, secret: string) {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

async function readBoundedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_WEBHOOK_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function POST(request: Request) {
  const signature = request.headers.get("X-CHARI-SIGNATURE");
  const nextSignature = request.headers.get("X-CHARI-SIGNATURE-NEXT");
  const timestamp = request.headers.get("X-CHARI-TIMESTAMP") ?? "";
  const eventId = request.headers.get("Chari-Event-Id");
  const eventType = request.headers.get("Chari-Event-Type");
  const timestampValue = Number(timestamp);
  if (!/^\d{10,16}$/.test(timestamp) || !Number.isFinite(timestampValue) || Math.abs(Date.now() - timestampValue) > 5 * 60 * 1000) {
    return NextResponse.json({ error: "Invalid or expired webhook timestamp." }, { status: 401 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_WEBHOOK_BYTES) return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  let rawBody: Uint8Array | null;
  try {
    rawBody = await readBoundedBody(request);
  } catch {
    return NextResponse.json({ error: "Could not read webhook payload." }, { status: 400 });
  }
  if (!rawBody) return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });

  const verified = [
    { secret: process.env.CHARIPAY_WEBHOOK_SECRET, signature },
    { secret: process.env.CHARIPAY_WEBHOOK_SECRET_NEXT, signature: nextSignature },
  ].some((candidate) => candidate.secret && validSignature(rawBody, candidate.signature, timestamp, candidate.secret));
  if (!verified) return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });

  if (eventType !== "payment.succeeded" && eventType !== "payment.failed") {
    return NextResponse.json({ received: true, ignored: true });
  }
  if (!eventId || eventId.length > 200) return NextResponse.json({ error: "Missing or invalid ChariPay event id." }, { status: 400 });

  let event: { Test?: unknown; metadata?: unknown; amount?: unknown; currency?: unknown };
  try {
    event = JSON.parse(Buffer.from(rawBody).toString("utf8")) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid webhook JSON." }, { status: 400 });
  }
  if (event.Test === true) return NextResponse.json({ received: true, ignored: true });

  const metadata = event.metadata && typeof event.metadata === "object" ? event.metadata as Record<string, unknown> : null;
  const paymentId = metadata?.siftliPaymentId;
  if (typeof paymentId !== "string" || !/^[0-9a-f-]{36}$/i.test(paymentId)) {
    // Synthetic portal test events have no Siftli payment attempt to reconcile.
    return NextResponse.json({ received: true, ignored: true });
  }

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Webhook database access is not configured." }, { status: 503 });
  }

  const { data: payment, error: paymentError } = await adminClient
    .from("booking_payments")
    .select("id,amount_mad")
    .eq("id", paymentId)
    .maybeSingle();
  if (paymentError || !payment) return NextResponse.json({ error: "Payment attempt not found." }, { status: 503 });

  if (event.amount !== undefined && (typeof event.amount !== "number" || !Number.isFinite(event.amount) || event.amount !== payment.amount_mad)) {
    return NextResponse.json({ error: "Webhook amount does not match the booking." }, { status: 409 });
  }
  if (event.currency !== undefined && (typeof event.currency !== "string" || event.currency.toUpperCase() !== "MAD")) {
    return NextResponse.json({ error: "Webhook currency does not match the booking." }, { status: 409 });
  }

  const { data: result, error: applyError } = await adminClient.rpc("apply_charipay_payment_event", {
    p_event_id: eventId,
    p_event_type: eventType,
    p_payment_id: payment.id,
  });
  if (applyError) {
    console.error("Could not apply ChariPay payment event.", applyError);
    return NextResponse.json({ error: "Could not apply ChariPay event." }, { status: 503 });
  }

  return NextResponse.json({ received: true, result });
}
