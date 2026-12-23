"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    Cancel01Icon,
    PencilEdit02Icon,
    PlusSignIcon,
    Search01Icon,
    SparklesIcon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { formatDistanceToNow, isToday, isYesterday, subDays } from "date-fns";
import { AppIcon } from "@/components/shared/app-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listAiConversations, renameAiConversation } from "@/lib/api/ai";
import { cn } from "@/lib/utils";
import type { AiConversation } from "@/types/ai.types";

function groupLabel(date: string) {
    const value = new Date(date);
    if (isToday(value)) return "Today";
    if (isYesterday(value)) return "Yesterday";
    if (value >= subDays(new Date(), 7)) return "Previous 7 days";
    return "Older";
}

export function ConversationHistory({
    activeId,
    className,
    onSelect,
    onRenamed,
}: {
    activeId: string;
    className?: string;
    onSelect?: () => void;
    onRenamed?: (conversation: AiConversation) => void;
}) {
    const [conversations, setConversations] = useState<AiConversation[]>([]);
    const [query, setQuery] = useState("");
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [isSavingRename, setIsSavingRename] = useState(false);

    useEffect(() => {
        void listAiConversations()
            .then(setConversations)
            .catch(() => undefined);
    }, [activeId]);

    const groups = useMemo(() => {
        const needle = query.trim().toLowerCase();
        const filtered = conversations.filter((conversation) =>
            (conversation.title ?? "New conversation")
                .toLowerCase()
                .includes(needle),
        );
        return filtered.reduce<Record<string, AiConversation[]>>(
            (result, conversation) => {
                const key = groupLabel(conversation.updatedAt);
                (result[key] ??= []).push(conversation);
                return result;
            },
            {},
        );
    }, [conversations, query]);

    function startEditing(conversation: AiConversation) {
        setEditingId(conversation.id);
        setEditingTitle(conversation.title ?? "New conversation");
    }

    function cancelEditing() {
        setEditingId(null);
        setEditingTitle("");
    }

    async function saveRename(conversationId: string) {
        const trimmed = editingTitle.trim();
        if (!trimmed || isSavingRename) return;

        setIsSavingRename(true);
        try {
            const updated = await renameAiConversation(conversationId, trimmed);
            setConversations((prev) =>
                prev.map((c) => (c.id === conversationId ? updated : c)),
            );
            onRenamed?.(updated);
            cancelEditing();
        } catch {
            // Keep editing open so user can retry or cancel
        } finally {
            setIsSavingRename(false);
        }
    }

    return (
        <aside
            className={cn(
                "flex h-full min-h-0 w-72 shrink-0 flex-col border-r bg-muted/10",
                className,
            )}
        >
            <div className="space-y-3 border-b p-4">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                        <AppIcon
                            icon={SparklesIcon}
                            size={16}
                            className="text-primary"
                        />
                        <span>Conversations</span>
                    </div>
                    <Button asChild size="xs" variant="outline">
                        <Link href="/ai" onClick={onSelect}>
                            <AppIcon icon={PlusSignIcon} size={13} />
                            <span>New</span>
                        </Link>
                    </Button>
                </div>
                <div className="relative">
                    <AppIcon
                        icon={Search01Icon}
                        size={14}
                        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Search conversations..."
                        className="h-9 w-full pl-9 text-sm"
                    />
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                {Object.entries(groups).map(([group, items]) => (
                    <div key={group} className="mb-4 last:mb-0">
                        <p className="px-2.5 py-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                            {group}
                        </p>
                        <div className="space-y-0.5">
                            {items.map((conversation) => {
                                const isActive = conversation.id === activeId;
                                const isEditing = editingId === conversation.id;
                                const title =
                                    conversation.title?.trim() ||
                                    "New conversation";

                                if (isEditing) {
                                    return (
                                        <form
                                            key={conversation.id}
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                void saveRename(conversation.id);
                                            }}
                                            className="flex items-center gap-1 rounded-lg bg-muted px-2 py-1.5"
                                        >
                                            <Input
                                                value={editingTitle}
                                                onChange={(e) =>
                                                    setEditingTitle(e.target.value)
                                                }
                                                onKeyDown={(e) => {
                                                    if (e.key === "Escape") {
                                                        cancelEditing();
                                                    }
                                                }}
                                                autoFocus
                                                disabled={isSavingRename}
                                                className="h-7 flex-1 px-2 text-xs"
                                            />
                                            <Button
                                                type="submit"
                                                size="icon-xs"
                                                variant="ghost"
                                                disabled={
                                                    !editingTitle.trim() ||
                                                    isSavingRename
                                                }
                                                aria-label="Save title"
                                            >
                                                <AppIcon
                                                    icon={Tick02Icon}
                                                    size={13}
                                                />
                                            </Button>
                                            <Button
                                                type="button"
                                                size="icon-xs"
                                                variant="ghost"
                                                onClick={cancelEditing}
                                                disabled={isSavingRename}
                                                aria-label="Cancel rename"
                                            >
                                                <AppIcon
                                                    icon={Cancel01Icon}
                                                    size={13}
                                                />
                                            </Button>
                                        </form>
                                    );
                                }

                                return (
                                    <div
                                        key={conversation.id}
                                        className={cn(
                                            "group flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm transition hover:bg-muted/70",
                                            isActive
                                                ? "bg-muted font-medium text-foreground"
                                                : "text-muted-foreground hover:text-foreground",
                                        )}
                                    >
                                        <Link
                                            href={`/ai/chat/${conversation.id}`}
                                            onClick={onSelect}
                                            title={title}
                                            className="min-w-0 flex-1"
                                        >
                                            <span className="block truncate leading-5">
                                                {title}
                                            </span>
                                            <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground/80">
                                                {formatDistanceToNow(
                                                    new Date(
                                                        conversation.updatedAt,
                                                    ),
                                                    { addSuffix: true },
                                                )}
                                            </span>
                                        </Link>
                                        <Button
                                            type="button"
                                            size="icon-xs"
                                            variant="ghost"
                                            onClick={() =>
                                                startEditing(conversation)
                                            }
                                            aria-label={`Rename ${title}`}
                                            className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                                        >
                                            <AppIcon
                                                icon={PencilEdit02Icon}
                                                size={13}
                                            />
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))}
                {Object.keys(groups).length === 0 && (
                    <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                        No conversations found.
                    </p>
                )}
            </div>
        </aside>
    );
}
