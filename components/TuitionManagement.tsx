"use client";

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Student } from "../lib/types";

const API = "/api/tuition-private";
const METHODS = ["현금", "은행", "카드"] as const;
const WON = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });
const PROFILE = { joinedOn: "", guardianName: "", guardianPhone: "", address: "", memo: "", fee: "", dueDay: "" };
type Profile = typeof PROFILE;
type Payment = { paid?: boolean; method?: typeof METHODS[number] | "" };
type TuitionData = {
  profiles: Record<string, Pick<Profile, "fee" | "dueDay">>;
  payments: Record<string, Payment>;
  previous: Record<string, { paid: boolean; fee?: number; dueDate?: string }>;
};

function useProtectedData<T>(query: string) {
  const [result, setResult] = useState<{ query: string; data: T } | null>(null);
  const [status, setStatus] = useState("loading");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    fetch(API + query, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setStatus(response.status === 401 ? "locked" : response.status === 503 ? "setup" : "error");
          return;
        }
        const data = await response.json() as T;
        if (!controller.signal.aborted) {
          setResult({ query, data });
          setStatus("ready");
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [query, version]);
  return {
    data: result?.query === query && status === "ready" ? result.data : null,
    status,
    refresh: () => setVersion((value) => value + 1),
    replace: (data: T) => setResult({ query, data }),
  };
}

function PrivateSection({ status, refresh, children }: { status: string; refresh: () => void; children: ReactNode }) {
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch(API, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
      });
      if (response.status === 429) throw new Error("비밀번호를 여러 번 틀렸어요. 잠시 후 다시 시도해 주세요.");
      if (!response.ok) throw new Error("비밀번호를 확인해 주세요.");
      setPassword("");
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "인증하지 못했어요.");
    } finally {
      setSaving(false);
    }
  }

  if (status === "locked") return (
    <form onSubmit={unlock} className="max-w-sm space-y-3">
      <label className="block text-sm text-ink-soft">
        원비 관리 비밀번호
        <input type="password" required value={password} autoComplete="current-password"
          onChange={(event) => setPassword(event.target.value)} className="form-input mt-1 w-full" />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button disabled={saving} className="rounded bg-ink px-4 py-2 text-sm text-paper">잠금 해제</button>
    </form>
  );
  if (status === "setup") return <p role="status" className="text-sm text-muted">원비 관리 비밀번호 설정이 필요해요.</p>;
  if (status === "error") return <button type="button" onClick={refresh} className="text-sm underline">불러오지 못했어요. 다시 시도</button>;
  if (status === "loading") return <p role="status" className="text-sm text-muted">불러오는 중이에요.</p>;
  return children;
}

export function PrivateStudentProfile({ studentId }: { studentId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border border-line bg-paper p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-ink">학생 추가 정보</h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded border border-line px-3 py-1.5 text-sm">
          {open ? "닫기" : "보기·수정"}
        </button>
      </div>
      {open && <ProfileEditor studentId={studentId} />}
    </section>
  );
}

function ProfileEditor({ studentId }: { studentId: string }) {
  const server = useProtectedData<{ profile: Profile | null }>("?student=" + encodeURIComponent(studentId));
  return (
    <div className="mt-4">
      <PrivateSection status={server.status} refresh={server.refresh}>
        {server.data && <ProfileFields studentId={studentId} initial={server.data.profile ?? PROFILE} refresh={server.refresh} />}
      </PrivateSection>
    </div>
  );
}

function ProfileFields({ studentId, initial, refresh }: { studentId: string; initial: Profile; refresh: () => void }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const fields = [
    { key: "joinedOn", label: "입관 날짜", type: "date" },
    { key: "guardianName", label: "보호자 이름", type: "text", maxLength: 100 },
    { key: "guardianPhone", label: "보호자 전화번호", type: "tel", maxLength: 50 },
    { key: "address", label: "주소", type: "text", maxLength: 500 },
    { key: "fee", label: "월 수강료 (원)", type: "number", min: 0, max: 999999999 },
    { key: "dueDay", label: "매월 납부일 (일)", type: "number", min: 1, max: 31 },
  ] as const;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(API, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "profile", studentId, profile: form }),
      });
      if (response.status === 401) return refresh();
      if (!response.ok) throw new Error("저장하지 못했어요.");
      setMessage("학생 추가 정보를 저장했어요.");
    } catch {
      setMessage("저장하지 못했어요. 입력값을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ key, label, ...attributes }) => (
          <label key={key} className="text-sm text-ink-soft">
            {label}
            <input {...attributes} value={form[key]} className="form-input mt-1 w-full"
              onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
          </label>
        ))}
      </div>
      <label className="block text-sm text-ink-soft">
        메모 사항
        <textarea rows={3} maxLength={3000} value={form.memo} className="form-input mt-1 w-full"
          onChange={(event) => setForm({ ...form, memo: event.target.value })} />
      </label>
      <div className="flex items-center justify-end gap-3">
        {message && <span role="status" className="text-sm text-muted">{message}</span>}
        <button disabled={busy} className="rounded bg-ink px-4 py-2 text-sm text-paper">저장</button>
      </div>
    </form>
  );
}

