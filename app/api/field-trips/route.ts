import { NextRequest, NextResponse } from "next/server";
import { SESSION_SECONDS, respond, equal, sign, authorize, sessionCookie, seal, unseal } from "@/lib/staff-storage";
import { getAdminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_BYTES = 750_000;

export async function POST(request: NextRequest) {
  const secret = process.env.FIELD_TRIPS_ADMIN_PASSWORD;
  if (!secret || secret.length < 20) return respond({ error: "setup_required" }, 503);
  const body = await request.json().catch(() => null);
  if (body?.action === "logout") {
    const response = respond({ ok: true });
    sessionCookie(response, "", 0);
    return response;
  }
  if (typeof body?.password !== "string" || body.password.length > 512
    || !equal(sign("staff-admin-login", body.password), sign("staff-admin-login", secret))) {
    return respond({ error: "invalid_password" }, 401);
  }
  const expires = String(Date.now() + SESSION_SECONDS * 1000);
  const response = respond({ ok: true });
  sessionCookie(response, expires + "." + sign(expires, secret), SESSION_SECONDS);
  return response;
}

function documentFor(request: NextRequest) {
  if (request.nextUrl.searchParams.get("kind") === "vacation") {
    const collection = process.env.VERCEL_ENV === "preview" ? "vacationClassesPreview" : "vacationClasses";
    return getAdminDb().collection(collection).doc("vacation-classes");
  }
  const period = request.nextUrl.searchParams.get("month") ?? "";
  return PERIOD.test(period) ? getAdminDb().collection(process.env.VERCEL_ENV === "preview" ? "fieldTripMonthsFeesPreview" : "fieldTripMonths").doc(period) : null;
}

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  if (request.nextUrl.searchParams.get("session") === "1") return respond({ ok: true });
  try {
    const document = documentFor(request);
    if (!document) return respond({ error: "invalid_month" }, 400);
    const saved = (await document.get()).data();
    if (!saved) return respond({ events: [], revision: 0 });
    return respond({ events: unseal(saved.payload, document.id, saved.revision), revision: saved.revision });
  } catch (error) {
    console.error("Field trips read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function parseEvents(value: unknown) {
  if (!Array.isArray(value)) return null;
  const ids = new Set<string>();
  const events = [];
  for (const event of value) {
    if (!record(event) || !validText(event.id, 100) || ids.has(event.id)
      || !validText(event.name, 80) || !Array.isArray(event.entries)) return null;
    if (event.fee !== undefined && (typeof event.fee !== "string" || !/^\d{1,9}$/.test(event.fee))) return null;
    ids.add(event.id);
    const entryIds = new Set<string>();
    const entries = [];
    for (const entry of event.entries) {
      if (!record(entry) || !validText(entry.id, 100) || entryIds.has(entry.id)
        || !validText(entry.name, 80) || typeof entry.paid !== "boolean"
        || typeof entry.amount !== "string" || !/^\d{0,9}$/.test(entry.amount)) return null;
      entryIds.add(entry.id);
      entries.push({ id: entry.id, name: entry.name, paid: entry.paid, amount: entry.amount });
    }
    events.push({ id: event.id, name: event.name, entries, ...(typeof event.fee === "string" ? { fee: event.fee } : {}) });
  }
  return events;
}

export async function PUT(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) return respond({ error: "too_large" }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return respond({ error: "invalid_data" }, 400); }
  if (!record(body) || typeof body.revision !== "number" || !Number.isSafeInteger(body.revision) || body.revision < 0) {
    return respond({ error: "invalid_data" }, 400);
  }
  const events = parseEvents(body.events);
  if (!events) return respond({ error: "invalid_data" }, 400);

  try {
    const document = documentFor(request);
    if (!document) return respond({ error: "invalid_month" }, 400);
    const revision = await getAdminDb().runTransaction(async (transaction) => {
      const saved = (await transaction.get(document)).data();
      const current = saved?.revision ?? 0;
      if (current !== body.revision) return null;
      transaction.set(document, { payload: seal(events, document.id, current + 1), revision: current + 1 });
      return current + 1;
    });
    if (revision === null) return respond({ error: "conflict" }, 409);
    return respond({ events, revision });
  } catch (error) {
    console.error("Field trips write failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}
