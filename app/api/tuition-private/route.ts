import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import type { DocumentData, DocumentSnapshot } from "firebase-admin/firestore";
import { TUITION_COLLECTION as COLLECTION, storageKey, seal, unseal, read, write } from "@/lib/tuition-storage";
import { enrollmentStatus } from "@/lib/student-profile";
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

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const LOCK_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const CREDENTIAL_ID = "_access";
const derivePassword = promisify(scrypt);

type AccessState = {
  salt?: string;
  hash?: string;
  failures: number;
  expires: number;
};

function configured() {
  return !!process.env.TUITION_ADMIN_PASSWORD && /^[a-f0-9]{64}$/i.test(process.env.TUITION_STORAGE_KEY ?? "");
}

function readAccess(doc: DocumentSnapshot): AccessState {
  const saved = doc.data();
  if (!saved) return { failures: 0, expires: 0 };
  return unseal(saved.payload, CREDENTIAL_ID, 1) as AccessState;
}

function sessionSignature(expires: string, access: AccessState) {
  const version = access.salt ?? process.env.TUITION_ADMIN_PASSWORD ?? "";
  return sign("session:" + expires + ":" + version, storageKey().toString("hex"));
}

function hasSession(request: NextRequest, access: AccessState) {
  const [expires, signature] = (request.cookies.get(COOKIE)?.value ?? "").split(".");
  return !!signature && Number(expires) > Date.now() && equal(sessionSignature(expires, access), signature);
}

async function authorize(request: NextRequest) {
  if (!configured()) return respond({ error: "setup_required" }, 503);
  if (!request.cookies.has(COOKIE)) return respond({ error: "login_required" }, 401);
  try {
    const access = readAccess(await getAdminDb().collection(COLLECTION).doc(CREDENTIAL_ID).get());
    if (!hasSession(request, access)) return respond({ error: "login_required" }, 401);
  } catch (error) {
    console.error("Tuition session verification failed", error);
    return respond({ error: "auth_unavailable" }, 503);
  }
}

async function hashPassword(password: string, salt: string) {
  const peppered = sign(password, storageKey().toString("hex"));
  return (await derivePassword(peppered, salt, 64) as Buffer).toString("hex");
}

async function matchesPassword(password: string, access: AccessState) {
  if (access.hash && access.salt) {
    return equal(await hashPassword(password, access.salt), access.hash);
  }
  const initial = process.env.TUITION_ADMIN_PASSWORD ?? "";
  return equal(sign("initial-login", password), sign("initial-login", initial));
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
  const body = await request.json().catch(() => null);
  if (body?.action === "logout") {
    const response = respond({ ok: true });
    sessionCookie(response, "", 0);
    return response;
  }
  if (!configured()) return respond({ error: "setup_required" }, 503);
  const password = body?.password;
  const changing = body?.action === "change_password";
  const nextPassword = body?.newPassword;
  if (typeof password !== "string" || !password || password.length > 512) {
    return respond({ error: "invalid_password" }, 400);
  }
  if (changing && (typeof nextPassword !== "string" || nextPassword.length < MIN_PASSWORD_LENGTH
    || nextPassword.length > MAX_PASSWORD_LENGTH || nextPassword !== nextPassword.trim()
    || nextPassword === password)) {
    return respond({ error: "invalid_new_password" }, 400);
  }

  try {
    const db = getAdminDb();
    const doc = db.collection(COLLECTION).doc(CREDENTIAL_ID);
    const result = await db.runTransaction(async (transaction) => {
      const access = readAccess(await transaction.get(doc));
      if (changing && !hasSession(request, access)) return { error: "login_required", status: 401 } as const;
      const now = Date.now();
      const failures = access.expires > now ? access.failures : 0;
      if (failures >= MAX_ATTEMPTS) return { error: "locked", status: 429 } as const;
      const save = (value: AccessState) => transaction.set(doc, { revision: 1, payload: seal(value, CREDENTIAL_ID, 1) });
      if (!await matchesPassword(password, access)) {
        save({ ...access, failures: failures + 1, expires: failures ? access.expires : now + LOCK_MS });
        return failures + 1 >= MAX_ATTEMPTS
          ? { error: "locked", status: 429 } as const
          : { error: "invalid_password", status: 401 } as const;
      }
      const updated = { ...access, failures: 0, expires: 0 };
      if (changing) {
        updated.salt = randomBytes(16).toString("hex");
        updated.hash = await hashPassword(nextPassword, updated.salt);
        save(updated);
      } else if (access.failures) {
        save(updated);
      }
      return { access: updated } as const;
    });
    if ("error" in result) return respond({ error: result.error }, result.status);
    const expires = String(Date.now() + SESSION_SECONDS * 1000);
    const response = respond({ ok: true });
    sessionCookie(response, expires + "." + sessionSignature(expires, result.access), SESSION_SECONDS);
    return response;
  } catch (error) {
    console.error("Tuition authentication failed", error);
    return respond({ error: "auth_unavailable" }, 503);
  }
}

