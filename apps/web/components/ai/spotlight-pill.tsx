"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
    ArrowRight01Icon,
    Loading03Icon,
    SparklesIcon,
} from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/shared/app-icon";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createAiConversation } from "@/lib/api/ai";

const STARTER_PROMPTS = [
    "List my certificate templates",
    "Show my recent batch jobs",
    "Check status of my latest job",
];

export function AiSpotlightPill() {
    const pathname = usePathname();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [prompt, setPrompt] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const isChatPage = pathname?.startsWith("/ai/chat");

    useEffect(() => {
        if (isChatPage) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setOpen((prev) => !prev);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isChatPage]);

    useEffect(() => {
        if (open) {
            const timer = setTimeout(() => inputRef.current?.focus(), 20);
            return () => clearTimeout(timer);
        }
    }, [open]);

    function handleOpenChange(nextOpen: boolean) {
        setOpen(nextOpen);
        if (!nextOpen) {
            setError(null);
        }
    }

    if (isChatPage) {
        return null;
    }

    async function handleSubmit(text: string) {
        const trimmed = text.trim();
        if (!trimmed || isSubmitting) return;

        setIsSubmitting(true);
        setError(null);
        try {
            const created = await createAiConversation(trimmed);
            setOpen(false);
            setPrompt("");
            router.push(`/ai/chat/${created.conversation.id}`);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to start AI conversation",
            );
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <>
            <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="pointer-events-auto flex items-center gap-3 rounded-full border border-border/80 bg-background/90 px-4 py-2 text-sm text-muted-foreground shadow-lg backdrop-blur-md transition hover:border-foreground/30 hover:text-foreground"
                >
                    <AppIcon icon={SparklesIcon} size={16} className="text-primary" />
                    <span>Ask CertJS AI...</span>
                    <kbd className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        ⌘K
                    </kbd>
                </button>
            </div>

            <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogContent className="sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-base">
                            <AppIcon
                                icon={SparklesIcon}
                                size={18}
                                className="text-primary"
                            />
                            CertJS AI Assistant
                        </DialogTitle>
                        <DialogDescription>
                            Ask to inspect templates, check job status, or generate
                            certificates. Write actions always ask for approval first.
                        </DialogDescription>
                    </DialogHeader>

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void handleSubmit(prompt);
                        }}
                        className="space-y-3"
                    >
                        <div className="flex items-center gap-2">
                            <Input
                                ref={inputRef}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                placeholder="e.g. List my templates or generate certificates..."
                                disabled={isSubmitting}
                                className="flex-1"
                            />
                            <Button
                                type="submit"
                                disabled={!prompt.trim() || isSubmitting}
                                size="icon"
                                aria-label="Submit prompt"
                            >
                                <AppIcon
                                    icon={isSubmitting ? Loading03Icon : ArrowRight01Icon}
                                    size={16}
                                    className={isSubmitting ? "animate-spin" : undefined}
                                />
                            </Button>
                        </div>

                        {error && (
                            <p className="text-xs text-destructive">{error}</p>
                        )}

                        <div className="flex flex-wrap gap-2 pt-1">
                            {STARTER_PROMPTS.map((starter) => (
                                <button
                                    key={starter}
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => void handleSubmit(starter)}
                                    className="rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
                                >
                                    {starter}
                                </button>
                            ))}
                        </div>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
