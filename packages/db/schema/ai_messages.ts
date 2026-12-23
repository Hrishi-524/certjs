import { pgTable, uuid, text, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { aiConversations } from "./ai_conversations";
import { aiMessageRoleEnum } from "./enum";

export const aiMessages = pgTable(
    "ai_messages",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        conversationId: uuid("conversation_id")
            .notNull()
            .references(() => aiConversations.id, { onDelete: "cascade" }),
        role: aiMessageRoleEnum("role").notNull(),
        content: text("content").notNull(),
        metadata: jsonb("metadata").$type<Record<string, unknown>>(),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        index("ai_messages_conversation_created_idx").on(
            table.conversationId,
            table.createdAt,
        ),
    ],
);
