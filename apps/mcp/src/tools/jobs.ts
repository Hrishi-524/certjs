import crypto from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { certjsFetch, formatToolError, formatToolSuccess } from "../api-client.js";

const DeliveryContentSchema = z.object({
    sender: z.string().nullable().default(null),
    subject: z.string(),
    body: z.string(),
    data: z
        .array(z.record(z.string(), z.union([z.string(), z.number()])))
        .optional(),
});

const DeliverySchema = z.object({
    channel: z.enum(["email", "webhook"]),
    scope: z.enum(["recipient", "batch"]),
    destination: z.array(z.string()).min(1),
    content: DeliveryContentSchema.nullable().default(null),
});

const IdentificationSchema = z.object({
    fields: z.array(z.string()).default([]),
    separator: z.string().default(" "),
    case: z.enum(["lower", "upper", "preserve"]).default("preserve"),
    collision: z.enum(["prefix", "suffix"]).default("suffix"),
    docId: z.boolean().default(false),
});

const SemanticsSchema = z.object({
    deliveries: z.array(DeliverySchema).default([]),
    identification: IdentificationSchema.default({
        fields: [],
        separator: " ",
        case: "preserve",
        collision: "suffix",
        docId: false,
    }),
    dashboardPersistence: z.boolean().default(true),
});

const CreateBatchJobInputSchema = z
    .object({
        templateId: z.string().uuid().describe("Template UUID to render"),
        idempotencyKey: z
            .string()
            .optional()
            .describe("Optional idempotency key; auto-generated if omitted"),
        recipients: z
            .array(z.record(z.string(), z.union([z.string(), z.number()])))
            .min(1)
            .optional()
            .describe("Inline array of recipient placeholder objects (for small batches)"),
        datasetRef: z
            .string()
            .min(1)
            .optional()
            .describe("Opaque Redis dataset_ref from an uploaded file (preferred for uploaded CSV/XLSX/JSON)"),
        semantics: SemanticsSchema.default({
            deliveries: [],
            identification: {
                fields: [],
                separator: " ",
                case: "preserve",
                collision: "suffix",
                docId: false,
            },
            dashboardPersistence: true,
        }),
    })
    .refine((data) => Boolean(data.recipients?.length) || Boolean(data.datasetRef), {
        message: "Either recipients or datasetRef must be provided",
    });

const ValidateDataInputSchema = z
    .object({
        templateId: z.string().uuid().describe("Template UUID to validate against"),
        datasetRef: z
            .string()
            .min(1)
            .optional()
            .describe("Opaque Redis dataset_ref from an uploaded dataset"),
        recipients: z
            .array(z.record(z.string(), z.union([z.string(), z.number()])))
            .min(1)
            .optional()
            .describe("Optional inline recipients array"),
        semantics: SemanticsSchema.optional(),
    })
    .refine((data) => Boolean(data.datasetRef) || Boolean(data.recipients?.length), {
        message: "Either datasetRef or recipients must be provided",
    });

export function registerJobTools(server: McpServer): void {
    server.registerTool(
        "list_jobs",
        {
            title: "List Jobs",
            description: "List batch certificate jobs for the authenticated user.",
        },
        async (ctx) => {
            try {
                const jobs = await certjsFetch("/dashboard/jobs", {
                    authInfo: ctx.http?.authInfo,
                });
                return formatToolSuccess(jobs);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "validate_data",
        {
            title: "Validate Data",
            description:
                "Validate an uploaded datasetRef (or inline recipients) against a template's placeholders and optional delivery semantics before creating a batch job.",
            inputSchema: ValidateDataInputSchema,
        },
        async (input, ctx) => {
            try {
                const result = await certjsFetch("/dashboard/ai/validate-dataset", {
                    method: "POST",
                    body: input,
                    authInfo: ctx.http?.authInfo,
                });
                return formatToolSuccess(result);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "create_batch_job",
        {
            title: "Create Batch Job",
            description:
                "Create and enqueue a batch certificate generation job for a template using either datasetRef (preferred for uploaded files) or inline recipients.",
            inputSchema: CreateBatchJobInputSchema,
        },
        async (input, ctx) => {
            try {
                const payload = {
                    templateId: input.templateId,
                    idempotencyKey: input.idempotencyKey ?? crypto.randomUUID(),
                    ...(input.recipients ? { recipients: input.recipients } : {}),
                    ...(input.datasetRef ? { datasetRef: input.datasetRef } : {}),
                    semantics: input.semantics,
                };

                const result = await certjsFetch("/dashboard/jobs", {
                    method: "POST",
                    body: payload,
                    authInfo: ctx.http?.authInfo,
                });
                return formatToolSuccess(result);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "get_job_status",
        {
            title: "Get Job Status",
            description:
                "Get the status, progress counts, and downloadable ZIP URL (when available) for a batch job.",
            inputSchema: z.object({
                jobId: z.string().uuid().describe("Batch job UUID"),
            }),
        },
        async ({ jobId }, ctx) => {
            try {
                const status = await certjsFetch(`/dashboard/jobs/${jobId}`, {
                    authInfo: ctx.http?.authInfo,
                });
                return formatToolSuccess(status);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "retry_job",
        {
            title: "Retry Job",
            description:
                "Retry failed documents in an existing batch certificate job.",
            inputSchema: z.object({
                jobId: z.string().uuid().describe("Batch job UUID"),
            }),
        },
        async ({ jobId }, ctx) => {
            try {
                const result = await certjsFetch(`/dashboard/jobs/${jobId}/retry`, {
                    method: "POST",
                    authInfo: ctx.http?.authInfo,
                });
                return formatToolSuccess(result);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );
}
