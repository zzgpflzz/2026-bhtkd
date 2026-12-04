export type Medal = { id: string; title: string; subject: string; month: string };
export type Trophy = { id: string; month: string };
export type MedalRecord = { medals: Medal[]; trophies: Trophy[] };
export type MedalBook = Record<string, MedalRecord>;
export type MedalChange =
  | { action: "medal"; studentId: string; medal: Medal }
  | { action: "trophy"; studentId: string; trophy: Trophy }
  | { action: "remove-medal" | "remove-trophy"; studentId: string; id: string }
  | { action: "import"; rows: { studentId: string; medal: Medal }[] };

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const STUDENT_ID = /^[\w-]{1,120}$/;
export const MEDALS_PER_TROPHY = 3;
export const EMPTY_RECORD: MedalRecord = { medals: [], trophies: [] };

export function earnedTrophies(record: MedalRecord) {
  return Math.floor(record.medals.length / MEDALS_PER_TROPHY);
}

export function readMedalRecord(book: MedalBook, studentId: string) {
  return Object.prototype.hasOwnProperty.call(book, studentId) ? book[studentId] : EMPTY_RECORD;
}

export function applyMedalChange(book: MedalBook, change: MedalChange): MedalBook {
  const result = { ...book };
  if (change.action === "import") {
    for (const { studentId, medal } of change.rows) {
      const existing = readMedalRecord(result, studentId);
      if (!existing.medals.some((item) => item.id === medal.id)) {
        result[studentId] = { ...existing, medals: [...existing.medals, medal] };
      }
    }
    return result;
  }

  const record = readMedalRecord(result, change.studentId);
  let next: MedalRecord;
  switch (change.action) {
    case "medal": {
      const exists = record.medals.some((item) => item.id === change.medal.id);
      next = { ...record, medals: exists
        ? record.medals.map((item) => item.id === change.medal.id ? change.medal : item)
        : [...record.medals, change.medal] };
      break;
    }
    case "trophy": {
      if (record.trophies.some((item) => item.id === change.trophy.id)) {
        next = { ...record, trophies: record.trophies.map((item) => item.id === change.trophy.id ? change.trophy : item) };
      } else {
        if (record.trophies.length >= earnedTrophies(record)) throw new Error("trophy_limit");
        next = { ...record, trophies: [...record.trophies, change.trophy] };
      }
      break;
    }
    case "remove-medal": {
      next = { ...record, medals: record.medals.filter((item) => item.id !== change.id) };
      if (next.trophies.length > earnedTrophies(next)) throw new Error("trophy_in_use");
      break;
    }
    case "remove-trophy":
      next = { ...record, trophies: record.trophies.filter((item) => item.id !== change.id) };
      break;
  }
  result[change.studentId] = next;
  return result;
}

export function currentMedalMonth() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).formatToParts();
  return ["year", "month"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
}
