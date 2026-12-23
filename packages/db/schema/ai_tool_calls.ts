import {
    pgTable,
    uuid,
    integer,
    varchar,
    jsonb,
    boolean,
    timestamp,
    unique,
    index,
} from "drizzle-orm/pg-core";
import { aiRuns } from "./ai_runs";
import { aiToolStatusEnum } from "./enum";

export const aiToolCalls = pgTable(
    "ai_tool_calls",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        runId: uuid("run_id")
            .notNull()
            .references(() => aiRuns.id, { onDelete: "cascade" }),
        sequence: integer("sequence").notNull(),
        toolName: varchar("tool_name", { length: 150 }).notNull(),
        arguments: jsonb("arguments").$type<Record<string, unknown>>().notNull(),
        result: jsonb("result").$type<unknown>(),
        status: aiToolStatusEnum("status").notNull().default("pending"),
        approvalRequired: boolean("approval_required").notNull().default(false),
        providerCallId: varchar("provider_call_id", { length: 150 }),
        thoughtSignature: varchar("thought_signature", { length: 2000 }),
        error: jsonb("error").$type<Record<string, unknown>>(),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
        completedAt: timestamp("completed_at", { withTimezone: true }),
    },
    (table) => [
        unique("ai_tool_calls_run_sequence_unique").on(table.runId, table.sequence),
        index("ai_tool_calls_run_id_idx").on(table.runId),
    ],
);
