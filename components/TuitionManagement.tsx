"use client";

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Student } from "../lib/types";

const API = "/api/tuition-private";
const METHODS = ["현금", "은행", "카드"] as const;
const WON = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });
const PROFILE = { joinedOn: "", guardianName: "", guardianPhone: "", address: "", memo: "", fee: "", dueDay: "", tcon: "" };
type Profile = typeof PROFILE;
type Payment = { paid?: boolean; method?: typeof METHODS[number] | ""; paidOn?: string };
type TuitionData = {
  profiles: Record<string, Pick<Profile, "fee" | "dueDay">>;
  payments: Record<string, Payment>;
  previous: Record<string, { paid: boolean; fee?: number; dueDate?: string; paidOn?: string }>;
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
  const server = useProtectedData<{ profile: Profile | null }>("?student=" + encodeURIComponent(studentId));
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const profile = { ...PROFILE, ...server.data?.profile };
  const details = [
    ["입관 날짜", profile.joinedOn],
    ["보호자 이름", profile.guardianName],
    ["보호자 전화번호", profile.guardianPhone],
    ["월 수강료", profile.fee ? WON.format(Number(profile.fee)) : ""],
    ["매월 납부일", profile.dueDay ? "매월 " + profile.dueDay + "일" : ""],
    ["티콘 아이디", profile.tcon],
    ["주소", profile.address],
    ["메모 사항", profile.memo],
  ];

  return (
    <section className="mt-4 space-y-3 border-t border-line pt-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">보호자 · 등록 · 수강 정보</h3>
        {server.status === "ready" && !editing && (
          <button type="button" className="rounded border border-line px-3 py-1.5 text-sm" onClick={() => {
            setSaved(false);
            setEditing(true);
          }}>추가 정보 수정</button>
        )}
        {server.status === "locked" && !unlockOpen && (
          <button type="button" className="rounded border border-line px-3 py-1.5 text-sm"
            onClick={() => setUnlockOpen(true)}>보호 정보 잠금 해제</button>
        )}
      </div>
      {(server.status !== "locked" || unlockOpen) && (
        <PrivateSection status={server.status} refresh={server.refresh}>
          {server.data && (editing ? (
            <ProfileFields studentId={studentId} initial={profile} refresh={server.refresh}
              onCancel={() => setEditing(false)}
              onSaved={(value) => {
                server.replace({ profile: value });
                setEditing(false);
                setSaved(true);
              }} />
          ) : (
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
              {details.map(([label, value], index) => (
                <div key={label} className={index >= 6 ? "min-w-0 sm:col-span-2" : "min-w-0"}>
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap break-words text-ink">{value || "—"}</dd>
                </div>
              ))}
            </dl>
          ))}
        </PrivateSection>
      )}
      {saved && <p role="status" className="text-sm text-muted">학생 추가 정보를 저장했어요.</p>}
    </section>
  );
}

