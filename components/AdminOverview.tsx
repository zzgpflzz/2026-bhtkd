"use client";

import { useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import AdminSidebar, { MENU_ITEMS, type AdminTab } from "./AdminSidebar";

type FeatureTab = Exclude<AdminTab, "overview">;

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

export default function AdminOverview({ onSelect }: { onSelect: (tab: AdminTab) => void }) {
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {(["attendance", "jumpRope"] as const).map((tab) => {
            const { icon: Icon, label } = menu[tab];
            const feature = FEATURES[tab];
            return (
              <button key={tab} type="button" onClick={() => onSelect(tab)}
                className={"group flex min-h-24 items-center gap-3 rounded-[22px] p-4 text-left transition hover:brightness-[.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#783656] sm:p-5 " + feature.tone}>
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
      </div>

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

export function AdminDesignPreview() {
  const [tab, setTab] = useState<AdminTab>("overview");
  return (
    <main className="flex min-h-screen bg-[#f8f5f9] text-ink">
      <AdminSidebar activeTab={tab} onTabChange={setTab} preview />
      <div className="min-w-0 flex-1 pt-14 lg:pt-0">
        <p className="border-b border-[#ece5ee] bg-white px-4 py-2.5 text-sm text-[#6e6276] sm:px-8 xl:px-11">디자인 미리보기</p>
        {tab === "overview" ? <AdminOverview onSelect={setTab} /> : (
          <section className="mx-auto max-w-[1390px] px-4 py-8 sm:px-8 xl:px-11">
            <button type="button" onClick={() => setTab("overview")} className="rounded-lg px-2 py-1 text-sm font-semibold text-[#783656] hover:bg-[#f4e6ef]">
              ← 관리 홈
            </button>
            <div className="mt-4 rounded-[22px] border border-[#ece5ee] bg-white p-6">
              <h1 className="text-2xl font-bold text-[#302239]">{menu[tab].label}</h1>
              <p className="mt-2 text-sm text-[#6e6276]">{FEATURES[tab].description}</p>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
