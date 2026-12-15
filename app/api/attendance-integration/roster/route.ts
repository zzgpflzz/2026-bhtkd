import { timingSafeEqual } from "node:crypto";
import { getAdminDb } from "@/lib/firebase-admin";
import { eligibleAttendanceRoster } from "@/lib/attendance-roster";
import { read, TUITION_COLLECTION } from "@/lib/tuition-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const secret = process.env.BAEKHO_ATTENDANCE_ROSTER_TOKEN ?? "";
  if (!/^[a-f0-9]{64}$/.test(secret)) return reply({ error: "unavailable" }, 503);
  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer [a-f0-9]{64}$/.test(authorization) ||
      !timingSafeEqual(Buffer.from(authorization.slice(7)), Buffer.from(secret))) {
    return reply({ error: "unauthorized" }, 401);
  }
  try {
    const db = getAdminDb();
    const [students, profiles] = await Promise.all([
      db.collection("students").select("name", "birthDate").get(),
      db.collection(TUITION_COLLECTION).where("kind", "==", "profile").get(),
    ]);
    const statuses = new Map<string, unknown>();
    for (const doc of profiles.docs) {
      if (!doc.id.startsWith("profile_")) continue;
      const profile = read(doc);
      if (!profile) return reply({ error: "unavailable" }, 503);
      statuses.set(doc.id.slice("profile_".length), profile.status ?? "재원");
    }
    const roster = eligibleAttendanceRoster(students.docs.map(doc => ({
      id: doc.id,
      name: doc.get("name"),
      birthDate: doc.get("birthDate"),
    })), statuses);
    return reply({ students: roster });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

