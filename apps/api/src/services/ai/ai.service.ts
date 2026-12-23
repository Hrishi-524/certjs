import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@certjs/db";
import {
    aiConversations,
    aiMessages,
    aiPendingActions,
    aiRuns,
    aiToolCalls,
    placeholders,
    templates,
} from "@certjs/db/schema";
import {
    BadRequestError,
    ForbiddenError,
    NotFoundError,
} from "#app/middleware/express-errors";
import type { AiAttachmentInput } from "#app/schema/ai.schema";
import type { Semantics } from "#app/types/jobs-types";
import { validate } from "#app/services/jobs/validate.service";
import { uploadTemplateImage } from "#app/services/templates/storage.service";
import {
    activateTemplateService,
    createTemplate,
} from "#app/services/templates/templates.service";
import { syncPlaceholdersService } from "#app/services/placeholders/placeholders.service";
import type { CreatePlaceholdersInput } from "#app/schema/placeholders.schema";
import crypto from "node:crypto";
import { getDatasetForUser } from "./dataset-store.js";
import { getImageFileForUser } from "./file-store.js";
import { analyzeTemplateImageWithVision } from "./template-analyzer.js";

function deriveConversationTitle(prompt: string): string {
    const normalized = prompt.replace(/\s+/g, " ").trim();
    if (normalized.length <= 80) return normalized;
    return `${normalized.slice(0, 77)}...`;
}

export async function createConversationService(params: {
    userId: string;
    prompt: string;
    provider?: string;
    model?: string;
    attachments?: AiAttachmentInput[];
}) {
    const provider = params.provider ?? "gemini";
    const model = params.model ?? process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

    return db.transaction(async (tx) => {
        const [conversation] = await tx
            .insert(aiConversations)
            .values({
                userId: params.userId,
                title: deriveConversationTitle(params.prompt),
            })
            .returning();

        const [userMessage] = await tx
            .insert(aiMessages)
            .values({
                conversationId: conversation.id,
                role: "user",
                content: params.prompt,
                metadata:
                    params.attachments && params.attachments.length > 0
                        ? { attachments: params.attachments }
                        : null,
            })
            .returning();

        const [run] = await tx
            .insert(aiRuns)
            .values({
                conversationId: conversation.id,
                userMessageId: userMessage.id,
                status: "queued",
                provider,
                model,
            })
            .returning();

        return {
            conversation,
            userMessage,
            run,
        };
    });
}

export async function listConversationsService(userId: string) {
    return db
        .select()
        .from(aiConversations)
        .where(
            and(
                eq(aiConversations.userId, userId),
                isNull(aiConversations.archivedAt),
            ),
        )
        .orderBy(desc(aiConversations.updatedAt));
}

export async function renameConversationService(
    conversationId: string,
    userId: string,
    title: string,
) {
    const [updated] = await db
        .update(aiConversations)
        .set({
            title,
            updatedAt: new Date(),
        })
        .where(
            and(
                eq(aiConversations.id, conversationId),
                eq(aiConversations.userId, userId),
            ),
        )
        .returning();

    if (!updated) {
        throw new NotFoundError("Conversation not found");
    }

    return updated;
}

export async function getConversationService(
    conversationId: string,
    userId: string,
) {
    const [conversation] = await db
        .select()
        .from(aiConversations)
        .where(
            and(
                eq(aiConversations.id, conversationId),
                eq(aiConversations.userId, userId),
            ),
        );

    if (!conversation) {
        throw new NotFoundError("Conversation not found");
    }

    const messages = await db
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.conversationId, conversationId))
        .orderBy(asc(aiMessages.createdAt));

    const runs = await db
        .select()
        .from(aiRuns)
        .where(eq(aiRuns.conversationId, conversationId))
        .orderBy(asc(aiRuns.createdAt));

    const runIds = runs.map((r) => r.id);
    const toolCalls =
        runIds.length > 0
            ? await db
                  .select()
                  .from(aiToolCalls)
                  .where(inArray(aiToolCalls.runId, runIds))
                  .orderBy(asc(aiToolCalls.sequence))
            : [];

    const toolCallIds = toolCalls.map((tc) => tc.id);
    const pendingActions =
        toolCallIds.length > 0
            ? await db
                  .select()
                  .from(aiPendingActions)
                  .where(inArray(aiPendingActions.toolCallId, toolCallIds))
            : [];

    return {
        conversation,
        messages,
        runs,
        toolCalls,
        pendingActions,
    };
}

