"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Student } from "../lib/types";
import { enrollmentStatus, type StudentProfile } from "../lib/student-profile";

const API = "/api/tuition-private";
const METHODS = ["현금", "은행", "카드"] as const;
const WON = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });
type Payment = { paid?: boolean; method?: typeof METHODS[number] | ""; paidOn?: string; amount?: number };
type ReceiptDraft = Pick<Payment, "paid" | "method">;
type ManualCharge = { name: string; fee: string; dueDay: string };
type ManualEdit = ManualCharge & { id: string };

type TuitionData = {
  manual: Record<string, ManualCharge>;
  profiles: Record<string, Pick<StudentProfile, "fee" | "dueDay" | "status">>;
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

type HistoryStudent = { id: string; name: string };
type HistoryEntry = { month: string; paid: boolean; paidOn: string; amount: number | null; method: string };

type HistoryCache = Map<string, { entries: HistoryEntry[]; expires: number }>;

function TuitionHistory({ student, cache, onClose }: { student: HistoryStudent; cache: HistoryCache; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(() => {
    const saved = cache.get(student.id);
    return saved && saved.expires > Date.now() ? saved.entries : null;
  });
  const [error, setError] = useState("");

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);

  useEffect(() => {
    const saved = cache.get(student.id);
    if (saved && saved.expires > Date.now()) return;
    const controller = new AbortController();
    async function loadHistory() {
      try {
        const response = await fetch(API + "?history=" + encodeURIComponent(student.id), {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error(response.status === 401 ? "원비관리에 다시 로그인해 주세요." : "납부 이력을 불러오지 못했어요.");
        const result = await response.json() as { history: HistoryEntry[] };
        if (!controller.signal.aborted) {
          cache.set(student.id, { entries: result.history, expires: Date.now() + 30_000 });
          setHistory(result.history);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "납부 이력을 불러오지 못했어요.");
      }
    }
    void loadHistory();
    return () => controller.abort();
  }, [student.id, cache]);

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="tuition-history-title"
      className="m-auto w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-2xl border border-line bg-paper p-0 text-ink shadow-xl backdrop:bg-black/40">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
        <div>
          <h2 id="tuition-history-title" className="text-lg font-semibold">{student.name} 납부 이력</h2>
          <p className="mt-1 text-sm text-muted">전체 기간{history && ` · ${history.length}개월`}</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-line-soft">닫기</button>
      </header>
      {error ? <p role="alert" className="p-6 text-sm text-red-700">{error}</p>
        : !history ? <p role="status" className="p-6 text-sm text-muted">납부 이력을 불러오는 중이에요.</p>
        : !history.length ? <p className="p-6 text-sm text-muted">등록된 납부 이력이 없어요.</p>
        : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
              <thead className="sticky top-0 bg-line-soft text-xs text-ink-soft">
                <tr>
                  <th scope="col" className="px-4 py-3 sm:px-6">납부월</th>
                  <th scope="col" className="px-4 py-3">납부일자</th>
                  <th scope="col" className="px-4 py-3 text-right">수강료</th>
                  <th scope="col" className="px-4 py-3 sm:px-6">결제방법</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.month} className="border-t border-line even:bg-line-soft/40">
                    <th scope="row" className="px-4 py-3 font-medium sm:px-6">{entry.month}</th>
                    <td className="px-4 py-3">{entry.paid ? entry.paidOn || "미기록" : <span className="text-muted">미납</span>}</td>
                    <td className="px-4 py-3 text-right">{entry.amount === null ? "미기록" : WON.format(entry.amount)}</td>
                    <td className="px-4 py-3 sm:px-6">{entry.method || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </dialog>
  );
}

export default function TuitionManagement({ students }: { students: Student[] }) {
  const [month, setMonth] = useState(() => todayInSeoul().slice(0, 7));
  const [sort, setSort] = useState<{ column: SortColumn; descending: boolean }>({ column: "name", descending: false });
  const [filter, setFilter] = useState<PaymentFilter>("all");
  const [historyStudent, setHistoryStudent] = useState<HistoryStudent | null>(null);
  const [manualEdit, setManualEdit] = useState<ManualEdit | null>(null);
  const [receiptDrafts, setReceiptDrafts] = useState<Record<string, ReceiptDraft>>({});
  const [editingAmount, setEditingAmount] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const server = useProtectedData<TuitionData>("?month=" + encodeURIComponent(month));
  const data = server.data;
  const historyCache = useMemo<HistoryCache>(() => new Map(), [data]);

  const rows = useMemo(() => {
    const rows = data ? students.filter((student) => enrollmentStatus(data.profiles[student.id]?.status) === "재원").map((student) => {
      const profile = data.profiles[student.id];
      const previous = data.previous[student.id];
      const payment = data.payments[student.id];
      const paid = payment?.paid ?? previous?.paid ?? false;
      return {
        id: student.id,
        manual: false,
        name: student.name,
        dueDate: formatDueDate(month, profile?.dueDay, previous?.dueDate),
        amount: payment?.amount ?? (profile?.fee ? Number(profile.fee) : previous?.fee),
        paid,
        paidOn: paid ? payment?.paidOn ?? previous?.paidOn ?? "" : "",
        method: payment?.method ?? "",
      };
    }) : [];
    if (data) {
      for (const [id, charge] of Object.entries(data.manual)) {
        const payment = data.payments[id];
        const paid = payment?.paid ?? false;
        rows.push({
          id, manual: true, name: charge.name, amount: payment?.amount ?? Number(charge.fee),
          dueDate: formatDueDate(month, charge.dueDay, undefined), paid,
          paidOn: paid ? payment?.paidOn ?? "" : "", method: payment?.method ?? "",
        });
      }
    }
    return rows;
  }, [data, students]);
  const paidRows = rows.filter((row) => row.paid);
  const paidCount = paidRows.length;
  const visible = useMemo(() => rows.filter((row) =>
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
  }), [rows, filter, search, sort]);

  const monthlyTotal = rows.reduce((total, row) => total + (row.amount ?? 0), 0);
  const paidTotal = paidRows.reduce((total, row) => total + (row.amount ?? 0), 0);
  const visibleTotal = visible.reduce((total, row) => total + (row.amount ?? 0), 0);
  const hasFilter = filter !== "all" || search.trim() !== "";

  async function update(studentId: string, value: Payment) {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    server.replace({ ...data, payments: { ...data.payments, [studentId]: { ...data.payments[studentId], ...value } } });
    try {
      const response = await fetch(API, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "payment", studentId, month, ...value }),
      });
      if (response.status === 401) return server.refresh();
      if (!response.ok) throw new Error("Save failed");
      const { payment } = await response.json();
      server.replace({ ...data, payments: { ...data.payments, [studentId]: payment } });
      return true;
    } catch {
      server.replace(data);
      setError("결제 내역을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  function draftReceipt(id: string, patch: ReceiptDraft) {
    setReceiptDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  }

  const pendingReceipts = rows.flatMap((row) => {
    const draft = receiptDrafts[row.id];
    if (!draft) return [];
    const payment: Payment = {};
    if (draft.paid !== undefined && draft.paid !== row.paid) payment.paid = draft.paid;
    if (draft.method !== undefined && draft.method !== row.method) payment.method = draft.method;
    return Object.keys(payment).length ? [{ id: row.id, payment }] : [];
  });

  async function confirmReceipts() {
    if (!data || busy || !pendingReceipts.length) return;
    setBusy(true);
    setError("");
    const saved: Record<string, Payment> = {};
    const paidOn = todayInSeoul();
    let needsLogin = false;
    try {
      for (let offset = 0; offset < pendingReceipts.length && !needsLogin; offset += 8) {
        const results = await Promise.allSettled(pendingReceipts.slice(offset, offset + 8).map(async ({ id, payment }) => {
          const response = await fetch(API, {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              kind: "payment", studentId: id, month, ...payment,
              paidOn: payment.paid === undefined ? undefined : payment.paid ? paidOn : "",
            }),
          });
          if (response.status === 401) needsLogin = true;
          if (!response.ok) throw new Error("Save failed");
          const result = await response.json() as { payment: Payment };
          return { id, payment: result.payment };
        }));
        for (const result of results) {
          if (result.status === "fulfilled") saved[result.value.id] = result.value.payment;
        }
      }
      server.replace({ ...data, payments: { ...data.payments, ...saved } });
      setReceiptDrafts((current) => {
        const next = { ...current };
        for (const id of Object.keys(saved)) delete next[id];
        return next;
      });
      if (Object.keys(saved).length < pendingReceipts.length) {
        setError("저장하지 못한 항목이 있어요. 남은 변경사항을 다시 수납 처리해 주세요.");
      }
      if (needsLogin) void server.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function saveManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || !manualEdit || busy) return;
    setBusy(true);
    setError("");
    const id = manualEdit.id || "manual-" + crypto.randomUUID();
    try {
      const response = await fetch(API, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "manual", month, studentId: id, name: manualEdit.name, fee: manualEdit.fee, dueDay: manualEdit.dueDay }),
      });
      if (response.status === 401) return server.refresh();
      if (!response.ok) throw new Error("Save failed");
      const { manual } = await response.json() as { manual: ManualCharge };
      server.replace({ ...data, manual: { ...data.manual, [id]: manual } });
      setManualEdit(null);
    } catch {
      setError("직접 등록한 원비를 저장하지 못했어요. 입력값을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  async function endManual(id: string, name: string) {
    if (!data || busy || !window.confirm(name + " 학생을 " + month + "부터 원비 명단에서 제외할까요? 이전 달 납부 기록은 계속 볼 수 있습니다.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(API, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, studentId: id }),
      });
      if (response.status === 401) return server.refresh();
      if (!response.ok) throw new Error("Delete failed");
      const manual = { ...data.manual };
      delete manual[id];
      server.replace({ ...data, manual });
      setManualEdit((current) => current?.id === id ? null : current);
      setEditingAmount((current) => current === month + ":" + id ? null : current);
    } catch {
      setError("종료 처리를 저장하지 못했어요. 다시 시도해 주세요.");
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
                onChange={(event) => { if (event.target.value) { setMonth(event.target.value); setReceiptDrafts({}); setManualEdit(null); setError(""); } }} />
            </label>
            <label className="block text-xs font-medium text-ink-soft">
              학생 검색
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                placeholder="이름으로 검색" className="form-input mt-1 block w-36" />
            </label>
            <div className="flex flex-wrap rounded-lg border border-line p-1" aria-label="납부 상태">
              {([
                ["all", "전체", rows.length],
                ["unpaid", "미납", rows.length - paidCount],
                ["paid", "완납", paidCount],
              ] as const).map(([value, label, count]) => (
                <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
                  className={"rounded-md px-3 py-1.5 text-sm " + (filter === value ? "bg-ink text-paper" : "text-ink-soft hover:bg-line-soft")}>
                  {label} {count}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !data} onClick={() => {
              setError(""); setManualEdit({ id: "", name: "", fee: "", dueDay: "" });
            }} className="self-start rounded bg-ink px-3 py-2 text-sm text-paper disabled:opacity-50">직접 원비 추가</button>
            <button type="button" disabled={busy || !pendingReceipts.length} onClick={() => void confirmReceipts()}
              className="self-start rounded bg-ink px-3 py-2 text-sm text-paper disabled:opacity-50">
              일괄 수납 처리{pendingReceipts.length > 0 && ` (${pendingReceipts.length}명)`}
            </button>
            <PasswordSettings refresh={server.refresh} />
          </div>
        </div>
        {manualEdit && data && (
          <form onSubmit={saveManual} className="space-y-3 rounded-xl border border-line bg-paper p-4">
            <h2 className="text-sm font-semibold">{month} {manualEdit.id ? "직접 등록 원비 수정" : "직접 원비 추가"}</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm text-ink-soft">표시 이름
                <input required maxLength={100} value={manualEdit.name} placeholder="예) 김백호 줄넘기"
                  onChange={(event) => setManualEdit({ ...manualEdit, name: event.target.value })} className="form-input mt-1 w-full" />
              </label>
              <label className="text-sm text-ink-soft">교육비 (원)
                <input required type="number" min="0" max="999999999" step="1" value={manualEdit.fee}
                  onChange={(event) => setManualEdit({ ...manualEdit, fee: event.target.value })} className="form-input mt-1 w-full" />
              </label>
              <label className="text-sm text-ink-soft">납부일 (일)
                <input type="number" min="1" max="31" step="1" value={manualEdit.dueDay}
                  onChange={(event) => setManualEdit({ ...manualEdit, dueDay: event.target.value })} className="form-input mt-1 w-full" />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setManualEdit(null)} className="rounded border border-line px-3 py-2 text-sm">취소</button>
              <button type="submit" disabled={busy} className="rounded bg-ink px-3 py-2 text-sm text-paper disabled:opacity-50">저장</button>
            </div>
          </form>
        )}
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
                  {visible.map((row) => {
                    const draft = receiptDrafts[row.id];
                    return (
                    <tr key={row.id} className="hover:bg-line-soft">
                      <th scope="row" className="border-r border-t border-line px-3 py-1.5 font-medium">
                        <button type="button" className="underline underline-offset-2"
                          aria-label={row.name + " 납부 이력"}
                          onClick={() => setHistoryStudent({ id: row.id, name: row.name })}>{row.name}</button>
                        {row.manual && (
                          <button type="button" disabled={busy} className="ml-2 rounded border border-line px-2 py-0.5 text-xs hover:bg-line-soft"
                            aria-label={row.name + " 직접 등록 원비 수정"}
                            onClick={() => { setError(""); setManualEdit({ id: row.id, ...data.manual[row.id] }); }}>수정</button>
                        )}
                        {row.manual && <span className="ml-2 rounded bg-line-soft px-1.5 py-0.5 text-[10px] text-muted">직접 등록</span>}
                        {row.manual && (
                          <button type="button" disabled={busy} className="ml-2 text-xs text-red-700 underline"
                            aria-label={row.name + " 직접 등록 원비 종료"}
                            onClick={() => void endManual(row.id, row.name)}>종료</button>
                        )}
                      </th>
                      <td className="border-r border-t border-line px-3 py-1.5 tabular-nums">{row.dueDate.replace(/^\d{4}-\d{2}-0?(\d{1,2})$/, "$1일")}</td>
                      <td className="border-r border-t border-line px-3 py-1.5 text-right tabular-nums">
                        {editingAmount === month + ":" + row.id ? (
                          <form className="flex items-center justify-end gap-2" onSubmit={(event) => {
                            event.preventDefault();
                            const value = new FormData(event.currentTarget).get("amount");
                            if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return;
                            setEditingAmount(null);
                            if (Number(value) !== row.amount) void update(row.id, { amount: Number(value) });
                          }} onKeyDown={(event) => {
                            if (event.key === "Escape") setEditingAmount(null);
                          }}>
                            <input autoFocus type="number" name="amount" required min="0" max="999999999" step="1"
                              defaultValue={row.amount} disabled={busy} aria-label={row.name + " 교육비 (원)"}
                              className="h-8 w-28 rounded border border-line bg-paper px-2 text-right" />
                            <button type="submit" disabled={busy} className="underline">저장</button>
                            <button type="button" onClick={() => setEditingAmount(null)} className="text-muted">취소</button>
                          </form>
                        ) : (
                          <button type="button" disabled={busy} className="underline underline-offset-2"
                            aria-label={row.name + " 교육비 수정"}
                            onClick={() => setEditingAmount(month + ":" + row.id)}>
                            {typeof row.amount === "number" ? WON.format(row.amount) : "미등록"}
                          </button>
                        )}
                      </td>
                      <td className="border-r border-t border-line px-3 py-1.5 text-center">
                        <input type="checkbox" checked={draft?.paid ?? row.paid} className="h-4 w-4 align-middle"
                          aria-label={row.name + " 납부 완료"} disabled={busy}
                          onChange={(event) => draftReceipt(row.id, { paid: event.target.checked })} />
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
                        <select value={draft?.method ?? row.method} disabled={busy} aria-label={row.name + " 결제 방법"}
                          onChange={(event) => draftReceipt(row.id, { method: event.target.value as Payment["method"] })}
                          className="h-8 rounded border border-line bg-paper px-2 text-sm">
                          <option value="">미선택</option>
                          {METHODS.map((method) => <option key={method}>{method}</option>)}
                        </select>
                      </td>
                    </tr>
                    );
                  })}
                  {!visible.length && <tr><td colSpan={6} className="border-t border-line px-4 py-6 text-center text-muted">
                    {rows.length ? "조건에 맞는 학생이 없어요." : "등록된 학생이 없어요."}
                  </td></tr>}
                </tbody>
              </table>
            </div>
            <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-b-xl border-t border-line bg-paper px-4 py-3 text-sm text-ink shadow-sm">
              <p className="font-medium">월 교육비 합계 <span className="ml-2 text-base font-semibold tabular-nums">{WON.format(monthlyTotal)}</span></p>
              <p className="font-medium">완납 금액 합계 <span className="ml-2 text-base font-semibold tabular-nums">{WON.format(paidTotal)}</span></p>
              {hasFilter && <p className="text-ink-soft">표시된 {visible.length}명 합계 <span className="ml-2 font-semibold tabular-nums text-ink">{WON.format(visibleTotal)}</span></p>}
            </div>
          </div>
        )}
        {historyStudent && <TuitionHistory key={historyStudent.id} student={historyStudent} cache={historyCache} onClose={() => setHistoryStudent(null)} />}
      </PrivateSection>
    </section>
  );
}
