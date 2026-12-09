"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { GRADES_BY_CATEGORY, POOM_CATEGORIES, type Grade, type Student } from "../lib/types";
import {
  DEFAULT_PROFILE, DEFAULT_RESULT, RESULTS, STATUSES, displayGrade, examGrade, gradeOrder,
  initialExamState, isColorGrade, isKukkiwonCandidate, nextExamGrade, nextExamMonth, validGrade,
  type ExamHistory, type ExamState, type Profile, type Result, type Settings,
} from "../lib/exam-management";

const API = "/api/field-trips/exam-management";
const won = new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW" });
const VIEWS = [
  ["color", "유급자 심사"], ["black", "유품자 심사"],
  ["kukkiwon", "국기원 대상자"], ["history", "완료 이력"],
] as const;
type View = typeof VIEWS[number][0];
type Round = { state: ExamState; revision: number; historyMonths: string[]; inactiveIds: string[] };

const ERRORS: Record<string, string> = {
  revision_conflict: "다른 직원이 이 회차를 수정했어요. 최신 기록을 불러왔으니 다시 확인해 주세요.",
  grade_changed: "학생 명단이나 급수가 바뀌었어요. 페이지를 새로고침한 후 다시 확인해 주세요.",
  finish_current_round: "현재 회차에 입력한 결과가 있어요. 회차를 완료한 후 심사월을 바꿀 수 있어요.",
  already_completed: "이미 완료한 심사월이에요. 완료 이력에서 확인해 주세요.",
  invalid_roster: "심사 대상 명단을 확인해 주세요.",
};

