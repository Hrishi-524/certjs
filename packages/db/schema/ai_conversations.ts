import { pgTable, uuid, varchar, timestamp, index } from "drizzle-orm/pg-core";
import { users } from "./users";

export const aiConversations = pgTable(
    "ai_conversations",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        title: varchar("title", { length: 200 }),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
        archivedAt: timestamp("archived_at", { withTimezone: true }),
    },
    (table) => [
        index("ai_conversations_user_updated_idx").on(table.userId, table.updatedAt),
    ],
);
