"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Plus, RefreshCw, X } from "lucide-react";
import type { Student } from "../lib/types";

const API = "/api/field-trips/kukkiwon";
const EVEN_MONTHS = [2, 4, 6, 8, 10, 12];
type Entry = { id: string; name: string; birthDate: string; tcon: string; photoChecked: boolean; feePaid: boolean };
type Change =
  | { action: "add"; ids: string[] }
  | { action: "import-candidates" }
  | { action: "check"; id: string; field: "photoChecked" | "feePaid"; value: boolean }
  | { action: "remove"; id: string };

function initialPeriod() {
  const parts = new Intl.DateTimeFormat("en", { year: "numeric", month: "numeric", timeZone: "Asia/Seoul" }).formatToParts();
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return { year, month: month + month % 2 };
}

function studentOrder(a: Pick<Student, "name" | "id">, b: Pick<Student, "name" | "id">) {
  return a.name.localeCompare(b.name, "ko") || a.id.localeCompare(b.id);
}

export default function KukkiwonManagement({ students, inactiveIds, onAuthChange }: {
  students: Student[];
  inactiveIds: ReadonlySet<string>;
  onAuthChange: (authenticated: boolean) => void;
}) {
  const [start] = useState(initialPeriod);
  const [year, setYear] = useState(start.year);
  const [month, setMonth] = useState(start.month);
  const key = year + "-" + String(month).padStart(2, "0");
  const url = API + "?month=" + key;
  const [round, setRound] = useState<{ key: string; entries: Entry[] } | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const readRef = useRef<AbortController | null>(null);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const ready = round?.key === key;
  const entries = ready ? round.entries : [];
  const latest = new Map(students.map((student) => [student.id, student]));
  const rows = entries.filter((entry) => !inactiveIds.has(entry.id)).map((entry) => {
    const student = latest.get(entry.id);
    return { ...entry, name: student?.name ?? entry.name, birthDate: student?.birthDate ?? entry.birthDate };
  }).sort(studentOrder);
  const added = new Set(entries.map((entry) => entry.id));

  useEffect(() => {
    if (savingRef.current) return;
    const controller = new AbortController();
    readRef.current = controller;
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 401) return onAuthChange(false);
        if (!response.ok) throw new Error("read_failed");
        const { entries } = await response.json() as { entries: Entry[] };
        if (!controller.signal.aborted) setRound({ key, entries });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("이 회차의 명단을 불러오지 못했어요.");
      });
    return () => controller.abort();
  }, [key, url, reload, onAuthChange]);

  useEffect(() => {
    const refresh = () => {
      if (!savingRef.current) setReload((value) => value + 1);
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  async function save(change: Change) {
    if (!ready || savingRef.current) return false;
    savingRef.current = true;
    readRef.current?.abort();
    setBusy(true);
    if (change.action === "check") setRound({ key, entries: entries.map((entry) =>
      entry.id === change.id ? { ...entry, [change.field]: change.value } : entry,
    ) });
    setError("");
    setMessage("");
    try {
      const response = await fetch(url, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
      });
      if (response.status === 401) {
        onAuthChange(false);
        return false;
      }
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error === "student_missing" ? "학생 관리의 등록 상태를 확인해 주세요."
          : result.error === "entry_missing" ? "다른 직원이 이 학생을 명단에서 제외했어요."
          : "명단을 저장하지 못했어요. 다시 시도해 주세요.");
      }
      const { entries, imported } = await response.json() as { entries: Entry[]; imported?: { added: number; total: number } };
      setRound({ key, entries });
      if (imported) {
        setMessage(imported.added ? "국기원 대상자 " + imported.added + "명을 추가했어요."
          : imported.total ? "현재 국기원 대상자가 모두 이 회차에 등록돼 있어요." : "심사 관리에 국기원 대상자가 없어요.");
      }
      return true;
    } catch (failure) {
      if (change.action === "check") setRound(round);
      setError(failure instanceof Error ? failure.message : "저장하지 못했어요.");
      return false;
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  function changePeriod(nextYear: number, nextMonth: number) {
    setYear(nextYear);
    setMonth(nextMonth);
    setPicker(false);
    setError("");
    setMessage("");
  }

  return (
    <section className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-2xl font-semibold text-ink">국기원 관리</h1>
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-line bg-paper p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-ink-soft">심사 연도
            <select className="form-input mt-1 block" value={year} disabled={busy} onChange={(event) => changePeriod(Number(event.target.value), month)}>
              {Array.from({ length: 21 }, (_, index) => start.year - 10 + index)
                .map((option) => <option key={option} value={option}>{option}년</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-ink-soft">심사월
            <select className="form-input mt-1 block" value={month} disabled={busy} onChange={(event) => changePeriod(year, Number(event.target.value))}>
              {EVEN_MONTHS.map((option) => <option key={option} value={option}>{option}월</option>)}
            </select>
          </label>
          <button type="button" disabled={busy} onClick={() => {
            setError(""); setReload((value) => value + 1);
          }} className="inline-flex items-center gap-1 rounded border border-line px-3 py-2 text-sm">
            <RefreshCw size={14} /> 새로고침
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!ready || busy} onClick={() => void save({ action: "import-candidates" })}
            className="inline-flex items-center gap-1 rounded bg-ink px-3 py-2 text-sm text-paper disabled:opacity-50">
            <Download size={16} /> 심사 관리 대상자 가져오기
          </button>
          <button type="button" disabled={!ready || busy} onClick={() => { setMessage(""); setPicker(true); }}
            className="inline-flex items-center gap-1 rounded border border-line px-3 py-2 text-sm disabled:opacity-50">
            <Plus size={16} /> 학생 관리에서 추가
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2">
        {([
          ["심사 명단", rows.length],
          ["사진 확인", rows.filter((entry) => entry.photoChecked).length],
          ["국기원비 납부", rows.filter((entry) => entry.feePaid).length],
        ] as const).map(([label, count]) => <div key={label} className="rounded-lg border border-line bg-paper px-3 py-2">
          <dt className="text-xs text-muted">{label}</dt><dd className="font-semibold text-ink">{ready ? count + "명" : "—"}</dd>
        </div>)}
      </dl>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-ink">{message}</p>}

      <div className="max-h-[65vh] overflow-auto rounded-xl border border-line">
        <table className="w-full min-w-[615px] whitespace-nowrap text-left text-sm">
          <caption className="sr-only">{year}년 {month}월 국기원 심사 명단</caption>
          <thead className="sticky top-0 bg-line-soft text-xs text-ink-soft">
            <tr>{["학생 이름", "티콘 아이디", "생년월일", "사진 확인", "국기원비 납부", "관리"].map((label, index) =>
              <th key={label} scope="col" className={"border-r border-line px-3 py-2.5 last:border-r-0 " + (index === 3 || index === 4 ? "text-center" : "")}>{label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((entry) => (
              <tr key={entry.id} className="border-t border-line hover:bg-line-soft/40">
                <th scope="row" className="border-r border-line px-3 py-2.5 font-medium">{entry.name}</th>
                <td className="border-r border-line px-3 py-2.5">{entry.tcon}</td>
                <td className="border-r border-line px-3 py-2.5 tabular-nums">{entry.birthDate}</td>
                {(["photoChecked", "feePaid"] as const).map((field) => (
                  <td key={field} className="border-r border-line px-3 py-2.5 text-center">
                    <input type="checkbox" className="h-4 w-4 align-middle" checked={entry[field]} disabled={busy}
                      aria-label={entry.name + (field === "photoChecked" ? " 사진 확인" : " 국기원비 납부")}
                      onChange={(event) => void save({ action: "check", id: entry.id, field, value: event.target.checked })} />
                  </td>
                ))}
                <td className="px-3 py-2.5">
                  <button type="button" disabled={busy} className="text-xs text-muted underline"
                    onClick={() => {
                      if (confirm(entry.name + " 학생을 이 회차 명단에서 제외할까요?")) void save({ action: "remove", id: entry.id });
                    }}>명단에서 제외</button>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="p-6 text-center text-muted">
              {ready ? "학생 관리에서 이 회차에 필요한 아이를 선택해 주세요."
                : error ? "명단을 표시할 수 없어요." : "명단을 불러오는 중이에요."}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {picker && <StudentPicker students={students.filter((student) => !added.has(student.id))}
        busy={busy} error={error} onClose={() => { setPicker(false); setError(""); }}
        onAdd={async (ids) => { if (await save({ action: "add", ids })) setPicker(false); }} />}
    </section>
  );
}

function StudentPicker({ students, busy, error, onClose, onAdd }: {
  students: Student[]; busy: boolean; error: string; onClose: () => void; onAdd: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const candidates = students.filter((student) => student.name.includes(search.trim())).sort(studentOrder);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="kukkiwon-student-picker"
        className="flex max-h-[85dvh] w-full max-w-lg flex-col gap-3 rounded-xl bg-paper p-4 shadow-xl">
        <header className="flex items-center justify-between">
          <h2 id="kukkiwon-student-picker" className="font-semibold">심사 대상 학생 선택</h2>
          <button type="button" aria-label="닫기" onClick={onClose} disabled={busy} className="rounded p-1 hover:bg-line-soft"><X size={18} /></button>
        </header>
        <input type="search" autoFocus className="form-input" value={search} onChange={(event) => setSearch(event.target.value)}
          aria-label="학생 이름 검색" placeholder="이름으로 검색" />
        <ul className="min-h-0 overflow-auto rounded border border-line">
          {candidates.map((student) => <li key={student.id} className="border-b border-line last:border-b-0">
            <label className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-sm hover:bg-line-soft">
              <input type="checkbox" checked={selected.has(student.id)} disabled={busy} onChange={(event) => {
                const checked = event.target.checked;
                setSelected((previous) => {
                  const next = new Set(previous);
                  if (checked) next.add(student.id);
                  else next.delete(student.id);
                  return next;
                });
              }} />
              <span className="font-medium">{student.name}</span><span className="ml-auto text-xs text-muted">{student.birthDate}</span>
            </label>
          </li>)}
          {!candidates.length && <li className="p-4 text-center text-sm text-muted">선택할 학생이 없어요.</li>}
        </ul>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <footer className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="rounded border border-line px-3 py-2 text-sm">취소</button>
          <button type="button" disabled={busy || !selected.size} onClick={() => onAdd([...selected])}
            className="rounded bg-ink px-3 py-2 text-sm text-paper disabled:opacity-50">{selected.size}명 추가</button>
        </footer>
      </section>
    </div>
  );
}
