"use client";

import { useEffect, useRef, useState } from "react";

import type { Award } from "../../components/AwardsCeremony";

const DEMO_AWARD: Award = {
  id: "demo",
  name: "성실상",
  studentName: "백호수",
  gender: "여",
  belt: "2품 유품자",
  color: "#FFAE00",
};

const CLUE_DURATION_MS = 5600;
const FINAL_CLUE_DURATION_MS = 7200;

function getClues(award: Award) {
  const clues = [{ label: "시상 부문", value: award.name }];
  if (award.gender) clues.push({ label: "성별", value: award.gender });
  if (award.belt) clues.push({ label: "유급·유품", value: award.belt });
  return clues;
}

function getRevealDelay(clueCount: number) {
  return (clueCount - 1) * CLUE_DURATION_MS + FINAL_CLUE_DURATION_MS;
}

function playCeremonyScore(context: AudioContext, revealAfter: number) {
  const start = context.currentTime;
  const reveal = start + revealAfter;
  const master = context.createGain();
  master.gain.value = 0.55;
  master.connect(context.destination);

  function note(frequency: number, time: number, length: number, volume: number, type: OscillatorType) {
    const tone = context.createOscillator();
    const envelope = context.createGain();
    tone.type = type;
    tone.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.001, time);
    envelope.gain.exponentialRampToValueAtTime(volume, time + Math.min(0.06, length / 4));
    envelope.gain.exponentialRampToValueAtTime(0.001, time + length);
    tone.connect(envelope);
    envelope.connect(master);
    tone.start(time);
    tone.stop(time + length);
  }

  const suspenseLength = revealAfter - 0.48;
  const noise = context.createBuffer(1, Math.floor(context.sampleRate * 0.25), context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  function drum(time: number, volume: number) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = noise;
    filter.type = "bandpass";
    filter.frequency.value = 1550;
    envelope.gain.setValueAtTime(volume, time);
    envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(master);
    source.start(time);
    source.stop(time + 0.14);
  }

  for (let elapsed = 0; elapsed < suspenseLength - 0.24;) {
    const progress = elapsed / suspenseLength;
    const time = start + elapsed;
    note(48, time, 0.2, 0.48, "sine");
    note(42, time + 0.13, 0.11, 0.24, "sine");
    elapsed += 1.22 - progress * 0.78;
  }

  for (let elapsed = 0; elapsed < suspenseLength - 0.35;) {
    const progress = elapsed / suspenseLength;
    const time = start + elapsed;
    const length = Math.min(1.8, suspenseLength - elapsed);
    note(73.42, time, length, 0.12, "triangle");
    note(77.78 + progress * 8, time, length, 0.08 + progress * 0.07, "triangle");
    note(311.13 + progress * 175, time, length, 0.022 + progress * 0.045, "sawtooth");
    elapsed += 1.1;
  }

  for (let elapsed = suspenseLength * 0.42; elapsed < suspenseLength - 0.14;) {
    const progress = elapsed / suspenseLength;
    drum(start + elapsed, 0.08 + progress * 0.3);
    elapsed += 0.68 * (1 - progress) + 0.07;
  }

  note(48, reveal, 0.85, 0.6, "sine");
  drum(reveal, 0.55);
  [146.83, 220, 293.66, 369.99, 440, 587.33].forEach((frequency, index) =>
    note(frequency, reveal + index * 0.036, 1.65, 0.12, "triangle"),
  );
}

