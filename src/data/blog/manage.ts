import "server-only";
import { db } from "@/prisma/db";
import { hasRelation } from "@/prisma/types";

// Uncached on purpose: these screens must show the result of the action just taken.

const MODERATION_LIMIT = 200;

export async function getMemberBlog(userId: string) {
  const { OmicronConnection, User, BlogPost } = db.orm.public;
  const [connection, user, posts] = await Promise.all([
    OmicronConnection.whereUnique({ userId }).select("username", "origin", "reviewedAt", "subscriptionId").first(),
    User.whereUnique({ id: userId }).select("blogBanned", "blogBanReason").first(),
    BlogPost.where({ userId })
      .select(
        "id",
        "slug",
        "title",
        "createdAt",
        "sourceUrl",
        "removedByAuthorAt",
        "removedByAdminAt",
        "sourceMissingAt",
      )
      .orderBy((p) => p.createdAt.desc())
      .all(),
  ]);
  return { connection, blogBanned: user?.blogBanned ?? false, blogBanReason: user?.blogBanReason ?? null, posts };
}

export type MemberBlogPost = Awaited<ReturnType<typeof getMemberBlog>>["posts"][number];

export async function getModerationPosts() {
  const posts = await db.orm.public.BlogPost.select(
    "id",
    "slug",
    "title",
    "createdAt",
    "sourceUrl",
    "removedByAdminAt",
    "removedByAuthorAt",
  )
    .include("author", (author) => author.select("id", "name", "githubUsername", "role", "banned", "blogBanned"))
    .orderBy((p) => p.createdAt.desc())
    .limit(MODERATION_LIMIT)
    .all();
  return posts.filter(hasRelation("author"));
}

export type ModerationPost = Awaited<ReturnType<typeof getModerationPosts>>[number];
