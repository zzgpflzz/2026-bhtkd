import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { DocumentSnapshot } from "firebase-admin/firestore";

export const TUITION_COLLECTION = process.env.VERCEL_ENV === "production" ? "privateTuition" : "privateTuitionPreview";

export function storageKey() {
  const key = Buffer.from(process.env.TUITION_STORAGE_KEY ?? "", "hex");
  if (key.length !== 32) throw new Error("Missing tuition storage key");
  return key;
}

export function seal(value: unknown, scope: string, revision: number) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), nonce);
  cipher.setAAD(Buffer.from(scope + ":" + revision));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}

export function unseal(payload: string, scope: string, revision: number): unknown {
  const data = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(scope + ":" + revision));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}


export function read(doc: DocumentSnapshot) {
  const data = doc.data();
  if (!data) return null;
  return unseal(data.payload, doc.id, data.revision) as Record<string, unknown>;
}

export function write(id: string, kind: string, value: object, month?: string) {
  return { kind, ...(month ? { month } : {}), revision: 1, payload: seal(value, id, 1) };
}

