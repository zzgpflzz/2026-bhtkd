"use client";

import { Fragment, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Award, Medal as MedalIcon, Plus, Trophy as TrophyIcon } from "lucide-react";
import {
  MEDALS_PER_TROPHY, currentMedalMonth, earnedTrophies, readMedalRecord,
  type Medal, type MedalBook, type MedalChange, type MedalRecord, type Trophy,
} from "../lib/medal-awards";

type StudentRow = { id: string; name: string; grade: string; gradeOrder: number };
type MedalView = "excel" | "cycle" | "overview";
type MedalSort = "grade" | "ascending" | "descending";
type Saved = { book: MedalBook; revision: number };
type ImportRow = { studentId: string; medal: Medal; zero: boolean };
type ImportPlan = { rows: ImportRow[]; unmatched: string[]; ambiguous: string[]; skipped: number };
type Editor = { kind: "medal"; value: Medal } | { kind: "trophy"; value: Trophy };
const API = "/api/field-trips/medals";
const formatMonth = (month: string) => month ? month.slice(0, 4) + "년 " + Number(month.slice(5)) + "월" : "월 미기록";
const nameKey = (name: string) => name.normalize("NFC").replace(/\s/g, "");

const ERRORS: Record<string, string> = {
  revision_conflict: "다른 직원이 기록을 바꿨어요. 최신 기록을 불러왔으니 다시 확인해 주세요.",
  trophy_in_use: "이 메달을 삭제하려면 연결된 트로피 지급 기록을 먼저 삭제해 주세요.",
  trophy_limit: "메달 3회마다 트로피를 한 개 기록할 수 있어요.",
  invalid_student: "학생 관리에서 해당 학생의 등록 상태를 확인해 주세요.",
};

async function readWorkbook(file: File, students: StudentRow[]): Promise<ImportPlan> {
  const { read, utils } = await import("xlsx");
  const workbook = read(await file.arrayBuffer(), { type: "array" });
  const plan: ImportPlan = { rows: [], unmatched: [], ambiguous: [], skipped: 0 };
  const index = new Map<string, StudentRow[]>();
  for (const student of students) {
    const key = nameKey(student.name);
    index.set(key, [...(index.get(key) ?? []), student]);
  }
  const unmatched = new Set<string>();
  const ambiguous = new Set<string>();
  let recognized = false;
  for (const sheetName of workbook.SheetNames) {
    const grid = utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: null, blankrows: true, raw: true });
    const headerIndex = grid.findIndex((row) => row.some((value, column) =>
      value === "이름" && row[column + 1] === "1회" && row[column + 2] === "2회" && row[column + 3] === "3회"));
    if (headerIndex < 0) continue;
    recognized = true;
    const columns = grid[headerIndex].flatMap((value, index) => value === "이름"
      && grid[headerIndex][index + 1] === "1회" && grid[headerIndex][index + 2] === "2회"
      && grid[headerIndex][index + 3] === "3회" ? [index] : []);
    for (const row of grid.slice(headerIndex + 1)) {
      for (const column of columns) {
        const name = typeof row[column] === "string" ? row[column].trim() : "";
        const cells = [row[column + 1], row[column + 2], row[column + 3]];
        if (!name || !cells.some((value) => value !== null && value !== undefined && value !== "")) continue;
        const matched = index.get(nameKey(name)) ?? [];
        if (!matched.length) { unmatched.add(name); continue; }
        if (matched.length !== 1) { ambiguous.add(name); continue; }
        cells.forEach((value, slot) => {
          if (value === null || value === undefined || value === "") return;
          const zero = value === 0 || value === "0";
          if (!zero && typeof value !== "string") { plan.skipped++; return; }
          const subject = zero ? "" : String(value).trim().slice(0, 80);
          if (!zero && !subject) return;
          const title = "최우수상";
          const input = [sheetName, matched[0].id, slot, subject, zero].join("|");
          let hash = 2166136261;
          for (const character of input) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
          plan.rows.push({ studentId: matched[0].id, zero, medal: {
            id: "xls-" + slot + "-" + (hash >>> 0).toString(16), title, subject, month: "",
          } });
        });
      }
    }
  }
  if (!recognized) throw new Error("이름과 1회·2회·3회 열이 있는 메달 현황표를 선택해 주세요.");
  return { ...plan, unmatched: [...unmatched], ambiguous: [...ambiguous] };
}

