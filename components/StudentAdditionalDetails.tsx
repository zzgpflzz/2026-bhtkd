"use client";

import { useEffect, useState } from "react";
import { EMPTY_STUDENT_PROFILE, STUDENT_PROFILE_API, STUDENT_PROFILE_FIELDS, type StudentProfile } from "../lib/student-profile";
import type { Student } from "../lib/types";

const won = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });

export function useStudentProfile(student: Student, newStudent = false) {
  const [profile, setProfile] = useState<StudentProfile>(EMPTY_STUDENT_PROFILE);
  const [loading, setLoading] = useState(!newStudent);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (newStudent) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(STUDENT_PROFILE_API + "?student=" + encodeURIComponent(student.id), {
      cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 401
        ? "관리자 로그인이 만료됐어요. 다시 로그인해 주세요." : "학생 추가 정보를 불러오지 못했어요.");
      const { profile } = await response.json();
      if (!controller.signal.aborted) setProfile({ ...EMPTY_STUDENT_PROFILE, ...profile });
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "불러오지 못했어요.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [student, newStudent, version]);

  return { profile, setProfile, loading, error, retry: () => setVersion((value) => value + 1) };
}

export function StudentAdditionalDetails({ student }: { student: Student }) {
  const { profile, loading, error, retry } = useStudentProfile(student);
  return (
    <section className="mt-4 space-y-3 rounded-xl border border-line bg-line-soft/40 p-3 sm:p-4">
      <h3 className="text-sm font-semibold text-ink">보호자 · 등록 · 수강 정보</h3>
      {loading ? <p role="status" className="text-sm text-muted">불러오는 중이에요.</p>
        : error ? <button type="button" className="text-sm underline" onClick={retry}>{error} 다시 시도</button>
        : <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {STUDENT_PROFILE_FIELDS.map(({ key, label }) => {
            const raw = profile[key];
            const value = !raw ? "—" : key === "fee" ? won.format(Number(raw))
              : key === "dueDay" ? "매월 " + raw + "일" : raw;
            return <div key={key} className={"min-w-0 rounded-lg border border-line bg-paper px-3 py-2 " + (key === "memo" || key === "address" ? "sm:col-span-2" : "")}>
              <dt className="text-xs font-medium text-ink-soft">{label}</dt>
              <dd className={"mt-1 whitespace-pre-wrap break-words " + (raw ? "font-medium text-ink" : "text-muted")}>{value}</dd>
            </div>;
          })}
        </dl>}
    </section>
  );
}

export function StudentProfileFields({ profile, onChange, disabled }: {
  profile: StudentProfile;
  onChange: (value: StudentProfile) => void;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-x-3 gap-y-2 sm:grid-cols-2">
      <legend className="sr-only">보호자 · 등록 · 수강 정보</legend>
      {STUDENT_PROFILE_FIELDS.map((field) => {
        const { key, label, type, maxLength } = field;
        const classes = "form-input mt-1 w-full";
        return <label key={key} className={"block text-sm text-ink-soft " + (key === "address" || key === "memo" ? "sm:col-span-2" : "")}>
          {label}{key === "fee" ? " (원)" : key === "dueDay" ? " (일)" : ""}
          {type === "textarea" ? (
            <textarea className={classes} rows={2} maxLength={maxLength} value={profile[key]}
              onChange={(event) => onChange({ ...profile, [key]: event.target.value })} />
          ) : (
            <input className={classes} type={type} value={profile[key]} maxLength={maxLength}
              min={"min" in field ? field.min : undefined} max={"max" in field ? field.max : undefined}
              onChange={(event) => onChange({ ...profile, [key]: event.target.value })} />
          )}
        </label>;
      })}
    </fieldset>
  );
}
