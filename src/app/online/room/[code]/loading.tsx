import { PlaySkeleton } from "@/app/play/play-skeleton";
import { RoomShell } from "../room-shell";

export default function Loading() {
  return (
    <RoomShell>
      <PlaySkeleton />
    </RoomShell>
  );
}
