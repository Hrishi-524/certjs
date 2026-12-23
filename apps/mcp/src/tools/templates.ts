import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { certjsFetch, formatToolError, formatToolSuccess } from "../api-client.js";

export function registerTemplateTools(server: McpServer): void {
    server.registerTool(
        "list_templates",
        {
            title: "List Templates",
            description: "List certificate templates owned by the authenticated user.",
        },
        async (ctx) => {
            try {
                const templates = await certjsFetch("/dashboard/templates", {
                    authInfo: ctx.http?.authInfo,
                });
                return formatToolSuccess(templates);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "get_template",
        {
            title: "Get Template",
            description:
                "Fetch a certificate template and its placeholder fields by templateId. Use this before creating a batch job to inspect required recipient keys.",
            inputSchema: z.object({
                templateId: z.string().uuid().describe("Template UUID"),
            }),
        },
        async ({ templateId }, ctx) => {
            try {
                const [template, placeholders] = await Promise.all([
                    certjsFetch(`/dashboard/templates/${templateId}`, {
                        authInfo: ctx.http?.authInfo,
                    }),
                    certjsFetch(`/dashboard/templates/${templateId}/placeholders`, {
                        authInfo: ctx.http?.authInfo,
                    }),
                ]);

                return formatToolSuccess({ template, placeholders });
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "analyze_template_placeholders",
        {
            title: "Analyze Template Placeholders",
            description:
                "Inspect an uploaded certificate template image (by fileRef) using Vision AI to detect candidate placeholder keys, pixel coordinates, font sizes, and alignment.",
            inputSchema: z.object({
                fileRef: z
                    .string()
                    .min(1)
                    .describe("Opaque file_ref from an uploaded template image"),
            }),
        },
        async ({ fileRef }, ctx) => {
            try {
                const analysis = await certjsFetch(
                    "/dashboard/ai/analyze-template",
                    {
                        method: "POST",
                        body: { fileRef },
                        authInfo: ctx.http?.authInfo,
                    },
                );
                return formatToolSuccess(analysis);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "upload_template",
        {
            title: "Upload Template",
            description:
                "Create and activate a new certificate template in CertJS from an uploaded image fileRef along with its configured placeholders.",
            inputSchema: z.object({
                fileRef: z
                    .string()
                    .min(1)
                    .describe("Opaque file_ref from an uploaded template image"),
                name: z
                    .string()
                    .trim()
                    .min(1)
                    .max(200)
                    .describe("Human-readable template name"),
                activate: z
                    .boolean()
                    .default(true)
                    .describe("Whether to activate the template immediately"),
                placeholders: z
                    .array(
                        z.object({
                            name: z.string().trim().min(1),
                            key: z.string().trim().min(1),
                            x: z.number().nonnegative(),
                            y: z.number().nonnegative(),
                            width: z.number().nonnegative(),
                            height: z.number().positive(),
                            strategy: z
                                .enum(["shrink", "ellipsis", "wrap"])
                                .default("shrink"),
                            align: z
                                .enum(["left", "center", "right"])
                                .default("center"),
                            fontSize: z.number().int().positive(),
                            fontColor: z.string().trim().min(1),
                            fontFamily: z.string().trim().min(1),
                            minFontSize: z.number().int().positive().optional(),
                        }),
                    )
                    .default([]),
            }),
        },
        async (input, ctx) => {
            try {
                const created = await certjsFetch(
                    "/dashboard/ai/create-template",
                    {
                        method: "POST",
                        body: input,
                        authInfo: ctx.http?.authInfo,
                    },
                );
                return formatToolSuccess(created);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );
}
