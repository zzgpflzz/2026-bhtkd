import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE = "bhtkd-staff-admin-session";
const SESSION_SECONDS = 8 * 60 * 60;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_BYTES = 750_000;

function respond(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

function authorize(request: NextRequest) {
  const secret = process.env.FIELD_TRIPS_ADMIN_PASSWORD;
  if (!secret || secret.length < 20) return respond({ error: "setup_required" }, 503);
  const [expires, signature] = (request.cookies.get(COOKIE)?.value ?? "").split(".");
  if (!signature || !(Number(expires) > Date.now()) || !equal(sign(expires, secret), signature)) {
    return respond({ error: "login_required" }, 401);
  }
}

function sessionCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/field-trips",
    maxAge,
  });
}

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

function storageKey() {
  const key = Buffer.from(process.env.FIELD_TRIPS_STORAGE_KEY ?? "", "hex");
  if (key.length !== 32) throw new Error("Missing field trip storage key");
  return key;
}

function seal(events: unknown, month: string, revision: number) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), nonce);
  cipher.setAAD(Buffer.from(month + ":" + revision));
  const data = Buffer.concat([cipher.update(JSON.stringify(events), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}

function unseal(payload: string, month: string, revision: number): unknown {
  const data = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(month + ":" + revision));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}

function documentFor(request: NextRequest) {
  const period = request.nextUrl.searchParams.get("month") ?? "";
  return PERIOD.test(period) ? getAdminDb().collection("fieldTripMonths").doc(period) : null;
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
    events.push({ id: event.id, name: event.name, entries });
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