function PresentationContent() {
  const [awards, setAwards] = useState<Award[]>([]);
  const [selectedAward, setSelectedAward] = useState<Award | null>(null);
  const [stage, setStage] = useState<"main" | "drumroll" | "reveal">("main");
  const [clueIndex, setClueIndex] = useState(0);
  const soundtrack = useRef<AudioContext | null>(null);

  useEffect(() => {
    // localStorage에서 데이터 가져오기
    if (new URLSearchParams(window.location.search).get("demo") === "1") {
      setAwards([DEMO_AWARD]);
      return;
    }

    try {
      const ceremonyAwards = localStorage.getItem("ceremonyAwards");

      if (ceremonyAwards) {
        const parsed = JSON.parse(ceremonyAwards);
        setAwards(parsed);
      }

    } catch (error) {
      console.error("Failed to load ceremony data:", error);
    }
  }, []);

  useEffect(() => () => {
    if (soundtrack.current) void soundtrack.current.close().catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedAward) return;
    const clues = getClues(selectedAward);
    const clueTimers = clues.slice(1).map((_, index) =>
      setTimeout(() => setClueIndex(index + 1), (index + 1) * CLUE_DURATION_MS),
    );
    const timer = setTimeout(() => setStage("reveal"), getRevealDelay(clues.length));
    return () => {
      clearTimeout(timer);
      clueTimers.forEach((clueTimer) => clearTimeout(clueTimer));
    };
  }, [selectedAward]);

  function handleAwardClick(award: Award) {
    stopSoundtrack();
    if (typeof AudioContext !== "undefined") {
      try {
        const context = new AudioContext();
        soundtrack.current = context;
        void context.resume().catch(() => {});
        playCeremonyScore(context, getRevealDelay(getClues(award).length) / 1000);
      } catch (error) {
        stopSoundtrack();
        console.warn("시상식 음악을 재생하지 못했습니다.", error);
      }
    }
    setClueIndex(0);
    setStage("drumroll");
    setSelectedAward(award);
  }

  function stopSoundtrack() {
    const context = soundtrack.current;
    soundtrack.current = null;
    if (context) void context.close().catch(() => {});
  }

  function handleBackToMain() {
    stopSoundtrack();
    setSelectedAward(null);
    setStage("main");
  }

  const clue = selectedAward ? getClues(selectedAward)[clueIndex] : undefined;

  return (
    <div className="fixed inset-0 bg-black flex items-center justify-center overflow-hidden">
      {/* Subtle background pattern */}
      <div className="absolute inset-0 opacity-10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_transparent_0%,_black_100%)]"></div>
      </div>

      {/* Main: Award cards */}
      {!selectedAward && stage === "main" && (
        <div className="relative z-10 w-full max-w-6xl px-8">
          <h1 className="text-5xl md:text-7xl font-black text-white text-center mb-16 drop-shadow-2xl animate-fade-in tracking-tight">
            백호태권도 시상식
          </h1>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-12 max-w-7xl">
            {awards.map((award, index) => {
              // 카드 색상 가져오기 및 변환
              const colorPalette = [
                "#0074EC", "#00AE24", "#B84EFF", "#FF5100", "#FFAE00", "#EC4899"
              ];
              let cardColor = award.color || colorPalette[0];

              // 이전 클래스 형식이면 hex 코드로 변환
              if (cardColor.startsWith("bg-") || cardColor.startsWith("from-")) {
                cardColor = colorPalette[index % colorPalette.length];
              }

              // 더 다양한 기울임 각도
              const rotations = [-8, 5, -4, 7, -6, 3, -5, 8, -3];
              const rotation = rotations[index % rotations.length];

              console.log("Award:", award.name, "Color:", cardColor);

              return (
                <button
                  key={award.id}
                  onClick={() => handleAwardClick(award)}
                  className="award-card relative rounded-3xl p-12 shadow-2xl transition-all duration-300 cursor-pointer animate-slide-in flex items-center justify-center min-h-[280px]"
                  style={{
                    backgroundColor: cardColor,
                    animationDelay: `${index * 0.1}s`,
                    transform: `rotate(${rotation}deg)`,
                  }}
                >
                  <h3 className="text-3xl md:text-4xl font-black text-black text-center leading-tight">
                    {award.name}
                  </h3>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selectedAward && stage === "drumroll" && clue && (
        <div className="relative z-10 w-full max-w-4xl px-6 text-center" aria-live="polite">
          <div className="rounded-3xl border border-yellow-300/50 bg-gradient-to-br from-zinc-950 via-zinc-900 to-amber-950 px-6 py-16 shadow-2xl sm:py-24">
            <div key={clue.label} className="clue-enter">
              <p className="mb-4 text-lg font-semibold text-yellow-200 sm:text-2xl">{clue.label}</p>
              <h2 className="break-keep text-4xl font-black text-white sm:text-7xl">{clue.value}</h2>
            </div>
            <div className="mt-8 flex justify-center gap-2" aria-hidden="true">
              {getClues(selectedAward).map(({ label }, index) => (
                <span key={label} className={`h-1 w-10 rounded-full ${index <= clueIndex ? "bg-yellow-300" : "bg-white/20"}`} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Presentation: Student reveal */}
      {selectedAward && stage === "reveal" && (
        <div className="text-center animate-zoom-in">
          <h2 className="text-4xl md:text-5xl font-bold text-white/90 mb-6 drop-shadow-2xl">
            {selectedAward.name}
          </h2>
          <div className="relative">
            <div className="absolute inset-0 bg-yellow-300 blur-3xl animate-pulse" />
            <h1 className="relative break-keep px-4 text-6xl sm:text-8xl md:text-[12rem] font-black text-yellow-300 drop-shadow-2xl animate-bounce-once">
              {selectedAward.studentName}
            </h1>
          </div>
          <div className="mt-8 text-4xl md:text-5xl animate-bounce-slow">
            🎉 🎊 👏 🎊 🎉
          </div>
          <button
            onClick={handleBackToMain}
            className="mt-12 px-8 py-3 bg-white/20 hover:bg-white/30 text-white font-semibold text-lg rounded-lg transition backdrop-blur-sm"
          >
            돌아가기
          </button>
        </div>
      )}

      <style jsx>{`
        @keyframes fade-in {
          from {
            opacity: 0;
            transform: scale(0.8);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
        @keyframes slide-in {
          from {
            opacity: 0;
            transform: translateY(30px) scale(0.8);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        @keyframes zoom-in {
          from {
            opacity: 0;
            transform: scale(0.5);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
        @keyframes bounce-slow {
          0%, 100% {
            transform: translateY(0);
          }
          50% {
            transform: translateY(-20px);
          }
        }
        @keyframes bounce-once {
          0% {
            transform: scale(0) rotate(-180deg);
          }
          60% {
            transform: scale(1.2) rotate(10deg);
          }
          80% {
            transform: scale(0.9) rotate(-5deg);
          }
          100% {
            transform: scale(1) rotate(0deg);
          }
        }
        @media (prefers-reduced-motion: no-preference) {
          .clue-enter {
            animation: fade-in 650ms ease-out;
          }
        }
        .animate-fade-in {
          animation: fade-in 1s ease-out;
        }
        .animate-slide-in {
          animation: slide-in 0.6s ease-out backwards;
        }
        .animate-zoom-in {
          animation: zoom-in 0.8s ease-out;
        }
        .animate-bounce-slow {
          animation: bounce-slow 2s ease-in-out infinite;
        }
        .animate-bounce-once {
          animation: bounce-once 1s ease-out;
        }
        .award-card:hover {
          transform: translateY(-10px) scale(1.05) !important;
        }
      `}</style>
    </div>
  );
}

export default function AwardsPresentationPage() {
  return <PresentationContent />;
}
