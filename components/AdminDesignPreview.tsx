"use client";

import { useState } from "react";
import { Check, ChevronDown, Clock3, Play, Search, UserRound } from "lucide-react";
import AdminSidebar, { type AdminTab } from "./AdminSidebar";
import AdminOverview, { AdminTabFrame, type FeatureTab } from "./AdminOverview";

type Sample = {
  filters: string[];
  action: string;
  headings: string[];
  rows: string[][];
  totals?: [string, string][];
};

const samples: Record<Exclude<FeatureTab, "students" | "jumpRope" | "timer">, Sample> = {
  examManagement: {
    filters: ["2026년 12월", "유급자", "유품자", "국기원 대상"],
    action: "심사 완료",
    headings: ["학생 이름", "현재 단계", "승급 후", "합격 여부", "납부"],
    rows: [["예시 학생 A", "5급", "4급", "합격", "✓"], ["예시 학생 B", "6급", "5급", "대기", "—"], ["예시 학생 C", "7급", "6급", "대기", "—"]],
    totals: [["심사 대상", "3명"], ["합격", "1명"], ["심사비 미납", "2명"]],
  },
  kukkiwon: {
    filters: ["2027년 2월 회차"], action: "학생 선택",
    headings: ["이름", "티콘 아이디", "생년월일", "사진", "납부"],
    rows: [["예시 학생 A", "sample-a", "2017-05-12", "✓", "✓"], ["예시 학생 B", "sample-b", "2018-04-17", "✓", "—"]],
    totals: [["대상자", "2명"], ["사진 확인", "2명"], ["납부 완료", "1명"]],
  },
  vehicle: {
    filters: ["전체 차량", "등원", "하원"], action: "추가",
    headings: ["차량 게시물", "운행 구분", "출발", "탑승 인원"],
    rows: [["1호차 · 초등부", "등원", "15:10", "5명"], ["2호차 · 유치부", "하원", "17:30", "4명"]],
  },
  attendance: {
    filters: ["2026-12-30", "출석체크", "월별 출석", "개근"], action: "출석 저장",
    headings: ["학생 이름", "학년", "출석 상태", "결석 사유"],
    rows: [["예시 학생 A", "초3", "출석", "—"], ["예시 학생 B", "초2", "결석", "개인 일정"], ["예시 학생 C", "초1", "출석", "—"]],
    totals: [["수련생", "3명"], ["출석", "2명"], ["결석", "1명"]],
  },
  tuition: {
    filters: ["2026년 12월", "전체", "미납", "완납"], action: "일괄 수납 처리",
    headings: ["학생 이름", "납부일", "교육비", "납부 여부", "납부일자", "결제방법"],
    rows: [["예시 학생 A", "5일", "₩170,000", "완납", "2026-12-05", "카드"], ["예시 학생 B", "10일", "₩160,000", "미납", "—", "—"], ["예시 학생 C", "15일", "₩170,000", "완납", "2026-12-15", "은행"]],
    totals: [["월 교육비 합계", "₩500,000"], ["완납 금액 합계", "₩340,000"]],
  },
  fieldTrips: {
    filters: ["2026년 12월", "겨울 체험학습"], action: "명단에 추가",
    headings: ["이름", "결제 상태", "금액", "관리"],
    rows: [["예시 학생 A", "완납", "₩20,000", "수정"], ["예시 학생 B", "미납", "₩20,000", "수정"]],
    totals: [["참가 인원", "2명"], ["예정 금액", "₩40,000"], ["받은 금액", "₩20,000"]],
  },
  vacationClasses: {
    filters: ["겨울 줄넘기 특강"], action: "명단에 추가",
    headings: ["이름", "결제 상태", "금액", "관리"],
    rows: [["예시 학생 A", "완납", "₩50,000", "수정"], ["예시 학생 B", "미납", "₩45,000", "수정"]],
    totals: [["참가 인원", "2명"], ["예정 금액", "₩95,000"], ["받은 금액", "₩50,000"]],
  },
  medalAwards: {
    filters: ["기본 현황", "엑셀식 보기", "누적메달순"], action: "수상 기록 추가",
    headings: ["이름", "누적 메달", "트로피", "최근 수상", "수상월"],
    rows: [["예시 학생 A", "3개", "1개", "태권도 최우수상", "12월"], ["예시 학생 B", "2개", "0개", "줄넘기 최우수상", "11월"]],
    totals: [["누적 메달", "5개"], ["트로피", "1개"]],
  },
  awards: {
    filters: ["상과 수상자"], action: "상 추가",
    headings: ["상 이름", "수상자", "공개 힌트", "관리"],
    rows: [["최우수상", "예시 학생 A", "등록 완료", "수정"], ["노력상", "예시 학생 B", "등록 완료", "수정"]],
  },
  scoreboard: {
    filters: ["점수판 타이틀", "태권도 팀 경기"], action: "점수판 열기",
    headings: ["팀 이름", "팀 색상", "초기 점수", "관리"],
    rows: [["백호팀", "버건디", "0", "수정"], ["청룡팀", "파랑", "0", "수정"]],
  },
};

