import type { Metadata } from "next";

import Link from "next/link";

import { BrandLogo } from "@/components/brand/brand-logo";
import { buttonVariants } from "@/components/ui/button";
import { safeNextPath } from "@/lib/auth/cookie";
import { getSession } from "@/lib/auth/dal";
import { ConfigError, readServerConfig } from "@/lib/env";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  let problems: string[] = [];
  try {
    readServerConfig();
  } catch (e) {
    if (e instanceof ConfigError) problems = e.problems; // variable names only, never values
    else throw e;
  }

  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-4">
          <BrandLogo variant="wordmark" width={200} className="rounded-lg" />
          <p className="text-sm text-muted-foreground">Webhook delivery dashboard</p>
        </div>

        <div className="rounded-lg border bg-card p-6">
          <h1 className="text-base font-medium">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Enter the dashboard access password.</p>

          {problems.length === 0 && (await getSession()) ? (
            // Shown instead of redirecting: see the comment in proxy.ts.
            <div className="mt-5 space-y-3">
              <p className="text-sm">You&apos;re already signed in.</p>
              <Link href={safeNextPath(typeof next === "string" ? next : null)} className={buttonVariants({ className: "w-full" })}>
                Continue to the dashboard
              </Link>
            </div>
          ) : problems.length > 0 ? (
            <div role="alert" className="mt-4 rounded-md border border-status-dead/30 bg-status-dead/10 p-3 text-sm">
              <p className="font-medium text-status-dead">The dashboard is not configured</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 font-mono text-xs text-muted-foreground">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <LoginForm next={typeof next === "string" ? next : ""} />
          )}
        </div>
      </div>
    </main>
  );
}
