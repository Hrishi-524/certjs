import { and, eq, gt } from "drizzle-orm";
import { db } from "@certjs/db";
import { aiPendingActions, aiRuns, aiToolCalls } from "@certjs/db/schema";
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from "#app/middleware/express-errors";

const AUTO_APPROVED_TOOLS = new Set([
    "list_templates",
    "get_template",
    "list_jobs",
    "get_job_status",
    "get_document",
    "download_document",
    "get_certjs_workflows",
    "get_api_documentation",
    "validate_data",
    "analyze_template_placeholders",
    "ping",
    "whoami",
]);

const APPROVAL_TTL_MS = 15 * 60 * 1000;

export function isToolApprovalRequired(toolName: string): boolean {
    return !AUTO_APPROVED_TOOLS.has(toolName);
}

export function buildConfirmationSummary(
    toolName: string,
    args: Record<string, unknown>,
): Record<string, unknown> {
    if (toolName === "create_batch_job") {
        const recipients = Array.isArray(args.recipients) ? args.recipients : [];
        const datasetRef =
            typeof args.datasetRef === "string" && args.datasetRef.length > 0
                ? args.datasetRef
                : null;
        const semantics =
            typeof args.semantics === "object" && args.semantics !== null
                ? (args.semantics as Record<string, unknown>)
                : {};
        const deliveries = Array.isArray(semantics.deliveries)
            ? semantics.deliveries
            : [];

        return {
            toolName,
            title: "Create Batch Certificate Job",
            description: datasetRef
                ? `Generate certificates using uploaded dataset (${datasetRef}) and trigger configured deliveries.`
                : `Generate ${recipients.length} certificate(s) and trigger configured deliveries.`,
            details: {
                templateId: args.templateId ?? null,
                ...(datasetRef
                    ? { datasetRef }
                    : { recipientCount: recipients.length }),
                deliveryCount: deliveries.length,
                dashboardPersistence: semantics.dashboardPersistence ?? true,
            },
        };
    }

    if (toolName === "retry_job") {
        return {
            toolName,
            title: "Retry Failed Documents",
            description: "Re-enqueue failed documents for processing.",
            details: {
                jobId: args.jobId ?? null,
            },
        };
    }

    if (toolName === "upload_template") {
        const placeholdersList = Array.isArray(args.placeholders)
            ? args.placeholders
            : [];
        const placeholderKeys = placeholdersList
            .map((p) =>
                typeof p === "object" && p !== null && "key" in p
                    ? String((p as { key?: unknown }).key ?? "")
                    : "",
            )
            .filter(Boolean);

        return {
            toolName,
            title: "Create Certificate Template",
            description: `Upload template "${String(args.name ?? "Untitled")}" with ${placeholdersList.length} placeholder(s).`,
            details: {
                name: args.name ?? null,
                fileRef: args.fileRef ?? null,
                activate: args.activate ?? true,
                placeholderCount: placeholdersList.length,
                placeholderKeys,
            },
        };
    }

    return {
        toolName,
        title: `Execute ${toolName}`,
        description: "This operation requires your confirmation before running.",
        details: args,
    };
}

export async function createPendingAction(params: {
    toolCallId: string;
    userId: string;
    toolName: string;
    arguments: Record<string, unknown>;
}) {
    const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);
    const confirmation = buildConfirmationSummary(params.toolName, params.arguments);

    const [pendingAction] = await db
        .insert(aiPendingActions)
        .values({
            toolCallId: params.toolCallId,
            userId: params.userId,
            confirmation,
            status: "pending",
            expiresAt,
        })
        .returning();

    return pendingAction;
}

export async function decidePendingAction(params: {
    pendingActionId: string;
    conversationId: string;
    userId: string;
    decision: "approved" | "rejected";
}) {
    const [existing] = await db
        .select({
            action: aiPendingActions,
            toolCall: aiToolCalls,
            run: aiRuns,
        })
        .from(aiPendingActions)
        .innerJoin(aiToolCalls, eq(aiPendingActions.toolCallId, aiToolCalls.id))
        .innerJoin(aiRuns, eq(aiToolCalls.runId, aiRuns.id))
        .where(
            and(
                eq(aiPendingActions.id, params.pendingActionId),
                eq(aiPendingActions.userId, params.userId),
                eq(aiRuns.conversationId, params.conversationId),
            ),
        );

    if (!existing) {
        throw new NotFoundError("Pending action not found");
    }

    if (existing.action.status !== "pending") {
        throw new ConflictError(
            `Pending action has already been ${existing.action.status}`,
        );
    }

    const now = new Date();
    if (existing.action.expiresAt <= now) {
        await db
            .update(aiPendingActions)
            .set({ status: "expired" })
            .where(
                and(
                    eq(aiPendingActions.id, existing.action.id),
                    eq(aiPendingActions.status, "pending"),
                ),
            );
        throw new BadRequestError("Pending action has expired");
    }

    const [updatedAction] = await db
        .update(aiPendingActions)
        .set({
            status: params.decision,
            decidedAt: now,
            decidedBy: params.userId,
        })
        .where(
            and(
                eq(aiPendingActions.id, existing.action.id),
                eq(aiPendingActions.userId, params.userId),
                eq(aiPendingActions.status, "pending"),
                gt(aiPendingActions.expiresAt, now),
            ),
        )
        .returning();

    if (!updatedAction) {
        throw new ConflictError("Pending action could not be claimed");
    }

    return {
        action: updatedAction,
        toolCall: existing.toolCall,
        run: existing.run,
    };
}
