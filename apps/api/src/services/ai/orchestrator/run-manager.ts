import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@certjs/db";
import {
    aiConversations,
    aiMessages,
    aiPendingActions,
    aiRuns,
    aiToolCalls,
} from "@certjs/db/schema";
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from "#app/middleware/express-errors";
import type { AiAttachmentInput } from "#app/schema/ai.schema";
import { getLlmProvider } from "../llm/gemini.js";
import type { LlmConversationMessage, LlmToolCall } from "../llm/provider.interface.js";
import { CertJsMcpClient } from "../mcp-client/mcp-client.js";
import {
    createPendingAction,
    decidePendingAction,
    isToolApprovalRequired,
} from "./approval-manager.js";
import { executeStoredToolCall } from "./tool-executor.js";

export type RunStreamEvent = {
    seq: number;
    runId: string;
    type:
        | "run_started"
        | "text_delta"
        | "tool_call"
        | "tool_result"
        | "confirmation_required"
        | "run_completed"
        | "run_failed"
        | "run_cancelled";
    data: Record<string, unknown>;
    timestamp: string;
};

type RunSubscriber = (event: RunStreamEvent) => void;

const runSubscribers = new Map<string, Set<RunSubscriber>>();
const runEventBuffers = new Map<string, RunStreamEvent[]>();
const runSeqCounters = new Map<string, number>();

const MAX_TOOL_ROUNDS = 8;

const SYSTEM_INSTRUCTION = `You are the CertJS AI Assistant.
You help users inspect certificate templates, upload and analyze new certificate template images, inspect batch jobs, validate recipient datasets, create batch certificate generation jobs, and retry failed jobs using the available CertJS MCP tools.
Rules:
1. Before calling create_batch_job, always inspect available templates (list_templates) and placeholder keys (get_template) if you do not already have them in the conversation.
2. When the user attaches a dataset (providing dataset_ref and columns), use validate_data with templateId and datasetRef before proposing create_batch_job, and pass datasetRef (not inline recipients) to create_batch_job.
3. When the user attaches a certificate template image (providing file_ref), first call analyze_template_placeholders with fileRef to inspect suggested placeholder positions, then propose upload_template with the fileRef, name, and placeholders.
4. Never invent template IDs, job IDs, dataset references, file references, or recipient fields.
5. For write operations (create_batch_job, retry_job, upload_template), provide accurate arguments and let the server prompt the user for confirmation.
6. Keep responses concise and highlight IDs, counts, and errors clearly.`;

function emitRunEvent(
    runId: string,
    type: RunStreamEvent["type"],
    data: Record<string, unknown>,
): RunStreamEvent {
    const nextSeq = (runSeqCounters.get(runId) ?? 0) + 1;
    runSeqCounters.set(runId, nextSeq);

    const event: RunStreamEvent = {
        seq: nextSeq,
        runId,
        type,
        data,
        timestamp: new Date().toISOString(),
    };

    const buffer = runEventBuffers.get(runId) ?? [];
    buffer.push(event);
    if (buffer.length > 200) {
        buffer.shift();
    }
    runEventBuffers.set(runId, buffer);

    const subs = runSubscribers.get(runId);
    if (subs) {
        for (const sub of subs) {
            sub(event);
        }
    }

    return event;
}

export function getBufferedRunEvents(runId: string, afterSeq = 0): RunStreamEvent[] {
    const buffer = runEventBuffers.get(runId) ?? [];
    return buffer.filter((event) => event.seq > afterSeq);
}

export function subscribeToRun(runId: string, subscriber: RunSubscriber): () => void {
    let subs = runSubscribers.get(runId);
    if (!subs) {
        subs = new Set();
        runSubscribers.set(runId, subs);
    }
    subs.add(subscriber);

    return () => {
        const current = runSubscribers.get(runId);
        if (!current) return;
        current.delete(subscriber);
        if (current.size === 0) {
            runSubscribers.delete(runId);
        }
    };
}

