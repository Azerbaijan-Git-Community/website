import "server-only";
import { and } from "@prisma/orm-postgres/orm-client";
import { revalidateTag } from "next/cache";
import { cacheTags } from "@/lib/cache-tags";
import { clientEnv } from "@/lib/env.client";
import { fetchOmicronAuthorPosts, fetchOmicronPost, type OmicronPost } from "@/lib/omicron";
import { prepareImportedHtml } from "@/lib/render-post-html";
import { db } from "@/prisma/db";
import type { OmicronConnection } from "@/prisma/types";

const MAX_PAGES = 200;
const DESCRIPTION_LENGTH = 160;
const WORDS_PER_MINUTE = 200;

type Connection = Pick<OmicronConnection, "userId" | "origin" | "username" | "reviewedAt">;

/** Hidden content must be gone on the next request, not after one more stale view. */
export function revalidateBlogPost(slug: string) {
  revalidateTag(cacheTags.blogPost(slug), { expire: 0 });
  revalidateTag(cacheTags.blog, { expire: 0 });
}

const isImportable = (post: OmicronPost, connection: Connection) =>
  !post.remote && post.status === "published" && post.title !== null && post.author.username === connection.username;

async function uniqueSlug(post: OmicronPost, connection: Connection) {
  const slug = `${connection.username}-${post.slug ?? post.id}`;
  const taken = await db.orm.public.BlogPost.whereUnique({ slug }).select("id").first();
  return taken ? `${slug}-${post.id.slice(0, 8)}` : slug;
}

function coverOf(post: OmicronPost, origin: string) {
  try {
    const url = new URL(post.bannerUrl ?? "", origin);
    if (post.bannerUrl && url.protocol === "https:") return url.toString();
  } catch {
    // Not a usable URL, so the default cover stands in.
  }
  return new URL("/azgit_1024_white.png", clientEnv.NEXT_PUBLIC_BASE_URL).toString();
}

/** Writes a post, leaving the removal fields alone so a sync can never restore what someone hid. */
async function upsertPost(post: OmicronPost, connection: Connection): Promise<string | null> {
  const key = { sourceOrigin: connection.origin, sourcePostId: post.id };
  const posts = db.orm.public.BlogPost;
  const existing = await posts.whereUnique(key).select("slug", "sourceUpdatedAt", "sourceMissingAt").first();
  if (existing && !existing.sourceMissingAt && existing.sourceUpdatedAt.getTime() === post.updatedAt.getTime()) {
    return null;
  }

  const { html, text, excerpt } = await prepareImportedHtml(post.contentHtml, connection.origin);
  const fields = {
    title: post.title ?? "",
    description: post.summary?.trim() || excerpt.slice(0, DESCRIPTION_LENGTH),
    tags: post.tags.map((tag) => tag.name),
    coverImage: coverOf(post, connection.origin),
    userId: connection.userId,
    contentHtml: html,
    readingTime: Math.max(1, Math.ceil(text.split(" ").filter(Boolean).length / WORDS_PER_MINUTE)),
    sourceUrl: new URL(`/@${connection.username}/${post.slug ?? post.id}`, connection.origin).toString(),
    sourceUpdatedAt: post.updatedAt,
    aiAssisted: post.aiAssisted,
    sourceMissingAt: null,
  };

  if (existing) {
    await posts.whereUnique(key).updateFirst(fields);
    return existing.slug;
  }
  const slug = await uniqueSlug(post, connection);
  await posts.create({
    ...fields,
    ...key,
    slug,
    createdAt: post.createdAt,
    // Nothing goes live until the member has been through the review list.
    removedByAuthorAt: connection.reviewedAt ? null : new Date(),
  });
  return slug;
}

async function markMissing(origin: string, postIds: { sourcePostId: string; slug: string }[]) {
  if (postIds.length === 0) return;
  await db.orm.public.BlogPost.where((p) =>
    and(p.sourceOrigin.eq(origin), p.sourcePostId.in(postIds.map((post) => post.sourcePostId))),
  ).updateAndCount({ sourceMissingAt: new Date() });
  for (const post of postIds) revalidateBlogPost(post.slug);
}

/** Brings one post up to date. A request failure throws and changes nothing, so the sender retries. */
export async function syncPost(connection: Connection, postId: string) {
  const post = await fetchOmicronPost(connection.origin, postId);
  if (post && isImportable(post, connection)) {
    const slug = await upsertPost(post, connection);
    if (slug) revalidateBlogPost(slug);
    return;
  }
  const stored = await db.orm.public.BlogPost.where({
    sourceOrigin: connection.origin,
    sourcePostId: postId,
    userId: connection.userId,
    sourceMissingAt: null,
  })
    .select("sourcePostId", "slug")
    .first();
  if (stored) await markMissing(connection.origin, [stored]);
}

/**
 * Compares everything stored with the author's public listing. This is what notices a suspended,
 * deleted or now-private author: their single-post reads can still succeed, but the listing drops them.
 */
export async function reconcileAccount(connection: Connection) {
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await fetchOmicronAuthorPosts(connection.origin, connection.username, cursor);
    for (const post of result?.items ?? []) {
      if (!isImportable(post, connection)) continue;
      seen.add(post.id);
      const slug = await upsertPost(post, connection);
      if (slug) revalidateBlogPost(slug);
    }
    cursor = result?.nextCursor ?? null;
    if (!cursor) break;
  }

  // A listing cut off by the page cap proves nothing about the posts past it.
  if (cursor) return;
  const stored = await db.orm.public.BlogPost.where({
    sourceOrigin: connection.origin,
    userId: connection.userId,
    sourceMissingAt: null,
  })
    .select("sourcePostId", "slug")
    .all();
  await markMissing(
    connection.origin,
    stored.filter((post) => !seen.has(post.sourcePostId)),
  );
  await db.orm.public.OmicronConnection.whereUnique({ userId: connection.userId }).updateFirst({
    lastSyncedAt: new Date(),
  });
}

export async function reconcileAllAccounts() {
  const connections = await db.orm.public.OmicronConnection.where((c) => c.subscriptionId.isNotNull()).all();
  const failed: string[] = [];
  for (const connection of connections) {
    try {
      await reconcileAccount(connection);
    } catch (error) {
      console.warn(`[omicron] reconcile failed for ${connection.username}:`, error);
      failed.push(connection.username);
    }
  }
  return { synced: connections.length - failed.length, failed };
}

/**
 * Ends a connection. Admin-removed rows stay, so reconnecting can't restore them. A banned member keeps
 * the link itself, so their Omicron account can't move to another GitHub login, but it stops receiving.
 */
export async function disconnectOmicron(userId: string) {
  const { User, BlogPost, OmicronConnection } = db.orm.public;
  const user = await User.whereUnique({ id: userId }).select("banned", "blogBanned").first();
  const posts = await BlogPost.where({ userId }).select("slug").all();
  if (user?.banned || user?.blogBanned) {
    await OmicronConnection.where({ userId }).updateAndCount({ subscriptionId: null, webhookSecret: null });
    return;
  }
  await BlogPost.where({ userId, removedByAdminAt: null }).deleteAndCount();
  await OmicronConnection.where({ userId }).deleteAndCount();
  for (const post of posts) revalidateBlogPost(post.slug);
}
