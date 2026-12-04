import { notFound } from "next/navigation";
import { ExamManagementDemo } from "../../components/ExamManagement";

export const dynamic = "force-dynamic";

export default function ExamManagementDemoPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <ExamManagementDemo />;
}
