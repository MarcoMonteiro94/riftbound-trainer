import { currentSeason } from "@/lib/leaderboard";
import { LeaderboardRouteSkeleton } from "./leaderboard-skeleton";

/** `/leaderboard` loading: skeleton with the same structure/height as the loaded page. */
export default function LeaderboardLoading() {
  return <LeaderboardRouteSkeleton currentSeason={currentSeason()} />;
}
