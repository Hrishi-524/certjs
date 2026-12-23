"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/shared/app-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type MarkdownVariant = "assistant" | "user";

function isSafeHref(href: string | undefined): boolean {
    if (!href) return false;
    try {
        const url = new URL(href, window.location.origin);
        return ["http:", "https:", "mailto:"].includes(url.protocol);
    } catch {
        return false;
    }
}

function formatLinkLabel(href: string, children: React.ReactNode): React.ReactNode {
    if (typeof children !== "string") return children;
    const trimmed = children.trim();
    if (!/^https?:\/\//i.test(trimmed) || trimmed.length <= 64) {
        return children;
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.searchParams.has("X-Amz-Signature") || trimmed.length > 90) {
            return `Open link (${parsed.hostname})`;
        }
        return `${parsed.hostname}${parsed.pathname.slice(0, 24)}…`;
    } catch {
        return `${trimmed.slice(0, 48)}…`;
    }
}

function CodeBlock({
    className,
    children,
    variant = "assistant",
    ...props
}: ComponentPropsWithoutRef<"code"> & { variant?: MarkdownVariant }) {
    const [copied, setCopied] = useState(false);
    const text = String(children).replace(/\n$/, "");
    const isBlock = Boolean(className?.includes("language-")) || text.includes("\n");
    const isUser = variant === "user";

    if (!isBlock) {
        return (
            <code
                className={cn(
                    "rounded px-1.5 py-0.5 font-mono text-[0.85em]",
                    isUser
                        ? "bg-primary-foreground/15 text-primary-foreground"
                        : "bg-muted text-foreground",
                )}
                {...props}
            >
                {children}
            </code>
        );
    }

    async function copyCode() {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    }

    const language = className?.replace("language-", "") || "text";

    return (
        <div
            className={cn(
                "group relative my-2.5 overflow-hidden rounded-xl border",
                isUser
                    ? "border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground"
                    : "border-border bg-muted/60 text-foreground",
            )}
        >
            <div
                className={cn(
                    "flex items-center justify-between border-b px-3 py-1.5 text-[11px]",
                    isUser
                        ? "border-primary-foreground/15 text-primary-foreground/80"
                        : "border-border text-muted-foreground",
                )}
            >
                <span className="font-mono">{language}</span>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => void copyCode()}
                    aria-label="Copy code"
                    className={isUser ? "text-primary-foreground hover:bg-primary-foreground/15" : undefined}
                >
                    <AppIcon icon={copied ? Tick02Icon : Copy01Icon} size={13} />
                </Button>
            </div>
            <pre className="overflow-x-auto p-3 font-mono text-xs leading-5" {...props}>
                <code className={className}>{children}</code>
            </pre>
        </div>
    );
}

export function MarkdownRenderer({
    content,
    variant = "assistant",
    className,
}: {
    content: string;
    variant?: MarkdownVariant;
    className?: string;
}) {
    const isUser = variant === "user";

    return (
        <div className={cn("max-w-none break-words text-sm leading-6", className)}>
            <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                    h1: ({ children }) => (
                        <h1 className="mt-4 mb-2 text-lg font-semibold tracking-tight first:mt-0">
                            {children}
                        </h1>
                    ),
                    h2: ({ children }) => (
                        <h2 className="mt-4 mb-2 text-base font-semibold tracking-tight first:mt-0">
                            {children}
                        </h2>
                    ),
                    h3: ({ children }) => (
                        <h3 className="mt-3 mb-1.5 text-sm font-semibold first:mt-0">
                            {children}
                        </h3>
                    ),
                    p: ({ children }) => (
                        <p className="my-2 leading-6 first:mt-0 last:mb-0">
                            {children}
                        </p>
                    ),
                    ul: ({ children }) => (
                        <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0">
                            {children}
                        </ul>
                    ),
                    ol: ({ children }) => (
                        <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0">
                            {children}
                        </ol>
                    ),
                    li: ({ children }) => <li className="leading-6">{children}</li>,
                    blockquote: ({ children }) => (
                        <blockquote
                            className={cn(
                                "my-2.5 border-l-2 pl-3 italic",
                                isUser
                                    ? "border-primary-foreground/40 text-primary-foreground/90"
                                    : "border-border text-muted-foreground",
                            )}
                        >
                            {children}
                        </blockquote>
                    ),
                    hr: () => (
                        <hr
                            className={cn(
                                "my-4 border-t",
                                isUser ? "border-primary-foreground/20" : "border-border",
                            )}
                        />
                    ),
                    table: ({ children }) => (
                        <div className="my-3 overflow-x-auto rounded-lg border border-border">
                            <table className="w-full border-collapse text-left text-xs">
                                {children}
                            </table>
                        </div>
                    ),
                    thead: ({ children }) => (
                        <thead
                            className={cn(
                                "border-b",
                                isUser
                                    ? "border-primary-foreground/20 bg-primary-foreground/10"
                                    : "border-border bg-muted/50",
                            )}
                        >
                            {children}
                        </thead>
                    ),
                    th: ({ children }) => (
                        <th className="px-3 py-2 font-semibold">{children}</th>
                    ),
                    td: ({ children }) => (
                        <td
                            className={cn(
                                "border-t px-3 py-2 align-top",
                                isUser ? "border-primary-foreground/15" : "border-border/60",
                            )}
                        >
                            {children}
                        </td>
                    ),
                    code: (props) => <CodeBlock {...props} variant={variant} />,
                    a: ({ href, children, ...props }) =>
                        isSafeHref(href) && href ? (
                            <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className={cn(
                                    "font-medium underline underline-offset-4",
                                    isUser
                                        ? "text-primary-foreground hover:opacity-85"
                                        : "text-primary hover:opacity-85",
                                )}
                                {...props}
                            >
                                {formatLinkLabel(href, children)}
                            </a>
                        ) : (
                            <span>{children}</span>
                        ),
                }}
            >
                {content}
            </ReactMarkdown>
        </div>
    );
}
