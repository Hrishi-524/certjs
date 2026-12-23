"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
    ArrowRight01Icon,
    Loading03Icon,
    SparklesIcon,
} from "@hugeicons/core-free-icons";
import { formatDistanceToNow } from "date-fns";
import { AppIcon } from "@/components/shared/app-icon";
import { Button } from "@/components/ui/button";
import { createAiConversation, listAiConversations } from "@/lib/api/ai";
import type { AiConversation } from "@/types/ai.types";

export function AssistantHome() {
    const router = useRouter();
    const [prompt, setPrompt] = useState("");
    const [recent, setRecent] = useState<AiConversation[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        void listAiConversations()
            .then((items) => setRecent(items.slice(0, 5)))
            .catch(() => undefined);
    }, []);

    async function submitPrompt() {
        const trimmed = prompt.trim();
        if (!trimmed || isSubmitting) return;
        setIsSubmitting(true);
        setError(null);
        try {
            const created = await createAiConversation(trimmed);
            router.push(`/ai/chat/${created.conversation.id}`);
        } catch (reason) {
            setError(
                reason instanceof Error
                    ? reason.message
                    : "Failed to start conversation",
            );
        } finally {
            setIsSubmitting(false);
        }
    }

    function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void submitPrompt();
        }
    }

    return (
        <main className="flex h-full items-center justify-center px-5 py-10">
            <div className="w-full max-w-2xl">
                <div className="mb-8 text-center">
                    <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                        <AppIcon icon={SparklesIcon} size={24} />
                    </div>
                    <h1 className="text-2xl font-semibold tracking-tight">
                        How can I help with CertJS?
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                        Manage certificate workflows, explore integrations, or
                        troubleshoot your implementation.
                    </p>
                </div>

                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        void submitPrompt();
                    }}
                    className="rounded-2xl border bg-background p-2 shadow-sm focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10"
                >
                    <textarea
                        value={prompt}
                        onChange={(event) => setPrompt(event.target.value)}
                        onKeyDown={onKeyDown}
                        rows={3}
                        disabled={isSubmitting}
                        placeholder="Ask AI Assistant..."
                        className="w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground"
                    />
                    <div className="flex items-center justify-between px-2 pt-1">
                        <span className="text-[11px] text-muted-foreground">
                            Enter to send · Shift + Enter for a new line
                        </span>
                        <Button
                            type="submit"
                            size="icon"
                            disabled={!prompt.trim() || isSubmitting}
                            aria-label="Start conversation"
                        >
                            <AppIcon
                                icon={
                                    isSubmitting
                                        ? Loading03Icon
                                        : ArrowRight01Icon
                                }
                                size={16}
                                className={
                                    isSubmitting ? "animate-spin" : undefined
                                }
                            />
                        </Button>
                    </div>
                </form>

                {error && (
                    <p className="mt-2 text-center text-xs text-destructive">
                        {error}
                    </p>
                )}

                {recent.length > 0 && (
                    <div className="mt-10">
                        <h2 className="mb-3 text-xs font-medium text-muted-foreground">
                            Recent conversations
                        </h2>
                        <div className="space-y-1">
                            {recent.map((conversation) => (
                                <button
                                    key={conversation.id}
                                    type="button"
                                    onClick={() =>
                                        router.push(
                                            `/ai/chat/${conversation.id}`,
                                        )
                                    }
                                    className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-muted"
                                >
                                    <span className="min-w-0 truncate">
                                        {conversation.title ??
                                            "New conversation"}
                                    </span>
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                        {formatDistanceToNow(
                                            new Date(conversation.updatedAt),
                                            { addSuffix: true },
                                        )}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </main>
    );
}