export async function getRunSnapshotService(runId: string, userId: string) {
    const [row] = await db
        .select({
            run: aiRuns,
        })
        .from(aiRuns)
        .innerJoin(aiConversations, eq(aiRuns.conversationId, aiConversations.id))
        .where(and(eq(aiRuns.id, runId), eq(aiConversations.userId, userId)));

    if (!row) {
        throw new NotFoundError("Run not found");
    }

    const toolCalls = await db
        .select()
        .from(aiToolCalls)
        .where(eq(aiToolCalls.runId, runId))
        .orderBy(asc(aiToolCalls.sequence));

    const toolCallIds = toolCalls.map((tc) => tc.id);
    const pendingActions =
        toolCallIds.length > 0
            ? await db
                  .select()
                  .from(aiPendingActions)
                  .where(inArray(aiPendingActions.toolCallId, toolCallIds))
            : [];

    const assistantMessage = row.run.assistantMessageId
        ? (
              await db
                  .select()
                  .from(aiMessages)
                  .where(eq(aiMessages.id, row.run.assistantMessageId))
          )[0] ?? null
        : null;

    return {
        run: row.run,
        toolCalls,
        pendingActions,
        assistantMessage,
    };
}

export async function validateAiDatasetService(params: {
    userId: string;
    templateId: string;
    datasetRef?: string;
    recipients?: Array<Record<string, string | number>>;
    semantics?: Semantics;
}) {
    const [template] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, params.templateId));

    if (!template) {
        throw new NotFoundError("Template not found");
    }

    if (template.userId !== params.userId) {
        throw new ForbiddenError("You do not own this template");
    }

    const rows =
        params.recipients && params.recipients.length > 0
            ? params.recipients
            : params.datasetRef
              ? (await getDatasetForUser(params.datasetRef, params.userId)).rows
              : [];

    if (rows.length === 0) {
        throw new BadRequestError("No recipients provided for validation");
    }

    const templatePlaceholders = await db
        .select()
        .from(placeholders)
        .where(eq(placeholders.templateId, template.id));

    const semantics: Semantics = params.semantics ?? {
        deliveries: [],
        identification: {
            fields: [],
            separator: " ",
            case: "preserve",
            collision: "suffix",
            docId: false,
        },
        dashboardPersistence: true,
    };

    const result = validate(rows, semantics, templatePlaceholders);
    const warnings = [
        ...result.structure.missingEntry,
        ...result.information.placeholder.emptyValues,
        ...result.information.delivery.invalidEmails,
        ...result.information.delivery.invalidWebhookUrls,
        ...result.information.delivery.missingTemplateVariables,
        ...result.information.identification.duplicateIdentifiers,
    ];

    return {
        valid: result.sanitizedData.length > 0 && result.structure.missingFields.length === 0,
        totalCount: rows.length,
        validCount: result.sanitizedData.length,
        invalidCount: rows.length - result.sanitizedData.length,
        foundFields: result.structure.foundFields,
        missingFields: result.structure.missingFields,
        extraFields: result.structure.extraFields,
        warningCount: warnings.length,
        sampleWarnings: warnings.slice(0, 10),
    };
}

export async function analyzeAiTemplateService(params: {
    userId: string;
    fileRef: string;
}) {
    const file = await getImageFileForUser(params.fileRef, params.userId);
    const analysis = await analyzeTemplateImageWithVision({
        buffer: file.buffer,
        mimeType: file.mimeType,
        width: file.width,
        height: file.height,
        filename: file.filename,
    });

    return {
        fileRef: params.fileRef,
        filename: file.filename,
        ...analysis,
    };
}

export async function createAiTemplateFromFileService(params: {
    userId: string;
    fileRef: string;
    name: string;
    activate?: boolean;
    placeholders?: CreatePlaceholdersInput;
}) {
    const file = await getImageFileForUser(params.fileRef, params.userId);
    const templateId = crypto.randomUUID();

    const { key } = await uploadTemplateImage(
        file.buffer,
        file.mimeType,
        params.userId,
        templateId,
    );

    const template = await createTemplate(
        templateId,
        key,
        params.userId,
        params.name,
        file.width,
        file.height,
    );

    let syncedPlaceholders: unknown[] = [];
    if (params.placeholders && params.placeholders.length > 0) {
        syncedPlaceholders = await syncPlaceholdersService(
            template.id,
            params.placeholders,
        );
    }

    let isActive = template.isActive;
    if (params.activate !== false) {
        await activateTemplateService(template.id, params.userId);
        isActive = true;
    }

    return {
        templateId: template.id,
        id: template.id,
        name: template.name,
        width: template.width,
        height: template.height,
        isActive,
        placeholders: syncedPlaceholders,
    };
}
