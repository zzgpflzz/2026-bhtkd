import { NextRequest, NextResponse } from "next/server";
import { getAdminStorage } from "@/lib/firebase-admin";
import { authorize } from "@/lib/staff-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const files = new Map(Object.entries({
  "junior-10-6.mp4": "주니어 10급~6급.mp4",
  "junior-5-1.mp4": "주니어 5급~1급.mp4",
  "junior-32.mp3": "주니어급수 줄넘기32박자(분할영상).mp3",
  "leaders-10-6.mp4": "리더스클럽10급~6급.mp4",
  "leaders-5-1.mp4": "리더스클럽5급~4급.mp4",
  "master-10-6.mp4": "마스터 급수 6~10.mp4",
  "master-5-1.mp4": "마스터 급수 1~5.mp4"
}));
const privateResponse = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const denied = authorize(request);
  if (denied) return denied;

  const name = request.nextUrl.pathname.split("/").pop() ?? "";
  const objectName = files.get(name);
  if (!objectName) return new NextResponse(null, { status: 404, headers: privateResponse });

  try {
    const file = getAdminStorage().bucket().file("jump-rope-player/" + objectName);
    const [url] = await file.getSignedUrl({
      version: "v4",
      action: "read",
      expires: Date.now() + 2 * 60 * 60 * 1000,
    });
    return NextResponse.redirect(url, { status: 307, headers: privateResponse });
  } catch (error) {
    console.error("Jump rope media link unavailable", error);
    return new NextResponse(null, { status: 503, headers: privateResponse });
  }
}
