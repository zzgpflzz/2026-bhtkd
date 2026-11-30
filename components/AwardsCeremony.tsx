"use client";

import { useState, useEffect } from "react";
import { Plus, Edit2, Trash2, Play } from "lucide-react";

const HINT_FIELDS = [
  { label: "첫 번째 힌트", example: "예) 성실상" },
  { label: "두 번째 힌트", example: "예) 여자 또는 매일 먼저 인사하는 친구" },
  { label: "세 번째 힌트", example: "예) 2품 유품자" },
];

export interface Award {
  id: string;
  name: string;
  studentName: string;
  color: string;
  hints?: string[];
  gender?: string;
  belt?: string;
}

const CARD_COLORS = [
  "#0074EC", // 블루
  "#00AE24", // 그린
  "#B84EFF", // 퍼플
  "#FF5100", // 오렌지
  "#FFAE00", // 골드/옐로우
  "#EC4899", // 핑크
];

export default function AwardsCeremony() {
  const [awards, setAwards] = useState<Award[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingAward, setEditingAward] = useState<Award | null>(null);

  useEffect(() => {
    // Load from localStorage
    const saved = localStorage.getItem("awards");
    if (saved) {
      setAwards(JSON.parse(saved));
    }
  }, []);

  function saveAwards(newAwards: Award[]) {
    setAwards(newAwards);
    localStorage.setItem("awards", JSON.stringify(newAwards));
  }

  function handleAddAward(award: Omit<Award, "id" | "color">) {
    const newAward: Award = {
      ...award,
      id: `award-${Date.now()}`,
      color: CARD_COLORS[awards.length % CARD_COLORS.length],
    };
    saveAwards([...awards, newAward]);
    setShowAddModal(false);
  }

  function handleUpdateAward(details: Omit<Award, "id" | "color">) {
    const award = editingAward;
    if (!award) return;
    saveAwards(awards.map((a) => (a.id === award.id ? { ...a, ...details } : a)));
    setEditingAward(null);
  }

  function handleDeleteAward(id: string) {
    if (confirm("이 상을 삭제하시겠습니까?")) {
      saveAwards(awards.filter((a) => a.id !== id));
    }
  }

  function handleOpenCeremonyPage() {
    // URL에 노출되지 않도록 localStorage를 통해 데이터 전달
    localStorage.setItem("ceremonyAwards", JSON.stringify(awards));
    const presentationUrl = `/awards-presentation`;
    window.open(presentationUrl, "_blank", "fullscreen=yes,width=1920,height=1080");
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-ink mb-2">시상식</h1>
        <p className="text-sm text-muted">
          상과 수상자를 등록하고 프레젠테이션을 진행하세요.
        </p>
      </div>

      {/* 상 추가 및 시상식 페이지 버튼 */}
      <div className="mb-6 flex gap-3">
        <button
          onClick={() => setShowAddModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-point hover:bg-point-dark text-white transition"
        >
          <Plus size={18} />
          상 추가하기
        </button>
        {awards.length > 0 && (
          <button
            onClick={handleOpenCeremonyPage}
            className="flex items-center gap-2 px-4 py-2 bg-ink hover:bg-ink-soft text-white transition"
          >
            <Play size={18} />
            시상식 페이지 확인
          </button>
        )}
      </div>

      {/* 상 리스트 테이블 */}
      {awards.length === 0 ? (
        <div className="border border-line p-12 text-center text-muted">
          등록된 상이 없습니다. 상 추가하기 버튼을 눌러 시작하세요.
        </div>
      ) : (
        <div className="border border-line">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-line">
              <tr>
                <th className="px-4 py-3 text-left text-sm font-semibold text-ink">
                  상 이름
                </th>
                <th className="px-4 py-3 text-left text-sm font-semibold text-ink">
                  수상자
                </th>
                <th className="px-4 py-3 text-right text-sm font-semibold text-ink">
                  관리
                </th>
              </tr>
            </thead>
            <tbody>
              {awards.map((award) => (
                <tr key={award.id} className="border-b border-line last:border-b-0 hover:bg-gray-50">
                  <td className="px-4 py-3 text-sm text-ink">
                    {award.name}
                  </td>
                  <td className="px-4 py-3 text-sm font-semibold text-ink">
                    {award.studentName}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setEditingAward(award)}
                        className="p-2 text-ink-soft hover:text-ink hover:bg-line-soft transition"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        onClick={() => handleDeleteAward(award.id)}
                        className="p-2 text-red-500 hover:bg-red-50 transition"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 상 추가/수정 모달 */}
      {(showAddModal || editingAward) && (
        <AwardModal
          award={editingAward}
          onSave={editingAward ? handleUpdateAward : handleAddAward}
          onClose={() => {
            setShowAddModal(false);
            setEditingAward(null);
          }}
        />
      )}
    </div>
  );
}

interface AwardModalProps {
  award?: Award | null;
  onSave: (award: Omit<Award, "id" | "color">) => void;
  onClose: () => void;
}

function AwardModal({ award, onSave, onClose }: AwardModalProps) {
  const [name, setName] = useState(award?.name || "");
  const [studentName, setStudentName] = useState(award?.studentName || "");

  const [hints, setHints] = useState(() => award?.hints ?? [
    award?.name ?? "",
    award?.gender ?? "",
    award?.belt ?? "",
  ]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !studentName.trim()) {
      alert("상 이름과 수상자 이름을 모두 입력해주세요.");
      return;
    }
    onSave({ name: name.trim(), studentName: studentName.trim(), hints: hints.map((hint) => hint.trim()) });
  }

  return (
    <div className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50 p-4">
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto bg-white p-6 shadow-xl">
        <h2 className="text-xl font-semibold text-ink mb-4">
          {award ? "상 수정" : "상 추가"}
        </h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-muted mb-1">상 이름</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예) 이달의 출석왕"
              className="form-input w-full"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-sm text-muted mb-1">수상자</label>
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="예) 김태권"
              className="form-input w-full"
            />
          </div>
          <fieldset className="space-y-3 border-t border-line pt-3">
            <legend className="pr-2 text-sm font-medium text-ink">공개 전 힌트</legend>
            <p className="text-xs text-muted">입력한 문구가 순서대로 표시돼요. 비워 둔 칸은 건너뛰고, 전부 비우면 상 이름만 표시돼요.</p>
            {HINT_FIELDS.map(({ label, example }, index) => (
              <label key={label} className="block text-sm text-muted">
                {label}
                <input
                  type="text"
                  value={hints[index] ?? ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    setHints((previous) => HINT_FIELDS.map((_, position) =>
                      position === index ? value : previous[position] ?? "",
                    ));
                  }}
                  placeholder={example}
                  className="form-input mt-1 w-full"
                />
              </label>
            ))}
          </fieldset>
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 border border-line text-muted hover:border-ink hover:text-ink transition"
            >
              취소
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-point hover:bg-point-dark text-white transition"
            >
              {award ? "수정" : "추가"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
