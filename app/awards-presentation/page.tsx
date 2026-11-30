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

const CLUE_DURATION_MS = 4600;
const FINAL_CLUE_DURATION_MS = 6200;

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

  const noise = context.createBuffer(1, Math.floor(context.sampleRate * 0.25), context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  function hit(time: number, frequency: number, length: number, level: number) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = noise;
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = 0.65;
    envelope.gain.setValueAtTime(level, time);
    envelope.gain.exponentialRampToValueAtTime(0.001, time + length);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(master);
    source.start(time);
    source.stop(time + length);
  }

  const breakdown = revealAfter - 0.24;
  for (let elapsed = 0, step = 0; elapsed < breakdown; step++) {
    const progress = elapsed / breakdown;
    const time = start + elapsed;
    const beat = step % 16;
    const fill = progress > 0.8;
    const length = Math.min(0.15, breakdown - elapsed);

    // Sixteenth-note hats, syncopated kicks, and an increasingly dense snare fill.
    hit(time, 7800, Math.min(0.045, length), step % 2 === 0 ? 0.29 : 0.17);
    if ([0, 3, 6, 8, 10, 14].includes(beat)) {
      note(63, time, length, 0.64, "sine");
      note(125, time, Math.min(0.065, length), 0.21, "triangle");
    }
    if (beat === 4 || beat === 12 || (fill && step % 2 === 1) || progress > 0.94) {
      hit(time, 1950, Math.min(0.11, length), 0.56);
      note(176, time, Math.min(0.08, length), 0.23, "triangle");
    }
    if (beat % 2 === 0) {
      const frequencies = [146.83, 155.56, 130.81, 138.59];
      const pitch = frequencies[Math.floor(step / 8) % frequencies.length];
      note(pitch, time, Math.min(0.1, length), 0.19, "sawtooth");
      if (fill) note(pitch * 3, time, Math.min(0.07, length), 0.13, "triangle");
    }
    elapsed += 60 / (150 + progress * 42) / 4;
  }
}

const HINT_VIDEO = "pjd2ZG9UBkA";
const HINT_VOLUME = 75;
const FADE_DURATION_MS = 1600;

interface HintPlayer {
  setVolume(volume: number): void;
  loadVideoById(videoId: string): void;
  pauseVideo(): void;
  destroy(): void;
}

type YouTubeWindow = Window & {
  YT?: { Player: new (element: HTMLElement, options: {
    width: number;
    height: number;
    videoId: string;
    playerVars: { playsinline: number; origin: string };
    events: {
      onReady: (event: { target: HintPlayer }) => void;
      onError: () => void;
      onAutoplayBlocked: () => void;
    };
  }) => HintPlayer };
  onYouTubeIframeAPIReady?: () => void;
};

function PresentationContent() {
  const [awards, setAwards] = useState<Award[]>([]);
  const [selectedAward, setSelectedAward] = useState<Award | null>(null);
  const [stage, setStage] = useState<"main" | "drumroll" | "reveal">("main");
  const [clueIndex, setClueIndex] = useState(0);
  const soundtrack = useRef<AudioContext | null>(null);
  const revealFanfare = useRef<AudioBuffer | null>(null);
  const playerHost = useRef<HTMLDivElement>(null);
  const hintPlayer = useRef<HintPlayer | null>(null);
  const backupBeat = useRef<(() => void) | null>(null);
  const revealFanfareRequest = useRef<Promise<AudioBuffer | null> | null>(null);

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

  useEffect(() => {
    const browser = window as YouTubeWindow;
    let player: HintPlayer | undefined;
    const previousReady = browser.onYouTubeIframeAPIReady;
    const startPlayer = () => {
      if (!browser.YT?.Player || !playerHost.current || player) return;
      const mount = document.createElement("div");
      playerHost.current.appendChild(mount);
      const useBackup = () => {
        hintPlayer.current?.pauseVideo();
        hintPlayer.current = null;
        backupBeat.current?.();
      };
      player = new browser.YT.Player(mount, {
        width: 240,
        height: 200,
        videoId: HINT_VIDEO,
        playerVars: { playsinline: 1, origin: window.location.origin },
        events: {
          onReady: ({ target }) => { hintPlayer.current = target; },
          onError: useBackup,
          onAutoplayBlocked: useBackup,
        },
      });
    };
    const ready = () => { previousReady?.(); startPlayer(); };
    browser.onYouTubeIframeAPIReady = ready;
    if (browser.YT?.Player) startPlayer();
    else if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
    return () => {
      player?.destroy();
      hintPlayer.current = null;
      if (browser.onYouTubeIframeAPIReady === ready) browser.onYouTubeIframeAPIReady = previousReady;
    };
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
    const duration = getRevealDelay(clues.length);
    const fadeSteps = 16;
    const fadeTimers = Array.from({ length: fadeSteps }, (_, index) =>
      setTimeout(() => {
        hintPlayer.current?.setVolume(Math.round(HINT_VOLUME * (1 - (index + 1) / fadeSteps) ** 2));
      }, duration - FADE_DURATION_MS + index * FADE_DURATION_MS / fadeSteps),
    );
    const timer = setTimeout(() => {
      hintPlayer.current?.pauseVideo();
      backupBeat.current = null;
      setStage("reveal");
      const context = soundtrack.current;
      const buffer = revealFanfare.current;
      if (context && buffer) {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = buffer;
        gain.gain.value = 0.95;
        source.connect(gain);
        gain.connect(context.destination);
        source.start();
      }
    }, duration);
    return () => {
      clearTimeout(timer);
      [...clueTimers, ...fadeTimers].forEach(clearTimeout);
    };
  }, [selectedAward]);

  function handleAwardClick(award: Award) {
    stopSoundtrack();
    const deadline = performance.now() + getRevealDelay(getClues(award).length);
    if (typeof AudioContext !== "undefined") {
      try {
        const context = new AudioContext();
        soundtrack.current = context;
        void context.resume().catch(() => {});
        revealFanfareRequest.current ??= fetch("/fanfare.mp3")
          .then((response) => {
            if (!response.ok) throw new Error("기존 팡파르 파일을 불러오지 못했습니다.");
            return response.arrayBuffer();
          })
          .then((bytes) => context.decodeAudioData(bytes))
          .catch(() => {
            revealFanfareRequest.current = null;
            return null;
          });
        void revealFanfareRequest.current.then((buffer) => {
          if (buffer) revealFanfare.current = buffer;
        });
        backupBeat.current = () => {
          backupBeat.current = null;
          const remaining = (deadline - performance.now()) / 1000;
          if (remaining > 0.5 && soundtrack.current === context) playCeremonyScore(context, remaining);
        };
      } catch (error) {
        stopSoundtrack();
        console.warn("시상식 음악을 재생하지 못했습니다.", error);
      }
    }
    if (hintPlayer.current) {
      hintPlayer.current.setVolume(HINT_VOLUME);
      hintPlayer.current.loadVideoById(HINT_VIDEO);
    } else {
      backupBeat.current?.();
    }
    setClueIndex(0);
    setStage("drumroll");
    setSelectedAward(award);
  }

  function stopSoundtrack() {
    backupBeat.current = null;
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
      <div ref={playerHost} className="absolute bottom-3 right-3 z-20" aria-label="힌트 배경음악" />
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
