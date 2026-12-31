"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronRight, Pencil } from "lucide-react";
import { MENU_ITEMS, type AdminTab } from "./AdminSidebar";

export type FeatureTab = Exclude<AdminTab, "overview">;

const FEATURES = {
  students: { description: "재원 명단과 학생 정보", tone: "bg-[#f4e6ef] text-[#783656]" },
  attendance: { description: "일별 출석과 결석 기록", tone: "bg-[#e0f0e9] text-[#225f4d]" },
  tuition: { description: "월별 교육비와 납부 이력", tone: "bg-[#faedd9] text-[#82501c]" },
  vehicle: { description: "차량 탑승 명단과 운행", tone: "bg-[#e5edf9] text-[#345884]" },
  examManagement: { description: "급수 심사와 결과 기록", tone: "bg-[#f1e8fa] text-[#684691]" },
  kukkiwon: { description: "국기원 대상자와 준비 내역", tone: "bg-[#e5edf9] text-[#345884]" },
  medalAwards: { description: "메달과 트로피 수상 기록", tone: "bg-[#faedd9] text-[#82501c]" },
  fieldTrips: { description: "행사별 참가자와 납부 확인", tone: "bg-[#e0f0e9] text-[#225f4d]" },
  vacationClasses: { description: "특강별 참가자와 교육비", tone: "bg-[#f4e6ef] text-[#783656]" },
  jumpRope: { description: "급수별 영상과 혼합 분할 수업", tone: "bg-[#f1e8fa] text-[#684691]" },
  awards: { description: "수상자 공개와 무대 화면", tone: "bg-[#faedd9] text-[#82501c]" },
  scoreboard: { description: "수업과 경기의 팀 점수", tone: "bg-[#e5edf9] text-[#345884]" },
  timer: { description: "수업용 타이머와 스톱워치", tone: "bg-[#e0f0e9] text-[#225f4d]" },
} satisfies Record<FeatureTab, { description: string; tone: string }>;

const menu = Object.fromEntries(MENU_ITEMS.map((item) => [item.id, item])) as Record<AdminTab, (typeof MENU_ITEMS)[number]>;

const groups: { label: string; tabs: FeatureTab[] }[] = [
  { label: "도장 운영", tabs: ["students", "attendance", "tuition", "vehicle", "examManagement", "kukkiwon"] },
  { label: "수업과 행사", tabs: ["jumpRope", "fieldTrips", "vacationClasses", "medalAwards", "awards", "scoreboard", "timer"] },
];

const QUICK_LINKS_KEY = "bhtkd.admin.quickLinks";
const DEFAULT_QUICK_LINKS: FeatureTab[] = ["attendance", "jumpRope"];
const ALL_FEATURES = groups.flatMap(({ tabs }) => tabs);
const MAX_QUICK_LINKS = 4;

function isFeatureTab(value: unknown): value is FeatureTab {
  return typeof value === "string" && ALL_FEATURES.some((tab) => tab === value);
}

