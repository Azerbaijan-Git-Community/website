import { dash, sentinel } from "@better-auth/infra";
import { prismaAdapter } from "@prisma/orm-better-auth";
import { betterAuth } from "better-auth/minimal";
import { admin } from "better-auth/plugins";
import { db } from "@/prisma/db";
import { serverEnv } from "./env.server";

export const auth = betterAuth({
  database: prismaAdapter(db),
  appName: "Azerbaijan GitHub Community",
  plugins: [
    admin({
      bannedUserMessage: (user) =>
        user.banReason || "You are banned from the community because of your Bot activity on GitHub.",
    }),
    sentinel(),
    dash(),
  ],
  onAPIError: {
    errorURL: "/auth/error",
  },
  advanced: {
    database: {
      generateId: false,
      joins: true,
    },
    ipAddress: {
      ipAddressHeaders: ["x-vercel-forwarded-for", "x-forwarded-for"],
    },
  },
  secrets: [
    { version: 2, value: serverEnv.BETTER_AUTH_SECRET_V2 },
    { version: 1, value: serverEnv.BETTER_AUTH_SECRET_V1 },
  ],
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["github"],
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24 * 15, // 15 days
    cookieCache: {
      enabled: true,
      strategy: "jwe",
      maxAge: 24 * 60 * 60, // 24 hours
    },
  },
  rateLimit: {
    enabled: true,
    storage: "database",
  },
  socialProviders: {
    github: {
      clientId: serverEnv.GITHUB_CLIENT_ID,
      clientSecret: serverEnv.GITHUB_CLIENT_SECRET,
      // `scope` is appended to the provider defaults unless they're disabled, so this list is the full set.
      disableDefaultScope: true,
      scope: ["read:user", "user:email"],
      overrideUserInfoOnSignIn: true,
      mapProfileToUser: (profile) => ({
        name: profile.name || profile.login,
        email: profile.email,
        image: profile.avatar_url,
        githubUsername: profile.login,
        githubId: profile.id,
      }),
    },
  },
  user: {
    additionalFields: {
      githubUsername: { type: "string", required: true },
      githubId: { type: "number", required: true },
      // Better Auth declares it optional; GitHub sign-in always sets it.
      image: { type: "string", required: true },
    },
  },
});
