import "server-only";
import { and } from "@prisma/orm-postgres/orm-client";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "@/lib/cache-tags";
import { getMonthKey, getWeekKey } from "@/lib/utils.server";
import { db } from "@/prisma/db";
import { notBanned } from "@/prisma/filters";
import { avatarOf, type GithubStatsSnapshot, hasRelation, type SnapshotPeriod, type User } from "@/prisma/types";

export type LeaderboardPeriod = "weekly" | "monthly" | "allTime";

export type LeaderboardEntry = Pick<
  GithubStatsSnapshot,
  "userId" | "commits" | "pullRequests" | "issues" | "reviews"
> & {
  user: Pick<User, "githubUsername" | "name"> & { image: string };
};

export type AllTableData = {
  weekly: LeaderboardEntry[];
  allTime: LeaderboardEntry[];
  monthly: LeaderboardEntry[];
};

const { GithubStats, GithubStatsSnapshot: Snapshots } = db.orm.public;
const userColumns = ["githubUsername", "githubId", "name", "image"] as const;
const BOARD_SIZE = 50;
const hasUser = hasRelation("user");

/** Drops rows without a user (none, the relation is required) and fills in missing avatars. */
function toEntries<
  T extends { user: { githubUsername: string; githubId: number; name: string; image: string | null } | null },
>(rows: readonly T[]) {
  return rows.filter(hasUser).map(({ user, ...rest }) => ({
    ...rest,
    user: { githubUsername: user.githubUsername, name: user.name, image: avatarOf(user) },
  }));
}

/** Non-banned members' rows, ranked by commits and shaped as leaderboard entries. */
const rankedSnapshots = Snapshots.fragment((rows) =>
  rows
    .where((s) => s.user.some(notBanned))
    .select("userId", "commits", "pullRequests", "issues", "reviews")
    .include("user", (user) => user.select(...userColumns))
    .orderBy((s) => s.commits.desc()),
);

const rankedAllTime = GithubStats.fragment((rows) =>
  rows
    .where((s) => s.user.some(notBanned))
    .select("userId", "commits", "pullRequests", "issues", "reviews")
    .include("user", (user) => user.select(...userColumns))
    .orderBy((s) => s.commits.desc()),
);

export async function getTableData(): Promise<AllTableData> {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.leaderboard);

  const [weekly, monthly, allTime] = await Promise.all([
    Snapshots.where({ period: "WEEKLY", periodKey: getWeekKey() }).with(rankedSnapshots).limit(BOARD_SIZE).all(),
    getTableDataByMonth(getMonthKey()),
    GithubStats.with(rankedAllTime).limit(BOARD_SIZE).all(),
  ]);

  return { weekly: toEntries(weekly), allTime: toEntries(allTime), monthly };
}

/** Top 50 contributors for a specific month (`YYYY-MM`), ranked by commits. */
export async function getTableDataByMonth(monthKey: string): Promise<LeaderboardEntry[]> {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.leaderboard);

  const entries = await Snapshots.where({ period: "MONTHLY", periodKey: monthKey })
    .with(rankedSnapshots)
    .limit(BOARD_SIZE)
    .all();
  return toEntries(entries);
}

export async function getLastSyncTime(): Promise<Date | null> {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.leaderboard);

  const latest = await GithubStats.select("updatedAt")
    .orderBy((s) => s.updatedAt.desc())
    .first();

  return latest?.updatedAt ?? null;
}

export async function getPodiumData(): Promise<Record<string, LeaderboardEntry[]>> {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.leaderboard);

  const monthKeys = (
    await Snapshots.where((s) => and(s.period.eq("MONTHLY"), s.user.some(notBanned)))
      .select("periodKey")
      .distinct("periodKey")
      .all()
  ).map((row) => row.periodKey);

  const perMonth = await Promise.all(
    monthKeys.map(async (periodKey) =>
      toEntries(await Snapshots.where({ period: "MONTHLY", periodKey }).with(rankedSnapshots).limit(3).all()),
    ),
  );

  const podium: Record<string, LeaderboardEntry[]> = {};
  monthKeys.forEach((periodKey, i) => {
    podium[periodKey] = perMonth[i];
  });
  return podium;
}

export type BoardRank = { rank: number | null; commits: number };
export type UserRanks = Record<LeaderboardPeriod, BoardRank>;

/** Position among the top 50 by commits, or null when off the board (or without commits). */
async function rankAmong(commits: number | undefined, countAhead: (commits: number) => Promise<number>) {
  if (!commits) return { rank: null, commits: commits ?? 0 };
  const rank = (await countAhead(commits)) + 1;
  return { rank: rank <= BOARD_SIZE ? rank : null, commits };
}

/** Where a member stands on each board; uncached, so it reflects a sync that just happened. */
export async function getUserRanks(userId: string): Promise<UserRanks> {
  const snapshotRank = async (period: SnapshotPeriod, periodKey: string) => {
    const snapshot = await Snapshots.whereUnique({ userId, period, periodKey }).select("commits").first();
    return rankAmong(snapshot?.commits, async (commits) => {
      const ahead = await Snapshots.where((s) =>
        and(s.period.eq(period), s.periodKey.eq(periodKey), s.commits.gt(commits), s.user.some(notBanned)),
      ).aggregate((a) => ({ count: a.count() }));
      return ahead.count;
    });
  };

  const allTimeRank = async () => {
    const stats = await GithubStats.whereUnique({ userId }).select("commits").first();
    return rankAmong(stats?.commits, async (commits) => {
      const ahead = await GithubStats.where((s) => and(s.commits.gt(commits), s.user.some(notBanned))).aggregate(
        (a) => ({ count: a.count() }),
      );
      return ahead.count;
    });
  };

  const [weekly, monthly, allTime] = await Promise.all([
    snapshotRank("WEEKLY", getWeekKey()),
    snapshotRank("MONTHLY", getMonthKey()),
    allTimeRank(),
  ]);
  return { weekly, monthly, allTime };
}
