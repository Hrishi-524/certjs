import { pgTable, uuid, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import { aiToolCalls } from "./ai_tool_calls";
import { users } from "./users";
import { aiPendingActionStatusEnum } from "./enum";

export const aiPendingActions = pgTable(
    "ai_pending_actions",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        toolCallId: uuid("tool_call_id")
            .notNull()
            .references(() => aiToolCalls.id, { onDelete: "cascade" })
            .unique(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        confirmation: jsonb("confirmation")
            .$type<Record<string, unknown>>()
            .notNull(),
        status: aiPendingActionStatusEnum("status").notNull().default("pending"),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        decidedAt: timestamp("decided_at", { withTimezone: true }),
        decidedBy: uuid("decided_by").references(() => users.id, {
            onDelete: "set null",
        }),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        index("ai_pending_actions_user_status_idx").on(table.userId, table.status),
    ],
);
