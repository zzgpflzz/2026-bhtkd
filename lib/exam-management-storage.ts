import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { TUITION_COLLECTION, read as readTuition } from "./tuition-storage";
import { enrollmentStatus } from "./student-profile";
import { seal, unseal } from "./staff-storage";
import { initialExamState, type ExamHistory, type ExamState } from "./exam-management";

export const EXAM_COLLECTION = process.env.VERCEL_ENV === "production" ? "examManagement" : "examManagementPreview";
export const ACTIVE_EXAM = "active";

export function decode<T>(doc: DocumentSnapshot) {
  const data = doc.data();
  return data ? unseal(data.payload, EXAM_COLLECTION + ":" + doc.id, data.revision) as T : null;
}

export function readState(doc: DocumentSnapshot): ExamState {
  const saved = decode<ExamState>(doc);
  return saved ? { ...saved, grades: saved.grades ?? {} } : initialExamState();
}

export function encode(value: ExamState | ExamHistory, id: string, revision: number) {
  return { revision, payload: seal(value, EXAM_COLLECTION + ":" + id, revision) };
}


export function enrollmentProfiles(db: Firestore) {
  return db.collection(TUITION_COLLECTION).where("kind", "==", "profile");
}

export function inactiveStudentIds(documents: DocumentSnapshot[]) {
  return documents.filter((doc) => doc.id.startsWith("profile_") &&
    enrollmentStatus(readTuition(doc)?.status) !== "재원").map((doc) => doc.id.slice("profile_".length));
}
