import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const COOKIE = "bhtkd-staff-admin-session";
export const SESSION_SECONDS = 8 * 60 * 60;

export function respond(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function authorize(request: NextRequest) {
  const secret = process.env.FIELD_TRIPS_ADMIN_PASSWORD;
  if (!secret || secret.length < 20) return respond({ error: "setup_required" }, 503);
  const [expires, signature] = (request.cookies.get(COOKIE)?.value ?? "").split(".");
  if (!signature || !(Number(expires) > Date.now()) || !equal(sign(expires, secret), signature)) {
    return respond({ error: "login_required" }, 401);
  }
}

export function sessionCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/field-trips",
    maxAge,
  });
}

function storageKey() {
  const key = Buffer.from(process.env.FIELD_TRIPS_STORAGE_KEY ?? "", "hex");
  if (key.length !== 32) throw new Error("Missing field trip storage key");
  return key;
}

export function seal(events: unknown, month: string, revision: number) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), nonce);
  cipher.setAAD(Buffer.from(month + ":" + revision));
  const data = Buffer.concat([cipher.update(JSON.stringify(events), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}

export function unseal(payload: string, month: string, revision: number): unknown {
  const data = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(month + ":" + revision));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}

