import { InterviewDetails } from "@/components/interviews";
export default async function Page({params}: {params: Promise<{id: string}>}) {
  return <InterviewDetails id={(await params).id}/>;
}
