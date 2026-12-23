"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
    ArrowLeft01Icon,
    Loading03Icon,
    Menu02Icon,
    PencilEdit02Icon,
    SparklesIcon,
} from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/shared/app-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
    Sheet,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import {
    confirmAiAction,
    getAiConversation,
    renameAiConversation,
    startAiRun,
    subscribeToAiRunEvents,
} from "@/lib/api/ai";
import { cn } from "@/lib/utils";
import type {
    AiConversation,
    AiDatasetAttachment,
    AiPendingAction,
    AiRun,
    AiToolCall,
    GetConversationResponse,
    RunStreamEventPayload,
} from "@/types/ai.types";
import { ActivityPanel } from "./activity-panel";
import { ConversationHistory } from "./conversation-history";
import { MarkdownRenderer } from "./markdown-renderer";
import { MessageComposer } from "./message-composer";

function findResultValue(result: unknown, keys: string[]): string | null {
    if (typeof result === "string") {
        try {
            return findResultValue(JSON.parse(result), keys);
        } catch {
            return null;
        }
    }
    if (typeof result !== "object" || result === null) return null;
    const record = result as Record<string, unknown>;
    for (const key of keys) {
        if (typeof record[key] === "string" && record[key]) {
            return record[key] as string;
        }
    }
    if (Array.isArray(record.content)) {
        for (const item of record.content) {
            const found = findResultValue(item, keys);
            if (found) return found;
        }
    }
    for (const value of Object.values(record)) {
        const found = findResultValue(value, keys);
        if (found) return found;
    }
    return null;
}

function findResultNumber(result: unknown, keys: string[]): number | null {
    if (typeof result === "string") {
        try {
            return findResultNumber(JSON.parse(result), keys);
        } catch {
            return null;
        }
    }
    if (typeof result !== "object" || result === null) return null;
    const record = result as Record<string, unknown>;
    for (const key of keys) {
        if (typeof record[key] === "number") {
            return record[key] as number;
        }
    }
    if (Array.isArray(record.content)) {
        for (const item of record.content) {
            const found = findResultNumber(item, keys);
            if (found !== null) return found;
        }
    }
    for (const value of Object.values(record)) {
        const found = findResultNumber(value, keys);
        if (found !== null) return found;
    }
    return null;
}

function ExpandableMessage({
    content,
    isUser,
}: {
    content: string;
    isUser: boolean;
}) {
    const [expanded, setExpanded] = useState(false);
    const isLong = content.length > 1400 || content.split("\n").length > 16;

    return (
        <div className="relative">
            <div
                className={cn(
                    !expanded && isLong && "relative max-h-72 overflow-hidden",
                )}
            >
                <MarkdownRenderer
                    content={content}
                    variant={isUser ? "user" : "assistant"}
                />
                {!expanded && isLong && (
                    <div
                        className={cn(
                            "pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t to-transparent",
                            isUser ? "from-primary" : "from-background",
                        )}
                    />
                )}
            </div>
            {isLong && (
                <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    className="mt-2 text-xs font-medium underline underline-offset-4 opacity-85 hover:opacity-100"
                >
                    {expanded ? "Show less" : "Show more"}
                </button>
            )}
        </div>
    );
}

