import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "@/lib/cache-tags";
import { db } from "@/prisma/db";
import { notBanned } from "@/prisma/filters";

export type GithubStats = Awaited<ReturnType<typeof getGithubStats>>;
export async function getGithubStats() {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.leaderboard);

  const result = await db.orm.public.GithubStats.where((s) => s.user.some(notBanned)).aggregate((a) => ({
    commits: a.sum("commits"),
    pullRequests: a.sum("pullRequests"),
    contributions: a.sum("contributions"),
    users: a.count(),
  }));

  return {
    totalCommits: result.commits ?? 0,
    totalPullRequests: result.pullRequests ?? 0,
    totalContributions: result.contributions ?? 0,
    totalUsers: result.users,
  };
}