export default function AdminOverview({ onSelect }: { onSelect: (tab: AdminTab) => void }) {
  const [quickLinks, setQuickLinks] = useState<FeatureTab[]>(DEFAULT_QUICK_LINKS);
  const [draft, setDraft] = useState<FeatureTab[]>(DEFAULT_QUICK_LINKS);
  const [error, setError] = useState("");
  const editor = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "null");
      if (!Array.isArray(stored)) return;
      const valid = [...new Set(stored.filter(isFeatureTab))].slice(0, MAX_QUICK_LINKS);
      if (valid.length) setQuickLinks(valid);
    } catch {
      // Keep the default shortcuts if browser storage is unavailable.
    }
  }, []);

  function openEditor() {
    setDraft([...quickLinks]);
    setError("");
    editor.current?.showModal();
  }

  function toggleShortcut(tab: FeatureTab) {
    setDraft((current) => current.includes(tab)
      ? current.filter((item) => item !== tab)
      : current.length < MAX_QUICK_LINKS ? [...current, tab] : current);
  }

  function saveShortcuts() {
    if (!draft.length) return;
    try {
      localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify(draft));
      setQuickLinks(draft);
      editor.current?.close();
    } catch {
      setError("이 브라우저에 바로가기를 저장할 수 없어요.");
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1390px] space-y-8 px-4 py-6 sm:px-8 sm:py-9 xl:px-11">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)]">
        <header className="relative isolate flex min-h-[225px] flex-col justify-center overflow-hidden rounded-[26px] bg-[#36263f] px-6 py-8 text-white sm:px-9">
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,#925575_0%,#523450_42%,#36263f_77%)]" />
          <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-20 -z-10 h-[345px] w-[345px] rounded-full border border-white/15">
            <div className="absolute inset-7 rounded-full border border-white/15" />
            <div className="absolute inset-14 rounded-full border border-white/15" />
          </div>
          <p className="text-sm font-semibold text-[#edcbdc]">백호태권도</p>
          <h1 className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">도장 관리</h1>
          <button type="button" onClick={() => onSelect("students")}
            className="mt-6 inline-flex w-fit items-center gap-2 rounded-xl bg-[#fff4fa] px-4 py-2.5 text-sm font-semibold text-[#572c49] transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
            학생 관리 <ArrowRight size={15} aria-hidden="true" />
          </button>
        </header>

        <section aria-labelledby="admin-quick-links" className="min-w-0 rounded-[22px] border border-[#ece5ee] bg-white/80 p-3.5 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="admin-quick-links" className="text-sm font-bold text-[#302239]">자주 쓰는 기능</h2>
            <button type="button" onClick={openEditor}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#783656] hover:bg-[#f4e6ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#783656]">
              <Pencil size={13} aria-hidden="true" /> 바로가기 편집
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {quickLinks.map((tab) => {
            const { icon: Icon, label } = menu[tab];
            const feature = FEATURES[tab];
            return (
              <button key={tab} type="button" onClick={() => onSelect(tab)}
                className={"group flex min-h-[70px] items-center gap-3 rounded-[16px] px-3 py-2.5 text-left transition hover:brightness-[.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#783656] sm:px-4 " + feature.tone}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/70"><Icon size={22} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold">{label}</span>
                  <span className="mt-1 block text-xs leading-snug">{feature.description}</span>
                </span>
                <ArrowRight size={17} className="shrink-0 transition group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
            );
          })}
          </div>
        </section>
      </div>

      <dialog ref={editor} aria-labelledby="shortcut-title"
        className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-[20px] border border-[#ece5ee] bg-white p-0 text-[#302239] shadow-xl backdrop:bg-[#302239]/45">
        <form onSubmit={(event) => { event.preventDefault(); saveShortcuts(); }} className="space-y-4 p-5 sm:p-6">
          <div>
            <h2 id="shortcut-title" className="text-lg font-bold">바로가기 편집</h2>
            <p className="mt-1 text-sm text-[#6e6276]">1~4개를 선택하세요. 고른 순서대로 표시됩니다.</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ALL_FEATURES.map((tab) => {
              const position = draft.indexOf(tab);
              return (
                <label key={tab} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[#ece5ee] px-3 py-2 text-sm has-[:checked]:border-[#d9b8cb] has-[:checked]:bg-[#f8eff5]">
                  <input type="checkbox" checked={position !== -1}
                    disabled={position === -1 && draft.length >= MAX_QUICK_LINKS}
                    onChange={() => toggleShortcut(tab)} className="h-4 w-4 shrink-0 accent-[#783656]" />
                  <span className="min-w-0 flex-1">{menu[tab].label}</span>
                  {position !== -1 && <span className="text-xs font-semibold text-[#783656]" aria-label={`${position + 1}번째 바로가기`}>{position + 1}</span>}
                </label>
              );
            })}
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm tabular-nums text-[#6e6276]">{draft.length} / {MAX_QUICK_LINKS}개 선택</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => editor.current?.close()} className="rounded-lg border border-[#ece5ee] px-3 py-2 text-sm">취소</button>
              <button type="submit" disabled={!draft.length} className="rounded-lg bg-[#713955] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">저장</button>
            </div>
          </div>
        </form>
      </dialog>

      {groups.map(({ label, tabs }) => (
        <section key={label} aria-label={label}>
          <h2 className="mb-3 text-lg font-bold text-[#302239]">{label}</h2>
          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 xl:grid-cols-4">
            {tabs.map((tab) => {
              const { icon: Icon, label: title } = menu[tab];
              const feature = FEATURES[tab];
              return (
                <button key={tab} type="button" onClick={() => onSelect(tab)}
                  className="group flex min-w-0 items-center gap-3 rounded-[18px] border border-[#ece5ee] bg-white p-3.5 text-left transition hover:border-[#d8bfd0] hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#783656]">
                  <span className={"grid h-10 w-10 shrink-0 place-items-center rounded-xl " + feature.tone}><Icon size={19} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-[#302239]">{title}</span>
                    <span className="mt-1 block text-xs leading-snug text-[#6e6276]">{feature.description}</span>
                  </span>
                  <ChevronRight size={15} className="shrink-0 text-[#8e7b90] transition group-hover:translate-x-0.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function AdminTabFrame({ tab, onHome, children }: { tab: FeatureTab; onHome: () => void; children: ReactNode }) {
  const { icon: Icon, label } = menu[tab];
  const feature = FEATURES[tab];
  return (
    <section className="admin-workspace mx-auto max-w-[1390px] space-y-5 px-4 py-6 sm:px-8 sm:py-9 xl:px-11" data-admin-feature={tab}>
      <header className="admin-workspace-heading rounded-[22px] border border-[#ece5ee] bg-white px-4 py-4 sm:px-6 sm:py-5">
        <nav aria-label="현재 관리자 화면" className="mb-3 flex flex-wrap items-center gap-2 text-xs text-[#6e6276]">
          <button type="button" onClick={onHome} className="rounded px-0.5 font-semibold text-[var(--admin-accent)] hover:underline">관리 홈</button>
          <ChevronRight size={13} aria-hidden="true" />
          <span aria-current="page">{label}</span>
        </nav>
        <div className="flex items-center gap-3">
          <span className={"grid h-11 w-11 shrink-0 place-items-center rounded-xl " + feature.tone}><Icon size={22} aria-hidden="true" /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-[#302239] sm:text-2xl">{label}</h1>
            <p className="mt-0.5 text-sm text-[#6e6276]">{feature.description}</p>
          </div>
        </div>
      </header>
      <div className="admin-tab-content min-w-0">{children}</div>
    </section>
  );
}
