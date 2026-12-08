import { NextRequest } from "next/server";
import { enrollmentStatus } from "@/lib/student-profile";
import { TUITION_COLLECTION, read as readTuition } from "@/lib/tuition-storage";
import { getAdminDb } from "@/lib/firebase-admin";
import { authorize, respond } from "@/lib/staff-storage";
import { ACTIVE_EXAM as ACTIVE, EXAM_COLLECTION as COLLECTION, decode, encode, enrollmentProfiles, inactiveStudentIds, readState } from "@/lib/exam-management-storage";
import {
  DEFAULT_PROFILE, DEFAULT_RESULT, PERIOD, RESULTS, STATUSES, examGrade, gradeOrder,
  isColorGrade, nextExamGrade, nextExamMonth, validGrade,
  type ExamHistory, type Profile, type RecordedResult, type Result,
} from "@/lib/exam-management";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STUDENT_ID = /^[\w-]{1,120}$/;

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    const month = request.nextUrl.searchParams.get("history");
    if (month !== null) {
      if (!PERIOD.test(month)) return respond({ error: "invalid_month" }, 400);
      const history = decode<ExamHistory>(await collection.doc(month).get());
      return respond({ history }, history ? 200 : 404);
    }
    const [doc, documents, enrollment] = await Promise.all([
      collection.doc(ACTIVE).get(), collection.listDocuments(), enrollmentProfiles(db).get(),
    ]);
    return respond({
      state: readState(doc),
      inactiveIds: inactiveStudentIds(enrollment.docs),
      revision: doc.data()?.revision ?? 0,
      historyMonths: documents.map((item) => item.id).filter((id) => PERIOD.test(id)).sort().reverse(),
    });
  } catch (error) {
    console.error("Exam management read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function fee(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 9999999;
}

function readProfile(value: unknown): Profile | null {
  if (!object(value) || !STATUSES.some((status) => status === value.status)
    || !text(value.acquiredOn, 10) || !text(value.registeredOn, 10)
    || !text(value.tcon, 100) || !text(value.note, 500)) return null;
  return { status: value.status as Profile["status"], acquiredOn: value.acquiredOn,
    registeredOn: value.registeredOn, tcon: value.tcon.trim(), note: value.note.trim() };
}

function readResult(value: unknown): Result | null {
  if (!object(value) || !RESULTS.some((result) => result === value.result)
    || typeof value.paid !== "boolean" || !text(value.note, 500)) return null;
  return { result: value.result as Result["result"], paid: value.paid, note: value.note.trim() };
}

export async function PUT(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const body: unknown = await request.json().catch(() => null);
  if (!object(body) || typeof body.revision !== "number" || !Number.isSafeInteger(body.revision) || body.revision < 0) {
    return respond({ error: "invalid_request" }, 400);
  }
  try {
    const db = getAdminDb();
    const collection = db.collection(COLLECTION);
    const active = collection.doc(ACTIVE);
    const outcome = await db.runTransaction(async (transaction) => {
      const doc = await transaction.get(active);
      const revision = doc.data()?.revision ?? 0;
      if (revision !== body.revision) return { error: "revision_conflict", status: 409 } as const;
      const state = readState(doc);
      if (body.action === "settings") {
        if (typeof body.month !== "string" || !PERIOD.test(body.month) || !fee(body.colorFee) || !fee(body.blackFee)) {
          return { error: "invalid_settings", status: 400 } as const;
        }
        if (state.settings.month !== body.month && Object.keys(state.results).length) {
          return { error: "finish_current_round", status: 409 } as const;
        }
        if ((await transaction.get(collection.doc(body.month))).exists) {
          return { error: "already_completed", status: 409 } as const;
        }
        state.settings = { month: body.month, colorFee: body.colorFee, blackFee: body.blackFee };
      } else if (body.action === "profile" || body.action === "result") {
        if (typeof body.studentId !== "string" || !STUDENT_ID.test(body.studentId)) {
          return { error: "invalid_student", status: 400 } as const;
        }
        const student = db.collection("students").doc(body.studentId);
        const [original, enrollment] = await Promise.all([
          transaction.get(student),
          transaction.get(db.collection(TUITION_COLLECTION).doc("profile_" + body.studentId)),
        ]);
        if (enrollmentStatus(readTuition(enrollment)?.status) !== "재원") {
          return { error: "inactive_student", status: 409 } as const;
        }
        if (!original.exists) return { error: "invalid_student", status: 400 } as const;
        if (body.action === "profile") {
          const value = readProfile(body.value);
          if (!value) return { error: "invalid_profile", status: 400 } as const;
          if (body.grade !== undefined && !validGrade(body.grade)) return { error: "invalid_grade", status: 400 } as const;
          if (validGrade(body.grade)) {
            const prior = examGrade(state.grades, body.studentId, original.data()?.currentGrade);
            state.grades[body.studentId] = body.grade;
            const previous = state.results[body.studentId];
            if (previous && prior !== body.grade) {
              if (previous.paid || previous.note) state.results[body.studentId] = { ...previous, result: "대기" };
              else delete state.results[body.studentId];
            }
          }
          state.profiles[body.studentId] = value;
        } else {
          const value = readResult(body.value);
          if (!value) return { error: "invalid_result", status: 400 } as const;
          if (value.result === "대기" && !value.paid && !value.note) delete state.results[body.studentId];
          else state.results[body.studentId] = value;
        }
      } else if (body.action === "bulk_pass") {
        const ids = body.ids;
        const group = body.group;
        if (!Array.isArray(ids) || !ids.length || ids.length > 450
          || !ids.every((id) => typeof id === "string" && STUDENT_ID.test(id))
          || (group !== "color" && group !== "black")) return { error: "invalid_request", status: 400 } as const;
        const [students, enrollment] = await Promise.all([
          transaction.getAll(...[...new Set<string>(ids)].map((id) => db.collection("students").doc(id))),
          transaction.get(enrollmentProfiles(db)),
        ]);
        const inactive = new Set(inactiveStudentIds(enrollment.docs));
        for (const student of students) {
          const grade = examGrade(state.grades, student.id, student.data()?.currentGrade);
          const previous = state.results[student.id] ?? DEFAULT_RESULT;
          if (!student.exists || inactive.has(student.id) || !grade || grade === "4품"
            || isColorGrade(grade) !== (group === "color")
            || (state.profiles[student.id] ?? DEFAULT_PROFILE).status !== "정상"
            || previous.result !== "대기") continue;
          state.results[student.id] = { ...previous, result: "합격" };
        }
      } else if (body.action === "complete") {
        if (!object(body.grades)) return { error: "invalid_request", status: 400 } as const;
        const archive = collection.doc(state.settings.month);
        const [existing, students, enrollment] = await Promise.all([
          transaction.get(archive),
          transaction.get(db.collection("students")),
          transaction.get(enrollmentProfiles(db)),
        ]);
        const inactive = new Set(inactiveStudentIds(enrollment.docs));
        if (existing.exists) return { error: "already_completed", status: 409 } as const;
        const rows: RecordedResult[] = [];
        for (const student of students.docs) {
          const value = student.data();
          const grade = examGrade(state.grades, student.id, value.currentGrade);
          if (inactive.has(student.id) || !grade || grade === "4품" || (state.profiles[student.id] ?? DEFAULT_PROFILE).status !== "정상") continue;
          if (body.grades[student.id] !== grade) return { error: "grade_changed", status: 409 } as const;
          rows.push({
            ...(state.results[student.id] ?? DEFAULT_RESULT), id: student.id, name: String(value.name ?? ""),
            grade, next: nextExamGrade(grade),
            fee: isColorGrade(grade) ? state.settings.colorFee : state.settings.blackFee,
          });
        }
        if (rows.length !== Object.keys(body.grades).length) return { error: "grade_changed", status: 409 } as const;
        if (!rows.length || rows.length > 450) return { error: "invalid_roster", status: 400 } as const;
        const history = {
          rows: rows.sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name, "ko")),
          settings: state.settings,
          completedAt: new Date().toISOString(),
        };
        for (const row of rows) {
          state.grades[row.id] = row.result === "합격" && row.next ? row.next : row.grade;
        }
        transaction.create(archive, encode(history, archive.id, 1));
        state.settings = { ...state.settings, month: nextExamMonth(state.settings.month) };
        state.results = {};
      } else {
        return { error: "invalid_action", status: 400 } as const;
      }
      const next = revision + 1;
      transaction.set(active, encode(state, ACTIVE, next));
      return { state, revision: next } as const;
    });
    if ("error" in outcome) return respond({ error: outcome.error }, outcome.status);
    return respond(outcome);
  } catch (error) {
    console.error("Exam management write failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}
