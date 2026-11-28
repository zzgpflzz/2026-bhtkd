"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, ArrowLeft, User, Calendar, Award, Phone, MessageSquare, DollarSign, Menu, X, Trophy, ClipboardList, Timer } from "lucide-react";

const MENU_ITEMS = [
  { id: "students", icon: User, label: "학생 관리" },
  { id: "vehicle", icon: Calendar, label: "차량 관리" },
  { id: "attendance", icon: Award, label: "출석체크" },
  { id: "contacts", icon: Phone, label: "학부모 연락처" },
  { id: "consult", icon: MessageSquare, label: "학부모 상담일지" },
  { id: "tuition", icon: DollarSign, label: "교육비 관리" },
  { id: "awards", icon: Trophy, label: "시상식" },
  { id: "scoreboard", icon: ClipboardList, label: "점수기록판" },
  { id: "timer", icon: Timer, label: "타이머/스톱워치" },
] as const;

type AdminTab = (typeof MENU_ITEMS)[number]["id"];

const DEFAULT_ORDER = MENU_ITEMS.map(({ id }) => id);
const MENU_BY_ID = Object.fromEntries(MENU_ITEMS.map(item => [item.id, item]));
const STORAGE_KEY = "bhtkd.admin.sidebarOrder";

function normalizeOrder(value: unknown): AdminTab[] {
  if (!Array.isArray(value)) return DEFAULT_ORDER;
  return [...new Set([...value, ...DEFAULT_ORDER].filter(
    (id): id is AdminTab => DEFAULT_ORDER.includes(id),
  ))];
}

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onLogout?: () => void;
}

export default function AdminSidebar({ activeTab, onTabChange, onLogout }: AdminSidebarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [order, setOrder] = useState(DEFAULT_ORDER);
  const [draftOrder, setDraftOrder] = useState<AdminTab[] | null>(null);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    try {
      const savedOrder = localStorage.getItem(STORAGE_KEY);
      if (savedOrder) setOrder(normalizeOrder(JSON.parse(savedOrder)));
    } catch {
      // Use the default order if browser storage is unavailable or invalid.
    }
  }, []);

  const moveTab = (index: number, direction: -1 | 1) => {
    setDraftOrder(current => {
      const target = index + direction;
      if (!current || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveOrder = () => {
    if (!draftOrder) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draftOrder));
      setOrder(draftOrder);
      setDraftOrder(null);
    } catch {
      setSaveError(true);
    }
  };

  const handleTabChange = (tab: AdminSidebarProps["activeTab"]) => {
    onTabChange(tab);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* 모바일 헤더 */}
      <div className="lg:hidden fixed top-0 left-0 right-0 bg-white border-b border-line z-40 px-4 py-3 flex items-center justify-between">
        <div>
          <div className="text-xs text-muted">ADMIN</div>
          <h1 className="text-sm font-bold text-ink">백호태권도</h1>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 hover:bg-line-soft transition"
        >
          {mobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {/* 모바일 오버레이 */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-ink/40 z-40"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* 사이드바 */}
      <aside className={`
        fixed lg:static top-0 bottom-0 left-0 z-50
        w-[220px] border-r border-line flex flex-col bg-white
        transition-transform duration-300
        lg:translate-x-0
        ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
      {/* 로고/타이틀 (데스크톱만) */}
      <div className="hidden lg:block p-6 border-b border-line">
        <div className="text-xs text-muted mb-1">ADMIN</div>
        <h1 className="text-lg font-bold text-ink">백호태권도</h1>
      </div>

      {/* 모바일 닫기 버튼 */}
      <div className="lg:hidden p-4 border-b border-line flex items-center justify-between">
        <div>
          <div className="text-xs text-muted mb-1">ADMIN</div>
          <h1 className="text-lg font-bold text-ink">백호태권도</h1>
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="p-2 hover:bg-line-soft transition"
        >
          <X size={20} />
        </button>
      </div>

      {/* 네비게이션 */}
      <nav aria-label="관리자 메뉴" className="min-h-0 flex-1 overflow-y-auto p-4">
        <ul className="space-y-1">
          {(draftOrder ?? order).map((id, index, visibleOrder) => {
            const { icon: Icon, label } = MENU_BY_ID[id];
            return (
              <li key={id}>
                {draftOrder ? (
                  <div className="flex items-center justify-between gap-1 py-0.5">
                    <span className="min-w-0 text-sm font-medium text-ink">{label}</span>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => moveTab(index, -1)}
                        disabled={index === 0}
                        aria-label={`${label} 위로 이동`}
                        className="rounded border border-line p-2 text-ink hover:bg-line-soft disabled:opacity-30"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveTab(index, 1)}
                        disabled={index === visibleOrder.length - 1}
                        aria-label={`${label} 아래로 이동`}
                        className="rounded border border-line p-2 text-ink hover:bg-line-soft disabled:opacity-30"
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTabChange(id)}
                    aria-current={activeTab === id ? "true" : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded transition ${
                      activeTab === id
                        ? "bg-ink text-paper"
                        : "text-ink-soft hover:bg-line-soft hover:text-ink"
                    }`}
                  >
                    <Icon size={18} strokeWidth={1.5} />
                    <span className="text-sm font-medium">{label}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-line px-4 py-3">
        {draftOrder ? (
          <>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraftOrder(null)}
                className="flex-1 rounded border border-line px-2 py-2 text-sm text-ink hover:bg-line-soft"
              >
                취소
              </button>
              <button
                type="button"
                onClick={saveOrder}
                className="flex-1 rounded bg-ink px-2 py-2 text-sm text-paper"
              >
                저장
              </button>
            </div>
            {saveError && <p role="alert" className="mt-2 text-xs text-red-700">순서를 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.</p>}
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSaveError(false);
              setDraftOrder(order);
            }}
            className="flex w-full items-center justify-center gap-2 rounded border border-line px-2 py-2 text-sm text-ink hover:bg-line-soft"
          >
            <Pencil size={14} />
            메뉴 순서 변경
          </button>
        )}
      </div>

      {/* 하단 버튼 */}
      <div className="p-4 border-t border-line space-y-2">
        <a
          href="/"
          className="flex items-center justify-center gap-2 px-3 py-2 text-sm text-ink-soft hover:text-ink transition"
        >
          <ArrowLeft size={14} />
          메인으로
        </a>
        {onLogout && (
          <button
            onClick={onLogout}
            className="w-full px-3 py-2 text-sm border border-line text-muted hover:border-ink hover:text-ink rounded transition"
          >
            로그아웃
          </button>
        )}
      </div>
    </aside>
    </>
  );
}
