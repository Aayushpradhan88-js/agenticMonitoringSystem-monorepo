"use client";

import React, { useEffect, useState } from "react";
import { Sparkles, RefreshCw, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api/browser";
import { AIInsightResponse } from "@/types";

interface AIInsightCardProps {
  title: string;
  /** GET path returning the latest insight, e.g. /incidents/{id}/ai-summary */
  path: string;
  /** POST path and body that (re)queue generation. */
  generatePath: string;
  generateBody?: unknown;
  emptyText: string;
}

// The worker generates insights in the background; poll while one is pending.
const POLL_MS = 3000;

export function AIInsightCard({
  title,
  path,
  generatePath,
  generateBody,
  emptyText,
}: AIInsightCardProps) {
  const [data, setData] = useState<AIInsightResponse | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [poll, setPoll] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api<AIInsightResponse>("GET", path)
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && toast.error(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [path, poll]);

  const pending = data?.insight?.status === "pending";
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => setPoll((n) => n + 1), POLL_MS);
    return () => clearInterval(t);
  }, [pending]);

  const generate = async () => {
    setRequesting(true);
    try {
      setData(await api<AIInsightResponse>("POST", generatePath, generateBody));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRequesting(false);
    }
  };

  const insight = data?.insight;
  return (
    <div className="border-border bg-card space-y-3 rounded-md border p-6">
      <div className="border-border flex items-center justify-between border-b pb-3">
        <h2 className="text-foreground flex items-center gap-2 text-base font-bold">
          <Sparkles className="size-4 text-[#7c3aed]" />
          {title}
        </h2>
        {data?.enabled && (
          <Button
            variant="outline"
            size="sm"
            onClick={generate}
            disabled={requesting || pending}
            className="border-border text-foreground hover:bg-accent h-8 gap-1.5 rounded-md px-2.5 text-xs font-semibold"
          >
            {pending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            <span>{insight ? "Regenerate" : "Generate"}</span>
          </Button>
        )}
      </div>

      {!data ? (
        <p className="text-foreground text-xs">Loading…</p>
      ) : !data.enabled && !insight ? (
        <p className="text-foreground text-xs">
          AI is turned off. Set <code className="font-mono">AI_SERVICE_URL</code> on the API and
          worker to enable it.
        </p>
      ) : !insight ? (
        <p className="text-foreground text-xs">{emptyText}</p>
      ) : insight.status === "pending" ? (
        <p className="text-foreground flex items-center gap-2 text-xs">
          <Loader2 className="size-3.5 animate-spin" /> Generating with {insight.model}. A local
          model can take up to a minute.
        </p>
      ) : insight.status === "failed" ? (
        <p className="text-xs font-medium text-[#dc2626]">Generation failed: {insight.error}</p>
      ) : (
        <>
          <Markdown text={insight.content ?? ""} />
          <p className="text-foreground text-[11px] font-medium">
            {insight.model}
            {insight.latencyMs != null && ` · ${(insight.latencyMs / 1000).toFixed(1)} s`}
            {insight.completedAt && ` · ${new Date(insight.completedAt).toLocaleString()}`} ·
            AI-generated, verify before acting
          </p>
        </>
      )}
    </div>
  );
}

// Renders the small Markdown subset the prompts ask for: paragraphs, **bold**,
// "- " bullets and "1. " numbered lists. Text is never injected as HTML.
function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>);
    blocks.push(
      list.ordered ? (
        <ol key={blocks.length} className="list-decimal space-y-1 pl-5">
          {items}
        </ol>
      ) : (
        <ul key={blocks.length} className="list-disc space-y-1 pl-5">
          {items}
        </ul>
      ),
    );
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
      continue;
    }
    flush();
    if (line) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush();
  return <div className="text-foreground space-y-2 text-xs leading-relaxed">{blocks}</div>;
}

function inline(s: string): React.ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : part.startsWith("`") && part.endsWith("`") ? (
      <code key={i} className="bg-muted rounded px-1 font-mono">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}
