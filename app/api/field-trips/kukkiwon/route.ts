import { NextRequest } from "next/server";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { authorize, respond, seal, unseal } from "@/lib/staff-storage";
import { examGrade, isKukkiwonCandidate } from "@/lib/exam-management";
import { ACTIVE_EXAM, EXAM_COLLECTION, enrollmentProfiles, inactiveStudentIds, readState } from "@/lib/exam-management-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLLECTION = process.env.VERCEL_ENV === "production" ? "kukkiwonRounds" : "kukkiwonRoundsPreview";
const PERIOD = /^\d{4}-(02|04|06|08|10|12)$/;
const ID = /^[a-zA-Z0-9_-]{1,120}$/;
const MAX_STUDENTS = 450;

type Entry = {
  id: string;
  name: string;
  birthDate: string;
  photoChecked: boolean;
  feePaid: boolean;
};

type Change =
  | { action: "add"; ids: string[] }
  | { action: "import-candidates" }
  | { action: "check"; id: string; field: "photoChecked" | "feePaid"; value: boolean }
  | { action: "remove"; id: string };

function validId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function parseChange(value: unknown): Change | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.action === "add" && Array.isArray(body.ids)
    && body.ids.length > 0 && body.ids.length <= MAX_STUDENTS && body.ids.every(validId)) {
    return { action: "add", ids: [...new Set<string>(body.ids)] };
  }
  if (body.action === "import-candidates") return { action: "import-candidates" };
  if (!validId(body.id)) return null;
  if (body.action === "remove") return { action: "remove", id: body.id };
  if (body.action === "check" && (body.field === "photoChecked" || body.field === "feePaid")
    && typeof body.value === "boolean") {
    return { action: "check", id: body.id, field: body.field, value: body.value };
  }
  return null;
}

function readEntries(doc: DocumentSnapshot) {
  const data = doc.data();
  if (!data) return { entries: [] as Entry[], revision: 0 };
  return { entries: unseal(data.payload, COLLECTION + ":" + doc.id, data.revision) as Entry[], revision: data.revision };
}

function linkedEntries(entries: Entry[], examDoc: DocumentSnapshot) {
  if (!entries.length) return [];
  const profiles = readState(examDoc).profiles;
  return entries.map((entry) => ({ ...entry, tcon: profiles[entry.id]?.tcon ?? "" }));
}

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const month = request.nextUrl.searchParams.get("month") ?? "";
  if (!PERIOD.test(month)) return respond({ error: "invalid_month" }, 400);
  try {
    const db = getAdminDb();
    const [round, exam] = await Promise.all([
      db.collection(COLLECTION).doc(month).get(),
      db.collection(EXAM_COLLECTION).doc(ACTIVE_EXAM).get(),
    ]);
    return respond({ entries: linkedEntries(readEntries(round).entries, exam) });
  } catch (error) {
    console.error("Kukkiwon roster read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

export async function PUT(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const month = request.nextUrl.searchParams.get("month") ?? "";
  const change = parseChange(await request.json().catch(() => null));
  if (!PERIOD.test(month) || !change) return respond({ error: "invalid_request" }, 400);
  try {
    const db = getAdminDb();
    const round = db.collection(COLLECTION).doc(month);
    const exam = db.collection(EXAM_COLLECTION).doc(ACTIVE_EXAM);
    const result = await db.runTransaction(async (transaction) => {
      const [roundDoc, examDoc] = await Promise.all([transaction.get(round), transaction.get(exam)]);
      const saved = readEntries(roundDoc);
      let entries = saved.entries;

      let imported = undefined as { added: number; total: number } | undefined;
      if (change.action === "add" || change.action === "import-candidates") {
        const enrolled = new Set(entries.map((entry) => entry.id));
        const roster = db.collection("students");
        let docs: DocumentSnapshot[];
        if (change.action === "import-candidates") {
          const { grades, profiles } = readState(examDoc);
          const [students, enrollment] = await Promise.all([
            transaction.get(roster), transaction.get(enrollmentProfiles(db)),
          ]);
          const inactive = new Set(inactiveStudentIds(enrollment.docs));
          const candidates = students.docs.filter((doc) =>
            !inactive.has(doc.id) && isKukkiwonCandidate(examGrade(grades, doc.id, doc.data().currentGrade), profiles[doc.id]));
          docs = candidates.filter((doc) => !enrolled.has(doc.id));
          imported = { added: docs.length, total: candidates.length };
        } else {
          const ids = change.ids.filter((id) => !enrolled.has(id));
          docs = ids.length ? await transaction.getAll(...ids.map((id) => roster.doc(id))) : [];
          if (docs.some((doc) => !doc.exists)) return { error: "student_missing", status: 409 } as const;
        }

        if (entries.length + docs.length > MAX_STUDENTS) return { error: "too_many", status: 400 } as const;
        entries = [...entries, ...docs.map((doc) => {
          const student = doc.data();
          return {
            id: doc.id,
            name: String(student?.name ?? "").slice(0, 100),
            birthDate: String(student?.birthDate ?? "").slice(0, 24),
            photoChecked: false,
            feePaid: false,
          };
        })];
      } else if (change.action === "check") {
        if (!entries.some((entry) => entry.id === change.id)) return { error: "entry_missing", status: 409 } as const;
        entries = entries.map((entry) => entry.id === change.id ? { ...entry, [change.field]: change.value } : entry);
      } else {
        entries = entries.filter((entry) => entry.id !== change.id);
      }

      const revision = saved.revision + 1;
      const linked = linkedEntries(entries, examDoc);
      transaction.set(round, { revision, payload: seal(entries, COLLECTION + ":" + month, revision) });
      return { entries: linked, ...(imported ? { imported } : {}) } as const;
    });
    if ("error" in result) return respond({ error: result.error }, result.status);
    return respond(result);
  } catch (error) {
    console.error("Kukkiwon roster save failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}
