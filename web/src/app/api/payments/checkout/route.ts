import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isAppLanguage, workspacePath } from "@/lib/workspace-routes";

type BookingForPayment = {
  id: string;
  shipper_id: string;
  accepted_price_mad: number;
  status: string;
};

type PaymentAttempt = {
  id: string;
  external_id: string;
  checkout_url: string | null;
  expires_at: string | null;
  status: string;
};

function normalizeMoroccanPhone(value: string) {
  const compact = value.trim().replace(/[\s().-]/g, "");
  const normalized = compact.startsWith("0") ? `+212${compact.slice(1)}` : compact;
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  let body: { bookingId?: unknown; language?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (typeof body.bookingId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.bookingId)) {
    return NextResponse.json({ error: "Choose a valid booking." }, { status: 400 });
  }

  const language = typeof body.language === "string" && isAppLanguage(body.language) ? body.language : "fr";
  let sessionClient;
  try {
    sessionClient = await createClient();
  } catch {
    return NextResponse.json({ error: "Secure payment processing is not configured yet." }, { status: 503 });
  }
  const { data: authData, error: authError } = await sessionClient.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: "Sign in with a shipper account to pay for this booking." }, { status: 401 });
  }

  const [{ data: profile, error: profileError }, { data: booking, error: bookingError }] = await Promise.all([
    sessionClient.from("profiles").select("role,full_name,phone").eq("id", authData.user.id).maybeSingle(),
    sessionClient.from("bookings").select("id,shipper_id,accepted_price_mad,status").eq("id", body.bookingId).maybeSingle(),
  ]);
  if (profileError || !profile || profile.role !== "shipper") {
    return NextResponse.json({ error: "Only the shipper who owns this booking can pay for it." }, { status: 403 });
  }
  if (bookingError || !booking || booking.shipper_id !== authData.user.id) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }
  if (booking.status === "cancelled") {
    return NextResponse.json({ error: "A cancelled booking cannot be paid." }, { status: 409 });
  }
  if (booking.status !== "payment_pending" && booking.status !== "confirmed") {
    return NextResponse.json({ error: "Choose an offer before starting payment." }, { status: 409 });
  }
  if (!Number.isSafeInteger(booking.accepted_price_mad) || booking.accepted_price_mad <= 0) {
    return NextResponse.json({ error: "This booking does not have a valid accepted price." }, { status: 409 });
  }

  const phone = normalizeMoroccanPhone(String(profile.phone ?? ""));
  const email = authData.user.email?.trim();
  const nameParts = String(profile.full_name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!email || !phone || nameParts.length === 0) {
    return NextResponse.json({ error: "Add your name and a valid phone number to your company profile before paying." }, { status: 400 });
  }

  const apiKey = process.env.CHARIPAY_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Online payments are not configured yet. Please contact Siftli support." }, { status: 503 });
  }

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Secure payment processing is not configured yet." }, { status: 503 });
  }

  const { data: paidPayment, error: paidLookupError } = await adminClient
    .from("booking_payments")
    .select("id,status")
    .eq("booking_id", booking.id)
    .eq("status", "paid")
    .maybeSingle();
  if (paidLookupError) return NextResponse.json({ error: "Could not check the booking payment status." }, { status: 503 });
  if (paidPayment) return NextResponse.json({ error: "This booking has already been paid." }, { status: 409 });

  const now = Date.now();
  let { data: attempt, error: activeLookupError } = await adminClient
    .from("booking_payments")
    .select("id,external_id,checkout_url,expires_at,status")
    .eq("booking_id", booking.id)
    .in("status", ["creating", "pending"])
    .maybeSingle();
  if (activeLookupError) return NextResponse.json({ error: "Could not prepare this payment." }, { status: 503 });

  if (attempt?.status === "pending" && attempt.expires_at && Date.parse(attempt.expires_at) <= now) {
    const { data: expiredAttempt, error: expireError } = await adminClient.from("booking_payments")
      .update({ status: "expired", updated_at: new Date().toISOString() })
      .eq("id", attempt.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (expireError) return NextResponse.json({ error: "Could not prepare this payment." }, { status: 503 });
    if (expiredAttempt) {
      attempt = null;
    } else {
      const { data: refreshed, error: refreshError } = await adminClient.from("booking_payments")
        .select("id,external_id,checkout_url,expires_at,status")
        .eq("id", attempt.id)
        .maybeSingle();
      if (refreshError) return NextResponse.json({ error: "Could not prepare this payment." }, { status: 503 });
      if (refreshed?.status === "paid") return NextResponse.json({ error: "This booking has already been paid." }, { status: 409 });
      if (refreshed?.status === "pending" && refreshed.checkout_url) {
        return NextResponse.json({ checkoutUrl: refreshed.checkout_url });
      }
      attempt = refreshed as PaymentAttempt | null;
    }
  }

  if (attempt?.status === "pending" && attempt.checkout_url) {
    return NextResponse.json({ checkoutUrl: attempt.checkout_url });
  }

  if (!attempt) {
    const paymentId = randomUUID();
    const externalId = `siftli-${paymentId}`;
    const { error: createError } = await adminClient
      .rpc("create_booking_payment_attempt", {
        p_booking_id: booking.id,
        p_payment_id: paymentId,
        p_external_id: externalId,
        p_amount_mad: booking.accepted_price_mad,
      });
    if (createError?.code === "23505") {
      const { data: existing, error: lookupError } = await adminClient
        .from("booking_payments")
        .select("id,external_id,checkout_url,expires_at,status")
        .eq("booking_id", booking.id)
        .in("status", ["creating", "pending"])
        .maybeSingle();
      if (lookupError || !existing) return NextResponse.json({ error: "Another payment attempt is being prepared. Please refresh and try again." }, { status: 409 });
      attempt = existing as PaymentAttempt;
    } else if (createError) {
      return NextResponse.json({ error: createError.message.includes("Booking is not available") ? "This offer is no longer available for payment." : "Could not save the payment attempt." }, { status: createError.message.includes("Booking is not available") ? 409 : 503 });
    } else {
      const { data: created, error: createdLookupError } = await adminClient
        .from("booking_payments")
        .select("id,external_id,checkout_url,expires_at,status")
        .eq("id", paymentId)
        .single();
      if (createdLookupError || !created) return NextResponse.json({ error: "Could not load the payment attempt." }, { status: 503 });
      attempt = created as PaymentAttempt;
    }
  }

  const appUrl = new URL(request.url);
  const basePath = workspacePath("shipper", "shipments", language);
  const callback = (result: "return" | "declined") => `${appUrl.origin}${basePath}?payment=${result}&bookingId=${booking.id}`;
  const notificationUrl = `${appUrl.origin}/api/payments/charipay/webhook`;
  const secureUrls = appUrl.protocol === "https:" ? {
    accept: callback("return"),
    decline: callback("declined"),
    notification: notificationUrl,
  } : undefined;
  const customer = {
    email,
    firstName: nameParts[0],
    lastName: nameParts.slice(1).join(" ") || nameParts[0],
    phone,
  };

  let providerResponse: Response;
  try {
    providerResponse = await fetch("https://api-psp.charipay.ma/v1/payment-sessions", {
      method: "POST",
      headers: {
        "X-CHARI-PAY-API-KEY": apiKey,
        "Content-Type": "application/json",
        "Idempotency-Key": attempt.external_id,
      },
      body: JSON.stringify({
        amount: booking.accepted_price_mad,
        orderId: `SFT-${booking.id}`,
        externalId: attempt.external_id,
        singleUse: true,
        notifyOnFailure: true,
        config: { customer, ...(secureUrls ? { urls: secureUrls } : {}) },
        metadata: { siftliPaymentId: attempt.id, bookingId: booking.id },
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.error("ChariPay session request failed.", error);
    return NextResponse.json({ error: "ChariPay is temporarily unreachable. Please retry in a moment." }, { status: 502 });
  }

  const responseBody = await providerResponse.json().catch(() => null) as { checkoutUrl?: unknown; sessionId?: unknown; expiresAt?: unknown; correlationId?: unknown } | null;
  if (!providerResponse.ok || typeof responseBody?.checkoutUrl !== "string") {
    console.error("ChariPay rejected a checkout session request.", {
      status: providerResponse.status,
      correlationId: responseBody?.correlationId,
    });
    await adminClient.from("booking_payments").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", attempt.id).eq("status", "creating");
    return NextResponse.json({ error: "ChariPay could not create the checkout session. Please retry or contact support." }, { status: 502 });
  }

  let checkoutUrl: URL;
  try {
    checkoutUrl = new URL(responseBody.checkoutUrl);
    if (checkoutUrl.protocol !== "https:" || !(checkoutUrl.hostname === "charipay.ma" || checkoutUrl.hostname.endsWith(".charipay.ma")) || checkoutUrl.username || checkoutUrl.password) {
      throw new Error("Invalid checkout URL.");
    }
  } catch {
    return NextResponse.json({ error: "ChariPay returned an invalid checkout link." }, { status: 502 });
  }

  const expiresAt = typeof responseBody.expiresAt === "string" ? responseBody.expiresAt : null;
  const { data: savedPayment, error: saveError } = await adminClient
    .from("booking_payments")
    .update({ provider_session_id: responseBody.sessionId ?? null, checkout_url: checkoutUrl.toString(), expires_at: expiresAt, status: "pending", updated_at: new Date().toISOString() })
    .eq("id", attempt.id)
    .eq("status", "creating")
    .select("id")
    .maybeSingle();
  if (saveError) {
    console.error("ChariPay checkout URL could not be persisted.", saveError);
    return NextResponse.json({ error: "The checkout session was created but could not be saved. Retry to safely resume it." }, { status: 503 });
  }
  if (!savedPayment) {
    const { data: currentPayment, error: currentPaymentError } = await adminClient
      .from("booking_payments")
      .select("status")
      .eq("id", attempt.id)
      .maybeSingle();
    if (currentPaymentError) return NextResponse.json({ error: "Could not prepare this payment." }, { status: 503 });
    if (currentPayment?.status === "paid") return NextResponse.json({ alreadyPaid: true });
    if (currentPayment?.status === "failed" || currentPayment?.status === "expired") {
      return NextResponse.json({ error: "This payment attempt has ended. Please start a new attempt." }, { status: 409 });
    }
  }

  return NextResponse.json({ checkoutUrl: checkoutUrl.toString() });
}
