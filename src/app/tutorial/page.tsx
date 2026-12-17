import type { Metadata } from "next";
import { PracticeSkeleton } from "@/components/states/Skeletons";
import { TutorialMatch } from "./tutorial-match";

export const metadata: Metadata = { title: "Tutorial · Riftbound Trainer" };

/** `/tutorial`: the guided tutorial (#688), a scripted match taught one step at a time. */
export default function TutorialPage() {
  return <TutorialMatch fallback={<PracticeSkeleton />} />;
}
