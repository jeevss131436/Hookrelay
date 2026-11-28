"use client";

import { useMemo } from "react";

import { CopyButton } from "@/components/copy-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type JsonTokenType, formatJsonTokens } from "@/lib/json/format";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

// Syntax colours (docs/UI.md §8): status palette, never the accent fill.
const TOKEN_CLASS: Record<JsonTokenType, string> = {
  key: "text-brand-text",
  string: "text-status-succeeded",
  number: "text-status-waiting",
  literal: "text-status-active",
  brace: "text-muted-foreground",
  bracket: "text-muted-foreground",
  colon: "text-muted-foreground",
  comma: "text-muted-foreground",
  space: "",
};

/** Above this many tokens, the formatted view is plain text (no per-token spans). */
const MAX_HIGHLIGHT_TOKENS = 20_000;

const pre = "max-h-[32rem] overflow-auto rounded-md border bg-background p-4 font-mono text-[13px] leading-5 whitespace-pre";

/**
 * Untrusted JSON (event payloads). Everything is rendered as React text nodes,
 * which React escapes: no dangerouslySetInnerHTML, no links, no HTML parsing.
 *
 * - Raw: the exact stored bytes that were signed and sent.
 * - Formatted: re-indented from the original tokens (literals verbatim).
 */
export function JsonViewer({ raw }: { raw: string }) {
  const tokens = useMemo(() => formatJsonTokens(raw), [raw]);
  const bytes = useMemo(() => new TextEncoder().encode(raw).length, [raw]);

  return (
    <Tabs defaultValue={tokens ? "formatted" : "raw"}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <TabsList>
          <TabsTrigger value="formatted" disabled={!tokens}>
            Formatted
          </TabsTrigger>
          <TabsTrigger value="raw">Raw</TabsTrigger>
        </TabsList>
        <span className="flex items-center gap-1 text-xs text-muted-foreground tabular">
          {formatBytes(bytes)}
          <CopyButton value={raw} label="Copy raw payload" />
        </span>
      </div>
      <TabsContent value="formatted">
        {tokens && (
          <pre data-testid="json-formatted" className={pre}>
            <code>
              {tokens.length > MAX_HIGHLIGHT_TOKENS
                ? tokens.map((t) => t.text).join("")
                : tokens.map((t, i) =>
                    t.type === "space" ? t.text : (
                      <span key={i} className={cn(TOKEN_CLASS[t.type])}>
                        {t.text}
                      </span>
                    ),
                  )}
            </code>
          </pre>
        )}
      </TabsContent>
      <TabsContent value="raw">
        <pre data-testid="json-raw" className={cn(pre, "whitespace-pre-wrap break-all")}>
          <code>{raw}</code>
        </pre>
        <p className="mt-2 text-xs text-muted-foreground">Exact bytes as stored, signed and delivered.</p>
      </TabsContent>
    </Tabs>
  );
}
