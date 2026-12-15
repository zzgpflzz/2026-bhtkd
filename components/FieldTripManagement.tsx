"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Entry = {
  id: string;
  name: string;
  paid: boolean;
  amount: string;
};

type TripEvent = { id: string; name: string; fee?: string; entries: Entry[] };
type MonthData = { events: TripEvent[] };

const EMPTY_ENTRY = { id: "", name: "" };
const KEY_PREFIX = "bhtkd.fieldTrips.";
const money = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });

function parseMonth(saved: string | null): MonthData {
  if (!saved) return { events: [] };
  const parsed = JSON.parse(saved);
  if (Array.isArray(parsed)) {
    return {
      events: parsed.length ? [{ id: "legacy", name: "기존 체험학습", entries: parsed }] : [],
    };
  }
  if (Array.isArray(parsed?.events)) return parsed;
  throw new Error("Invalid field trip data");
}

export default function FieldTripManagement({ onAuthChange, vacation = false }: { onAuthChange: (authenticated: boolean) => void; vacation?: boolean }) {
  const [period, setPeriod] = useState(() => {
    const parts = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", year: "numeric", month: "numeric",
    }).formatToParts();
    return {
      year: Number(parts.find((part) => part.type === "year")?.value),
      month: Number(parts.find((part) => part.type === "month")?.value),
    };
  });
  const month = period.year + "-" + String(period.month).padStart(2, "0");
  const key = vacation ? "vacation-classes" : KEY_PREFIX + month;
  const url = vacation ? "/api/field-trips?kind=vacation" : "/api/field-trips?month=" + month;
  const title = vacation ? "방학특강" : "체험학습";
  const eventLabel = vacation ? "특강" : "행사";
  const [monthData, setMonthData] = useState<(MonthData & { key: string; revision: number }) | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "setup" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [localEvents, setLocalEvents] = useState<TripEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [eventName, setEventName] = useState("");
  const [eventFee, setEventFee] = useState("");
  const [legacyFee, setLegacyFee] = useState("");
  const [form, setForm] = useState(EMPTY_ENTRY);
  const [error, setError] = useState("");
  const ready = monthData?.key === key;
  const events = ready ? monthData.events : [];
  const selectedEvent = events.find((trip) => trip.id === selectedEventId) ?? events[0];
  const entries = [...(selectedEvent?.entries ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ko-KR"));
  const paidCount = entries.filter((entry) => entry.paid).length;
  const amountFor = (entry: Entry) => entry.amount || selectedEvent?.fee || "";
  const expectedTotal = entries.reduce((sum, entry) => sum + Number(amountFor(entry)), 0);
  const total = entries.reduce((sum, entry) => sum + (entry.paid ? Number(amountFor(entry)) : 0), 0);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    setMonthData(null);
    try {
      const moved = vacation || localStorage.getItem(key + ".imported") === "1";
      setLocalEvents(moved ? [] : parseMonth(localStorage.getItem(key)).events);
    } catch {
      setLocalEvents([]);
    }
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 401) return onAuthChange(false);
        if (response.status === 503) return setStatus("setup");
        if (!response.ok) throw new Error("Field trip records unavailable");
        const saved = await response.json();
        if (controller.signal.aborted) return;
        setMonthData({ ...saved, key });
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [key, url, reload, onAuthChange, vacation]);

  function changePeriod(year: number, month: number) {
    setForm(EMPTY_ENTRY);
    setError("");
    setSelectedEventId("");
    setEventName("");
    setEventFee("");
    setLegacyFee("");
    setPeriod({ year, month });
  }

  async function saveMonth(update: (previous: MonthData) => MonthData, optimistic = false) {
    if (!monthData || !ready || busy) return false;
    setBusy(true);
    setError("");
    try {
      const next = update(monthData);
      if (optimistic) setMonthData({ ...monthData, ...next });
      const response = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...next, revision: monthData.revision }),
      });
      if (response.status === 401) {
        onAuthChange(false);
        return false;
      }
      if (response.status === 409) {
        if (optimistic) setMonthData(monthData);
        setError("다른 기기에서 이 달의 기록을 수정했어요. 최신 기록을 불러왔으니 다시 저장해 주세요.");
        setReload((value) => value + 1);
        return false;
      }
      if (!response.ok) throw new Error("Field trip save failed");
      setMonthData({ ...await response.json(), key });
      return true;
    } catch {
      if (optimistic) setMonthData(monthData);
      setError("기록을 저장하지 못했어요. 다시 시도해 주세요.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function importLocalMonth() {
    if (!localEvents.length) return;
    const imported = await saveMonth((previous) => {
      const merged = [...previous.events];
      for (const local of localEvents) {
        const index = merged.findIndex((trip) => trip.id === local.id);
        if (index === -1) {
          merged.push(local);
          continue;
        }
        const existing = merged[index];
        const ids = new Set(existing.entries.map((entry) => entry.id));
        merged[index] = { ...existing, entries: [
          ...existing.entries,
          ...local.entries.filter((entry) => !ids.has(entry.id)),
        ] };
      }
      return { events: merged };
    });
    if (!imported) return;
    try { localStorage.setItem(key + ".imported", "1"); } catch { /* Keep the original backup. */ }
    setLocalEvents([]);
  }

  async function saveEntries(update: (previous: Entry[]) => Entry[], optimistic = false) {
    if (!selectedEvent) return false;
    return saveMonth((previous) => {
      if (!previous.events.some((trip) => trip.id === selectedEvent.id)) {
        throw new Error("Field trip event missing");
      }
      return { events: previous.events.map((trip) =>
        trip.id === selectedEvent.id ? { ...trip, entries: update(trip.entries) } : trip,
      ) };
    }, optimistic);
  }

  async function addEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = eventName.trim();
    if (!name || !/^\d{1,9}$/.test(eventFee)) return;
    const trip = { id: crypto.randomUUID(), name, fee: eventFee, entries: [] };
    if (await saveMonth((previous) => ({ events: [...previous.events, trip] }))) {
      setSelectedEventId(trip.id);
      setEventName("");
      setEventFee("");
      setLegacyFee("");
      setForm(EMPTY_ENTRY);
    }
  }

  async function setExistingEventFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedEvent || selectedEvent.fee !== undefined || !/^\d{1,9}$/.test(legacyFee)) return;
    if (await saveMonth((previous) => ({ events: previous.events.map((trip) =>
      trip.id === selectedEvent.id ? { ...trip, fee: legacyFee } : trip,
    ) }))) setLegacyFee("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) return;
    if (!vacation && entries.some((entry) =>
      entry.id !== form.id && entry.name.trim().normalize("NFC") === name.normalize("NFC"),
    )) {
      setError("이 행사에 이미 등록된 이름이에요.");
      return;
    }
    const id = form.id || crypto.randomUUID();
    if (await saveEntries((previous) => form.id
      ? previous.map((item) => item.id === id ? { ...item, name } : item)
      : [...previous, { id, name, paid: false, amount: "" }])) setForm(EMPTY_ENTRY);
  }

  if (status !== "ready") {
    return (
      <div className="space-y-2">
        <p role="status" className="text-sm text-muted">
          {status === "loading" ? title + " 기록을 불러오는 중이에요."
            : status === "setup" ? "관리자 인증 설정을 확인해 주세요."
            : title + " 기록을 불러오지 못했어요."}
        </p>
        {status === "error" && <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>다시 시도</button>}
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        <p className="mt-1 text-sm text-muted">{vacation ? "특강별 참가 명단과 결제 내역을 관리하세요." : "월별 참가 명단과 결제 내역을 관리하세요. 기록은 기기 간에 공유됩니다."}</p>
      </header>

      <div className="space-y-4 rounded-xl border border-line bg-paper p-4 sm:p-5">
        {!vacation && <div className="flex flex-wrap gap-3">
          <label className="text-sm text-ink-soft">
            연도
            <select disabled={busy} value={period.year} onChange={(event) => changePeriod(Number(event.target.value), period.month)} className="form-input ml-2">
              {Array.from({ length: 31 }, (_, index) => period.year - 15 + index)
                .map((year) => <option key={year} value={year}>{year}년</option>)}
            </select>
          </label>
          <label className="text-sm text-ink-soft">
            월
            <select disabled={busy} value={period.month} onChange={(event) => changePeriod(period.year, Number(event.target.value))} className="form-input ml-2">
              {Array.from({ length: 12 }, (_, index) => index + 1)
                .map((month) => <option key={month} value={month}>{month}월</option>)}
            </select>
          </label>
        </div>}

        <div className={"grid gap-3 sm:grid-cols-2 " + (vacation ? "" : "border-t border-line pt-4")}>
          {events.length > 0 && (
            <label className="block text-sm font-medium text-ink-soft">
              확인할 {eventLabel}
              <select disabled={busy} value={selectedEvent?.id ?? ""} onChange={(event) => {
                setSelectedEventId(event.target.value);
                setForm(EMPTY_ENTRY);
                setLegacyFee("");
              }} className="form-input mt-1 w-full">
                {events.map((trip) => <option key={trip.id} value={trip.id}>{trip.name}</option>)}
              </select>
            </label>
          )}
          <form onSubmit={addEvent} className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 text-sm text-ink-soft">
              새 {eventLabel} 이름
              <input required maxLength={80} value={eventName} onChange={(event) => setEventName(event.target.value)}
                placeholder={vacation ? "예) 겨울방학 줄넘기 특강" : "예) 겨울 눈썰매 체험"} className="form-input mt-1 w-full" />
            </label>
            <label className="w-28 text-sm text-ink-soft">
              1인 참가비 (원)
              <input required type="number" min="0" max="999999999" step="1" value={eventFee}
                onChange={(event) => setEventFee(event.target.value)} className="form-input mt-1 w-full" />
            </label>
            <button type="submit" disabled={!ready || busy} className="shrink-0 border border-line px-3 py-2 text-sm disabled:opacity-50">{eventLabel} 추가</button>
          </form>
        </div>
      </div>

      {localEvents.length > 0 && (
        <button type="button" onClick={importLocalMonth} disabled={busy}
          className="rounded-lg border border-line px-4 py-2 text-sm disabled:opacity-50">
          이 달의 브라우저 기록 가져오기
        </button>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {ready && !selectedEvent && <p className="text-sm text-muted">{eventLabel}을 추가하면 참가 명단을 작성할 수 있어요.</p>}

      {selectedEvent && (
        <div key={selectedEvent.id} className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink">{selectedEvent.name}</h2>
            {selectedEvent.fee !== undefined && <p className="text-sm text-muted">1인 참가비 {money.format(Number(selectedEvent.fee))}</p>}
          </div>
          {selectedEvent.fee === undefined && (
            <form onSubmit={setExistingEventFee} className="flex items-end gap-2">
              <label className="text-sm text-ink-soft">1인 참가비 (원)
                <input required type="number" min="0" max="999999999" step="1" value={legacyFee}
                  onChange={(event) => setLegacyFee(event.target.value)} className="form-input mt-1 block w-32" />
              </label>
              <button type="submit" disabled={busy} className="rounded border border-line px-3 py-2 text-sm">참가비 설정</button>
            </form>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {[
            ["참가 인원", entries.length + "명"],
            ["결제 완료", paidCount + "명"],
            ["미결제", entries.length - paidCount + "명"],
            ["전체 참가비", money.format(expectedTotal)],
            ["받은 금액", money.format(total)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-line bg-paper p-3 sm:p-4">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-ink">{ready ? value : "—"}</dd>
            </div>
          ))}
        </dl>

        <form onSubmit={submit} className="space-y-3 rounded-xl border border-line bg-paper p-4 sm:p-5">
          <h2 className="font-semibold text-ink">{form.id ? "참가 기록 수정" : "참가 학생 추가"}</h2>
          <label className="block text-sm text-ink-soft">
            학생 이름
            <input required maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })}
              className="form-input mt-1 w-full max-w-sm" />
          </label>
          <div className="flex justify-end gap-2">
            {form.id && <button type="button" onClick={() => setForm(EMPTY_ENTRY)} className="border border-line px-4 py-2 text-sm">취소</button>}
            <button type="submit" disabled={!ready || busy} className="bg-ink px-4 py-2 text-sm text-paper disabled:opacity-50">{form.id ? "수정 저장" : "명단에 추가"}</button>
          </div>
        </form>

        <div className="overflow-x-auto rounded-xl border border-line bg-paper">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <caption className="sr-only">{!vacation && `${period.year}년 ${period.month}월 `}{selectedEvent.name} 참가 및 결제 명단</caption>
            <thead className="bg-line-soft">
              <tr>{["이름", "결제 상태", "금액", "관리"].map((label) => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="border-t border-line">
                  <th scope="row" className="px-3 py-2 font-medium">{entry.name}</th>
                  <td className="px-3 py-2">
                    <label className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={entry.paid} disabled={busy} aria-label={entry.name + " 납부 확인"}
                        onChange={(event) => {
                          const paid = event.target.checked;
                          void saveEntries((previous) => previous.map((item) => item.id === entry.id ? { ...item, paid } : item), true);
                        }} />
                      {entry.paid ? "결제 완료" : "미결제"}
                    </label>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {vacation ? (
                      <form className="flex items-center gap-2" key={amountFor(entry)} onSubmit={(event) => {
                        event.preventDefault();
                        const amount = new FormData(event.currentTarget).get("amount");
                        if (typeof amount !== "string" || !/^\d{1,9}$/.test(amount) || amount === amountFor(entry)) return;
                        void saveEntries((previous) => previous.map((item) =>
                          item.id === entry.id ? { ...item, amount } : item,
                        ));
                      }}>
                        <input type="number" name="amount" required min="0" max="999999999" step="1"
                          defaultValue={amountFor(entry)} disabled={busy} aria-label={entry.name + " 참가비 (원)"}
                          className="form-input w-24" />
                        <span className="text-muted">원</span>
                        <button type="submit" disabled={busy} className="underline">저장</button>
                      </form>
                    ) : amountFor(entry) ? money.format(Number(amountFor(entry))) : "—"}
                  </td>
                  <td className="space-x-3 px-3 py-2">
                    <button type="button" onClick={() => setForm({ id: entry.id, name: entry.name })} className="underline">수정</button>
                    <button type="button" onClick={async () => {
                      if (confirm(entry.name + " 학생의 참가 기록을 삭제할까요?")
                        && await saveEntries((previous) => previous.filter((item) => item.id !== entry.id))
                        && form.id === entry.id) setForm(EMPTY_ENTRY);
                    }} className="text-red-700 underline">삭제</button>
                  </td>
                </tr>
              ))}
              {ready && entries.length === 0 && (
                <tr><td colSpan={4} className="px-3 py-6 text-center text-muted">이 {eventLabel}에 등록한 참가 학생이 없어요.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        </div>
      )}
    </section>
  );
}
