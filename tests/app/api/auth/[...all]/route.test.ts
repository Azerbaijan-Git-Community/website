import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { sessionHeadersFor } from "@test/auth";
import { useFakeBetterAuthInfra } from "@test/better-auth-infra";
import { createUser, testDb } from "@test/db";
import { server } from "@test/msw";
import { request } from "@test/request";

function signInSocial(provider: string, callbackURL = "/") {
  return POST(
    request("/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ provider, callbackURL }),
    }),
  );
}

describe("/api/auth/[...all]", () => {
  test("get-session returns null for anonymous visitors", async () => {
    const res = await GET(request("/api/auth/get-session"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toBeNull();
  });

  test("get-session returns the signed-in user with the custom GitHub fields", async () => {
    const user = await createUser({ githubUsername: "aysel", githubId: 31337 });
    const res = await GET(request("/api/auth/get-session", { headers: await sessionHeadersFor(user.id) }));

    const body = await res.json();
    expect(body.user).toMatchObject({ id: user.id, githubUsername: "aysel", githubId: 31337, role: "user" });
    expect(body.session.userId).toBe(user.id);
  });

  test("starts the GitHub OAuth flow with the configured client after a security check", async () => {
    const { securityChecks } = useFakeBetterAuthInfra();

    const res = await signInSocial("github", "/leaderboard");

    expect(res.status).toBe(200);
    const { url, redirect } = await res.json();
    expect(redirect).toBe(true);
    const authorize = new URL(url);
    expect(authorize.origin + authorize.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(authorize.searchParams.get("client_id")).toBe("test-client-id");
    expect(authorize.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/auth/callback/github");
    expect(authorize.searchParams.get("state")).toBeTruthy();
    expect(new Set(authorize.searchParams.get("scope")?.split(" "))).toEqual(new Set(["read:user", "user:email"]));
    expect(securityChecks).toEqual([expect.objectContaining({ path: "/sign-in/social" })]);
  });

  test("refuses to start sign-in when Sentinel blocks the request", async () => {
    useFakeBetterAuthInfra({ action: "block", reason: "bot_detected" });

    const res = await signInSocial("github");

    expect(res.status).toBe(403);
  });

  test("rejects providers that are not configured", async () => {
    useFakeBetterAuthInfra();
    const res = await signInSocial("google");
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  test("signs up a new GitHub member through the OAuth callback", async () => {
    useFakeBetterAuthInfra();
    server.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "gho_test", token_type: "bearer", scope: "read:user,user:email" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({
          id: 4242,
          login: "nigar",
          name: "Nigar",
          email: "nigar@example.com",
          avatar_url: "https://avatars.githubusercontent.com/u/4242",
        }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: "nigar@example.com", primary: true, verified: true, visibility: "public" }]),
      ),
    );
    const started = await signInSocial("github", "/");
    const state = new URL((await started.json()).url).searchParams.get("state") ?? "";
    const cookie = started.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");

    const res = await GET(request(`/api/auth/callback/github?code=test-code&state=${state}`, { headers: { cookie } }));

    expect(res.headers.get("location")).not.toContain("/auth/error");
    const user = await testDb.orm.public.User.where({ githubUsername: "nigar" }).firstOrThrow();
    expect(user).toMatchObject({ githubId: 4242, image: "https://avatars.githubusercontent.com/u/4242" });
  });

  test("BUG-13: requests each OAuth scope only once", async () => {
    useFakeBetterAuthInfra();
    const { url } = await (await signInSocial("github")).json();
    expect(new URL(url).searchParams.get("scope")).toBe("read:user user:email");
  });
});
