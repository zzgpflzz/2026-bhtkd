import { notFound } from "next/navigation";
import AdminDesignPreview from "../../../components/AdminDesignPreview";

export const dynamic = "force-dynamic";
export const metadata = { title: "백호태권도 관리자 디자인 미리보기", robots: { index: false, follow: false } };

export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <AdminDesignPreview />;
}