function BatchResultCard({ toolCall }: { toolCall: AiToolCall }) {
    if (toolCall.status !== "succeeded") return null;
    if (
        toolCall.toolName !== "create_batch_job" &&
        toolCall.toolName !== "get_job_status" &&
        toolCall.toolName !== "retry_job"
    ) {
        return null;
    }

    const jobId = findResultValue(toolCall.result, ["jobId", "id"]);
    const status = findResultValue(toolCall.result, ["status"]);
    const downloadUrl = findResultValue(toolCall.result, [
        "presignedZipUrl",
        "downloadUrl",
        "zipUrl",
    ]);
    const totalCount = findResultNumber(toolCall.result, ["totalCount"]);
    const processedCount = findResultNumber(toolCall.result, ["processedCount"]);

    if (!jobId && !downloadUrl) return null;

    const title =
        toolCall.toolName === "create_batch_job"
            ? "Batch job queued"
            : toolCall.toolName === "retry_job"
              ? "Batch retry queued"
              : "Batch job status";

    return (
        <div className="rounded-xl border bg-card px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{title}</p>
                {status && (
                    <Badge variant="secondary" className="text-[11px] capitalize">
                        {status}
                    </Badge>
                )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
                {totalCount !== null && processedCount !== null
                    ? `${processedCount} of ${totalCount} certificates processed.`
                    : totalCount !== null
                      ? `${totalCount} certificate(s) queued for generation.`
                      : "Certificate generation is handled by the worker pipeline."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
                {jobId && (
                    <Button asChild size="xs" variant="outline">
                        <Link href={`/dashboard/jobs/${jobId}`}>View job</Link>
                    </Button>
                )}
                {downloadUrl && (
                    <Button asChild size="xs">
                        <a href={downloadUrl} target="_blank" rel="noreferrer">
                            Download ZIP
                        </a>
                    </Button>
                )}
            </div>
        </div>
    );
}

function TemplateResultCard({ toolCall }: { toolCall: AiToolCall }) {
    if (toolCall.toolName !== "upload_template" || toolCall.status !== "succeeded") {
        return null;
    }

    const templateId = findResultValue(toolCall.result, ["templateId", "id"]);
    const name = findResultValue(toolCall.result, ["name"]);
    if (!templateId) return null;

    return (
        <div className="rounded-xl border bg-card px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">Template created</p>
                <Badge variant="secondary" className="text-[11px]">
                    Active
                </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
                {name
                    ? `"${name}" is ready. You can fine-tune placeholder positions in the visual editor.`
                    : "Your template is ready in the visual editor."}
            </p>
            <div className="mt-3">
                <Button asChild size="xs" variant="outline">
                    <Link href={`/dashboard/templates/${templateId}`}>
                        Open Template Editor
                    </Link>
                </Button>
            </div>
        </div>
    );
}

function statusText(run: AiRun | null, toolCalls: AiToolCall[]) {
    if (!run) return null;
    if (run.status === "awaiting_approval") return "Waiting for your approval";
    if (run.status === "failed") return "Something went wrong";
    if (run.status === "completed") return "Completed";
    if (
        toolCalls.some(
            (tool) => tool.status === "running" || tool.status === "pending",
        )
    ) {
        const latest = toolCalls[toolCalls.length - 1]?.toolName;
        if (latest === "list_templates") return "Looking for suitable templates...";
        if (latest === "get_template") return "Inspecting template details...";
        if (latest === "create_batch_job") return "Creating certificate batch...";
        if (latest === "get_job_status") return "Checking batch progress...";
        if (latest === "retry_job") return "Retrying failed certificates...";
        if (latest === "validate_data") return "Validating recipient dataset...";
        if (latest === "analyze_template_placeholders")
            return "Analyzing template layout...";
        if (latest === "upload_template") return "Creating certificate template...";
    }
    return "Understanding your request...";
}

const TERMINAL_RUN_STATUSES = new Set([
    "completed",
    "failed",
    "cancelled",
    "awaiting_approval",
]);

export default function AiChatPage({
    conversationId,
}: {
    conversationId: string;
}) {
    const [data, setData] = useState<GetConversationResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [streamingText, setStreamingText] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [confirmingId, setConfirmingId] = useState<string | null>(null);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [isEditingHeaderTitle, setIsEditingHeaderTitle] = useState(false);
    const [headerTitleDraft, setHeaderTitleDraft] = useState("");

    const activeRunAbortRef = useRef<AbortController | null>(null);
    const subscribedRunIdRef = useRef<string | null>(null);
    const bottomRef = useRef<HTMLDivElement>(null);

    const refreshConversation = useCallback(async () => {
        const next = await getAiConversation(conversationId);
        setData(next);
        return next;
    }, [conversationId]);

    const attachToRunStream = useCallback(
        (runId: string) => {
            if (subscribedRunIdRef.current === runId) return;
            activeRunAbortRef.current?.abort();
            const controller = new AbortController();
            activeRunAbortRef.current = controller;
            subscribedRunIdRef.current = runId;
            setStreamingText("");

            void subscribeToAiRunEvents(runId, {
                signal: controller.signal,
                onSnapshot: (snapshot) => {
                    const snap = snapshot as { run?: AiRun } | null;
                    if (snap?.run && TERMINAL_RUN_STATUSES.has(snap.run.status)) {
                        subscribedRunIdRef.current = null;
                        setStreamingText("");
                        void refreshConversation();
                    }
                },
                onEvent: (event: RunStreamEventPayload) => {
                    if (event.type === "text_delta") {
                        const delta = event.data.text;
                        if (typeof delta === "string") {
                            setStreamingText((previous) => previous + delta);
                        }
                        return;
                    }
                    if (event.type === "tool_call" || event.type === "tool_result") {
                        void refreshConversation();
                        return;
                    }
                    if (
                        event.type === "confirmation_required" ||
                        event.type === "run_completed" ||
                        event.type === "run_failed" ||
                        event.type === "run_cancelled"
                    ) {
                        subscribedRunIdRef.current = null;
                        setStreamingText("");
                        void refreshConversation();
                    }
                },
                onError: (reason) => {
                    subscribedRunIdRef.current = null;
                    setError(reason.message);
                    void refreshConversation();
                },
                onClose: () => {
                    if (subscribedRunIdRef.current === runId) {
                        subscribedRunIdRef.current = null;
                        setStreamingText("");
                        void refreshConversation();
                    }
                },
            });
        },
        [refreshConversation],
    );

    useEffect(() => {
        let cancelled = false;
        async function init() {
            setIsLoading(true);
            setError(null);
            try {
                const initial = await refreshConversation();
                if (cancelled) return;
                const latestRun = initial.runs[initial.runs.length - 1];
                if (!latestRun) return;
                if (latestRun.status === "queued") {
                    const claimed = await startAiRun(conversationId);
                    if (!cancelled) attachToRunStream(claimed.id);
                    await refreshConversation();
                } else if (latestRun.status === "running") {
                    attachToRunStream(latestRun.id);
                }
            } catch (reason) {
                if (!cancelled) {
                    setError(
                        reason instanceof Error
                            ? reason.message
                            : "Failed to load conversation",
                    );
                }
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        }
        void init();
        return () => {
            cancelled = true;
            activeRunAbortRef.current?.abort();
            subscribedRunIdRef.current = null;
        };
    }, [attachToRunStream, conversationId, refreshConversation]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [data?.messages.length, data?.toolCalls.length, streamingText]);

    const {
        runByAssistantMessageId,
        runByUserMessageId,
        toolCallsByRunId,
        pendingActionsByToolCallId,
    } = useMemo(() => {
        const byAssistant = new Map<string, AiRun>();
        const byUser = new Map<string, AiRun>();
        const toolsByRun = new Map<string, AiToolCall[]>();
        const actionsByTool = new Map<string, AiPendingAction>();

        for (const run of data?.runs ?? []) {
            if (run.assistantMessageId) {
                byAssistant.set(run.assistantMessageId, run);
            }
            byUser.set(run.userMessageId, run);
        }

        for (const tc of data?.toolCalls ?? []) {
            const list = toolsByRun.get(tc.runId) ?? [];
            list.push(tc);
            toolsByRun.set(tc.runId, list);
        }

        for (const action of data?.pendingActions ?? []) {
            if (action.status === "pending") {
                actionsByTool.set(action.toolCallId, action);
            }
        }

        return {
            runByAssistantMessageId: byAssistant,
            runByUserMessageId: byUser,
            toolCallsByRunId: toolsByRun,
            pendingActionsByToolCallId: actionsByTool,
        };
    }, [data?.runs, data?.toolCalls, data?.pendingActions]);

    const latestRun = data?.runs[data.runs.length - 1] ?? null;
    const isRunActive =
        latestRun?.status === "queued" ||
        latestRun?.status === "running" ||
        latestRun?.status === "awaiting_approval";

    async function sendFollowUp(
        prompt: string,
        attachments?: AiDatasetAttachment[],
    ) {
        if (isRunActive || isSending) return;
        setIsSending(true);
        setError(null);
        try {
            const run = await startAiRun(conversationId, prompt, attachments);
            await refreshConversation();
            attachToRunStream(run.id);
        } catch (reason) {
            setError(
                reason instanceof Error
                    ? reason.message
                    : "Failed to send message",
            );
        } finally {
            setIsSending(false);
        }
    }

    async function handleConfirm(id: string, decision: "approved" | "rejected") {
        if (confirmingId) return;
        setConfirmingId(id);
        setError(null);
        try {
            const result = await confirmAiAction(conversationId, id, decision);
            await refreshConversation();
            if (decision === "approved") attachToRunStream(result.runId);
        } catch (reason) {
            setError(
                reason instanceof Error
                    ? reason.message
                    : "Failed to process confirmation",
            );
        } finally {
            setConfirmingId(null);
        }
    }

    function handleConversationRenamed(updated: AiConversation) {
        setData((prev) =>
            prev && prev.conversation.id === updated.id
                ? { ...prev, conversation: updated }
                : prev,
        );
    }

    async function saveHeaderRename(e: React.FormEvent) {
        e.preventDefault();
        const trimmed = headerTitleDraft.trim();
        if (!trimmed) return;
        try {
            const updated = await renameAiConversation(conversationId, trimmed);
            handleConversationRenamed(updated);
            setIsEditingHeaderTitle(false);
        } catch (reason) {
            setError(
                reason instanceof Error
                    ? reason.message
                    : "Failed to rename conversation",
            );
        }
    }

    if (isLoading && !data) {
        return (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                <AppIcon
                    icon={Loading03Icon}
                    size={18}
                    className="mr-2 animate-spin"
                />
                Loading conversation...
            </div>
        );
    }

    if (!data) {
        return (
            <div className="mx-auto max-w-3xl p-6">
                <Card>
                    <CardHeader>
                        <CardTitle>Unable to load conversation</CardTitle>
                        <CardDescription>{error ?? "Not found"}</CardDescription>
                    </CardHeader>
                    <CardFooter>
                        <Button asChild variant="outline">
                            <Link href="/dashboard">Back to Dashboard</Link>
                        </Button>
                    </CardFooter>
                </Card>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 w-full">
            <ConversationHistory
                activeId={conversationId}
                className="hidden lg:flex"
                onRenamed={handleConversationRenamed}
            />

            <main className="min-w-0 flex-1">
                <div className="mx-auto flex h-full w-full max-w-4xl flex-col px-4 py-4 sm:px-8">
                    <header className="mb-3 flex shrink-0 items-center justify-between gap-3 border-b pb-3">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                            <Sheet
                                open={historyOpen}
                                onOpenChange={setHistoryOpen}
                            >
                                <SheetTrigger asChild>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className="lg:hidden"
                                        aria-label="Open conversation history"
                                    >
                                        <AppIcon icon={Menu02Icon} size={16} />
                                    </Button>
                                </SheetTrigger>
                                <SheetContent side="left" className="w-72 p-0">
                                    <SheetTitle className="sr-only">
                                        Conversations
                                    </SheetTitle>
                                    <ConversationHistory
                                        activeId={conversationId}
                                        className="w-full border-r-0"
                                        onSelect={() => setHistoryOpen(false)}
                                        onRenamed={handleConversationRenamed}
                                    />
                                </SheetContent>
                            </Sheet>

                            <Button asChild variant="ghost" size="icon-sm">
                                <Link
                                    href="/dashboard"
                                    aria-label="Back to dashboard"
                                >
                                    <AppIcon icon={ArrowLeft01Icon} size={16} />
                                </Link>
                            </Button>

                            <div className="min-w-0 flex-1">
                                {isEditingHeaderTitle ? (
                                    <form
                                        onSubmit={(e) => void saveHeaderRename(e)}
                                        className="flex items-center gap-2"
                                    >
                                        <Input
                                            value={headerTitleDraft}
                                            onChange={(e) =>
                                                setHeaderTitleDraft(e.target.value)
                                            }
                                            onKeyDown={(e) => {
                                                if (e.key === "Escape") {
                                                    setIsEditingHeaderTitle(false);
                                                }
                                            }}
                                            autoFocus
                                            className="h-8 max-w-md text-sm"
                                        />
                                        <Button type="submit" size="xs">
                                            Save
                                        </Button>
                                        <Button
                                            type="button"
                                            size="xs"
                                            variant="ghost"
                                            onClick={() =>
                                                setIsEditingHeaderTitle(false)
                                            }
                                        >
                                            Cancel
                                        </Button>
                                    </form>
                                ) : (
                                    <div className="flex items-center gap-1.5">
                                        <h1 className="truncate text-base font-semibold">
                                            {data.conversation.title ??
                                                "AI Assistant"}
                                        </h1>
                                        <Button
                                            type="button"
                                            size="icon-xs"
                                            variant="ghost"
                                            onClick={() => {
                                                setHeaderTitleDraft(
                                                    data.conversation.title ??
                                                        "New conversation",
                                                );
                                                setIsEditingHeaderTitle(true);
                                            }}
                                            aria-label="Rename conversation"
                                            className="shrink-0 text-muted-foreground hover:text-foreground"
                                        >
                                            <AppIcon
                                                icon={PencilEdit02Icon}
                                                size={14}
                                            />
                                        </Button>
                                    </div>
                                )}
                                <p className="text-xs text-muted-foreground">
                                    AI Assistant
                                </p>
                            </div>
                        </div>

                        {latestRun && (
                            <Badge variant="outline" className="shrink-0 capitalize">
                                {latestRun.status.replace("_", " ")}
                            </Badge>
                        )}
                    </header>

                    <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                        <div className="space-y-5 pb-6">
                            {data.messages.map((message) => {
                                const attachments =
                                    message.metadata?.attachments ?? [];
                                const associatedRun =
                                    message.role === "assistant"
                                        ? runByAssistantMessageId.get(message.id)
                                        : runByUserMessageId.get(message.id);

                                // Completed assistant messages own their run's activity & result cards;
                                // active/pending/failed runs without an assistantMessageId render under their user message.
                                const ownsRunArtifacts =
                                    message.role === "assistant"
                                        ? Boolean(associatedRun)
                                        : Boolean(
                                              associatedRun &&
                                                  !associatedRun.assistantMessageId,
                                          );

                                const runToolCalls =
                                    ownsRunArtifacts && associatedRun
                                        ? (toolCallsByRunId.get(associatedRun.id) ??
                                          [])
                                        : [];

                                const runPendingActions = runToolCalls
                                    .map((tc) =>
                                        pendingActionsByToolCallId.get(tc.id),
                                    )
                                    .filter(
                                        (a): a is AiPendingAction => Boolean(a),
                                    );

                                const isThisRunStreaming =
                                    ownsRunArtifacts &&
                                    associatedRun?.status === "running";

                                return (
                                    <div key={message.id} className="space-y-3">
                                        <div
                                            className={`flex ${
                                                message.role === "user"
                                                    ? "justify-end"
                                                    : "justify-start"
                                            }`}
                                        >
                                            <div
                                                className={cn(
                                                    "max-w-[min(85%,48rem)] rounded-2xl text-sm",
                                                    message.role === "user"
                                                        ? "bg-primary px-4 py-3 text-primary-foreground"
                                                        : "px-1 py-1 text-foreground",
                                                )}
                                            >
                                                {attachments.length > 0 && (
                                                    <div className="mb-2 flex flex-wrap gap-1.5">
                                                        {attachments.map(
                                                            (att, idx) => (
                                                                <span
                                                                    key={
                                                                        att.datasetRef ??
                                                                        att.fileRef ??
                                                                        `${att.filename}-${idx}`
                                                                    }
                                                                    className="inline-flex items-center gap-1.5 rounded-md bg-primary-foreground/15 px-2 py-0.5 text-[11px] font-medium"
                                                                >
                                                                    <span>
                                                                        {
                                                                            att.filename
                                                                        }
                                                                    </span>
                                                                    <span className="opacity-75">
                                                                        {att.kind ===
                                                                        "image"
                                                                            ? `(${att.width ?? "?"}×${att.height ?? "?"})`
                                                                            : `(${att.rowCount ?? 0} rows)`}
                                                                    </span>
                                                                </span>
                                                            ),
                                                        )}
                                                    </div>
                                                )}
                                                <ExpandableMessage
                                                    content={message.content}
                                                    isUser={
                                                        message.role === "user"
                                                    }
                                                />
                                            </div>
                                        </div>

                                        {ownsRunArtifacts &&
                                            runToolCalls.length > 0 && (
                                                <ActivityPanel
                                                    toolCalls={runToolCalls}
                                                />
                                            )}

                                        {ownsRunArtifacts &&
                                            runToolCalls.map((toolCall) => (
                                                <BatchResultCard
                                                    key={`result-${toolCall.id}`}
                                                    toolCall={toolCall}
                                                />
                                            ))}

                                        {ownsRunArtifacts &&
                                            runToolCalls.map((toolCall) => (
                                                <TemplateResultCard
                                                    key={`tpl-result-${toolCall.id}`}
                                                    toolCall={toolCall}
                                                />
                                            ))}

                                        {ownsRunArtifacts &&
                                            runPendingActions.map((action) => (
                                                <Card
                                                    key={action.id}
                                                    className="border-amber-500/40 bg-amber-500/5"
                                                >
                                                    <CardHeader className="pb-2">
                                                        <CardTitle className="flex items-center gap-2 text-sm">
                                                            <AppIcon
                                                                icon={
                                                                    SparklesIcon
                                                                }
                                                                size={16}
                                                            />
                                                            {
                                                                action
                                                                    .confirmation
                                                                    .title
                                                            }
                                                        </CardTitle>
                                                        <CardDescription>
                                                            {
                                                                action
                                                                    .confirmation
                                                                    .description
                                                            }
                                                        </CardDescription>
                                                    </CardHeader>
                                                    <CardContent className="pb-3">
                                                        <pre className="overflow-x-auto rounded-lg bg-muted p-2.5 text-xs">
                                                            {JSON.stringify(
                                                                action
                                                                    .confirmation
                                                                    .details,
                                                                null,
                                                                2,
                                                            )}
                                                        </pre>
                                                    </CardContent>
                                                    <CardFooter className="gap-2">
                                                        <Button
                                                            size="sm"
                                                            disabled={
                                                                confirmingId ===
                                                                action.id
                                                            }
                                                            onClick={() =>
                                                                void handleConfirm(
                                                                    action.id,
                                                                    "approved",
                                                                )
                                                            }
                                                        >
                                                            Approve &amp; Run
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={
                                                                confirmingId ===
                                                                action.id
                                                            }
                                                            onClick={() =>
                                                                void handleConfirm(
                                                                    action.id,
                                                                    "rejected",
                                                                )
                                                            }
                                                        >
                                                            Cancel
                                                        </Button>
                                                    </CardFooter>
                                                </Card>
                                            ))}

                                        {isThisRunStreaming && streamingText && (
                                            <div className="flex justify-start">
                                                <div className="max-w-[min(85%,48rem)] px-1 py-1 text-sm">
                                                    <MarkdownRenderer
                                                        content={streamingText}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {isThisRunStreaming && !streamingText && (
                                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                                <AppIcon
                                                    icon={Loading03Icon}
                                                    size={14}
                                                    className="animate-spin"
                                                />
                                                {statusText(
                                                    associatedRun ?? null,
                                                    runToolCalls,
                                                )}
                                            </div>
                                        )}

                                        {ownsRunArtifacts &&
                                            associatedRun?.status ===
                                                "awaiting_approval" && (
                                                <div className="text-xs text-amber-600 dark:text-amber-400">
                                                    {statusText(
                                                        associatedRun,
                                                        runToolCalls,
                                                    )}
                                                </div>
                                            )}

                                        {ownsRunArtifacts &&
                                            associatedRun?.status === "failed" &&
                                            associatedRun.errorMessage && (
                                                <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                                    {associatedRun.errorMessage}
                                                </div>
                                            )}
                                    </div>
                                );
                            })}

                            {error && (
                                <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                    {error}
                                </div>
                            )}

                            <div ref={bottomRef} />
                        </div>
                    </div>

                    <div className="shrink-0 pt-2">
                        <MessageComposer
                            disabled={isRunActive}
                            isSending={isSending}
                            onSend={sendFollowUp}
                        />
                        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
                            Enter to send · Shift + Enter for a new line
                        </p>
                    </div>
                </div>
            </main>
        </div>
    );
}
