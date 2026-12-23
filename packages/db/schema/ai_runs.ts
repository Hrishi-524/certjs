import { sql } from "drizzle-orm";
import {
    pgTable,
    uuid,
    varchar,
    text,
    timestamp,
    index,
    uniqueIndex,
} from "drizzle-orm/pg-core";
import { aiConversations } from "./ai_conversations";
import { aiMessages } from "./ai_messages";
import { aiRunStatusEnum } from "./enum";

export const aiRuns = pgTable(
    "ai_runs",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        conversationId: uuid("conversation_id")
            .notNull()
            .references(() => aiConversations.id, { onDelete: "cascade" }),
        userMessageId: uuid("user_message_id")
            .notNull()
            .references(() => aiMessages.id, { onDelete: "cascade" })
            .unique(),
        assistantMessageId: uuid("assistant_message_id").references(
            () => aiMessages.id,
            { onDelete: "set null" },
        ),
        status: aiRunStatusEnum("status").notNull().default("queued"),
        provider: varchar("provider", { length: 50 }).notNull(),
        model: varchar("model", { length: 100 }).notNull(),
        startedAt: timestamp("started_at", { withTimezone: true }),
        finishedAt: timestamp("finished_at", { withTimezone: true }),
        errorCode: varchar("error_code", { length: 100 }),
        errorMessage: text("error_message"),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex("ai_runs_active_conversation_unique")
            .on(table.conversationId)
            .where(sql`${table.status} IN ('queued', 'running', 'awaiting_approval')`),
        index("ai_runs_conversation_created_idx").on(
            table.conversationId,
            table.createdAt,
        ),
    ],
);