async function buildLlmMessages(
    conversationId: string,
    runId: string,
): Promise<{ messages: LlmConversationMessage[]; nextSequence: number }> {
    const dbMessages = await db
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.conversationId, conversationId))
        .orderBy(asc(aiMessages.createdAt));

    const runToolCalls = await db
        .select()
        .from(aiToolCalls)
        .where(eq(aiToolCalls.runId, runId))
        .orderBy(asc(aiToolCalls.sequence));

    const messages: LlmConversationMessage[] = dbMessages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => {
            let content = m.content;
            if (
                m.role === "user" &&
                m.metadata &&
                Array.isArray((m.metadata as { attachments?: unknown }).attachments)
            ) {
                const attachments = (
                    m.metadata as { attachments: Array<{ summary?: unknown }> }
                ).attachments;
                const summaries = attachments
                    .map((a) => a.summary ?? a)
                    .filter(Boolean);
                if (summaries.length > 0) {
                    content = `${content}\n\n[Attached Datasets]\n${JSON.stringify(summaries, null, 2)}`;
                }
            }
            return {
                role: m.role as "user" | "assistant",
                content,
            };
        });

    for (const tc of runToolCalls) {
        if (tc.status !== "succeeded" && tc.status !== "failed") {
            continue;
        }
        const callId = tc.providerCallId ?? tc.id;
        messages.push({
            role: "assistant",
            content: "",
            toolCalls: [
                {
                    id: callId,
                    name: tc.toolName,
                    arguments: tc.arguments,
                    ...(tc.thoughtSignature
                        ? { thoughtSignature: tc.thoughtSignature }
                        : {}),
                },
            ],
        });
        messages.push({
            role: "tool",
            toolResults: [
                {
                    callId,
                    name: tc.toolName,
                    result: tc.status === "succeeded" ? tc.result : tc.error,
                    isError: tc.status === "failed",
                },
            ],
        });
    }

    const lastSeq = runToolCalls.length > 0 ? runToolCalls[runToolCalls.length - 1].sequence : 0;
    return { messages, nextSequence: lastSeq + 1 };
}

