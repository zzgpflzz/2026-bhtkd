"use client";

import { useEffect, useState } from "react";
import { EMPTY_STUDENT_PROFILE, ENROLLMENT_STATUSES, STUDENT_PROFILE_API, STUDENT_PROFILE_FIELDS, type StudentProfile } from "../lib/student-profile";
import type { Student } from "../lib/types";

const won = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });

const PROFILE_TTL = 15_000;
const profiles = new Map<string, { value: StudentProfile; expires: number }>();
const pending = new Map<string, Promise<StudentProfile>>();

function cachedProfile(id: string) {
  const entry = profiles.get(id);
  if (entry && entry.expires > Date.now()) return entry.value;
  profiles.delete(id);
}

export function rememberStudentProfile(id: string, profile: StudentProfile) {
  pending.delete(id);
  profiles.set(id, { value: profile, expires: Date.now() + PROFILE_TTL });
}

export function clearStudentProfileCache() {
  profiles.clear();
  pending.clear();
}

function loadProfile(id: string) {
  const existing = pending.get(id);
  if (existing) return existing;
  const task = fetch(STUDENT_PROFILE_API + "?student=" + encodeURIComponent(id), { cache: "no-store" })
    .then(async (response) => {
      if (response.status === 401) {
        clearStudentProfileCache();
        throw new Error("관리자 로그인이 만료됐어요. 다시 로그인해 주세요.");
      }
      if (!response.ok) throw new Error("학생 추가 정보를 불러오지 못했어요.");
      const { profile } = await response.json();
      const value = { ...EMPTY_STUDENT_PROFILE, ...profile };
      if (pending.get(id) === task) rememberStudentProfile(id, value);
      return value;
    }).finally(() => {
      if (pending.get(id) === task) pending.delete(id);
    });
  pending.set(id, task);
  return task;
}

export function useStudentProfile(student: Student, newStudent = false) {
  const id = student.id;
  const [profile, setProfile] = useState<StudentProfile>(() => newStudent
    ? EMPTY_STUDENT_PROFILE : cachedProfile(id) ?? EMPTY_STUDENT_PROFILE);
  const [loading, setLoading] = useState(() => !newStudent && !cachedProfile(id));
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (newStudent) return;
    let active = true;
    setError("");
    const cached = cachedProfile(id);
    if (cached) {
      setProfile(cached);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadProfile(id).then((value) => {
      if (active) setProfile(cachedProfile(id) ?? value);
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "불러오지 못했어요.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [id, student, newStudent, version]);

  return {
    profile, setProfile, loading, error,
    retry: () => { profiles.delete(id); setVersion((value) => value + 1); },
  };
}

export function StudentAdditionalDetails({ student }: { student: Student }) {
  const { profile, loading, error, retry } = useStudentProfile(student);
  return (
    <section className="mt-4 space-y-3 rounded-xl border border-line bg-line-soft/40 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">보호자 · 등록 · 수강 정보</h3>
        {!loading && !error && <span className="rounded-full border border-line bg-paper px-2 py-0.5 text-xs font-medium text-ink">{profile.status}</span>}
      </div>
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
      <label className="block text-sm text-ink-soft">재원 상태
        <select className="form-input mt-1 w-full" value={profile.status}
          onChange={(event) => onChange({ ...profile, status: event.target.value as StudentProfile["status"] })}>
          {ENROLLMENT_STATUSES.map((status) => <option key={status}>{status}</option>)}
        </select>
      </label>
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
