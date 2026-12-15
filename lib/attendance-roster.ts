export type RosterStudentInput = { id: string; name?: unknown; birthDate?: unknown };
type EligibleStudent = { id: string; name: string; schoolGrade: string };

function schoolGrade(birthDate: unknown, today: string) {
  if (typeof birthDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || birthDate > today) return null;
  const date = new Date(birthDate + "T00:00:00Z");
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== birthDate) return null;

  const schoolYear = Number(today.slice(0, 4)) - (today.slice(5) < "03-01" ? 1 : 0);
  const grade = schoolYear - Number(birthDate.slice(0, 4)) - 6;
  if (grade >= 7) return null;
  return grade < 1 ? "유치부" : "초" + grade;
}

export function eligibleAttendanceRoster(
  students: readonly RosterStudentInput[],
  statuses: ReadonlyMap<string, unknown>,
  now = new Date(),
): EligibleStudent[] {
  const today = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  return students.flatMap(({ id, name, birthDate }) => {
    // 학생관리의 기존 원생은 상태 프로필을 만들기 전까지 재원으로 표시됩니다.
    const status = statuses.has(id) ? statuses.get(id) : "재원";
    const grade = schoolGrade(birthDate, today);
    const label = typeof name === "string" ? name.trim() : "";
    if (status !== "재원" || !grade || !/^[\w-]{1,120}$/.test(id) || !label || label.length > 100) return [];
    return [{ id, name: label, schoolGrade: grade }];
  }).sort((left, right) => left.name.localeCompare(right.name, "ko") || left.id.localeCompare(right.id));
}

