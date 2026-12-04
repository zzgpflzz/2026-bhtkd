import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import type { DocumentData, DocumentSnapshot } from "firebase-admin/firestore";
import { ACTIVE_EXAM, EXAM_COLLECTION, encode as encodeExam, readState as readExamState } from "@/lib/exam-management-storage";
import { DEFAULT_PROFILE as DEFAULT_EXAM_PROFILE } from "@/lib/exam-management";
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

function storageKey() {
  const key = Buffer.from(process.env.TUITION_STORAGE_KEY ?? "", "hex");
  if (key.length !== 32) throw new Error("Missing tuition storage key");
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
  const denied = await authorize(request);
  if (denied) return denied;
  const { searchParams } = request.nextUrl;
  const student = searchParams.get("student") ?? "";
  const month = searchParams.get("month") ?? "";
  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    if (SAFE_ID.test(student)) {
      const [profileDoc, examDoc] = await Promise.all([
        collection.doc(dataKey("profile", student)).get(),
        db.collection(EXAM_COLLECTION).doc(ACTIVE_EXAM).get(),
      ]);
      const profile = read(profileDoc);
      const tcon = readExamState(examDoc).profiles[student]?.tcon ?? "";
      return respond({ profile: profile || tcon ? { ...profile, tcon } : null });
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
      paid: value.isPaid === true, fee: value.amount, dueDate: value.dueDate, paidOn: value.paidDate,
    }]));
    return respond({ profiles, payments, previous });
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
    if (body.kind === "profile") {
      const value = validateProfile(body.profile);
      if (!value) return respond({ error: "invalid_profile" }, 400);
      const studentId = body.studentId;
      const tcon = jsonObject(body.profile) ? body.profile.tcon : undefined;
      if (tcon !== undefined && (typeof tcon !== "string" || tcon.length > 100)) {
        return respond({ error: "invalid_tcon" }, 400);
      }
      const id = dataKey("profile", studentId);
      const profileDoc = collection.doc(id);
      if (typeof tcon !== "string") {
        await profileDoc.set(write(id, "profile", value));
        return respond({ profile: value });
      }
      const cleaned = tcon.trim();
      const examDoc = db.collection(EXAM_COLLECTION).doc(ACTIVE_EXAM);
      await db.runTransaction(async (transaction) => {
        const saved = await transaction.get(examDoc);
        const state = readExamState(saved);
        const profile = state.profiles[studentId] ?? DEFAULT_EXAM_PROFILE;
        if (profile.tcon !== cleaned) {
          state.profiles[studentId] = { ...profile, tcon: cleaned };
          const revision = (saved.data()?.revision ?? 0) + 1;
          transaction.set(examDoc, encodeExam(state, ACTIVE_EXAM, revision));
        }
        transaction.set(profileDoc, write(id, "profile", value));
      });
      return respond({ profile: { ...value, tcon: cleaned } });
    }
    const month = body.month;
    if (body.kind !== "payment" || typeof month !== "string" || !PERIOD.test(month)) {
      return respond({ error: "invalid_request" }, 400);
    }
    const update: { paid?: boolean; method?: string; paidOn?: string } = {};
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