export default function ExamManagement({ students, onAuthChange, demo = false }: {
  students: Student[];
  onAuthChange: (authenticated: boolean) => void;
  demo?: boolean;
}) {
  const [round, setRound] = useState<Round | null>(() => demo ? { state: initialExamState(), revision: 0, historyMonths: [], inactiveIds: [] } : null);
  const [demoHistory, setDemoHistory] = useState<Record<string, ExamHistory>>({});
  const [view, setView] = useState<View>("color");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState("");
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [resultStudent, setResultStudent] = useState<Student | null>(null);
  const [historyMonth, setHistoryMonth] = useState("");
  const [history, setHistory] = useState<ExamHistory | null>(null);

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    fetch(API, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) return onAuthChange(false);
        if (!response.ok) throw new Error("load_failed");
        const value = await response.json();
        if (!controller.signal.aborted) setRound(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("심사 기록을 불러오지 못했어요.");
      });
    return () => controller.abort();
  }, [retry, onAuthChange, demo]);

  useEffect(() => {
    if (!historyMonth || demo) return;
    const controller = new AbortController();
    fetch(API + "?history=" + encodeURIComponent(historyMonth), { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) return onAuthChange(false);
        if (!response.ok) throw new Error("load_failed");
        const result = await response.json();
        if (!controller.signal.aborted) setHistory(result.history);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("완료 이력을 불러오지 못했어요.");
      });
    return () => controller.abort();
  }, [historyMonth, onAuthChange, demo]);

  async function save(change: Record<string, unknown>) {
    if (!round || busy) return false;
    if (demo) {
      const state = structuredClone(round.state);
      let historyMonths = round.historyMonths;
      if (change.action === "settings") {
        const { month, colorFee, blackFee } = change as unknown as Settings;
        if (month !== state.settings.month && Object.keys(state.results).length) {
          setError(ERRORS.finish_current_round);
          return false;
        }
        if (historyMonths.includes(month)) {
          setError(ERRORS.already_completed);
          return false;
        }
        state.settings = { month, colorFee, blackFee };
      } else if (change.action === "profile") {
        const id = String(change.studentId);
        state.profiles[id] = change.value as Profile;
        const previous = state.results[id];
        if (validGrade(change.grade)) {
          const prior = examGrade(state.grades, id, students.find((student) => student.id === id)?.currentGrade);
          state.grades[id] = change.grade;
          if (previous && prior !== change.grade) {
            if (previous.paid || previous.note) state.results[id] = { ...previous, result: "대기" };
            else delete state.results[id];
          }
        }
      } else if (change.action === "result") {
        state.results[String(change.studentId)] = change.value as Result;
      } else if (change.action === "bulk_pass" && Array.isArray(change.ids)) {
        for (const id of change.ids) {
          const previous = state.results[id] ?? DEFAULT_RESULT;
          if (previous.result === "대기") state.results[id] = { ...previous, result: "합격" };
        }
      } else if (change.action === "complete") {
        const rows = active.flatMap((student) => {
          const grade = student.currentGrade;
          if (!grade) return [];
          return [{
            ...(state.results[student.id] ?? DEFAULT_RESULT), id: student.id, name: student.name, grade,
            next: nextExamGrade(grade), fee: isColorGrade(grade) ? state.settings.colorFee : state.settings.blackFee,
          }];
        });
        for (const row of rows) {
          state.grades[row.id] = row.result === "합격" && row.next ? row.next : row.grade;
        }
        setDemoHistory((previous) => ({ ...previous, [state.settings.month]: { settings: state.settings, rows, completedAt: new Date().toISOString() } }));
        historyMonths = [...historyMonths, state.settings.month].sort().reverse();
        state.settings = { ...state.settings, month: nextExamMonth(state.settings.month) };
        state.results = {};
      }
      setError("");
      setMessage("");
      setRound({ ...round, state, revision: round.revision + 1, historyMonths });
      return true;
    }
    setBusy(true);
    setError("");
    setMessage("");
    const optimistic = change.action === "result" && typeof change.studentId === "string";
    if (optimistic) {
      setRound({ ...round, state: { ...round.state, results: {
        ...round.state.results, [String(change.studentId)]: change.value as Result,
      } } });
    }
    try {
      const response = await fetch(API, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...change, revision: round.revision }),
      });
      if (response.status === 401) {
        onAuthChange(false);
        return false;
      }
      const result = await response.json();
      if (!response.ok) {
        if (optimistic) setRound(round);
        setError(ERRORS[result.error] ?? "심사 기록을 저장하지 못했어요.");
        if (result.error === "revision_conflict") setRetry((value) => value + 1);
        return false;
      }
      const historyMonths = change.action === "complete"
        ? [...round.historyMonths, round.state.settings.month].sort().reverse() : round.historyMonths;
      setRound({ ...round, ...result, historyMonths });
      return true;
    } catch {
      if (optimistic) setRound(round);
      setError("심사 기록을 저장하지 못했어요. 다시 시도해 주세요.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!round) return (
    <div role="status" className="space-y-2 text-sm text-muted">
      <p>{error || "심사 기록을 불러오는 중이에요."}</p>
      {error && <button type="button" className="underline" onClick={() => {
        setError(""); setRetry((value) => value + 1);
      }}>다시 시도</button>}
    </div>
  );

  const { settings, profiles, results, grades } = round.state;
  const inactive = new Set(round.inactiveIds);
  const roster = students.filter((student) => !inactive.has(student.id)).map((student) => ({
    ...student, currentGrade: examGrade(grades, student.id, student.currentGrade),
  })).sort((a, b) => {
    const order = (student: Student) => validGrade(student.currentGrade) ? gradeOrder(student.currentGrade) : 999;
    return order(a) - order(b) || a.name.localeCompare(b.name, "ko");
  });
  const active = roster.filter((student) => student.currentGrade !== "4품" && validGrade(student.currentGrade)
    && (profiles[student.id] ?? DEFAULT_PROFILE).status === "정상");
  const color = active.filter((student) => student.currentGrade && isColorGrade(student.currentGrade));
  const black = active.filter((student) => student.currentGrade && !isColorGrade(student.currentGrade));
  const kukkiwon = roster.filter((student) => isKukkiwonCandidate(student.currentGrade, profiles[student.id]));
  const colorRoster = (student: Student) => validGrade(student.currentGrade)
    ? isColorGrade(student.currentGrade)
    : !student.hasBlackBelt;
  const visible = (view === "kukkiwon" ? kukkiwon : roster.filter((student) => colorRoster(student) === (view === "color")))
    .filter((student) => student.name.includes(search.trim()));
  const unpaid = active.filter((student) => !results[student.id]?.paid).length;

  async function complete() {
    const waiting = active.filter((student) => !results[student.id] || results[student.id].result === "대기").length;
    if (!confirm(settings.month + " 심사를 완료할까요? 합격자 급수를 반영하고 "
      + nextExamMonth(settings.month) + " 회차로 넘어갑니다."
      + (waiting ? " 대기 상태 " + waiting + "명은 승급하지 않습니다." : ""))) return;
    if (await save({ action: "complete", grades: Object.fromEntries(active.map((s) => [s.id, s.currentGrade])) })) {
      setMessage("심사를 완료하고 다음 회차를 열었어요.");
    }
  }

  const examView = view === "color" || view === "black";
  const eligibleIds = new Set(active.map((student) => student.id));
  const waitingIds = visible.filter((student) => eligibleIds.has(student.id)
    && (results[student.id] ?? DEFAULT_RESULT).result === "대기").map((student) => student.id);

  async function passWaiting() {
    if (!examView || !waitingIds.length || busy) return;
    if (!confirm("현재 표에 표시된 대기 학생 " + waitingIds.length + "명을 합격으로 변경할까요?")) return;
    if (await save({ action: "bulk_pass", group: view, ids: waitingIds })) {
      setMessage("표시된 대기 학생의 결과를 합격으로 변경했어요.");
    }
  }
  const columns = examView
    ? ["이름", "현재 단계", "상태", ...(view === "black" ? ["취득일"] : []), "승급 후", "심사비", "합격 여부", "납부", "비고"]
    : ["이름", "현재 단계", "대상 조건", "티콘 아이디", "생년월일", "비고"];

  return (
    <section className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">심사 관리</h1>
        <button type="button" disabled={busy || !active.length} onClick={complete}
          className="rounded bg-ink px-4 py-2 text-sm text-paper disabled:opacity-50">심사 완료</button>
      </div>
      <p className="text-sm text-muted">학생 관리에서 명단을 불러옵니다. 여기서 수정한 급수와 승급 결과는 심사 관리에만 반영됩니다.</p>
      <SettingsForm key={settings.month + ":" + settings.colorFee + ":" + settings.blackFee}
        initial={settings} busy={busy} onSave={(value) => save({ action: "settings", ...value })} />
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([["유급 심사 대상", color.length], ["유품 심사 대상", black.length], ["국기원 대상", kukkiwon.length], ["미납", unpaid]] as const)
          .map(([label, count]) => <div key={label} className="rounded border border-line px-3 py-2">
            <dt className="text-xs text-muted">{label}</dt><dd className="font-semibold text-ink">{count}명</dd>
          </div>)}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {VIEWS.map(([id, label]) => <button type="button" key={id} aria-pressed={view === id}
            onClick={() => { setView(id); setSearch(""); }}
            className={"rounded border border-line px-3 py-2 text-sm " + (view === id ? "bg-ink text-paper" : "hover:bg-line-soft")}>
            {label}
          </button>)}
        </div>
        {view !== "history" && <input type="search" aria-label="학생 이름 검색" value={search}
          onChange={(event) => setSearch(event.target.value)} placeholder="이름 검색" className="form-input" />}
      </div>
      {examView && (
        <button type="button" disabled={busy || !waitingIds.length} onClick={passWaiting}
          className="rounded border border-line px-3 py-2 text-sm disabled:opacity-50">
          대기 → 합격 일괄 변경 ({waitingIds.length}명)
        </button>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-ink">{message}</p>}
      {view === "history" ? (
        <div className="space-y-3">
          <label className="text-sm">심사월 <select className="form-input ml-2" value={historyMonth}
            onChange={(event) => {
              const month = event.target.value;
              setHistory(demo ? demoHistory[month] ?? null : null);
              setHistoryMonth(month);
            }}>
            <option value="">회차 선택</option>
            {round.historyMonths.map((month) => <option key={month}>{month}</option>)}
          </select></label>
          {history && <Grid columns={["이름", "심사 전", "반영 급수", "결과", "납부", "심사비", "비고"]}>
            {history.rows.map((row) => <tr key={row.id} className="border-t border-line">
              <Cell>{row.name}</Cell><Cell>{displayGrade(row.grade)}</Cell>
              <Cell>{row.result === "합격" && row.next ? displayGrade(row.next) : "—"}</Cell>
              <Cell>{row.result}</Cell><Cell>{row.paid ? "납부" : "미납"}</Cell><Cell>{won.format(row.fee)}</Cell><Cell>{row.note || "—"}</Cell>
            </tr>)}
          </Grid>}
          {!round.historyMonths.length && <p className="text-sm text-muted">아직 완료한 회차가 없어요.</p>}
        </div>
      ) : (
        <Grid columns={columns}>
          {visible.map((student) => {
            const profile = profiles[student.id] ?? DEFAULT_PROFILE;
            const result = results[student.id] ?? DEFAULT_RESULT;
            const grade = validGrade(student.currentGrade) ? student.currentGrade : null;
            const next = grade ? nextExamGrade(grade) : null;
            const eligible = !!grade && grade !== "4품" && profile.status === "정상";
            const update = (change: Partial<Result>) => save({ action: "result", studentId: student.id, value: { ...result, ...change } });
            return <tr key={student.id} className="border-t border-line hover:bg-line-soft">
              <Cell>{student.name}</Cell>
              <Cell>{examView ? (
                <button type="button" className="underline" onClick={() => setProfileStudent(student)}
                  aria-label={student.name + " 급수와 상태 수정"}>{grade ? displayGrade(grade) : "급수 등록"}</button>
              ) : grade ? displayGrade(grade) : "급수 미등록"}</Cell>
              {examView ? <>
                <Cell>{profile.status}</Cell>
                {view === "black" && <Cell>{profile.acquiredOn || "—"}</Cell>}
                <Cell>{eligible ? next ? displayGrade(next) : "국기원 대상" : "—"}</Cell>
                <Cell>{eligible ? won.format(view === "color" ? settings.colorFee : settings.blackFee) : "—"}</Cell>
                <Cell><select className="form-input" aria-label={student.name + " 합격 여부"} value={result.result} disabled={busy || !eligible}
                  onChange={(event) => void update({ result: event.target.value as Result["result"] })}>
                  {RESULTS.map((value) => <option key={value}>{value}</option>)}
                </select></Cell>
                <Cell><label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" disabled={busy || !eligible} checked={result.paid} aria-label={student.name + " 납부"}
                    onChange={(event) => void update({ paid: event.target.checked })} />
                  {result.paid ? "납부" : "미납"}
                </label></Cell>
                <Cell><button className="underline disabled:no-underline disabled:text-muted" type="button" disabled={!eligible} onClick={() => setResultStudent(student)}>{result.note || "메모 추가"}</button></Cell>
              </> : <>
                <Cell>{grade ? (isColorGrade(grade) ? "승품 대상" : "국기원 심사 대상") : "—"}</Cell>
                <Cell>{profile.tcon || "미등록"}</Cell><Cell>{student.birthDate || "—"}</Cell>
                <Cell><button className="underline" type="button" onClick={() => setProfileStudent(student)}>{profile.note || "정보 수정"}</button></Cell>
              </>}
            </tr>;
          })}
          {!visible.length && <tr><td colSpan={columns.length} className="p-6 text-center text-sm text-muted">표시할 학생이 없어요.</td></tr>}
        </Grid>
      )}
      {profileStudent && <ProfileForm initial={profiles[profileStudent.id] ?? DEFAULT_PROFILE} student={profileStudent}
        busy={busy} error={error} onClose={() => { setProfileStudent(null); setError(""); }}
        onSave={async (value, grade) => {
          const studentId = profileStudent.id;
          if (!await save({ action: "profile", studentId, value, grade })) return;
          setProfileStudent(null);
        }} />}
      {resultStudent && <NoteForm initial={results[resultStudent.id]?.note ?? ""} student={resultStudent}
        busy={busy} onClose={() => setResultStudent(null)} onSave={async (note) => {
          const result = results[resultStudent.id] ?? DEFAULT_RESULT;
          if (await save({ action: "result", studentId: resultStudent.id, value: { ...result, note } })) setResultStudent(null);
        }} />}
    </section>
  );
}

function Cell({ children }: { children: React.ReactNode }) {
  return <td className="border-r border-line px-3 py-2 last:border-r-0">{children}</td>;
}

function Grid({ columns, children }: { columns: string[]; children: React.ReactNode }) {
  return <div className="max-h-[65vh] overflow-auto rounded-xl border border-line">
    <table className="w-full whitespace-nowrap text-left text-sm">
      <thead className="sticky top-0 bg-line-soft"><tr>{columns.map((name) =>
        <th key={name} scope="col" className="border-r border-line px-3 py-2 last:border-r-0">{name}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>;
}

function SettingsForm({ initial, busy, onSave }: {
  initial: Settings; busy: boolean; onSave: (value: Settings) => Promise<boolean>;
}) {
  const [form, setForm] = useState(initial);
  return <form className="flex flex-wrap items-end gap-3 rounded-xl border border-line p-3" onSubmit={(event) => {
    event.preventDefault(); void onSave(form);
  }}>
    <label className="text-xs">심사월<input required type="month" className="form-input mt-1 block"
      value={form.month} onChange={(event) => setForm({ ...form, month: event.target.value })} /></label>
    {(["colorFee", "blackFee"] as const).map((key) => <label key={key} className="text-xs">
      {key === "colorFee" ? "유급 심사비 (원)" : "유품 심사비 (원)"}
      <input type="number" min="0" max="9999999" required className="form-input mt-1 block w-36" value={form[key]}
        onChange={(event) => setForm({ ...form, [key]: Number(event.target.value) })} />
    </label>)}
    <button type="submit" disabled={busy} className="rounded border border-line px-3 py-2 text-sm">설정 저장</button>
  </form>;
}

function EditPanel({ title, busy, onClose, onSubmit, children }: {
  title: string; busy: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; children: React.ReactNode;
}) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
    <form onSubmit={onSubmit} className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-auto rounded-xl bg-paper p-5">
      <h2 className="font-semibold text-ink">{title}</h2>
      {children}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className="rounded border border-line px-3 py-2 text-sm">취소</button>
        <button type="submit" disabled={busy} className="rounded bg-ink px-3 py-2 text-sm text-paper">저장</button>
      </div>
    </form>
  </div>;
}

function ProfileForm({ initial, student, busy, error, onClose, onSave }: {
  initial: Profile; student: Student; busy: boolean; error: string; onClose: () => void;
  onSave: (value: Profile, grade?: Grade) => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const [grade, setGrade] = useState<Grade | "">(validGrade(student.currentGrade) ? student.currentGrade : "");
  return <EditPanel title={student.name + " 심사 정보"} busy={busy} onClose={onClose} onSubmit={(event) => {
    event.preventDefault(); void onSave(form, grade || undefined);
  }}>
    <label className="block text-sm">현재 품·급
      <select className="form-input mt-1 w-full" value={grade}
        onChange={(event) => setGrade(event.target.value as Grade)}>
        <option value="" disabled>급수 미등록</option>
        {POOM_CATEGORIES.map((category) => <optgroup key={category} label={category}>
          {GRADES_BY_CATEGORY[category].map((item) => <option key={item} value={item}>{displayGrade(item)}</option>)}
        </optgroup>)}
      </select>
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <label className="block text-sm">상태
      <select className="form-input mt-1 w-full" value={form.status}
        onChange={(event) => setForm({ ...form, status: event.target.value as Profile["status"] })}>
        {STATUSES.map((value) => <option key={value}>{value}</option>)}
      </select>
    </label>
    {([["acquiredOn", "취득일", "date"], ["registeredOn", "등록일", "date"], ["tcon", "티콘 아이디", "text"], ["note", "비고", "text"]] as const)
      .map(([key, label, type]) => <label key={key} className="block text-sm">{label}
        <input type={type} maxLength={key === "tcon" ? 100 : 500} className="form-input mt-1 w-full" value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
      </label>)}
  </EditPanel>;
}

function NoteForm({ initial, student, busy, onClose, onSave }: {
  initial: string; student: Student; busy: boolean; onClose: () => void; onSave: (value: string) => Promise<void>;
}) {
  const [note, setNote] = useState(initial);
  return <EditPanel title={student.name + " 심사 메모"} busy={busy} onClose={onClose} onSubmit={(event) => {
    event.preventDefault(); void onSave(note);
  }}>
    <label className="block text-sm">비고
      <textarea rows={3} maxLength={500} className="form-input mt-1 w-full" value={note} onChange={(event) => setNote(event.target.value)} />
    </label>
  </EditPanel>;
}

export function ExamManagementDemo() {
  const students: Student[] = [
    { id: "demo-1", name: "예시 원생 A", birthDate: "2017-03-01", currentGrade: "8급" },
    { id: "demo-2", name: "예시 원생 B", birthDate: "2016-05-02", currentGrade: "1급" },
    { id: "demo-3", name: "예시 원생 C", birthDate: "2015-01-03", currentGrade: "2품 8급" },
    { id: "demo-4", name: "예시 원생 D", birthDate: "2014-09-04", currentGrade: "2품 24급" },
  ];
  return (
    <main className="space-y-4 bg-paper p-5 text-ink">
      <p className="rounded border border-line px-3 py-2 text-sm text-muted">예시 학생으로 체험하는 미리보기예요. 입력한 내용은 이 화면에서만 표시됩니다.</p>
      <ExamManagement demo students={students} onAuthChange={() => {}} />
    </main>
  );
}
