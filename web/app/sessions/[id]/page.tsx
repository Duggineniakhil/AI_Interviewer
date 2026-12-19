import { SessionReport } from "@/components/report";
export default async function Page({params}: {params: Promise<{id: string}>}) {
  return <SessionReport id={(await params).id}/>;
}
