export type AiMessageRole = "user" | "assistant" | "system";

export type AiRunStatus =
    | "queued"
    | "running"
    | "awaiting_approval"
    | "completed"
    | "failed"
    | "cancelled";

export type AiToolStatus =
    | "pending"
    | "awaiting_approval"
    | "running"
    | "succeeded"
    | "failed"
    | "cancelled";

export type AiPendingActionStatus =
    | "pending"
    | "approved"
    | "rejected"
    | "expired";

export type AiConversation = {
    id: string;
    userId: string;
    title: string | null;
    createdAt: string;
    updatedAt: string;
    archivedAt: string | null;
};

export type AiDatasetAttachment = {
    kind?: "dataset" | "image";
    datasetRef?: string;
    fileRef?: string;
    filename: string;
    rowCount?: number;
    columns?: string[];
    width?: number;
    height?: number;
    reviewState: "NO_REVIEW" | "PARTIAL_REVIEW" | "REVIEW";
    summary: Record<string, unknown>;
};

export type AiMessage = {
    id: string;
    conversationId: string;
    role: AiMessageRole;
    content: string;
    metadata: {
        attachments?: AiDatasetAttachment[];
        [key: string]: unknown;
    } | null;
    createdAt: string;
};

export type AiRun = {
    id: string;
    conversationId: string;
    userMessageId: string;
    assistantMessageId: string | null;
    status: AiRunStatus;
    provider: string;
    model: string;
    startedAt: string | null;
    finishedAt: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    createdAt: string;
    updatedAt: string;
};

export type AiToolCall = {
    id: string;
    runId: string;
    sequence: number;
    toolName: string;
    arguments: Record<string, unknown>;
    result: unknown;
    status: AiToolStatus;
    approvalRequired: boolean;
    providerCallId: string | null;
    error: Record<string, unknown> | null;
    createdAt: string;
    completedAt: string | null;
};

export type AiConfirmationPayload = {
    toolName: string;
    title: string;
    description: string;
    details: Record<string, unknown>;
};

export type AiPendingAction = {
    id: string;
    toolCallId: string;
    userId: string;
    confirmation: AiConfirmationPayload;
    status: AiPendingActionStatus;
    expiresAt: string;
    decidedAt: string | null;
    decidedBy: string | null;
    createdAt: string;
};

export type CreateConversationResponse = {
    conversation: AiConversation;
    userMessage: AiMessage;
    run: AiRun;
};

export type GetConversationResponse = {
    conversation: AiConversation;
    messages: AiMessage[];
    runs: AiRun[];
    toolCalls: AiToolCall[];
    pendingActions: AiPendingAction[];
};

export type RunStreamEventPayload = {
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
