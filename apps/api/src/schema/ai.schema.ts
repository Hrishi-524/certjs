import { z } from "zod";
import { JobSemanticsSchema } from "./jobs.schema.js";
import { PlaceholderSchema } from "./placeholders.schema.js";

export const ConversationIdParamSchema = z.object({
    id: z.string().uuid(),
});

export const RunIdParamSchema = z.object({
    runId: z.string().uuid(),
});

export const AiAttachmentSchema = z.object({
    kind: z.enum(["dataset", "image"]).default("dataset"),
    datasetRef: z.string().min(1).optional(),
    fileRef: z.string().min(1).optional(),
    filename: z.string().min(1),
    rowCount: z.number().int().nonnegative().optional(),
    columns: z.array(z.string()).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    reviewState: z.enum(["NO_REVIEW", "PARTIAL_REVIEW", "REVIEW"]),
    summary: z.record(z.string(), z.unknown()),
});

export type AiAttachmentInput = z.infer<typeof AiAttachmentSchema>;

export const CreateConversationSchema = z.object({
    prompt: z.string().trim().min(1).max(10000),
    provider: z.enum(["gemini"]).default("gemini"),
    model: z.string().trim().min(1).max(100).optional(),
    attachments: z.array(AiAttachmentSchema).max(5).optional(),
});

export const RenameConversationSchema = z.object({
    title: z.string().trim().min(1).max(200),
});

export const StartRunSchema = z.object({
    prompt: z.string().trim().min(1).max(10000).optional(),
    provider: z.enum(["gemini"]).optional(),
    model: z.string().trim().min(1).max(100).optional(),
    attachments: z.array(AiAttachmentSchema).max(5).optional(),
});

export const ConfirmActionSchema = z.object({
    pendingActionId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
});

export const ValidateDatasetSchema = z
    .object({
        templateId: z.string().uuid(),
        datasetRef: z.string().min(1).optional(),
        recipients: z
            .array(z.record(z.string(), z.union([z.string(), z.number()])))
            .min(1)
            .optional(),
        semantics: JobSemanticsSchema.optional(),
    })
    .refine(
        (data) => Boolean(data.datasetRef) || Boolean(data.recipients?.length),
        {
            message: "Either datasetRef or recipients must be provided",
        },
    );

export const AnalyzeTemplateSchema = z.object({
    fileRef: z.string().min(1),
});

export const CreateAiTemplateSchema = z.object({
    fileRef: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    activate: z.boolean().default(true),
    placeholders: z.array(PlaceholderSchema).default([]),
});