const METHODS = ["현금", "은행", "카드", ""] as const;
const MANUAL_ID = /^manual-[0-9a-f-]{36}$/;
const SAFE_ID = /^[\w-]{1,120}$/;

function dataKey(kind: string, studentId: string, month?: string) {
  return kind + "_" + (month ? month + "_" : "") + studentId;
}

function jsonObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function manualChargesForMonth(docs: DocumentSnapshot[], month: string) {
  const latest = new Map<string, DocumentSnapshot>();
  const ended = new Set<string>();
  for (const doc of docs) {
    const effectiveMonth = doc.get("month");
    if (typeof effectiveMonth !== "string" || !PERIOD.test(effectiveMonth) || effectiveMonth > month) continue;
    const key = doc.id.slice(("manual_" + effectiveMonth + "_").length);
    const isEnd = key.endsWith("_end");
    const id = isEnd ? key.slice(0, -"_end".length) : key;
    if (!MANUAL_ID.test(id)) continue;
    if (isEnd) {
      ended.add(id);
      continue;
    }
    const previous = latest.get(id);
    if (!previous || previous.get("month") < effectiveMonth) latest.set(id, doc);
  }

  return Object.fromEntries(Array.from(latest).flatMap(([id, doc]) => {
    if (ended.has(id)) return [];
    const charge = read(doc);
    return charge && charge.removed !== true ? [[id, charge]] : [];
  }));
}

async function paymentHistory(studentId: string) {
  const db = getAdminDb();
  const collection = db.collection(COLLECTION);
  const isManual = MANUAL_ID.test(studentId);
  const [paymentDocs, manualDocs, legacyDocs] = await Promise.all([
    collection.where("kind", "==", "payment").select("month").get(),
    isManual ? collection.where("kind", "==", "manual").get() : null,
    process.env.VERCEL_ENV === "production" ? db.collection("tuitions").where("studentId", "==", studentId).get() : null,
  ]);

  const legacyByMonth = new Map<string, DocumentData>();
  for (const doc of legacyDocs?.docs ?? []) {
    const value = doc.data();
    if (typeof value.month !== "string" || !PERIOD.test(value.month)) continue;
    const previous = legacyByMonth.get(value.month);
    if (!previous || String(value.updatedAt ?? "") > String(previous.updatedAt ?? "")) {
      legacyByMonth.set(value.month, value);
    }
  }

  const paymentsByMonth = new Map<string, Record<string, unknown>>();
  const matchingPayments = paymentDocs.docs.filter((doc) => {
    const month = doc.get("month");
    return typeof month === "string" && PERIOD.test(month) && doc.id === dataKey("payment", studentId, month);
  });
  const records = matchingPayments.length ? await db.getAll(...matchingPayments.map((doc) => doc.ref)) : [];
  for (const doc of records) {
    const month = doc.get("month") as string;
    const payment = read(doc);
    if (payment) paymentsByMonth.set(month, payment);
  }

  const months = new Set([...legacyByMonth.keys(), ...paymentsByMonth.keys()]);
  const manualVersions = (manualDocs?.docs ?? []).filter((doc) => {
    const month = doc.get("month");
    return typeof month === "string" && PERIOD.test(month)
      && (doc.id === dataKey("manual", studentId, month) || doc.id === dataKey("manual", studentId, month) + "_end");
  });
  for (const doc of manualVersions) {
    const month = doc.get("month") as string;
    if (manualChargesForMonth(manualVersions, month)[studentId]) months.add(month);
  }

  return [...months].sort().reverse().map((month) => {
    const payment = paymentsByMonth.get(month);
    const legacy = legacyByMonth.get(month);
    const paid = payment?.paid ?? legacy?.isPaid === true;
    const manualFee = manualChargesForMonth(manualVersions, month)[studentId]?.fee;
    const rawAmount = payment?.amount ?? payment?.recordedAmount ?? legacy?.amount ?? manualFee;
    const amount = typeof rawAmount === "number" || (typeof rawAmount === "string" && rawAmount.trim())
      ? Number(rawAmount) : NaN;
    const paidOn = paid ? payment?.paidOn ?? legacy?.paidDate : null;
    const method = payment?.method ?? legacy?.method ?? legacy?.paymentMethod;
    return {
      month, paid: paid === true, paidOn: typeof paidOn === "string" ? paidOn : "",
      amount: Number.isFinite(amount) ? amount : null,
      method: typeof method === "string" ? method : "",
    };
  });
}

