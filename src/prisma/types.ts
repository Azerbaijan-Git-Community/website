import type { Scalars } from "@prisma/orm-postgres/family-contract/types";
import type { Models } from "./contract.d";

export type User = Scalars<Models.public_User>;
export type GithubStatsSnapshot = Scalars<Models.public_GithubStatsSnapshot>;
export type OmicronConnection = Scalars<Models.public_OmicronConnection>;
export type SnapshotPeriod = GithubStatsSnapshot["period"];

/** Narrows a required to-one relation that the ORM types as nullable once its include is refined. */
export const hasRelation =
  <K extends string>(key: K) =>
  <T extends Record<K, unknown>>(row: T): row is T & { [P in K]: NonNullable<T[P]> } =>
    row[key] !== null && row[key] !== undefined;

/** Better Auth declares `image` optional; a member without one gets their GitHub avatar, by the id that never changes. */
export const avatarOf = (user: { image: string | null; githubId: number }) =>
  user.image ?? `https://avatars.githubusercontent.com/u/${user.githubId}`;