function SamplePill({ value }: { value: string }) {
  if (value === "✓") return <Check size={16} className="text-emerald-700" aria-label="확인 완료" />;
  if (["합격", "완납", "출석", "재원"].includes(value)) {
    return <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">{value}</span>;
  }
  if (["대기", "미납", "결석"].includes(value)) {
    return <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">{value}</span>;
  }
  return <>{value}</>;
}

function TableSample({ sample }: { sample: Sample }) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-line p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">
          {sample.filters.map((filter, index) => (
            <span key={filter} className={"inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm " + (index === 0 ? "bg-[var(--admin-tint)] font-semibold text-[var(--admin-accent)]" : "border border-[#ebe4ed] text-[#4d3d56]")}>
              {filter}{index === 0 && <ChevronDown size={14} aria-hidden="true" />}
            </span>
          ))}
        </div>
        <span className="rounded-[9px] bg-[var(--admin-accent)] px-4 py-2 text-sm font-semibold text-white">{sample.action}</span>
      </div>
      {sample.totals && <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {sample.totals.map(([label, count]) => (
          <div key={label} className="border border-line p-4">
            <dt className="text-xs font-medium text-[#6e6276]">{label}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums text-[var(--admin-accent)]">{count}</dd>
          </div>
        ))}
      </dl>}
      <div className="overflow-x-auto border border-line">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead><tr>{sample.headings.map((heading) => <th key={heading} scope="col" className="px-4 py-3 text-xs font-semibold">{heading}</th>)}</tr></thead>
          <tbody>
            {sample.rows.map(([name, ...cells]) => (
              <tr key={name} className="border-t border-line">
                <th scope="row" className="px-4 py-3 font-semibold text-[#302239]">{name}</th>
                {cells.map((value, index) => <td key={index} className="px-4 py-3 tabular-nums text-[#4d3d56]"><SamplePill value={value} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StudentSample() {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
      <section className="overflow-hidden border border-line">
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap gap-1.5">
            {["재원", "휴관", "퇴관", "전체"].map((status, index) => <span key={status} className={"rounded-lg px-2 py-1 text-xs " + (index === 0 ? "bg-[var(--admin-tint)] font-bold text-[var(--admin-accent)]" : "text-[#6e6276]")}>{status}</span>)}
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-[#ebe4ed] px-3 py-2 text-sm text-[#6e6276]"><Search size={15} aria-hidden="true" /> 학생 또는 보호자 이름 검색</div>
        </div>
        <ul className="divide-y divide-[#ebe4ed]">
          {["A", "B", "C"].map((suffix, index) => (
            <li key={suffix} className={"flex items-center gap-3 px-4 py-3 " + (index === 0 ? "bg-[var(--admin-tint)]" : "")}>
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-white text-[var(--admin-accent)]"><UserRound size={17} aria-hidden="true" /></span>
              <span><strong className="block text-sm">예시 학생 {suffix}</strong><span className="block text-xs text-[#6e6276]">{index + 3}급</span></span>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-4 border border-line p-5 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">학생 기본 정보</h2>
          <span className="rounded-lg bg-[var(--admin-tint)] px-3 py-1.5 text-sm font-semibold text-[var(--admin-accent)]">수정</span>
        </header>
        <dl className="grid grid-cols-2 gap-3">
          {([["이름", "예시 학생 A"], ["재원 상태", "재원"], ["현재 품·급", "3급"], ["입관일", "2026-03-03"]] as const).map(([label, value]) => (
            <div key={label} className="border border-line p-3"><dt className="text-xs text-[#6e6276]">{label}</dt><dd className="mt-1 text-sm font-semibold">{value}</dd></div>
          ))}
        </dl>
        <TableSample sample={{ filters: ["심사 이력"], action: "심사 기록 추가", headings: ["심사일", "현재 급수", "결과"], rows: [["2026-12-17", "3급", "합격"]] }} />
      </section>
    </div>
  );
}

function JumpRopeSample() {
  return (
    <div className="overflow-hidden rounded-[16px] bg-[#241d2c] text-white">
      <div className="space-y-3 bg-[#352a40] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2"><p className="mr-2 text-sm font-semibold">분할 화면</p>
          {[2, 3, 4, 5, 6].map((count) => <span key={count} className={"rounded-lg px-3 py-1.5 text-xs " + (count === 3 ? "bg-[#d1b7ed] font-semibold text-[#241629]" : "bg-[#42364d]")}>{count}분할</span>)}
        </div>
        {(["주니어", "리더스", "마스터"] as const).map((course, index) => <div key={course} className="flex flex-wrap items-center gap-1.5 text-xs">
          <strong className="mr-2 w-12" style={{ color: ["#c5f3ac", "#c1e1ff", "#ffe2ae"][index] }}>{course}</strong>
          {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((grade) => <span key={grade} className="rounded-md bg-[#42364d] px-2 py-1.5">{grade}급</span>)}
        </div>)}
      </div>
      <div className="grid grid-cols-3 gap-2 bg-[#151019] p-2">
        {["주니어 10급", "리더스 8급", "마스터 6급"].map((grade) => <div key={grade} className="grid aspect-[6/5] place-items-center rounded-md bg-[#1c1522] p-1 text-center text-xs font-semibold text-[#d4c5da] sm:text-sm">{grade}</div>)}
      </div>
      <div className="flex items-center gap-3 bg-[#352a40] p-3 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#d1b7ed] px-3 py-2 font-semibold text-[#241629]"><Play size={14} aria-hidden="true" /> 재생</span>
        <span className="h-1.5 flex-1 rounded-full bg-[#6a5873]" />
        <span className="tabular-nums">0:00 / 1:45</span>
      </div>
    </div>
  );
}

function TimerSample() {
  return (
    <div className="border border-line p-5 sm:p-6">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-lg bg-[var(--admin-tint)] px-3 py-2 font-semibold text-[var(--admin-accent)]">타이머</span>
        <span className="rounded-lg border border-[#ebe4ed] px-3 py-2">스톱워치</span>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[var(--admin-table-head)] p-5">
        <div className="flex items-center gap-3 text-[var(--admin-accent)]"><Clock3 size={23} aria-hidden="true" /><span className="text-4xl font-bold tabular-nums">03:00</span></div>
        <span className="rounded-lg bg-[var(--admin-accent)] px-4 py-2 text-sm font-semibold text-white">큰 화면 열기</span>
      </div>
    </div>
  );
}

export default function AdminDesignPreview() {
  const [tab, setTab] = useState<AdminTab>("overview");
  function select(next: AdminTab) {
    setTab(next);
    window.scrollTo({ top: 0 });
  }
  return (
    <main className="flex min-h-screen bg-[#f8f5f9] text-ink">
      <AdminSidebar activeTab={tab} onTabChange={select} />
      <div className="min-w-0 flex-1 pt-14 lg:pt-0">
        <p className="border-b border-[#ece5ee] bg-white px-4 py-2.5 text-sm text-[#6e6276] sm:px-8 xl:px-11">디자인 미리보기 · 예시 데이터</p>
        {tab === "overview" ? <AdminOverview onSelect={select} /> : (
          <AdminTabFrame tab={tab} onHome={() => select("overview")}>
            {tab === "students" ? <StudentSample />
              : tab === "jumpRope" ? <JumpRopeSample />
              : tab === "timer" ? <TimerSample />
              : <TableSample sample={samples[tab]} />}
          </AdminTabFrame>
        )}
      </div>
    </main>
  );
}
