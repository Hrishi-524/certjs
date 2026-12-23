import type { Request, Response } from "express";
import { BadRequestError, UnauthorizedError } from "#app/middleware/express-errors";
import {
    AnalyzeTemplateSchema,
    ConfirmActionSchema,
    ConversationIdParamSchema,
    CreateAiTemplateSchema,
    CreateConversationSchema,
    RenameConversationSchema,
    RunIdParamSchema,
    StartRunSchema,
    ValidateDatasetSchema,
} from "#app/schema/ai.schema";
import {
    analyzeAiTemplateService,
    createAiTemplateFromFileService,
    createConversationService,
    getConversationService,
    getRunSnapshotService,
    listConversationsService,
    renameConversationService,
    validateAiDatasetService,
} from "#app/services/ai/ai.service";
import {
    classifyDatasetReview,
    parseTabularUpload,
} from "#app/services/ai/dataset-classifier";
import { storeDatasetInRedis } from "#app/services/ai/dataset-store";
import { storeImageFileInRedis } from "#app/services/ai/file-store";
import {
    confirmPendingActionService,
    getBufferedRunEvents,
    startOrResumeRunService,
    subscribeToRun,
    type RunStreamEvent,
} from "#app/services/ai/orchestrator/run-manager";

function extractBearerToken(req: Request): string {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        throw new UnauthorizedError("Missing authorization header");
    }
    const [scheme, token] = authHeader.split(" ");
    if (scheme !== "Bearer" || !token) {
        throw new UnauthorizedError("Invalid authorization header");
    }
    return token;
}

function writeSseEvent(
    res: Response,
    eventName: string,
    data: unknown,
    id?: number,
) {
    if (res.writableEnded) return;
    if (id !== undefined) {
        res.write(`id: ${id}\n`);
    }
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
}

// creates conversation: with initial user prompt
export async function createConversation(req: Request, res: Response) {
    const body = CreateConversationSchema.parse(req.body);
    const result = await createConversationService({
        userId: req.user.id,
        prompt: body.prompt,
        provider: body.provider,
        model: body.model,
        attachments: body.attachments,
    });

    return res.status(201).json(result);
}

// Lists all conversations
export async function listConversations(req: Request, res: Response) {
    const conversations = await listConversationsService(req.user.id);
    return res.status(200).json({ conversations });
}

// Get conversation by id
export async function getConversation(req: Request, res: Response) {
    const { id } = ConversationIdParamSchema.parse(req.params);
    const data = await getConversationService(id, req.user.id);
    return res.status(200).json(data);
}

export async function renameConversation(req: Request, res: Response) {
    const { id } = ConversationIdParamSchema.parse(req.params);
    const body = RenameConversationSchema.parse(req.body);
    const conversation = await renameConversationService(
        id,
        req.user.id,
        body.title,
    );
    return res.status(200).json({ conversation });
}

export async function startRun(req: Request, res: Response) {
    const { id } = ConversationIdParamSchema.parse(req.params);
    const body = StartRunSchema.parse(req.body ?? {});
    const userJwt = extractBearerToken(req);

    const run = await startOrResumeRunService({
        conversationId: id,
        userId: req.user.id,
        userJwt,
        prompt: body.prompt,
        provider: body.provider,
        model: body.model,
        attachments: body.attachments,
    });

    return res.status(200).json({ run });
}

