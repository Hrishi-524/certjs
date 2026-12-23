import { z } from "zod"

export const JobIdParamSchema = z.object({
    jobId: z.uuid()
});

const DeliveryContentSchema = z.object({
    sender: z.string().nullable(),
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
    content: DeliveryContentSchema.nullable(),
});

export const JobSemanticsSchema = z.object({
    deliveries: z.array(DeliverySchema),
    identification: z.object({
        fields: z.array(z.string()),
        separator: z.string().default(" "),
        case: z.enum(["lower", "upper", "preserve"]).default("preserve"),
        collision: z.enum(["prefix", "suffix"]).default("suffix"),
        docId: z.boolean().default(false),
    }),
    dashboardPersistence: z.boolean().default(false),
});

export const CreateJobSchema = z
    .object({
        templateId: z.uuid(),
        idempotencyKey: z.string(),
        recipients: z
            .array(z.record(z.string(), z.union([z.string(), z.number()])))
            .min(1)
            .optional(),
        datasetRef: z.string().min(1).optional(),
        semantics: JobSemanticsSchema,
    })
    .refine(
        (data) => Boolean(data.recipients?.length) || Boolean(data.datasetRef),
        {
            message: "Either recipients or datasetRef must be provided",
        },
    );


export const playgroundPreviewSchema = z.object({
    templateId: z.uuid(),
    recipient: z.record(z.string(),z.union([z.string(),z.number()]))
});