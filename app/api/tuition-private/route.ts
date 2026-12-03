import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { DocumentData, DocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE = "bhtkd-tuition-session";
const SESSION_SECONDS = 8 * 60 * 60;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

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
  const secret = process.env.TUITION_ADMIN_PASSWORD;
  if (!secret || secret.length < 20 || !/^[a-f0-9]{64}$/i.test(process.env.TUITION_STORAGE_KEY ?? "")) {
    return respond({ error: "setup_required" }, 503);
  }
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
    path: "/api/tuition-private",
    maxAge,
  });
}

export async function POST(request: NextRequest) {
  const secret = process.env.TUITION_ADMIN_PASSWORD;
  if (!secret || secret.length < 20) return respond({ error: "setup_required" }, 503);
  const body = await request.json().catch(() => null);
  if (body?.action === "logout") {
    const response = respond({ ok: true });
    sessionCookie(response, "", 0);
    return response;
  }
  if (typeof body?.password !== "string" || body.password.length > 512
    || !equal(sign("tuition-login", body.password), sign("tuition-login", secret))) {
    return respond({ error: "invalid_password" }, 401);
  }
  const expires = String(Date.now() + SESSION_SECONDS * 1000);
  const response = respond({ ok: true });
  sessionCookie(response, expires + "." + sign(expires, secret), SESSION_SECONDS);
  return response;
}

function storageKey() {
  const key = Buffer.from(process.env.TUITION_STORAGE_KEY ?? "", "hex");
  if (key.length !== 32) throw new Error("Missing field trip storage key");
  return key;
}

function seal(value: unknown, scope: string, revision: number) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), nonce);
  cipher.setAAD(Buffer.from(scope + ":" + revision));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}

function unseal(payload: string, scope: string, revision: number): unknown {
  const data = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(scope + ":" + revision));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}


const COLLECTION = process.env.VERCEL_ENV === "production" ? "privateTuition" : "privateTuitionPreview";
const METHODS = ["현금", "은행", "카드", ""] as const;
const PROFILE_KEYS = ["joinedOn", "guardianName", "guardianPhone", "address", "memo", "fee", "dueDay"] as const;
const SAFE_ID = /^[\w-]{1,120}$/;

function dataKey(kind: string, studentId: string, month?: string) {
  return kind + "_" + (month ? month + "_" : "") + studentId;
}

function read(doc: DocumentSnapshot) {
  const data = doc.data();
  if (!data) return null;
  return unseal(data.payload, doc.id, data.revision) as Record<string, unknown>;
}

function write(id: string, kind: string, value: object, month?: string) {
  return { kind, ...(month ? { month } : {}), revision: 1, payload: seal(value, id, 1) };
}

function jsonObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validateProfile(value: unknown) {
  if (!jsonObject(value)) return null;
  const data: Record<string, string> = {};
  const limits = { joinedOn: 10, guardianName: 100, guardianPhone: 50, address: 500, memo: 3000, fee: 9, dueDay: 2 };
  for (const key of PROFILE_KEYS) {
    const field = value[key];
    if (typeof field !== "string" || field.length > limits[key]) return null;
    data[key] = field.trim();
  }
  if ((data.joinedOn && !/^\d{4}-\d{2}-\d{2}$/.test(data.joinedOn))
    || !/^\d{0,9}$/.test(data.fee)
    || (data.dueDay && !/^(?:[1-9]|[12]\d|3[01])$/.test(data.dueDay))) return null;
  return data;
}

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const { searchParams } = request.nextUrl;
  const student = searchParams.get("student") ?? "";
  const month = searchParams.get("month") ?? "";
  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    if (SAFE_ID.test(student)) {
      const profile = read(await collection.doc(dataKey("profile", student)).get());
      return respond({ profile });
    }
    if (!PERIOD.test(month)) return respond({ error: "invalid_request" }, 400);
    const [profileDocs, monthDocs, oldDocs] = await Promise.all([
      collection.where("kind", "==", "profile").get(),
      collection.where("month", "==", month).get(),
      process.env.VERCEL_ENV === "production" ? db.collection("tuitions").where("month", "==", month).get() : null,
    ]);
    const legacy = new Map<string, DocumentData>();
    for (const doc of oldDocs?.docs ?? []) {
      const value = doc.data();
      if (!SAFE_ID.test(value.studentId ?? "")) continue;
      const previous = legacy.get(value.studentId);
      if (!previous || String(value.updatedAt ?? "") > String(previous.updatedAt ?? "")) legacy.set(value.studentId, value);
    }
    const profiles = Object.fromEntries(profileDocs.docs.map((doc) => {
      const profile = read(doc);
      return [doc.id.slice("profile_".length), { fee: profile?.fee, dueDay: profile?.dueDay }];
    }));
    const payments = Object.fromEntries(monthDocs.docs.map((doc) =>
      [doc.id.slice(("payment_" + month + "_").length), read(doc)]));
    const previous = Object.fromEntries(Array.from(legacy, ([id, value]) => [id, {
      paid: value.isPaid === true, fee: value.amount, dueDate: value.dueDate,
    }]));
    return respond({ profiles, payments, previous });
  } catch (error) {
    console.error("Private tuition read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

export async function PUT(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (!jsonObject(body) || typeof body.studentId !== "string" || !SAFE_ID.test(body.studentId)) {
    return respond({ error: "invalid_request" }, 400);
  }
  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    if (body.kind === "profile") {
      const value = validateProfile(body.profile);
      if (!value) return respond({ error: "invalid_profile" }, 400);
      const id = dataKey("profile", body.studentId);
      await collection.doc(id).set(write(id, "profile", value));
      return respond({ profile: value });
    }
    const month = body.month;
    if (body.kind !== "payment" || typeof month !== "string" || !PERIOD.test(month)) {
      return respond({ error: "invalid_request" }, 400);
    }
    const update: { paid?: boolean; method?: string } = {};
    if (typeof body.paid === "boolean") update.paid = body.paid;
    if (typeof body.method === "string" && METHODS.some((method) => method === body.method)) update.method = body.method;
    if (update.paid === undefined && update.method === undefined) return respond({ error: "invalid_payment" }, 400);
    const id = dataKey("payment", body.studentId, month);
    const doc = collection.doc(id);
    const payment = await db.runTransaction(async (transaction) => {
      const next = { ...read(await transaction.get(doc)), ...update };
      transaction.set(doc, write(id, "payment", next, month));
      return next;
    });
    return respond({ payment });
  } catch (error) {
    console.error("Private tuition write failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}
