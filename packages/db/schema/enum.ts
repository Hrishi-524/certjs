import { pgEnum } from "drizzle-orm/pg-core";

export const statusEnum = pgEnum("job_status", ["queued", "processing", "done", "failed"]);

export const oauthProviderEnum = pgEnum("oauth_provider", ["google"])

export const placeholderTypeEnum = pgEnum("placeholder_type", ["text", "image", "date", "number", "qr", "signature", "barcode", "url", "email"]);

export const jobTypeEnum = pgEnum("job_type", ["CERTIFICATE_BATCH"])

export const jobStatusEnum = pgEnum("job_status", ["pending", "processing", "completed", "failed", "zipping"])

export const placeholderStartergyEnum = pgEnum("placeholder_startergy", ["shrink", "ellipsis", "wrap"])

export const placeholderTextAlignEnum = pgEnum("placeholder_align", ["left", "center", "right"])

export const aiMessageRoleEnum = pgEnum("ai_message_role", ["user", "assistant", "system"])

export const aiRunStatusEnum = pgEnum("ai_run_status", ["queued", "running", "awaiting_approval", "completed", "failed", "cancelled"])

export const aiToolStatusEnum = pgEnum("ai_tool_status", ["pending", "awaiting_approval", "running", "succeeded", "failed", "cancelled"])

export const aiPendingActionStatusEnum = pgEnum("ai_pending_action_status", ["pending", "approved", "rejected", "expired"])