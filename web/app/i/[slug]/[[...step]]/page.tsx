import { CandidateFlow } from "@/components/candidate";
import { notFound } from "next/navigation";

export default async function Page({params}: {params: Promise<{slug: string; step?: string[]}>}) {
  const {slug,step=[]}=await params;
  const stage=step[0]||"entry";
  if (step.length>1 || !["entry","consent","check","room","done"].includes(stage)) notFound();
  return <CandidateFlow key={slug+"-"+stage} slug={slug} stage={stage}/>;
}
