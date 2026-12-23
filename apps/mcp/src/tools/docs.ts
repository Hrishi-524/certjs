import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatToolSuccess } from "../api-client.js";

const WORKFLOW_DOCS = {
    overview:
        "CertJS generates personalized PNG certificates from a base template image + placeholder coordinates, uploads artifacts to S3, and delivers them via email, webhook, or ZIP archive.",
    workflows: {
        template_setup: [
            "Upload a base certificate template image (PNG/JPG) via dashboard or API.",
            "Define placeholders with x, y, width, fontSize, fontFamily, color, align (left|center|right), and overflow strategy (shrink|ellipsis|wrap).",
            "Activate the template before running batch jobs.",
        ],
        batch_execution_and_delivery: {
            channels: ["email", "webhook"],
            scopes: {
                recipient:
                    "Streaming delivery: each rendered certificate is immediately dispatched to the recipient's email or webhook without waiting for the full batch.",
                batch: "Waits for all certificates in the batch to render, builds a ZIP archive, and delivers the batch artifact/presigned URL.",
            },
            zip_rule:
                "needsZip = semantics.dashboardPersistence || semantics.deliveries.some(d => d.scope === 'batch')",
            file_naming:
                "semantics.identification configures fields, separator, case (lower|upper|preserve), collision (prefix|suffix for ZIPs), and docId.",
        },
        webhooks: {
            events: ["certificate.generated", "batch.completed"],
            headers: ["X-Certjs-Signature (HMAC-SHA256 of `${timestamp}.${body}`)", "X-Certjs-Timestamp"],
        },
        retries:
            "Failed documents in a batch can be retried via POST /dashboard/jobs/:jobId/retry (or retry_job MCP tool), up to maxRetries.",
    },
};

const API_DOCS = {
    baseUrl: "/api",
    authentication: {
        dashboard: "Authorization: Bearer <jwt> (used by dashboard & MCP)",
        developer_v1: "X-Api-Key: <api_key> (used by /api/v1/* programmatic integrations)",
        public: "No auth required for /api/public/*",
    },
    endpoints: {
        templates: [
            "GET /dashboard/templates — List user templates",
            "GET /dashboard/templates/:templateId — Get template metadata",
            "GET /dashboard/templates/:templateId/placeholders — Get template placeholder definitions",
            "POST /dashboard/templates — Multipart upload ('template' file)",
        ],
        jobs: [
            "POST /dashboard/jobs — Create batch job ({ templateId, idempotencyKey, recipients, semantics })",
            "GET /dashboard/jobs — List batch jobs",
            "GET /dashboard/jobs/:jobId — Get job status, counts, needsZip, semantics, presignedZipUrl",
            "GET /dashboard/jobs/:jobId/documents — List documents in a job",
            "GET /dashboard/jobs/:jobId/download — Get presigned ZIP URL",
            "POST /dashboard/jobs/:jobId/retry — Retry failed documents",
        ],
        documents: [
            "GET /dashboard/documents/:documentId — Get document details and presignedUrl",
            "GET /dashboard/documents/:documentId/download — Get presigned download URL",
        ],
        public: [
            "GET /public/certificates/:verifyToken — Verify certificate authenticity publicly",
        ],
    },
    semanticsSchema: {
        deliveries: [
            {
                channel: "email | webhook",
                scope: "recipient | batch",
                destination: ["field_or_address"],
                content: "{ sender, subject, body } | null",
            },
        ],
        identification: {
            fields: ["name"],
            separator: " ",
            case: "lower | upper | preserve",
            collision: "prefix | suffix",
            docId: false,
        },
        dashboardPersistence: "boolean (true for dashboard jobs, false for API/SDK)",
    },
};

export function registerDocsTools(server: McpServer): void {
    server.registerTool(
        "get_certjs_workflows",
        {
            title: "Get CertJS Workflows",
            description:
                "Retrieve structured documentation on CertJS workflows (templates, placeholders, recipient vs. batch delivery, ZIP rules, webhooks, and retries).",
            inputSchema: z.object({
                topic: z
                    .enum(["all", "template_setup", "batch_execution_and_delivery", "webhooks", "retries"])
                    .optional()
                    .describe("Optional workflow topic filter"),
            }),
        },
        async ({ topic }) => {
            if (!topic || topic === "all") {
                return formatToolSuccess(WORKFLOW_DOCS);
            }
            return formatToolSuccess({
                topic,
                details: WORKFLOW_DOCS.workflows[topic],
            });
        },
    );

    server.registerTool(
        "get_api_documentation",
        {
            title: "Get API Documentation",
            description:
                "Retrieve CertJS REST API reference (authentication, endpoints, and semantics schema) for guiding integrations and troubleshooting.",
            inputSchema: z.object({
                section: z
                    .enum(["all", "authentication", "endpoints", "semanticsSchema"])
                    .optional()
                    .describe("Optional API documentation section"),
            }),
        },
        async ({ section }) => {
            if (!section || section === "all") {
                return formatToolSuccess(API_DOCS);
            }
            return formatToolSuccess({
                section,
                details: API_DOCS[section],
            });
        },
    );
}
