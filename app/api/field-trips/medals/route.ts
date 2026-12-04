import { NextRequest } from "next/server";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { authorize, respond, seal, unseal } from "@/lib/staff-storage";
import { applyMedalChange, MONTH, STUDENT_ID, type Medal, type MedalBook, type MedalChange } from "@/lib/medal-awards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLLECTION = process.env.VERCEL_ENV === "production" ? "medalAwards" : "medalAwardsPreview";
const RECORD = "ledger";
const SCOPE = COLLECTION + ":" + RECORD;
const MAX_BYTES = 680000;

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,120}$/.test(value);
}

function validStudent(value: unknown): value is string {
  return typeof value === "string" && STUDENT_ID.test(value) && value !== "__proto__";
}

function month(value: unknown): value is string {
  return typeof value === "string" && (value === "" || MONTH.test(value));
}

function parseMedal(value: unknown): Medal | null {
  if (!object(value) || !validId(value.id) || !month(value.month)
    || typeof value.title !== "string" || !value.title.trim() || value.title.length > 80
    || typeof value.subject !== "string" || value.subject.length > 80) return null;
  return { id: value.id, month: value.month, title: value.title.trim(), subject: value.subject.trim() };
}

function parseChange(value: unknown): MedalChange | null {
  if (!object(value)) return null;
  const { action, studentId } = value;
  if (action === "import") {
    if (!Array.isArray(value.rows) || value.rows.length === 0 || value.rows.length > 400) return null;
    const rows: { studentId: string; medal: Medal }[] = [];
    for (const row of value.rows) {
      if (!object(row) || !validStudent(row.studentId)) return null;
      const medal = parseMedal(row.medal);
      if (!medal || !medal.id.startsWith("xls-")) return null;
      rows.push({ studentId: row.studentId, medal });
    }
    return { action, rows };
  }
  if (!validStudent(studentId)) return null;
  if (action === "medal") {
    const medal = parseMedal(value.medal);
    return medal ? { action, studentId, medal } : null;
  }
  if (action === "trophy" && object(value.trophy) && validId(value.trophy.id) && month(value.trophy.month)) {
    return { action, studentId, trophy: { id: value.trophy.id, month: value.trophy.month } };
  }
  if ((action === "remove-medal" || action === "remove-trophy") && validId(value.id)) return { action, studentId, id: value.id };
  return null;
}

function readBook(doc: DocumentSnapshot): { book: MedalBook; revision: number } {
  const data = doc.data();
  if (!data) return { book: {}, revision: 0 };
  return { book: unseal(data.payload, SCOPE, data.revision) as MedalBook, revision: data.revision };
}

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  try {
    return respond(readBook(await getAdminDb().collection(COLLECTION).doc(RECORD).get()));
  } catch (error) {
    console.error("Medal awards read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

export async function PUT(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BYTES) return respond({ error: "too_large" }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return respond({ error: "invalid_request" }, 400); }
  if (!object(body) || typeof body.revision !== "number" || !Number.isSafeInteger(body.revision)) {
    return respond({ error: "invalid_request" }, 400);
  }
  const change = parseChange(body.change);
  if (!change) return respond({ error: "invalid_request" }, 400);
  try {
    const db = getAdminDb();
    const doc = db.collection(COLLECTION).doc(RECORD);
    const outcome = await db.runTransaction(async (transaction) => {
      const saved = readBook(await transaction.get(doc));
      if (saved.revision !== body.revision) return { error: "revision_conflict", status: 409 } as const;
      const studentIds = change.action === "import" ? [...new Set(change.rows.map((row) => row.studentId))] : [change.studentId];
      const students = await transaction.getAll(...studentIds.map((id) => db.collection("students").doc(id)));
      if (students.some((student) => !student.exists)) return { error: "invalid_student", status: 400 } as const;
      let book: MedalBook;
      try {
        book = applyMedalChange(saved.book, change);
      } catch (error) {
        if (error instanceof Error && ["trophy_limit", "trophy_in_use"].includes(error.message)) {
          return { error: error.message, status: 409 } as const;
        }
        throw error;
      }
      if (Buffer.byteLength(JSON.stringify(book), "utf8") > MAX_BYTES) return { error: "too_large", status: 413 } as const;
      const revision = saved.revision + 1;
      transaction.set(doc, { revision, payload: seal(book, SCOPE, revision) });
      return { book, revision } as const;
    });
    if ("error" in outcome) return respond({ error: outcome.error }, outcome.status);
    return respond(outcome);
  } catch (error) {
    console.error("Medal awards save failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}
