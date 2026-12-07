import { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { authorize, respond } from "@/lib/staff-storage";
import { TUITION_COLLECTION, read, write } from "@/lib/tuition-storage";
import { ACTIVE_EXAM, EXAM_COLLECTION, encode as encodeExam, readState as readExam } from "@/lib/exam-management-storage";
import { DEFAULT_PROFILE as DEFAULT_EXAM_PROFILE, validGrade } from "@/lib/exam-management";
import { EMPTY_STUDENT_PROFILE, ENROLLMENT_STATUSES, enrollmentStatus, STUDENT_PROFILE_FIELDS, type StudentProfile } from "@/lib/student-profile";
import type { Student } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID = /^[\w-]{1,120}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseStudent(value: unknown): Student | null {
  if (!object(value) || typeof value.id !== "string" || !ID.test(value.id)
    || typeof value.name !== "string" || !value.name.trim() || value.name.length > 100
    || typeof value.birthDate !== "string" || !DATE.test(value.birthDate)) return null;

  const student: Student = { id: value.id, name: value.name.trim(), birthDate: value.birthDate };
  for (const key of ["photoUrl", "googleLink"] as const) {
    const field = value[key];
    if (field !== undefined) {
      if (typeof field !== "string" || field.length > (key === "photoUrl" ? 800000 : 2000)) return null;
      student[key] = field;
    }
  }
  for (const key of ["hasBlackBelt", "isColorBelt", "isEnglishName"] as const) {
    const field = value[key];
    if (field !== undefined) {
      if (typeof field !== "boolean") return null;
      student[key] = field;
    }
  }
  if (value.currentGrade !== undefined) {
    if (!validGrade(value.currentGrade)) return null;
    student.currentGrade = value.currentGrade;
  }
  return student;
}

function parseProfile(value: unknown): StudentProfile | null {
  if (!object(value)) return null;
  const profile = { ...EMPTY_STUDENT_PROFILE };
  if (value.status !== undefined && !ENROLLMENT_STATUSES.some((status) => status === value.status)) return null;
  profile.status = enrollmentStatus(value.status);
  for (const { key, maxLength } of STUDENT_PROFILE_FIELDS) {
    const field = value[key];
    if (typeof field !== "string" || field.length > maxLength) return null;
    profile[key] = field.trim();
  }
  if ((profile.joinedOn && !DATE.test(profile.joinedOn))
    || !/^\d{0,9}$/.test(profile.fee)
    || (profile.dueDay && !/^(?:[1-9]|[12]\d|3[01])$/.test(profile.dueDay))) return null;
  return profile;
}

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  const id = request.nextUrl.searchParams.get("student") ?? "";
  const list = request.nextUrl.searchParams.get("index") === "1";
  if (!list && !ID.test(id)) return respond({ error: "invalid_student" }, 400);
  try {
    const db = getAdminDb();
    if (list) {
      const documents = await db.collection(TUITION_COLLECTION).where("kind", "==", "profile").get();
      const profiles = Object.fromEntries(documents.docs.map((doc) => {
        const profile = read(doc);
        return [doc.id.slice("profile_".length), {
          status: enrollmentStatus(profile?.status),
          guardianName: typeof profile?.guardianName === "string" ? profile.guardianName : "",
          joinedOn: typeof profile?.joinedOn === "string" && DATE.test(profile.joinedOn) ? profile.joinedOn : "",
        }];
      }));
      return respond({ profiles });
    }
    const [profileDoc, examDoc] = await Promise.all([
      db.collection(TUITION_COLLECTION).doc("profile_" + id).get(),
      db.collection(EXAM_COLLECTION).doc(ACTIVE_EXAM).get(),
    ]);
    const profile = read(profileDoc);
    const tcon = readExam(examDoc).profiles[id]?.tcon ?? "";
    return respond({ profile: { ...EMPTY_STUDENT_PROFILE, ...profile, status: enrollmentStatus(profile?.status), tcon } });
  } catch (error) {
    console.error("Student profile read failed", error);
    return respond({ error: "read_failed" }, 500);
  }
}

export async function PUT(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;
  if (process.env.VERCEL_ENV === "preview") return respond({ error: "preview_read_only" }, 403);
  const body = await request.json().catch(() => null);
  const student = parseStudent(body?.student);
  const privateProfile = parseProfile(body?.profile);
  if (!student || !privateProfile) return respond({ error: "invalid_student_profile" }, 400);

  try {
    const db = getAdminDb();
    const studentDoc = db.collection("students").doc(student.id);
    const profileDoc = db.collection(TUITION_COLLECTION).doc("profile_" + student.id);
    const examDoc = db.collection(EXAM_COLLECTION).doc(ACTIVE_EXAM);
    const { tcon, ...profile } = privateProfile;
    const requestedStatus = body?.profile?.status;
    const status = await db.runTransaction(async (transaction) => {
      const saved = await transaction.get(examDoc);
      const previousProfile = requestedStatus === undefined ? read(await transaction.get(profileDoc)) : null;
      const status = requestedStatus === undefined ? enrollmentStatus(previousProfile?.status) : profile.status;
      const state = readExam(saved);
      const examProfile = state.profiles[student.id] ?? DEFAULT_EXAM_PROFILE;
      if (examProfile.tcon !== tcon) {
        state.profiles[student.id] = { ...examProfile, tcon };
        const revision = (saved.data()?.revision ?? 0) + 1;
        transaction.set(examDoc, encodeExam(state, ACTIVE_EXAM, revision));
      }
      transaction.set(studentDoc, student, { merge: true });
      transaction.set(profileDoc, write(profileDoc.id, "profile", { ...profile, status }));
      return status;
    });
    return respond({ student, profile: { ...privateProfile, status } });
  } catch (error) {
    console.error("Student profile save failed", error);
    return respond({ error: "write_failed" }, 500);
  }
}