function PasswordSettings({ refresh }: { refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setConfirmation("");
    setMessage("");
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (next !== confirmation) return setMessage("새 비밀번호 확인이 일치하지 않아요.");
    if (next === current || next.trim() !== next) return setMessage("현재와 다른 비밀번호를 앞뒤 공백 없이 입력해 주세요.");
    setBusy(true);
    try {
      const response = await fetch(API, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "change_password", password: current, newPassword: next }),
      });
      if (!response.ok) {
        const { error } = await response.json();
        if (error === "login_required") return refresh();
        if (error === "locked") return setMessage("시도 횟수가 너무 많아요. 잠시 후 다시 시도해 주세요.");
        if (error === "invalid_password") return setMessage("현재 비밀번호가 맞지 않아요.");
        throw new Error("Password change failed");
      }
      close();
      setMessage("비밀번호를 변경했어요. 다른 기기에서는 새 비밀번호로 다시 인증해 주세요.");
    } catch {
      setMessage("비밀번호를 변경하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" aria-expanded={open} disabled={busy} onClick={() => {
        if (open) close();
        else { setMessage(""); setOpen(true); }
      }} className="rounded border border-line px-3 py-2 text-sm text-ink">
        {open ? "닫기" : "비밀번호 변경"}
      </button>
      {open && (
        <form onSubmit={changePassword} className="max-w-md space-y-3 rounded-xl border border-line bg-paper p-4">
          <label className="block text-sm text-ink-soft">
            현재 비밀번호
            <input type="password" required autoComplete="current-password" value={current}
              onChange={(event) => setCurrent(event.target.value)} className="form-input mt-1 w-full" />
          </label>
          <label className="block text-sm text-ink-soft">
            새 비밀번호 (8자 이상)
            <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={next}
              onChange={(event) => setNext(event.target.value)} className="form-input mt-1 w-full" />
          </label>
          <label className="block text-sm text-ink-soft">
            새 비밀번호 확인
            <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)} className="form-input mt-1 w-full" />
          </label>
          <button disabled={busy} className="rounded bg-ink px-4 py-2 text-sm text-paper">새 비밀번호 저장</button>
        </form>
      )}
      {message && <p role="status" className="text-sm text-ink-soft">{message}</p>}
    </div>
  );
}

function currentMonth() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit",
  }).formatToParts();
  return parts.find((part) => part.type === "year")?.value + "-" + parts.find((part) => part.type === "month")?.value;
}

function formatDueDate(month: string, dueDay: string | undefined, fallback: string | undefined) {
  if (!dueDay) return fallback ?? "미등록";
  const [year, n] = month.split("-").map(Number);
  const lastDay = new Date(year, n, 0).getDate();
  return month + "-" + String(Math.min(Number(dueDay), lastDay)).padStart(2, "0");
}

export default function TuitionManagement({ students }: { students: Student[] }) {
  const [month, setMonth] = useState(currentMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const server = useProtectedData<TuitionData>("?month=" + encodeURIComponent(month));
  const data = server.data;

  async function update(studentId: string, value: Payment) {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(API, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "payment", studentId, month, ...value }),
      });
      if (response.status === 401) return server.refresh();
      if (!response.ok) throw new Error("Save failed");
      const { payment } = await response.json();
      server.replace({ ...data, payments: { ...data.payments, [studentId]: payment } });
    } catch {
      setError("결제 내역을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-2xl font-semibold text-ink">원비 관리</h1>
      <PrivateSection status={server.status} refresh={server.refresh}>
        <PasswordSettings refresh={server.refresh} />
        <label className="block text-sm text-ink-soft">
          조회 월
          <input type="month" value={month} disabled={busy} className="form-input ml-2"
            onChange={(event) => { if (event.target.value) { setMonth(event.target.value); setError(""); } }} />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {data && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <caption className="sr-only">{month} 원비 납부 명단</caption>
              <thead className="bg-line-soft">
                <tr>{["학생 이름", "납부일", "교육비", "납부 여부", "결제 방법"].map((title) =>
                  <th key={title} scope="col" className="px-4 py-3">{title}</th>)}</tr>
              </thead>
              <tbody>
                {[...students].sort((a, b) => a.name.localeCompare(b.name, "ko")).map((student) => {
                  const profile = data.profiles[student.id];
                  const previous = data.previous[student.id];
                  const payment = data.payments[student.id];
                  const amount = profile?.fee ? Number(profile.fee) : previous?.fee;
                  return (
                    <tr key={student.id} className="border-t border-line">
                      <th scope="row" className="px-4 py-3 font-medium">{student.name}</th>
                      <td className="px-4 py-3">{formatDueDate(month, profile?.dueDay, previous?.dueDate)}</td>
                      <td className="px-4 py-3 tabular-nums">{typeof amount === "number" ? WON.format(amount) : "미등록"}</td>
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={payment?.paid ?? previous?.paid ?? false}
                          aria-label={student.name + " 납부 완료"} disabled={busy}
                          onChange={(event) => void update(student.id, { paid: event.target.checked })} />
                      </td>
                      <td className="px-4 py-3">
                        <select value={payment?.method ?? ""} disabled={busy} aria-label={student.name + " 결제 방법"}
                          onChange={(event) => void update(student.id, { method: event.target.value as Payment["method"] })} className="form-input">
                          <option value="">미선택</option>
                          {METHODS.map((method) => <option key={method}>{method}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
                {!students.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">등록된 학생이 없어요.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </PrivateSection>
    </section>
  );
}