function ProfileFields({ studentId, initial, refresh, onSaved, onCancel }: {
  studentId: string; initial: Profile; refresh: () => void;
  onSaved: (profile: Profile) => void; onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const fields = [
    { key: "joinedOn", label: "입관 날짜", type: "date" },
    { key: "tcon", label: "티콘 아이디", type: "text", maxLength: 100 },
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
      const { profile } = await response.json() as { profile: Profile };
      onSaved(profile);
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
        <button type="button" disabled={busy} onClick={onCancel} className="rounded border border-line px-4 py-2 text-sm">취소</button>
        <button type="submit" disabled={busy} className="rounded bg-ink px-4 py-2 text-sm text-paper">저장</button>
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

function todayInSeoul() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts();
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
}

function formatDueDate(month: string, dueDay: string | undefined, fallback: string | undefined) {
  if (!dueDay) return fallback ?? "미등록";
  const [year, n] = month.split("-").map(Number);
  const lastDay = new Date(year, n, 0).getDate();
  return month + "-" + String(Math.min(Number(dueDay), lastDay)).padStart(2, "0");
}

type SortColumn = "name" | "dueDate" | "paidOn";
type PaymentFilter = "all" | "unpaid" | "paid";

export default function TuitionManagement({ students }: { students: Student[] }) {
  const [month, setMonth] = useState(() => todayInSeoul().slice(0, 7));
  const [sort, setSort] = useState<{ column: SortColumn; descending: boolean }>({ column: "name", descending: false });
  const [filter, setFilter] = useState<PaymentFilter>("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const server = useProtectedData<TuitionData>("?month=" + encodeURIComponent(month));
  const data = server.data;

  const rows = data ? students.map((student) => {
    const profile = data.profiles[student.id];
    const previous = data.previous[student.id];
    const payment = data.payments[student.id];
    const paid = payment?.paid ?? previous?.paid ?? false;
    return {
      id: student.id,
      name: student.name,
      dueDate: formatDueDate(month, profile?.dueDay, previous?.dueDate),
      amount: profile?.fee ? Number(profile.fee) : previous?.fee,
      paid,
      paidOn: paid ? payment?.paidOn ?? previous?.paidOn ?? "" : "",
      method: payment?.method ?? "",
    };
  }) : [];
  const paidCount = rows.filter((row) => row.paid).length;
  const visible = rows.filter((row) =>
    (filter === "all" || row.paid === (filter === "paid"))
    && row.name.toLocaleLowerCase("ko").includes(search.trim().toLocaleLowerCase("ko")),
  ).sort((a, b) => {
    const left = a[sort.column];
    const right = b[sort.column];
    if (sort.column !== "name") {
      const leftMissing = !left || left === "미등록";
      const rightMissing = !right || right === "미등록";
      if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
    }
    const order = left.localeCompare(right, "ko");
    return order * (sort.descending ? -1 : 1) || a.name.localeCompare(b.name, "ko") || a.id.localeCompare(b.id);
  });

  const monthlyTotal = rows.reduce((total, row) => total + (row.amount ?? 0), 0);
  const visibleTotal = visible.reduce((total, row) => total + (row.amount ?? 0), 0);
  const hasFilter = filter !== "all" || search.trim() !== "";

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

  function sortHeader(label: string, column: SortColumn) {
    const active = sort.column === column;
    return (
      <th scope="col" aria-sort={active ? sort.descending ? "descending" : "ascending" : "none"}
        className="border-r border-line bg-line-soft px-3 py-2.5">
        <button type="button" className="inline-flex items-center gap-1"
          onClick={() => setSort({ column, descending: active && !sort.descending })}>
          {label}<span aria-hidden="true" className="text-xs text-muted">{active ? sort.descending ? "↓" : "↑" : "↕"}</span>
        </button>
      </th>
    );
  }

  return (
    <section className="mx-auto max-w-7xl space-y-4">
      <h1 className="text-2xl font-semibold text-ink">원비 관리</h1>
      <PrivateSection status={server.status} refresh={server.refresh}>
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-line bg-paper p-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs font-medium text-ink-soft">
              조회 월
              <input type="month" value={month} disabled={busy} className="form-input mt-1 block"
                onChange={(event) => { if (event.target.value) { setMonth(event.target.value); setError(""); } }} />
            </label>
            <label className="block text-xs font-medium text-ink-soft">
              학생 검색
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                placeholder="이름으로 검색" className="form-input mt-1 block w-36" />
            </label>
            <div className="flex flex-wrap rounded-lg border border-line p-1" aria-label="납부 상태">
              {([
                ["all", "전체", rows.length],
                ["unpaid", "미납만", rows.length - paidCount],
                ["paid", "완납", paidCount],
              ] as const).map(([value, label, count]) => (
                <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
                  className={"rounded-md px-3 py-1.5 text-sm " + (filter === value ? "bg-ink text-paper" : "text-ink-soft hover:bg-line-soft")}>
                  {label} {count}
                </button>
              ))}
            </div>
          </div>
          <PasswordSettings refresh={server.refresh} />
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {data && (
          <div className="rounded-xl border border-line">
            <div className="max-h-[60vh] overflow-auto rounded-t-xl">
              <table className="w-full min-w-[650px] border-separate border-spacing-0 whitespace-nowrap text-left text-sm">
                <caption className="sr-only">{month} 원비 납부 명단</caption>
                <thead className="sticky top-0 z-10 bg-line-soft text-xs text-ink-soft">
                  <tr>
                    {sortHeader("학생 이름", "name")}
                    {sortHeader("납부일", "dueDate")}
                    <th scope="col" className="border-r border-line px-3 py-2.5 text-right">교육비</th>
                    <th scope="col" className="border-r border-line px-3 py-2.5 text-center">납부 여부</th>
                    {sortHeader("납부일자", "paidOn")}
                    <th scope="col" className="px-3 py-2.5">결제 방법</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id} className="hover:bg-line-soft">
                      <th scope="row" className="border-r border-t border-line px-3 py-1.5 font-medium">{row.name}</th>
                      <td className="border-r border-t border-line px-3 py-1.5 tabular-nums">{row.dueDate}</td>
                      <td className="border-r border-t border-line px-3 py-1.5 text-right tabular-nums">
                        {typeof row.amount === "number" ? WON.format(row.amount) : "미등록"}
                      </td>
                      <td className="border-r border-t border-line px-3 py-1.5 text-center">
                        <input type="checkbox" checked={row.paid} className="h-4 w-4 align-middle"
                          aria-label={row.name + " 납부 완료"} disabled={busy}
                          onChange={(event) => {
                            const paid = event.target.checked;
                            void update(row.id, { paid, paidOn: paid ? todayInSeoul() : "" });
                          }} />
                      </td>
                      <td className="border-r border-t border-line px-3 py-1.5">
                        <input key={row.paidOn} type="date" defaultValue={row.paidOn} disabled={busy || !row.paid}
                          aria-label={row.name + " 실제 납부일자"} className="h-8 rounded border border-line bg-paper px-2 text-sm disabled:opacity-50"
                          onBlur={(event) => {
                            const field = event.currentTarget;
                            if (field.validity.valid && field.value !== row.paidOn) {
                              const value = field.value;
                              field.value = row.paidOn;
                              void update(row.id, { paidOn: value });
                            }
                          }} />
                      </td>
                      <td className="border-t border-line px-3 py-1.5">
                        <select value={row.method} disabled={busy} aria-label={row.name + " 결제 방법"}
                          onChange={(event) => void update(row.id, { method: event.target.value as Payment["method"] })}
                          className="h-8 rounded border border-line bg-paper px-2 text-sm">
                          <option value="">미선택</option>
                          {METHODS.map((method) => <option key={method}>{method}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                  {!visible.length && <tr><td colSpan={6} className="border-t border-line px-4 py-6 text-center text-muted">
                    {rows.length ? "조건에 맞는 학생이 없어요." : "등록된 학생이 없어요."}
                  </td></tr>}
                </tbody>
              </table>
            </div>
            <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-b-xl border-t border-line bg-paper px-4 py-3 text-sm text-ink shadow-sm">
              <p className="font-medium">월 교육비 합계 <span className="ml-2 text-base font-semibold tabular-nums">{WON.format(monthlyTotal)}</span></p>
              {hasFilter && <p className="text-ink-soft">표시된 {visible.length}명 합계 <span className="ml-2 font-semibold tabular-nums text-ink">{WON.format(visibleTotal)}</span></p>}
            </div>
          </div>
        )}
      </PrivateSection>
    </section>
  );
}
