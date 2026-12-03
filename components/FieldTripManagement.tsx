"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Student } from "../lib/types";

type Entry = {
  id: string;
  name: string;
  paid: boolean;
  amount: string;
  paidOn: string;
  method: string;
};

const EMPTY_ENTRY: Entry = { id: "", name: "", paid: false, amount: "", paidOn: "", method: "" };
const KEY_PREFIX = "bhtkd.fieldTrips.";
const money = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });

export default function FieldTripManagement({ students }: { students: Student[] }) {
  const [period, setPeriod] = useState(() => {
    const parts = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", year: "numeric", month: "numeric",
    }).formatToParts();
    return {
      year: Number(parts.find((part) => part.type === "year")?.value),
      month: Number(parts.find((part) => part.type === "month")?.value),
    };
  });
  const key = KEY_PREFIX + period.year + "-" + String(period.month).padStart(2, "0");
  const [monthData, setMonthData] = useState<{ key: string; entries: Entry[] } | null>(null);
  const [form, setForm] = useState(EMPTY_ENTRY);
  const [error, setError] = useState("");
  const ready = monthData?.key === key;
  const entries = ready ? monthData.entries : [];
  const paidCount = entries.filter((entry) => entry.paid).length;
  const total = entries.reduce((sum, entry) => sum + (entry.paid ? Number(entry.amount) : 0), 0);

  useEffect(() => {
    function load() {
      try {
        const saved = localStorage.getItem(key);
        const parsed = saved ? JSON.parse(saved) : [];
        if (!Array.isArray(parsed)) throw new Error("Invalid field trip entries");
        setMonthData({ key, entries: parsed });
        setError("");
      } catch {
        setMonthData(null);
        setError("이 달의 기록을 불러오지 못했어요.");
      }
    }
    load();
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) load();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  function changePeriod(year: number, month: number) {
    setForm(EMPTY_ENTRY);
    setError("");
    setPeriod({ year, month });
  }

  function saveEntries(update: (previous: Entry[]) => Entry[]) {
    if (!ready) return false;
    try {
      const saved = localStorage.getItem(key);
      const next = update(saved ? JSON.parse(saved) : []);
      localStorage.setItem(key, JSON.stringify(next));
      setMonthData({ key, entries: next });
      setError("");
      return true;
    } catch {
      setError("기록을 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");
      return false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) return;
    const entry = { ...form, name, id: form.id || crypto.randomUUID() };
    if (saveEntries((previous) => form.id
      ? previous.map((item) => item.id === form.id ? entry : item)
      : [...previous, entry])) setForm(EMPTY_ENTRY);
  }

  return (
    <section className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">체험학습</h1>
        <p className="mt-1 text-sm text-muted">월별 참가 명단과 결제 내역을 관리하세요. 기록은 이 브라우저에 저장됩니다.</p>
      </header>

      <div className="flex flex-wrap gap-3">
        <label className="text-sm text-ink-soft">
          연도
          <select value={period.year} onChange={(event) => changePeriod(Number(event.target.value), period.month)} className="form-input ml-2">
            {Array.from({ length: 31 }, (_, index) => period.year - 15 + index)
              .map((year) => <option key={year} value={year}>{year}년</option>)}
          </select>
        </label>
        <label className="text-sm text-ink-soft">
          월
          <select value={period.month} onChange={(event) => changePeriod(period.year, Number(event.target.value))} className="form-input ml-2">
            {Array.from({ length: 12 }, (_, index) => index + 1)
              .map((month) => <option key={month} value={month}>{month}월</option>)}
          </select>
        </label>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["참가 인원", entries.length + "명"],
          ["결제 완료", paidCount + "명"],
          ["미결제", entries.length - paidCount + "명"],
          ["받은 금액", money.format(total)],
        ].map(([label, value]) => (
          <div key={label} className="border border-line p-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-ink">{ready ? value : "—"}</dd>
          </div>
        ))}
      </dl>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <form onSubmit={submit} className="space-y-3 border border-line p-4">
        <h2 className="font-semibold text-ink">{form.id ? "참가 기록 수정" : "참가 학생 추가"}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm text-ink-soft">
            학생 이름
            <input required maxLength={80} list="field-trip-students" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="form-input mt-1 w-full" />
            <datalist id="field-trip-students">
              {Array.from(new Set(students.map((student) => student.name))).map((name) => <option key={name} value={name} />)}
            </datalist>
          </label>
          <label className="text-sm text-ink-soft">
            결제 상태
            <select value={form.paid ? "paid" : "unpaid"} onChange={(event) => setForm({ ...form, paid: event.target.value === "paid" })} className="form-input mt-1 w-full">
              <option value="unpaid">미결제</option>
              <option value="paid">결제 완료</option>
            </select>
          </label>
          <label className="text-sm text-ink-soft">
            금액 (원)
            <input type="number" min="0" max="999999999" step="1" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} className="form-input mt-1 w-full" />
          </label>
          <label className="text-sm text-ink-soft">
            결제일
            <input type="date" value={form.paidOn} onChange={(event) => setForm({ ...form, paidOn: event.target.value })} className="form-input mt-1 w-full" />
          </label>
          <label className="text-sm text-ink-soft">
            결제 수단
            <select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })} className="form-input mt-1 w-full">
              <option value="">미입력</option>
              <option>계좌이체</option><option>카드</option><option>현금</option><option>기타</option>
            </select>
          </label>
        </div>
        <div className="flex justify-end gap-2">
          {form.id && <button type="button" onClick={() => setForm(EMPTY_ENTRY)} className="border border-line px-4 py-2 text-sm">취소</button>}
          <button type="submit" disabled={!ready} className="bg-ink px-4 py-2 text-sm text-paper disabled:opacity-50">{form.id ? "수정 저장" : "명단에 추가"}</button>
        </div>
      </form>

      <div className="overflow-x-auto border border-line">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <caption className="sr-only">{period.year}년 {period.month}월 체험학습 참가 및 결제 명단</caption>
          <thead className="bg-line-soft">
            <tr>{["이름", "결제 상태", "금액", "결제일", "결제 수단", "관리"].map((label) => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className="border-t border-line">
                <th scope="row" className="px-3 py-2 font-medium">{entry.name}</th>
                <td className="px-3 py-2">{entry.paid ? "결제 완료" : "미결제"}</td>
                <td className="px-3 py-2">{entry.amount ? money.format(Number(entry.amount)) : "—"}</td>
                <td className="px-3 py-2">{entry.paidOn || "—"}</td>
                <td className="px-3 py-2">{entry.method || "—"}</td>
                <td className="space-x-3 px-3 py-2">
                  <button type="button" onClick={() => setForm(entry)} className="underline">수정</button>
                  <button type="button" onClick={() => {
                    if (confirm(entry.name + " 학생의 참가 기록을 삭제할까요?")
                      && saveEntries((previous) => previous.filter((item) => item.id !== entry.id))
                      && form.id === entry.id) setForm(EMPTY_ENTRY);
                  }} className="text-red-700 underline">삭제</button>
                </td>
              </tr>
            ))}
            {ready && entries.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">이번 달에 등록한 참가 학생이 없어요.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
