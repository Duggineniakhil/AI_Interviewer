import { InterviewEditor } from "@/components/interviews";
export default async function Page({params}: {params: Promise<{id: string}>}) {
  return <InterviewEditor id={(await params).id}/>;
}