export default function MedalAwards({ students, onAuthChange }: {
  students: StudentRow[];
  onAuthChange: (authenticated: boolean) => void;
}) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [view, setView] = useState<MedalView>("excel");
  const [sort, setSort] = useState<MedalSort>("grade");
  const [onlyDue, setOnlyDue] = useState(false);
  const [search, setSearch] = useState("");
  const [grade, setGrade] = useState("");
  const [month, setMonth] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [includeZeros, setIncludeZeros] = useState(false);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    try {
      const preference = localStorage.getItem("bhtkd.medalAwards.view");
      if (preference === "overview" || preference === "cycle" || preference === "excel") setView(preference);
    } catch { /* The default view remains usable. */ }
  }, []);

  function selectView(value: MedalView) {
    setView(value);
    try { localStorage.setItem("bhtkd.medalAwards.view", value); } catch { /* Keep the current tab usable. */ }
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(API, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 401) return onAuthChange(false);
        if (!response.ok) throw new Error("read_failed");
        const data = await response.json();
        if (!controller.signal.aborted) setSaved(data);
      }).catch(() => {
        if (!controller.signal.aborted) setError("메달 수상 기록을 불러오지 못했어요.");
      });
    return () => controller.abort();
  }, [retry, onAuthChange]);

  async function save(change: MedalChange) {
    if (!saved || busy) return false;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(API, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: saved.revision, change }),
      });
      if (response.status === 401) { onAuthChange(false); return false; }
      const data = await response.json();
      if (!response.ok) {
        setError(ERRORS[data.error] ?? "수상 기록을 저장하지 못했어요.");
        if (data.error === "revision_conflict") setRetry((value) => value + 1);
        return false;
      }
      setSaved(data);
      return true;
    } catch {
      setError("수상 기록을 저장하지 못했어요. 다시 시도해 주세요.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!saved) return <div className="space-y-2 text-sm text-muted">
    <p role="status">{error || "메달 수상 기록을 불러오는 중이에요."}</p>
    {error && <button type="button" className="underline" onClick={() => { setError(""); setRetry((value) => value + 1); }}>다시 시도</button>}
  </div>;

  const { book } = saved;
  const ordered = [...students].sort((a, b) => a.gradeOrder - b.gradeOrder || a.name.localeCompare(b.name, "ko"));
  const gradeOptions = [...new Set(ordered.map((student) => student.grade))];
  const visible = ordered.filter((student) => {
    const record = readMedalRecord(book, student.id);
    return nameKey(student.name).includes(nameKey(search)) && (!grade || student.grade === grade)
      && (!onlyDue || earnedTrophies(record) > record.trophies.length)
      && (!month || record.medals.some((medal) => medal.month === month) || record.trophies.some((trophy) => trophy.month === month));
  });
  if (sort !== "grade") {
    visible.sort((a, b) => {
      const difference = readMedalRecord(book, a.id).medals.length - readMedalRecord(book, b.id).medals.length;
      return (sort === "ascending" ? difference : -difference)
        || a.gradeOrder - b.gradeOrder || a.name.localeCompare(b.name, "ko");
    });
  }
  const selected = visible.find((student) => student.id === selectedId) ?? visible[0];
  const record = selected ? readMedalRecord(book, selected.id) : null;
  const total = visible.reduce((summary, student) => {
    const item = readMedalRecord(book, student.id);
    return {
      medals: summary.medals + item.medals.filter((medal) => !month || medal.month === month).length,
      trophies: summary.trophies + item.trophies.filter((trophy) => !month || trophy.month === month).length,
      due: summary.due + earnedTrophies(item) - item.trophies.length,
    };
  }, { medals: 0, trophies: 0, due: 0 });

  const candidates = plan?.rows.filter((row) => (includeZeros || !row.zero)
    && !readMedalRecord(book, row.studentId).medals.some((medal) => medal.id === row.medal.id)) ?? [];

  function openEditor(kind: Editor["kind"]) {
    setError("");
    const id = crypto.randomUUID();
    const date = month || currentMedalMonth();
    setEditor(kind === "medal" ? { kind, value: { id, month: date, title: "최우수상", subject: "" } }
      : { kind, value: { id, month: date } });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !editor) return;
    const change: MedalChange = editor.kind === "medal"
      ? { action: "medal", studentId: selected.id, medal: editor.value }
      : { action: "trophy", studentId: selected.id, trophy: editor.value };
    if (await save(change)) { setEditor(null); setMessage("수상 기록을 저장했어요."); }
  }

  async function importAwards() {
    if (!candidates.length) return;
    if (await save({ action: "import", rows: candidates.map(({ studentId, medal }) => ({ studentId, medal })) })) {
      setMessage("엑셀 메달 " + candidates.length + "건을 가져왔어요.");
      setPlan(null);
    }
  }

  function resetSelection() {
    setEditor(null);
    setError("");
  }

  return (
    <section className="mx-auto max-w-7xl space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">메달 수상 현황</h1>
          <p className="mt-1 text-sm text-muted">메달 {MEDALS_PER_TROPHY}회당 트로피 1개</p>
        </div>
        <label className="cursor-pointer rounded-lg border border-line px-3 py-2 text-sm hover:bg-line-soft">
          {reading ? "엑셀 확인 중…" : "엑셀 가져오기"}
          <input type="file" className="sr-only" accept=".xlsx,.xlsm" disabled={reading || busy}
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              setReading(true); setError(""); setMessage(""); setPlan(null); setIncludeZeros(false);
              try { setPlan(await readWorkbook(file, students)); }
              catch (failure) { setError(failure instanceof Error ? failure.message : "엑셀을 읽지 못했어요."); }
              finally { setReading(false); }
            }} />
        </label>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm font-medium text-ink">{message}</p>}
      {plan && (
        <section className="space-y-2 rounded-xl border border-line bg-line-soft/40 p-4 text-sm">
          <h2 className="font-semibold">엑셀 가져오기 확인</h2>
          <p>기존 학생과 이름이 일치하는 메달 {candidates.length}건을 가져올 수 있어요. 수상월은 ‘월 미기록’으로 저장됩니다.</p>
          {plan.rows.some((row) => row.zero) && <label className="flex items-center gap-2">
            <input type="checkbox" checked={includeZeros} disabled={busy} onChange={(event) => setIncludeZeros(event.target.checked)} />
            0 표시도 과목 없는 최우수상으로 가져오기
          </label>}
          {!!plan.skipped && <p>숫자로 표시된 다른 값 {plan.skipped}건은 가져오지 않아요.</p>}
          {!!plan.unmatched.length && <p className="break-words">학생 관리에서 찾지 못한 이름 · {plan.unmatched.join(", ")}</p>}
          {!!plan.ambiguous.length && <p className="break-words">동명이인이라 건너뛴 이름 · {plan.ambiguous.join(", ")}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy || !candidates.length} onClick={importAwards}
              className="rounded bg-ink px-3 py-2 text-paper disabled:opacity-50">가져오기</button>
            <button type="button" disabled={busy} onClick={() => setPlan(null)} className="rounded border border-line px-3 py-2">취소</button>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-line p-1" aria-label="보기 방식">
          {([["excel", "엑셀식 보기"], ["cycle", "메달 3칸 표"], ["overview", "기존 현황 보기"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={view === value} onClick={() => selectView(value)}
              className={"rounded px-3 py-1.5 text-sm " + (view === value ? "bg-ink text-paper" : "text-ink-soft hover:bg-line-soft")}>
              {label}
            </button>
          ))}
        </div>
        {view !== "overview" && <p className="text-xs text-muted">아직 지급하지 않은 트로피부터 메달 3칸을 표시해요.</p>}
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-paper p-3">
        <label className="text-xs font-medium text-ink-soft">학생 이름
          <input type="search" className="form-input mt-1 block" value={search} placeholder="이름 검색" disabled={busy}
            onChange={(event) => { setSearch(event.target.value); resetSelection(); }} />
        </label>
        <label className="text-xs font-medium text-ink-soft">학년
          <select className="form-input mt-1 block" value={grade} disabled={busy} onChange={(event) => {
            setGrade(event.target.value); resetSelection();
          }}>
            <option value="">전체 학년</option>
            {gradeOptions.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-ink-soft">수상월
          <input type="month" className="form-input mt-1 block" value={month} disabled={busy}
            onChange={(event) => { setMonth(event.target.value); resetSelection(); }} />
        </label>
        <label className="text-xs font-medium text-ink-soft">정렬
          <select className="form-input mt-1 block" value={sort} disabled={busy}
            onChange={(event) => setSort(event.target.value as MedalSort)}>
            <option value="grade">학년·이름순</option>
            <option value="ascending">누적 메달 적은 순 ↑</option>
            <option value="descending">누적 메달 많은 순 ↓</option>
          </select>
        </label>
        <label className="mb-1 flex items-center gap-2 text-sm text-ink-soft">
          <input type="checkbox" checked={onlyDue} disabled={busy} onChange={(event) => {
            setOnlyDue(event.target.checked); resetSelection();
          }} />
          지급 대기만
        </label>
        {month && <button type="button" className="rounded border border-line px-3 py-2 text-sm" disabled={busy} onClick={() => {
          setMonth(""); resetSelection();
        }}>전체 월</button>}
      </div>

      <dl className="grid gap-2 sm:grid-cols-3">
        {([["메달 수상", total.medals], ["트로피 지급", total.trophies], ["지급 대기", total.due]] as const).map(([label, count]) => (
          <div key={label} className="flex items-center justify-between rounded-lg border border-line bg-paper px-3 py-2">
            <dt className="text-sm text-ink-soft">{label}</dt><dd className="font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>

      <div className={"grid items-start gap-4 " + (view === "overview" ? "xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : "")}>
        {view === "excel" ? (
          <MedalExcelTable students={visible} book={book} selectedId={selected?.id} month={month}
            disabled={busy} onSelect={(id) => { setSelectedId(id); resetSelection(); }} />
        ) : view === "cycle" ? (
          <MedalCycleTable students={visible} book={book} selectedId={selected?.id}
            disabled={busy} onSelect={(id) => { setSelectedId(id); resetSelection(); }} />
        ) : (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-line">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="sticky top-0 bg-line-soft text-xs text-ink-soft">
              <tr>{["학생", "학년", month ? "이달 메달" : "누적 메달", "다음 트로피", "지급/달성"].map((title) =>
                <th scope="col" key={title} className="px-3 py-2">{title}</th>)}</tr>
            </thead>
            <tbody>{visible.map((student) => {
              const item = readMedalRecord(book, student.id);
              const count = month ? item.medals.filter((medal) => medal.month === month).length : item.medals.length;
              const progress = item.medals.length % MEDALS_PER_TROPHY;
              return (
                <tr key={student.id} className={"border-t border-line " + (selected?.id === student.id ? "bg-line-soft/60" : "hover:bg-line-soft/30")}>
                  <th scope="row" className="px-3 py-2 font-medium">
                    <button type="button" disabled={busy} aria-pressed={selected?.id === student.id}
                      onClick={() => { setSelectedId(student.id); resetSelection(); }} className="text-left underline underline-offset-2">{student.name}</button>
                  </th>
                  <td className="px-3 py-2 text-muted">{student.grade}</td><td className="px-3 py-2 tabular-nums">{count}회</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1" aria-label={progress + " / " + MEDALS_PER_TROPHY}>
                      {Array.from({ length: MEDALS_PER_TROPHY }, (_, i) => <span key={i} aria-hidden="true"
                        className={"h-2.5 w-4 rounded-sm border " + (i < progress ? "border-amber-500 bg-amber-400" : "border-line bg-paper")} />)}
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{item.trophies.length} / {earnedTrophies(item)}</td>
                </tr>
              );
            })}</tbody>
          </table>
          {!visible.length && <p className="p-5 text-center text-sm text-muted">조건에 맞는 학생이 없어요.</p>}
        </div>
        )}

        {selected && record && (
          <section className="space-y-4 rounded-xl border border-line bg-paper p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-semibold">{selected.name}</h2>
                <p className="text-xs text-muted">누적 메달 {record.medals.length}회 · 트로피 {record.trophies.length}개 지급</p></div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="inline-flex items-center gap-1 rounded bg-ink px-2.5 py-2 text-xs text-paper"
                  disabled={busy} onClick={() => openEditor("medal")}><Plus size={14} /> 메달 추가</button>
                <button type="button" className="inline-flex items-center gap-1 rounded border border-line px-2.5 py-2 text-xs disabled:opacity-45"
                  disabled={busy || earnedTrophies(record) <= record.trophies.length} onClick={() => openEditor("trophy")}>
                  <TrophyIcon size={14} /> 트로피 지급 기록
                </button>
              </div>
            </div>

            {editor && (
              <form onSubmit={submit} className="space-y-3 rounded-lg border border-line bg-line-soft/30 p-3">
                {editor.kind === "medal" && <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-medium">상 이름
                    <input required maxLength={80} className="form-input mt-1 w-full" value={editor.value.title}
                      onChange={(event) => setEditor({ ...editor, value: { ...editor.value, title: event.target.value } })} />
                  </label>
                  <label className="text-xs font-medium">과목·부문 (선택)
                    <input maxLength={80} className="form-input mt-1 w-full" value={editor.value.subject} placeholder="예) 품새, 발차기"
                      onChange={(event) => setEditor({ ...editor, value: { ...editor.value, subject: event.target.value } })} />
                  </label>
                </div>}
                <label className="block text-xs font-medium">{editor.kind === "medal" ? "수상월" : "지급월"}
                  <input type="month" className="form-input mt-1 block" value={editor.value.month}
                    onChange={(event) => {
                      const value = event.target.value;
                      setEditor(editor.kind === "medal" ? { ...editor, value: { ...editor.value, month: value } }
                        : { ...editor, value: { ...editor.value, month: value } });
                    }} />
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className="rounded bg-ink px-3 py-2 text-xs text-paper">저장</button>
                  <button type="button" disabled={busy} className="rounded border border-line px-3 py-2 text-xs"
                    onClick={() => setEditor(null)}>취소</button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><MedalIcon size={16} /> 메달 수상 기록</h3>
              {[...record.medals].filter((item) => !month || item.month === month).sort((a, b) => b.month.localeCompare(a.month)).map((medal) => (
                <div key={medal.id} className="flex items-center justify-between gap-2 rounded-md border border-line px-2.5 py-2 text-sm">
                  <div className="min-w-0 break-words"><span className="font-medium">{medal.title}</span>
                    {medal.subject && <span className="ml-2 text-ink-soft">{medal.subject}</span>}
                    <p className="text-xs text-muted">{formatMonth(medal.month)}</p></div>
                  <div className="shrink-0 space-x-2 text-xs">
                    <button type="button" className="underline" disabled={busy} onClick={() => setEditor({ kind: "medal", value: medal })}>수정</button>
                    <button type="button" className="text-red-700 underline" disabled={busy} onClick={() => {
                      if (confirm("이 메달 기록을 삭제할까요?")) void save({ action: "remove-medal", studentId: selected.id, id: medal.id });
                    }}>삭제</button>
                  </div>
                </div>
              ))}
              {!record.medals.some((item) => !month || item.month === month) && <p className="text-xs text-muted">등록된 메달 기록이 없어요.</p>}
            </div>
            <div className="space-y-2 border-t border-line pt-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Award size={16} /> 트로피 지급 기록</h3>
              {[...record.trophies].filter((item) => !month || item.month === month).sort((a, b) => b.month.localeCompare(a.month)).map((trophy) => (
                <div key={trophy.id} className="flex items-center justify-between gap-2 rounded-md border border-line px-2.5 py-2 text-sm">
                  <span>{formatMonth(trophy.month)}</span>
                  <div className="space-x-2 text-xs">
                    <button type="button" className="underline" disabled={busy} onClick={() => setEditor({ kind: "trophy", value: trophy })}>수정</button>
                    <button type="button" className="text-red-700 underline" disabled={busy} onClick={() => {
                      if (confirm("이 트로피 지급 기록을 삭제할까요?")) void save({ action: "remove-trophy", studentId: selected.id, id: trophy.id });
                    }}>삭제</button>
                  </div>
                </div>
              ))}
              {!record.trophies.some((item) => !month || item.month === month) && <p className="text-xs text-muted">등록된 지급 기록이 없어요.</p>}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}

function MedalCycleTable({ students, book, selectedId, disabled, onSelect }: {
  students: StudentRow[]; book: MedalBook; selectedId?: string; disabled: boolean; onSelect: (id: string) => void;
}) {
  return (
    <div className="max-h-[60vh] overflow-auto rounded-xl border border-line">
      <table className="w-full min-w-[690px] border-separate border-spacing-0 text-left text-sm">
        <thead className="sticky top-0 z-10 bg-line-soft text-xs text-ink-soft">
          <tr>{["학생", "학년", "메달 1회", "메달 2회", "메달 3회", "누적 메달", "트로피"].map((title) =>
            <th scope="col" key={title} className="whitespace-nowrap border-b border-r border-line px-3 py-2.5 last:border-r-0">{title}</th>)}</tr>
        </thead>
        <tbody>
          {students.map((student) => {
            const record = readMedalRecord(book, student.id);
            const due = earnedTrophies(record) - record.trophies.length;
            const current = medalsForNextTrophy(record);
            return <tr key={student.id} className={selectedId === student.id ? "bg-line-soft/70"
              : due > 0 ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-line-soft/30"}>
              <th scope="row" className="whitespace-nowrap border-b border-r border-line px-3 py-2 font-medium">
                <button type="button" aria-pressed={selectedId === student.id} disabled={disabled}
                  onClick={() => onSelect(student.id)} className="underline underline-offset-2">{student.name}</button>
              </th>
              <td className="whitespace-nowrap border-b border-r border-line px-3 py-2 text-muted">{student.grade}</td>
              {Array.from({ length: MEDALS_PER_TROPHY }, (_, index) => {
                const medal = current[index];
                return <td key={index} className="min-w-24 max-w-44 border-b border-r border-line px-3 py-2 align-top">
                  {medal ? <>
                    <p className="whitespace-nowrap text-xs font-semibold text-amber-900">{formatMonth(medal.month)}</p>
                    <p className="mt-0.5 break-words text-xs text-ink-soft" title={medal.subject ? medal.title + " · " + medal.subject : medal.title}>
                      {medal.subject || medal.title}
                    </p>
                  </> : <span className="text-muted">—</span>}
                </td>;
              })}
              <td className="whitespace-nowrap border-b border-r border-line px-3 py-2 tabular-nums">{record.medals.length}회</td>
              <td className="whitespace-nowrap border-b border-line px-3 py-2 text-xs">
                {due > 0 ? <span className="rounded-full bg-amber-200 px-2 py-1 font-semibold text-amber-950">{due}개 지급 대기</span>
                  : <span className="text-muted">{MEDALS_PER_TROPHY - current.length}회 남음</span>}
                {record.trophies.length > 0 && <p className="mt-1 text-muted">누적 {record.trophies.length}개 지급</p>}
              </td>
            </tr>;
          })}
          {!students.length && <tr><td colSpan={7} className="p-5 text-center text-sm text-muted">조건에 맞는 학생이 없어요.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function medalsForNextTrophy(record: MedalRecord) {
  const offset = record.trophies.length * MEDALS_PER_TROPHY;
  return [...record.medals].sort((a, b) => a.month.localeCompare(b.month))
    .slice(offset, offset + MEDALS_PER_TROPHY);
}

const EXCEL_GROUPS = [
  { name: "유치부", grades: [0], className: "bg-amber-100 text-amber-950" },
  { name: "1학년", grades: [1], className: "bg-sky-100 text-sky-950" },
  { name: "2학년", grades: [2], className: "bg-emerald-100 text-emerald-950" },
  { name: "3·4학년", grades: [3, 4], className: "bg-violet-100 text-violet-950" },
  { name: "5·6학년", grades: [5, 6], className: "bg-orange-100 text-orange-950" },
];

function MedalExcelTable({ students, book, selectedId, month, disabled, onSelect }: {
  students: StudentRow[]; book: MedalBook; selectedId?: string; month: string;
  disabled: boolean; onSelect: (id: string) => void;
}) {
  const groups = EXCEL_GROUPS.map((group) => ({
    ...group, students: students.filter((student) => group.grades.includes(student.gradeOrder)),
  }));
  const other = students.filter((student) => !EXCEL_GROUPS.some((group) => group.grades.includes(student.gradeOrder)));
  if (other.length) groups.push({ name: "중등부·기타", grades: [], className: "bg-slate-200 text-slate-900", students: other });
  const displayed = groups.filter((group) => group.students.length);
  if (!displayed.length) return <p className="rounded-xl border border-line p-5 text-center text-sm text-muted">조건에 맞는 학생이 없어요.</p>;
  const rowCount = Math.max(...displayed.map((group) => group.students.length));
  return (
    <div className="max-h-[65vh] overflow-auto rounded-xl border border-line">
      <table className="w-full border-separate border-spacing-0 text-xs">
        <caption className="sr-only">학년별 메달 수상 현황</caption>
        <thead className="sticky top-0 z-10">
          <tr>{displayed.map((group) => (
            <th key={group.name} colSpan={4} scope="colgroup"
              className={"whitespace-nowrap border-b border-r-2 border-line px-2 py-2 text-center text-sm font-semibold last:border-r-0 " + group.className}>
              {group.name} <span className="text-xs font-normal">({group.students.length}명)</span>
            </th>
          ))}</tr>
          <tr>{displayed.flatMap((group) => ["이름", "1회", "2회", "3회"].map((title, index) => (
            <th key={group.name + title} scope="col"
              className={"whitespace-nowrap border-b border-line bg-line-soft px-2 py-1.5 " + (index === 3 ? "border-r-2" : "border-r")}>
              {title}
            </th>
          )))}</tr>
        </thead>
        <tbody>
          {Array.from({ length: rowCount }, (_, index) => (
            <tr key={index}>
              {displayed.map((group) => {
                const student = group.students[index];
                const record = student ? readMedalRecord(book, student.id) : null;
                const current = record ? medalsForNextTrophy(record) : [];
                const due = record ? earnedTrophies(record) - record.trophies.length : 0;
                const background = student && selectedId === student.id ? "bg-sky-50" : due > 0 ? "bg-amber-50" : "bg-paper";
                return (
                  <Fragment key={group.name}>
                    <td className={"min-w-[72px] whitespace-nowrap border-b border-r border-line px-2 py-1.5 align-middle " + background}>
                      {student && <button type="button" aria-pressed={selectedId === student.id} disabled={disabled}
                        onClick={() => onSelect(student.id)} className="text-left font-medium text-ink underline-offset-2 hover:underline">
                        {student.name}
                        {due > 0 && <span className="mt-0.5 block text-[10px] font-semibold text-amber-800">{due}개 지급 대기</span>}
                      </button>}
                    </td>
                    {Array.from({ length: MEDALS_PER_TROPHY }, (_, slot) => {
                      const medal = current[slot];
                      const highlight = !!month && medal?.month === month;
                      return <td key={slot} className={"min-w-[58px] max-w-[92px] border-b border-line px-1.5 py-1.5 text-center align-middle "
                        + (slot === MEDALS_PER_TROPHY - 1 ? "border-r-2 " : "border-r ")
                        + (highlight ? "bg-sky-100 " : background)}
                        title={medal ? formatMonth(medal.month) + " · " + medal.title + (medal.subject ? " · " + medal.subject : "") : undefined}>
                        {medal && <>
                          <span className="block break-words font-medium leading-tight">{medal.subject || medal.title}</span>
                          <span className="mt-0.5 block whitespace-nowrap text-[10px] text-muted">
                            {medal.month ? Number(medal.month.slice(5)) + "월" : "월 미기록"}
                          </span>
                        </>}
                      </td>;
                    })}
                  </Fragment>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