export async function streamRunEvents(req: Request, res: Response) {
    const { runId } = RunIdParamSchema.parse(req.params);

    const afterSeqHeader = req.header("Last-Event-ID");
    const afterSeqQuery =
        typeof req.query.afterSeq === "string" ? req.query.afterSeq : undefined;
    const afterSeq = Number(afterSeqHeader ?? afterSeqQuery ?? 0) || 0;

    // Subscribe before reading DB snapshot so no terminal or mid-flight events are missed
    let ready = false;
    const pendingLiveEvents: RunStreamEvent[] = [];
    let lastSentSeq = afterSeq;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const terminalEventTypes = new Set([
        "run_completed",
        "run_failed",
        "run_cancelled",
        "confirmation_required",
    ]);

    function cleanup() {
        if (closed) return;
        closed = true;
        if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
        }
        unsubscribe();
    }

    const unsubscribe = subscribeToRun(runId, (event: RunStreamEvent) => {
        if (!ready) {
            pendingLiveEvents.push(event);
            return;
        }
        if (event.seq <= lastSentSeq) return;
        lastSentSeq = event.seq;
        writeSseEvent(res, event.type, event, event.seq);

        if (terminalEventTypes.has(event.type)) {
            cleanup();
            if (!res.writableEnded) {
                res.end();
            }
        }
    });

    let snapshot;
    try {
        snapshot = await getRunSnapshotService(runId, req.user.id);
    } catch (error) {
        cleanup();
        throw error;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    writeSseEvent(res, "snapshot", snapshot);

    const buffered = getBufferedRunEvents(runId, afterSeq);
    const merged = [...buffered, ...pendingLiveEvents]
        .filter((event) => event.seq > lastSentSeq)
        .sort((a, b) => a.seq - b.seq);

    let sawTerminalEvent = false;
    for (const event of merged) {
        if (event.seq <= lastSentSeq) continue;
        lastSentSeq = event.seq;
        writeSseEvent(res, event.type, event, event.seq);
        if (terminalEventTypes.has(event.type)) {
            sawTerminalEvent = true;
        }
    }

    const terminalStatuses = new Set([
        "completed",
        "failed",
        "cancelled",
        "awaiting_approval",
    ]);
    if (sawTerminalEvent || terminalStatuses.has(snapshot.run.status)) {
        cleanup();
        if (!res.writableEnded) {
            res.end();
        }
        return;
    }

    ready = true;
    heartbeat = setInterval(() => {
        if (!res.writableEnded) {
            res.write(": keep-alive\n\n");
        }
    }, 15000);

    req.on("close", cleanup);
}

export async function confirmAction(req: Request, res: Response) {
    const { id } = ConversationIdParamSchema.parse(req.params);
    const body = ConfirmActionSchema.parse(req.body);
    const userJwt = extractBearerToken(req);

    const result = await confirmPendingActionService({
        pendingActionId: body.pendingActionId,
        conversationId: id,
        userId: req.user.id,
        userJwt,
        decision: body.decision,
    });

    return res.status(200).json(result);
}

export async function uploadAiDataset(req: Request, res: Response) {
    if (!req.file) {
        throw new BadRequestError("No file uploaded");
    }

    if (req.file.mimetype.startsWith("image/")) {
        const { fileRef, width, height, expiresInSeconds } =
            await storeImageFileInRedis({
                userId: req.user.id,
                filename: req.file.originalname,
                mimeType: req.file.mimetype,
                buffer: req.file.buffer,
            });

        return res.status(201).json({
            kind: "image",
            fileRef,
            filename: req.file.originalname,
            width,
            height,
            reviewState: "REVIEW",
            summary: {
                file_ref: fileRef,
                access_mode: "full_review",
                media_type: "image",
                filename: req.file.originalname,
                width,
                height,
            },
            expiresInSeconds,
        });
    }

    const prompt =
        typeof req.body?.prompt === "string" ? req.body.prompt : undefined;

    const { rows, columns, rowCount } = parseTabularUpload(
        req.file.buffer,
        req.file.originalname,
    );

    const { datasetRef, expiresInSeconds } = await storeDatasetInRedis({
        userId: req.user.id,
        filename: req.file.originalname,
        columns,
        rows,
    });

    const summary = classifyDatasetReview({
        datasetRef,
        filename: req.file.originalname,
        columns,
        rows,
        prompt,
    });

    return res.status(201).json({
        kind: "dataset",
        datasetRef,
        filename: req.file.originalname,
        rowCount,
        columns,
        reviewState: summary.review_state,
        summary,
        expiresInSeconds,
    });
}

export async function validateAiDataset(req: Request, res: Response) {
    const body = ValidateDatasetSchema.parse(req.body);
    const result = await validateAiDatasetService({
        userId: req.user.id,
        templateId: body.templateId,
        datasetRef: body.datasetRef,
        recipients: body.recipients,
        semantics: body.semantics,
    });

    return res.status(200).json(result);
}

export async function analyzeAiTemplate(req: Request, res: Response) {
    const body = AnalyzeTemplateSchema.parse(req.body);
    const result = await analyzeAiTemplateService({
        userId: req.user.id,
        fileRef: body.fileRef,
    });

    return res.status(200).json(result);
}

export async function createAiTemplate(req: Request, res: Response) {
    const body = CreateAiTemplateSchema.parse(req.body);
    const result = await createAiTemplateFromFileService({
        userId: req.user.id,
        fileRef: body.fileRef,
        name: body.name,
        activate: body.activate,
        placeholders: body.placeholders,
    });

    return res.status(201).json(result);
}
