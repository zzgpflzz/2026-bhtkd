"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { LayoutGrid, GripVertical, Pencil, ArrowLeft, User, Calendar, Award, DollarSign, Menu, X, Trophy, ClipboardList, Timer, MapPin, Medal, ChevronDown, ChevronRight, Folder, FolderPlus, Trash2 } from "lucide-react";

export const MENU_ITEMS = [
  { id: "overview", icon: LayoutGrid, label: "관리 홈" },
  { id: "students", icon: User, label: "학생 관리" },
  { id: "examManagement", icon: ClipboardList, label: "심사 관리" },
  { id: "kukkiwon", icon: Award, label: "국기원 관리" },
  { id: "vehicle", icon: Calendar, label: "차량 관리" },
  { id: "attendance", icon: Award, label: "출석체크" },
  { id: "tuition", icon: DollarSign, label: "원비 관리" },
  { id: "fieldTrips", icon: MapPin, label: "체험학습" },
  { id: "vacationClasses", icon: Calendar, label: "방학특강" },
  { id: "jumpRope", icon: Calendar, label: "줄넘기 플레이어" },
  { id: "medalAwards", icon: Medal, label: "메달 수상 현황" },
  { id: "awards", icon: Trophy, label: "시상식" },
  { id: "scoreboard", icon: ClipboardList, label: "점수기록판" },
  { id: "timer", icon: Timer, label: "타이머/스톱워치" },
] as const;

export type AdminTab = (typeof MENU_ITEMS)[number]["id"];

const DEFAULT_ORDER = MENU_ITEMS.map(({ id }) => id);
const MENU_BY_ID = Object.fromEntries(MENU_ITEMS.map(item => [item.id, item]));
const OLD_KEY = "bhtkd.admin.sidebarOrder";
const STORAGE_KEY = "bhtkd.admin.sidebarLayout";

type MenuFolder = { id: string; name: string; tabs: AdminTab[] };
type MenuLayout = { root: string[]; folders: MenuFolder[] };
type DropTarget = { id: string; direction: "before" | "after" | "inside" };

function isTab(value: unknown): value is AdminTab {
  return typeof value === "string" && DEFAULT_ORDER.includes(value as AdminTab);
}

function normalizeLayout(value: unknown): MenuLayout {
  if (Array.isArray(value)) {
    return { root: [...new Set(["overview", ...value.filter(isTab), ...DEFAULT_ORDER])], folders: [] };
  }
  if (!value || typeof value !== "object") return { root: DEFAULT_ORDER, folders: [] };
  const candidate = value as Partial<MenuLayout>;
  const folders: MenuFolder[] = [];
  const seen = new Set<string>();
  const assigned = new Set<AdminTab>();
  if (Array.isArray(candidate.folders)) {
    for (const folder of candidate.folders) {
      if (!folder || typeof folder.id !== "string" || !folder.id.startsWith("folder-")
        || seen.has(folder.id) || typeof folder.name !== "string" || !folder.name.trim()) continue;
      const tabs = Array.isArray(folder.tabs) ? [...new Set(folder.tabs.filter(isTab))].filter((tab) => !assigned.has(tab)) : [];
      tabs.forEach((tab) => assigned.add(tab));
      seen.add(folder.id);
      folders.push({ id: folder.id, name: folder.name.trim().slice(0, 40), tabs });
    }
  }
  const root = Array.isArray(candidate.root) ? candidate.root.filter((id) => seen.has(id) || (isTab(id) && !assigned.has(id))) : [];
  if (!root.includes("overview") && !assigned.has("overview")) root.unshift("overview");
  return { root: [...new Set([...root, ...seen, ...DEFAULT_ORDER.filter((tab) => !assigned.has(tab))])], folders };
}

function folderOf(layout: MenuLayout, id: string) {
  return layout.folders.find((folder) => folder.tabs.some((tab) => tab === id));
}

function moveItem(layout: MenuLayout, id: string, folderId?: string, target?: DropTarget) {
  if (id === target?.id || (folderId && !isTab(id))) return layout;
  const root = layout.root.filter((item) => item !== id);
  const folders = layout.folders.map((folder) => ({ ...folder, tabs: folder.tabs.filter((tab) => tab !== id) }));
  const parent = folders.find((folder) => folder.id === folderId);
  if (folderId && (!parent || !isTab(id))) return layout;
  const destination: string[] = parent ? parent.tabs : root;
  const at = target ? destination.indexOf(target.id) : -1;
  destination.splice(at < 0 ? destination.length : at + (target?.direction === "after" ? 1 : 0), 0, id);
  return { root, folders };
}