async function executeRunLoop(params: {
    runId: string;
    conversationId: string;
    userId: string;
    userJwt: string;
    providerName: string;
    model: string;
}) {
    const mcpClient = new CertJsMcpClient(params.userJwt);

    try {
        const provider = getLlmProvider(params.providerName);
        const tools = await mcpClient.listTools();
        const { messages, nextSequence } = await buildLlmMessages(
            params.conversationId,
            params.runId,
        );
        let sequence = nextSequence;

        emitRunEvent(params.runId, "run_started", {
            provider: params.providerName,
            model: params.model,
        });

        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
            let assistantText = "";
            const toolCalls: LlmToolCall[] = [];

            for await (const event of provider.streamTurn({
                model: params.model,
                systemInstruction: SYSTEM_INSTRUCTION,
                messages,
                tools,
            })) {
                if (event.type === "text_delta") {
                    assistantText += event.text;
                    emitRunEvent(params.runId, "text_delta", { text: event.text });
                } else if (event.type === "tool_call") {
                    toolCalls.push(event.toolCall);
                }
            }

            if (toolCalls.length === 0) {
                const [assistantMsg] = await db
                    .insert(aiMessages)
                    .values({
                        conversationId: params.conversationId,
                        role: "assistant",
                        content: assistantText,
                    })
                    .returning();

                const finishedAt = new Date();
                await db
                    .update(aiRuns)
                    .set({
                        status: "completed",
                        assistantMessageId: assistantMsg.id,
                        finishedAt,
                        updatedAt: finishedAt,
                    })
                    .where(eq(aiRuns.id, params.runId));

                await db
                    .update(aiConversations)
                    .set({ updatedAt: finishedAt })
                    .where(eq(aiConversations.id, params.conversationId));

                emitRunEvent(params.runId, "run_completed", {
                    assistantMessageId: assistantMsg.id,
                    content: assistantText,
                });
                return;
            }

            messages.push({
                role: "assistant",
                content: assistantText,
                toolCalls,
            });

            const toolResultsForTurn: Array<{
                callId: string;
                name: string;
                result: unknown;
                isError: boolean;
            }> = [];

            for (const tc of toolCalls) {
                const approvalRequired = isToolApprovalRequired(tc.name);

                const [storedToolCall] = await db
                    .insert(aiToolCalls)
                    .values({
                        runId: params.runId,
                        sequence: sequence++,
                        toolName: tc.name,
                        arguments: tc.arguments,
                        thoughtSignature: tc.thoughtSignature,
                        status: approvalRequired ? "awaiting_approval" : "pending",
                        approvalRequired,
                        providerCallId: tc.id,
                    })
                    .returning();

                emitRunEvent(params.runId, "tool_call", {
                    toolCallId: storedToolCall.id,
                    toolName: tc.name,
                    arguments: tc.arguments,
                    approvalRequired,
                });

                if (approvalRequired) {
                    const pendingAction = await createPendingAction({
                        toolCallId: storedToolCall.id,
                        userId: params.userId,
                        toolName: tc.name,
                        arguments: tc.arguments,
                    });

                    await db
                        .update(aiRuns)
                        .set({
                            status: "awaiting_approval",
                            updatedAt: new Date(),
                        })
                        .where(eq(aiRuns.id, params.runId));

                    emitRunEvent(params.runId, "confirmation_required", {
                        pendingActionId: pendingAction.id,
                        toolCallId: storedToolCall.id,
                        toolName: tc.name,
                        confirmation: pendingAction.confirmation,
                        expiresAt: pendingAction.expiresAt.toISOString(),
                    });
                    return;
                }

                const executed = await executeStoredToolCall({
                    toolCallId: storedToolCall.id,
                    toolName: tc.name,
                    arguments: tc.arguments,
                    mcpClient,
                });

                emitRunEvent(params.runId, "tool_result", {
                    toolCallId: storedToolCall.id,
                    toolName: tc.name,
                    status: executed.isError ? "failed" : "succeeded",
                    result: executed.isError ? undefined : executed.output,
                    error: executed.isError ? executed.output : undefined,
                });

                toolResultsForTurn.push({
                    callId: tc.id,
                    name: tc.name,
                    result: executed.output,
                    isError: executed.isError,
                });
            }

            messages.push({
                role: "tool",
                toolResults: toolResultsForTurn,
            });
        }

        throw new Error("Exceeded maximum tool execution rounds");
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const finishedAt = new Date();
        await db
            .update(aiRuns)
            .set({
                status: "failed",
                errorCode: "RUN_EXECUTION_ERROR",
                errorMessage: message,
                finishedAt,
                updatedAt: finishedAt,
            })
            .where(eq(aiRuns.id, params.runId));

        emitRunEvent(params.runId, "run_failed", {
            errorCode: "RUN_EXECUTION_ERROR",
            errorMessage: message,
        });
    } finally {
        await mcpClient.close().catch(() => undefined);
    }
}

export async function startOrResumeRunService(params: {
    conversationId: string;
    userId: string;
    userJwt: string;
    prompt?: string;
    provider?: string;
    model?: string;
    attachments?: AiAttachmentInput[];
}) {
    const [conversation] = await db
        .select()
        .from(aiConversations)
        .where(
            and(
                eq(aiConversations.id, params.conversationId),
                eq(aiConversations.userId, params.userId),
            ),
        );

    if (!conversation) {
        throw new NotFoundError("Conversation not found");
    }

    const providerName = params.provider ?? "gemini";
    const model = params.model ?? process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

    const runToClaim = await db.transaction(async (tx) => {
        const [activeRun] = await tx
            .select()
            .from(aiRuns)
            .where(
                and(
                    eq(aiRuns.conversationId, params.conversationId),
                    inArray(aiRuns.status, ["queued", "running", "awaiting_approval"]),
                ),
            );

        if (activeRun) {
            if (params.prompt && activeRun.status !== "queued") {
                throw new ConflictError(
                    "Conversation already has an active run in progress",
                );
            }
            return activeRun;
        }

        if (params.prompt) {
            const [userMessage] = await tx
                .insert(aiMessages)
                .values({
                    conversationId: params.conversationId,
                    role: "user",
                    content: params.prompt,
                    metadata:
                        params.attachments && params.attachments.length > 0
                            ? { attachments: params.attachments }
                            : null,
                })
                .returning();

            const [newRun] = await tx
                .insert(aiRuns)
                .values({
                    conversationId: params.conversationId,
                    userMessageId: userMessage.id,
                    status: "queued",
                    provider: providerName,
                    model,
                })
                .returning();

            return newRun;
        }

        const [latestRun] = await tx
            .select()
            .from(aiRuns)
            .where(eq(aiRuns.conversationId, params.conversationId))
            .orderBy(desc(aiRuns.createdAt))
            .limit(1);

        if (!latestRun) {
            throw new BadRequestError("No run or prompt found for conversation");
        }

        return latestRun;
    });

    if (runToClaim.status !== "queued") {
        return runToClaim;
    }

    const now = new Date();
    const [claimedRun] = await db
        .update(aiRuns)
        .set({
            status: "running",
            startedAt: now,
            updatedAt: now,
        })
        .where(and(eq(aiRuns.id, runToClaim.id), eq(aiRuns.status, "queued")))
        .returning();

    if (!claimedRun) {
        const [current] = await db
            .select()
            .from(aiRuns)
            .where(eq(aiRuns.id, runToClaim.id));
        return current ?? runToClaim;
    }

    void executeRunLoop({
        runId: claimedRun.id,
        conversationId: params.conversationId,
        userId: params.userId,
        userJwt: params.userJwt,
        providerName: claimedRun.provider,
        model: claimedRun.model,
    });

    return claimedRun;
}

