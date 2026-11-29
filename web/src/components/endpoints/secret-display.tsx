"use client";

import { EyeOffIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { CopyButton } from "@/components/copy-button";

export const SECRET_VISIBLE_SECONDS = 60;

/**
 * Shows a signing secret for SECRET_VISIBLE_SECONDS, then calls onExpire. The
 * secret lives only in the parent's React state: never in the URL, storage,
 * logs or page data. Selection is not pre-made; the copy button copies it.
 */
export function SecretDisplay({ secret, onExpire }: { secret: string; onExpire: () => void }) {
  const [left, setLeft] = useState(SECRET_VISIBLE_SECONDS);

  useEffect(() => {
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left <= 0) onExpire();
  }, [left, onExpire]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 rounded-md border bg-background px-3 py-2">
        <code data-testid="signing-secret" className="min-w-0 flex-1 font-mono text-xs break-all text-foreground">
          {secret}
        </code>
        <CopyButton value={secret} label="Copy signing secret" />
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular">
        <EyeOffIcon className="size-3.5" aria-hidden />
        Hidden again in {Math.max(left, 0)} s. Store it in your receiver&apos;s secret manager.
      </p>
    </div>
  );
}