function dropItem(layout: MenuLayout, id: string, target: DropTarget) {
  if (id === target.id) return layout;
  const parent = folderOf(layout, target.id);
  if (isTab(id)) {
    if (target.direction === "inside") return moveItem(layout, id, target.id);
    return moveItem(layout, id, parent?.id, target);
  }
  if (target.direction === "inside" || parent) {
    return moveItem(layout, id, undefined, { id: parent?.id ?? target.id, direction: "after" });
  }
  return moveItem(layout, id, undefined, target);
}

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onLogout?: () => void;
  preview?: boolean;
}

export default function AdminSidebar({ activeTab, onTabChange, onLogout, preview = false }: AdminSidebarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [layout, setLayout] = useState<MenuLayout>({ root: DEFAULT_ORDER, folders: [] });
  const [draft, setDraft] = useState<MenuLayout | null>(null);
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set());
  const [newFolderName, setNewFolderName] = useState("");
  const [dragTarget, setDragTarget] = useState<DropTarget | null>(null);
  const dragRef = useRef<{ id: string; pointerId: number } | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_KEY);
      if (saved) setLayout(normalizeLayout(JSON.parse(saved)));
    } catch {
      // Invalid or unavailable browser storage leaves the default menu usable.
    }
  }, []);

  useEffect(() => {
    const parent = folderOf(layout, activeTab);
    if (parent) setOpenFolders((previous) => new Set([...previous, parent.id]));
  }, [activeTab, layout]);

  function startDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0 || dragRef.current || !listRef.current) return;
    listRef.current.setPointerCapture(event.pointerId);
    dragRef.current = { id, pointerId: event.pointerId };
  }

  function getDropTarget(event: PointerEvent<HTMLUListElement>): DropTarget | null {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-menu-row]");
    if (!row || !event.currentTarget.contains(row)) return null;
    const id = row.dataset.menuRow;
    if (!id || id === dragRef.current?.id) return null;
    const bounds = row.getBoundingClientRect();
    const position = (event.clientY - bounds.top) / bounds.height;
    const inside = row.dataset.folder === "true" && isTab(dragRef.current?.id) && position > 0.22 && position < 0.78;
    return { id, direction: inside ? "inside" : position < 0.5 ? "before" : "after" };
  }

  function endDrag(event: PointerEvent<HTMLUListElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragTarget(null);
  }

  function addFolder() {
    const name = newFolderName.trim();
    if (!draft || !name) return;
    const id = "folder-" + crypto.randomUUID();
    setDraft({ root: [...draft.root, id], folders: [...draft.folders, { id, name, tabs: [] }] });
    setNewFolderName("");
    setSaveError("");
  }

  function removeFolder(id: string) {
    setDraft((current) => {
      const folder = current?.folders.find((item) => item.id === id);
      if (!current || !folder) return current;
      return {
        root: current.root.flatMap((item) => item === id ? folder.tabs : [item]),
        folders: current.folders.filter((item) => item.id !== id),
      };
    });
  }

  function saveOrder() {
    if (!draft) return;
    if (draft.folders.some((folder) => !folder.name.trim())) {
      setSaveError("폴더 이름을 입력해 주세요.");
      return;
    }
    try {
      const next = normalizeLayout(draft);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setLayout(next);
      setOpenFolders((previous) => new Set(next.folders.filter((folder) => previous.has(folder.id)).map((folder) => folder.id)));
      setDraft(null);
    } catch {
      setSaveError("메뉴 구성을 저장하지 못했어요.");
    }
  }

  function dragHandle(id: string, label: string) {
    return (
      <button type="button" aria-label={label + " 순서 이동"} aria-describedby="admin-menu-order-help"
        onPointerDown={(event) => startDrag(event, id)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const direction = event.key === "ArrowUp" ? "before" : "after";
          setDraft((current) => {
            if (!current) return current;
            const parent = folderOf(current, id);
            const siblings: string[] = parent?.tabs ?? current.root;
            const target = siblings[siblings.indexOf(id) + (direction === "before" ? -1 : 1)];
            return target ? moveItem(current, id, parent?.id, { id: target, direction }) : current;
          });
        }}
        className="flex h-9 w-8 shrink-0 touch-none cursor-grab items-center justify-center rounded hover:bg-line-soft active:cursor-grabbing">
        <GripVertical size={16} aria-hidden="true" />
      </button>
    );
  }

  function targetStyle(id: string) {
    if (dragTarget?.id !== id) return "";
    if (dragTarget.direction === "inside") return " ring-2 ring-inset ring-point";
    return dragTarget.direction === "before" ? " border-t-2 border-t-point" : " border-b-2 border-b-point";
  }

  function editTab(id: AdminTab, folderId = "") {
    const { label } = MENU_BY_ID[id];
    return (
      <li key={id} data-menu-row={id} className={(folderId ? "ml-3 " : "") + "rounded border border-line" + targetStyle(id)}>
        <div className="flex items-center gap-1">
          {dragHandle(id, label)}
          <span className="min-w-0 text-sm font-medium">{label}</span>
        </div>
        {!!draft?.folders.length && (
          <select aria-label={label + " 위치"} value={folderId}
            onChange={(event) => {
              const destination = event.target.value || undefined;
              setDraft((current) => current && moveItem(current, id, destination));
            }} className="mb-1.5 ml-2 w-[calc(100%_-_1rem)] rounded border border-line bg-paper px-1.5 py-0.5 text-xs text-ink-soft">
            <option value="">폴더 밖</option>
            {draft.folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name || "이름 없음"}</option>)}
          </select>
        )}
      </li>
    );
  }

  function editFolder(folder: MenuFolder) {
    return (
      <li key={folder.id} data-menu-row={folder.id} data-folder="true"
        className={"flex items-center rounded border border-line bg-line-soft" + targetStyle(folder.id)}>
        {dragHandle(folder.id, folder.name || "폴더")}
        <input aria-label="폴더 이름" value={folder.name} maxLength={40} onChange={(event) => {
          const name = event.target.value;
          setDraft((current) => current && { ...current, folders: current.folders.map((item) =>
            item.id === folder.id ? { ...item, name } : item) });
        }} className="min-w-0 flex-1 rounded border border-line bg-white px-1.5 py-1 text-sm" />
        <button type="button" aria-label={(folder.name || "폴더") + " 삭제"} title="폴더 삭제 · 메뉴는 밖으로 이동"
          onClick={() => removeFolder(folder.id)} className="shrink-0 p-1.5 text-muted hover:text-ink">
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </li>
    );
  }

  function menuTab(id: AdminTab) {
    const { icon: Icon, label } = MENU_BY_ID[id];
    return (
      <li key={id}>
        <button type="button" onClick={() => handleTabChange(id)} aria-current={activeTab === id ? "true" : undefined}
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#763a55] ${
            activeTab === id ? "bg-[#f4e7ef] font-semibold text-[#622e4b]" : "text-[#4f4755] hover:bg-[#f6f2f7] hover:text-[#291e31]"
          }`}>
          <Icon size={17} strokeWidth={1.8} className={activeTab === id ? "shrink-0 text-[#8d4568]" : "shrink-0 text-[#74687c]"} aria-hidden="true" />
          <span className="text-sm">{label}</span>
        </button>
      </li>
    );
  }

  function menuFolder(folder: MenuFolder) {
    const open = openFolders.has(folder.id);
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
      <li key={folder.id}>
        <button type="button" aria-expanded={open} onClick={() => setOpenFolders((previous) => {
          const next = new Set(previous);
          if (next.has(folder.id)) next.delete(folder.id);
          else next.add(folder.id);
          return next;
        })} className="flex w-full items-center gap-2 rounded px-3 py-2.5 text-left text-ink hover:bg-line-soft">
          <Folder size={17} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words text-sm font-semibold">{folder.name}</span>
          <Chevron size={15} className="shrink-0" aria-hidden="true" />
        </button>
        {open && <ul className="ml-3 space-y-1 border-l border-line pl-2">
          {folder.tabs.length ? folder.tabs.map(menuTab) : <li className="px-2 py-1 text-xs text-muted">빈 폴더</li>}
        </ul>}
      </li>
    );
  }

  const handleTabChange = (tab: AdminSidebarProps["activeTab"]) => {
    onTabChange(tab);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* 모바일 헤더 */}
      <div className="lg:hidden fixed top-0 left-0 right-0 bg-white border-b border-line z-40 px-4 py-3 flex items-center justify-between">
        <div>
          <p className="text-base font-bold text-[#302239]">백호태권도</p>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label={mobileMenuOpen ? "관리자 메뉴 닫기" : "관리자 메뉴 열기"}
          aria-expanded={mobileMenuOpen}
          className="rounded-lg p-2 text-[#622e4b] transition-colors hover:bg-[#f4e7ef]"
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
        fixed lg:sticky top-0 bottom-0 left-0 z-50
        w-[230px] shrink-0 border-r border-[#ebe4ed] flex flex-col bg-white lg:h-dvh lg:self-start
        transition-transform duration-300
        lg:translate-x-0
        ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
      {/* 로고/타이틀 (데스크톱만) */}
      <div className="hidden border-b border-[#f0eaf0] px-4 py-5 lg:block">
        <button type="button" onClick={() => handleTabChange("overview")} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-[#f8f4f8]">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#713955] text-lg font-bold text-white" aria-hidden="true">백</span>
          <span><span className="block font-bold text-[#302239]">백호태권도</span><span className="block text-xs text-[#74687c]">관리자</span></span>
        </button>
      </div>

      {/* 모바일 닫기 버튼 */}
      <div className="lg:hidden p-4 border-b border-line flex items-center justify-between">
        <div>
          <div className="text-xs font-medium text-[#74687c]">관리자</div>
          <h1 className="text-lg font-bold text-ink">백호태권도</h1>
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          aria-label="관리자 메뉴 닫기"
          className="rounded-lg p-2 hover:bg-line-soft transition"
        >
          <X size={20} />
        </button>
      </div>

      {/* 네비게이션 */}
      <nav aria-label="관리자 메뉴" className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {draft && (
          <div className="mb-3 space-y-2">
            <p id="admin-menu-order-help" className="text-xs text-muted">손잡이를 끌어 순서를 바꾸거나 위치를 선택하세요.</p>
            <div className="flex gap-1">
              <input aria-label="새 폴더 이름" placeholder="새 폴더 이름" value={newFolderName} maxLength={40}
                onChange={(event) => setNewFolderName(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addFolder(); } }}
                className="min-w-0 flex-1 rounded border border-line px-2 py-1 text-sm" />
              <button type="button" onClick={addFolder} disabled={!newFolderName.trim()} aria-label="폴더 추가" title="폴더 추가"
                className="rounded border border-line px-2 py-1 hover:bg-line-soft disabled:opacity-40">
                <FolderPlus size={17} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        <ul ref={listRef} className="space-y-1"
          onPointerMove={(event) => {
            if (dragRef.current?.pointerId === event.pointerId) setDragTarget(getDropTarget(event));
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            const target = getDropTarget(event);
            if (target) setDraft((current) => current && dropItem(current, drag.id, target));
            endDrag(event);
          }}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}>
          {draft ? draft.root.flatMap((id) => {
            if (isTab(id)) return [editTab(id)];
            const folder = draft.folders.find((item) => item.id === id);
            return folder ? [editFolder(folder), ...folder.tabs.map((tab) => editTab(tab, folder.id))] : [];
          }) : layout.root.map((id) => {
            if (isTab(id)) return menuTab(id);
            const folder = layout.folders.find((item) => item.id === id);
            return folder ? menuFolder(folder) : null;
          })}
        </ul>
      </nav>

      {!preview && <div className="border-t border-line px-4 py-3">
        {draft ? (
          <>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setDraft(null); setNewFolderName(""); }}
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
            {saveError && <p role="alert" className="mt-2 text-xs text-red-700">{saveError}</p>}
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSaveError("");
              setNewFolderName("");
              setDraft(layout);
            }}
            className="flex w-full items-center justify-center gap-2 rounded border border-line px-2 py-2 text-sm text-ink hover:bg-line-soft"
          >
            <Pencil size={14} />
            메뉴 구성 편집
          </button>
        )}
      </div>}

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