export async function confirmPendingActionService(params: {
    pendingActionId: string;
    conversationId: string;
    userId: string;
    userJwt: string;
    decision: "approved" | "rejected";
}) {
    const { action, toolCall, run } = await decidePendingAction({
        pendingActionId: params.pendingActionId,
        conversationId: params.conversationId,
        userId: params.userId,
        decision: params.decision,
    });

    if (params.decision === "rejected") {
        const now = new Date();
        await db
            .update(aiToolCalls)
            .set({ status: "cancelled", completedAt: now })
            .where(eq(aiToolCalls.id, toolCall.id));

        const [cancelMsg] = await db
            .insert(aiMessages)
            .values({
                conversationId: params.conversationId,
                role: "assistant",
                content: `Cancelled ${toolCall.toolName} as requested.`,
            })
            .returning();

        await db
            .update(aiRuns)
            .set({
                status: "cancelled",
                assistantMessageId: cancelMsg.id,
                finishedAt: now,
                updatedAt: now,
            })
            .where(eq(aiRuns.id, run.id));

        emitRunEvent(run.id, "run_cancelled", {
            pendingActionId: action.id,
            toolCallId: toolCall.id,
            toolName: toolCall.toolName,
            assistantMessageId: cancelMsg.id,
        });

        return { status: "cancelled", runId: run.id, pendingActionId: action.id };
    }

    const [claimedRun] = await db
        .update(aiRuns)
        .set({ status: "running", updatedAt: new Date() })
        .where(
            and(eq(aiRuns.id, run.id), eq(aiRuns.status, "awaiting_approval")),
        )
        .returning();

    if (!claimedRun) {
        throw new ConflictError("Run is no longer awaiting approval");
    }

    void (async () => {
        const mcpClient = new CertJsMcpClient(params.userJwt);
        try {
            try {
                const executed = await executeStoredToolCall({
                    toolCallId: toolCall.id,
                    toolName: toolCall.toolName,
                    arguments: toolCall.arguments,
                    mcpClient,
                });

                emitRunEvent(run.id, "tool_result", {
                    toolCallId: toolCall.id,
                    toolName: toolCall.toolName,
                    status: executed.isError ? "failed" : "succeeded",
                    result: executed.isError ? undefined : executed.output,
                    error: executed.isError ? executed.output : undefined,
                });
            } finally {
                await mcpClient.close().catch(() => undefined);
            }

            await executeRunLoop({
                runId: claimedRun.id,
                conversationId: params.conversationId,
                userId: params.userId,
                userJwt: params.userJwt,
                providerName: claimedRun.provider,
                model: claimedRun.model,
            });
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            const finishedAt = new Date();
            await db
                .update(aiRuns)
                .set({
                    status: "failed",
                    errorCode: "RUN_RESUME_ERROR",
                    errorMessage: message,
                    finishedAt,
                    updatedAt: finishedAt,
                })
                .where(eq(aiRuns.id, claimedRun.id));

            emitRunEvent(claimedRun.id, "run_failed", {
                errorCode: "RUN_RESUME_ERROR",
                errorMessage: message,
            });
        }
    })();

    return { status: "running", runId: run.id, pendingActionId: action.id };
}
