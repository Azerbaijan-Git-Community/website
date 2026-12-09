import "server-only";
import { and } from "@prisma/orm-postgres/orm-client";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "@/lib/cache-tags";
import { db } from "@/prisma/db";
import { notBanned } from "@/prisma/filters";
import { avatarOf, hasRelation } from "@/prisma/types";

const posts = db.orm.public.BlogPost;
const hasAuthor = hasRelation("author");

/** The one definition of what readers may see. Every public reader of blog posts goes through it. */
export const publicBlogPosts = posts.fragment((all) =>
  all.where((p) =>
    and(
      p.removedByAuthorAt.isNull(),
      p.removedByAdminAt.isNull(),
      p.sourceMissingAt.isNull(),
      p.author.some((a) => and(notBanned(a), a.blogBanned.eq(false))),
    ),
  ),
);

export type BlogPostItem = Awaited<ReturnType<typeof getBlogPosts>>[number];

export async function getBlogPosts() {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.blog);

  const rows = await posts
    .with(publicBlogPosts)
    .select("id", "slug", "title", "description", "tags", "coverImage", "userId", "readingTime", "createdAt")
    .include("author", (author) => author.select("name", "image", "githubId"))
    .orderBy((p) => p.createdAt.desc())
    .all();
  return rows.filter(hasAuthor).map(({ author, ...post }) => ({
    ...post,
    author: { name: author.name, image: avatarOf(author) },
  }));
}

export async function getBlogPost(slug: string) {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.blogPost(slug));

  const post = await posts
    .with(publicBlogPosts)
    .where({ slug })
    .select(
      "id",
      "slug",
      "title",
      "description",
      "tags",
      "coverImage",
      "userId",
      "contentHtml",
      "readingTime",
      "sourceUrl",
      "aiAssisted",
      "createdAt",
      "updatedAt",
    )
    .include("author", (author) => author.select("name", "image", "githubUsername", "githubId"))
    .first();
  if (!post || !hasAuthor(post)) return null;
  const { author } = post;
  return { ...post, author: { name: author.name, githubUsername: author.githubUsername, image: avatarOf(author) } };
}

export async function getAllBlogSlugs() {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.blog);

  return posts
    .with(publicBlogPosts)
    .select("slug", "updatedAt")
    .orderBy((p) => p.createdAt.desc())
    .all();
}