export async function GET(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  const { searchParams } = request.nextUrl;
  const month = searchParams.get("month") ?? "";
  try {
    const historyId = searchParams.get("history");
    if (historyId !== null) {
      if (!SAFE_ID.test(historyId)) return respond({ error: "invalid_request" }, 400);
      return respond({ history: await paymentHistory(historyId) });
    }
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    if (!PERIOD.test(month)) return respond({ error: "invalid_request" }, 400);
    const [profileDocs, monthDocs, manualDocs, oldDocs] = await Promise.all([
      collection.where("kind", "==", "profile").get(),
      collection.where("month", "==", month).get(),
      collection.where("kind", "==", "manual").get(),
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
      return [doc.id.slice("profile_".length), { fee: profile?.fee, dueDay: profile?.dueDay, status: enrollmentStatus(profile?.status) }];
    }));
    const payments = Object.fromEntries(monthDocs.docs
      .filter((doc) => doc.data().kind === "payment")
      .map((doc) => [doc.id.slice(("payment_" + month + "_").length), read(doc)]));
    const manual = manualChargesForMonth(manualDocs.docs, month);
    const previous = Object.fromEntries(Array.from(legacy, ([id, value]) => [id, {
      paid: value.isPaid === true, fee: value.amount, dueDate: value.dueDate, paidOn: value.paidDate,
    }]));
    return respond({ profiles, payments, previous, manual });
  } catch (error) {
    console.error("Private tuition read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

export async function PUT(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (!jsonObject(body) || typeof body.studentId !== "string" || !SAFE_ID.test(body.studentId)) {
    return respond({ error: "invalid_request" }, 400);
  }
  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    const month = body.month;
    if (typeof month !== "string" || !PERIOD.test(month)) {
      return respond({ error: "invalid_request" }, 400);
    }
    if (body.kind === "manual") {
      if (!MANUAL_ID.test(body.studentId) || typeof body.name !== "string"
        || !body.name.trim() || body.name.length > 100 || typeof body.fee !== "string"
        || !/^\d{1,9}$/.test(body.fee) || typeof body.dueDay !== "string"
        || (body.dueDay && !/^(?:[1-9]|[12]\d|3[01])$/.test(body.dueDay))) {
        return respond({ error: "invalid_manual" }, 400);
      }
      const manual = { name: body.name.trim(), fee: body.fee, dueDay: body.dueDay };
      const id = dataKey("manual", body.studentId, month);
      await collection.doc(id).set(write(id, "manual", manual, month));
      return respond({ manual });
    }
    if (body.kind !== "payment") return respond({ error: "invalid_request" }, 400);
    const update: { paid?: boolean; method?: string; paidOn?: string; amount?: number } = {};
    if (body.amount !== undefined) {
      if (typeof body.amount !== "number" || !Number.isInteger(body.amount) || body.amount < 0 || body.amount > 999999999) {
        return respond({ error: "invalid_amount" }, 400);
      }
      update.amount = body.amount;
    }
    if (typeof body.paid === "boolean") update.paid = body.paid;
    if (typeof body.method === "string" && METHODS.some((method) => method === body.method)) update.method = body.method;
    if (body.paidOn !== undefined) {
      if (typeof body.paidOn !== "string") return respond({ error: "invalid_payment_date" }, 400);
      if (body.paidOn) {
        const date = new Date(body.paidOn + "T00:00:00Z");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.paidOn) || !Number.isFinite(date.getTime())
          || date.toISOString().slice(0, 10) !== body.paidOn) {
          return respond({ error: "invalid_payment_date" }, 400);
        }
      }
      update.paidOn = body.paidOn;
    }
    if (update.paid === false) update.paidOn = "";
    if (Object.keys(update).length === 0) return respond({ error: "invalid_payment" }, 400);
    const studentId = body.studentId;
    const id = dataKey("payment", studentId, month);
    const doc = collection.doc(id);
    const payment = await db.runTransaction(async (transaction) => {
      let baseFee: unknown;
      if (MANUAL_ID.test(studentId)) {
        const manualDocs = await transaction.get(collection.where("kind", "==", "manual"));
        const manual = manualChargesForMonth(manualDocs.docs, month)[studentId];
        if (!manual) return null;
        baseFee = manual.fee;
      } else if (update.paid === true) {
        const profile = await transaction.get(collection.doc(dataKey("profile", studentId)));
        baseFee = read(profile)?.fee;
      }
      const current = read(await transaction.get(doc));
      const feeSnapshot = typeof baseFee === "string" && /^\d{1,9}$/.test(baseFee)
        ? { recordedAmount: Number(baseFee) } : {};
      const next = { ...current, ...(update.paid === true ? feeSnapshot : {}), ...update };
      transaction.set(doc, write(id, "payment", next, month));
      return next;
    });
    if (!payment) return respond({ error: "entry_missing" }, 404);
    return respond({ payment });
  } catch (error) {
    console.error("Private tuition write failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (!jsonObject(body) || typeof body.studentId !== "string" || !MANUAL_ID.test(body.studentId)
    || typeof body.month !== "string" || !PERIOD.test(body.month)) {
    return respond({ error: "invalid_request" }, 400);
  }

  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    const endId = dataKey("manual", body.studentId, body.month) + "_end";
    await collection.doc(endId).set(write(endId, "manual", { removed: true }, body.month));
    return respond({ ended: true });
  } catch (error) {
    console.error("Manual tuition delete failed", error);
    return respond({ error: "delete_failed" }, 500);
  }
}
