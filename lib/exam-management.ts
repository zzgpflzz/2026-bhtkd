import { GRADES, GRADES_BY_CATEGORY, type Grade } from "./types";

export const STATUSES = ["정상", "휴관", "퇴관", "보류"] as const;
export const RESULTS = ["대기", "합격", "불합격", "미심사"] as const;
export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
export const KUKKIWON = new Set<Grade>(["1급", "1품 12급", "2품 24급", "3품 36급"]);
const BELTS = ["흰띠", "노란띠", "초록띠", "파란띠", "밤띠", "보라띠", "주황띠", "빨강2급", "국기원띠"];

export type Profile = {
  status: typeof STATUSES[number];
  acquiredOn: string;
  registeredOn: string;
  tcon: string;
  note: string;
};
export type Result = { result: typeof RESULTS[number]; paid: boolean; note: string };
export type Settings = { month: string; colorFee: number; blackFee: number };
export type ExamState = { settings: Settings; profiles: Record<string, Profile>; results: Record<string, Result>; grades: Record<string, Grade> };
export type RecordedResult = Result & {
  id: string; name: string; grade: Grade; next: Grade | null; fee: number;
};
export type ExamHistory = { settings: Settings; rows: RecordedResult[]; completedAt: string };

export const DEFAULT_PROFILE: Profile = { status: "정상", acquiredOn: "", registeredOn: "", tcon: "", note: "" };
export const DEFAULT_RESULT: Result = { result: "대기", paid: false, note: "" };

export function validGrade(value: unknown): value is Grade {
  return typeof value === "string" && GRADES.includes(value as Grade);
}

export function examGrade(grades: ExamState["grades"], studentId: string, studentGrade: unknown): Grade | undefined {
  if (Object.prototype.hasOwnProperty.call(grades, studentId)) return grades[studentId];
  return validGrade(studentGrade) ? studentGrade : undefined;
}

export function isColorGrade(grade: Grade) {
  return GRADES_BY_CATEGORY.유급.includes(grade);
}

export function isKukkiwonCandidate(grade: Grade | undefined, profile?: Profile) {
  return !!grade && KUKKIWON.has(grade) && (profile?.status ?? DEFAULT_PROFILE.status) === "정상";
}

export function nextExamGrade(grade: Grade): Grade | null {
  if (grade === "4품" || KUKKIWON.has(grade)) return null;
  return GRADES[GRADES.indexOf(grade) + 1] ?? null;
}

export function displayGrade(grade: Grade) {
  const index = GRADES_BY_CATEGORY.유급.indexOf(grade);
  return index < 0 ? grade : BELTS[index] + " " + grade;
}

export function gradeOrder(grade: Grade) {
  return GRADES.indexOf(grade);
}

export function nextExamMonth(month: string) {
  const [year, n] = month.split("-").map(Number);
  const next = n + 2;
  return String(year + (next > 12 ? 1 : 0)) + "-" + String(next > 12 ? next - 12 : next).padStart(2, "0");
}

export function initialExamState(): ExamState {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit",
  }).formatToParts();
  const month = ["year", "month"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
  return { settings: { month, colorFee: 10000, blackFee: 10000 }, profiles: {}, results: {}, grades: {} };
}
