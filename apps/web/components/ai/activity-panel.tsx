"use client";

import { useState } from "react";
import {
    Alert02Icon,
    ArrowDown01Icon,
    CheckmarkCircle02Icon,
    Clock01Icon,
    Loading03Icon,
    ZapIcon,
} from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/shared/app-icon";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AiToolCall } from "@/types/ai.types";

const descriptions: Record<string, string> = {
    list_templates: "Checked available templates",
    get_template: "Inspected certificate template",
    create_batch_job: "Created certificate batch",
    list_jobs: "Checked recent batches",
    get_job_status: "Checked batch progress",
    retry_job: "Retried failed certificates",
    get_document: "Inspected certificate document",
    download_document: "Prepared certificate download",
    get_certjs_workflows: "Reviewed CertJS workflow docs",
    get_api_documentation: "Reviewed CertJS API docs",
    validate_data: "Validated recipient dataset",
    analyze_template_placeholders: "Analyzed template layout & placeholders",
    upload_template: "Created certificate template",
    ping: "Checked assistant connection",
    whoami: "Verified account access",
};

function labelFor(toolName: string) {
    return descriptions[toolName] ?? "Completed assistant operation";
}

function statusIcon(status: AiToolCall["status"]) {
    if (status === "succeeded") return CheckmarkCircle02Icon;
    if (status === "failed" || status === "cancelled") return Alert02Icon;
    if (status === "awaiting_approval") return Clock01Icon;
    return Loading03Icon;
}

function statusColor(status: AiToolCall["status"]) {
    if (status === "succeeded") return "text-emerald-600 dark:text-emerald-400";
    if (status === "failed") return "text-destructive";
    if (status === "awaiting_approval") return "text-amber-600 dark:text-amber-400";
    if (status === "cancelled") return "text-muted-foreground";
    return "text-primary animate-spin";
}

export function ActivityPanel({ toolCalls }: { toolCalls: AiToolCall[] }) {
    const [open, setOpen] = useState(false);

    if (toolCalls.length === 0) return null;

    const active = toolCalls.some((tool) =>
        ["pending", "running", "awaiting_approval"].includes(tool.status),
    );
    const completedCount = toolCalls.filter(
        (tool) => tool.status === "succeeded",
    ).length;

    return (
        <section className="rounded-xl border bg-muted/20">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs font-medium"
                aria-expanded={open}
            >
                <span className="flex items-center gap-2">
                    <AppIcon icon={ZapIcon} size={14} className="text-primary" />
                    <span>
                        Activity · {toolCalls.length}{" "}
                        {toolCalls.length === 1 ? "operation" : "operations"}
                    </span>
                    <span className="text-muted-foreground font-normal">
                        {active
                            ? "in progress"
                            : `${completedCount}/${toolCalls.length} completed`}
                    </span>
                </span>
                <AppIcon
                    icon={ArrowDown01Icon}
                    size={14}
                    className={cn(
                        "text-muted-foreground transition-transform",
                        open && "rotate-180",
                    )}
                />
            </button>

            {open && (
                <div className="divide-y divide-border/50 border-t px-3.5 py-1.5">
                    {toolCalls.map((tool) => {
                        const Icon = statusIcon(tool.status);
                        return (
                            <div
                                key={tool.id}
                                className="flex items-center gap-2.5 py-2 text-xs"
                            >
                                <AppIcon
                                    icon={Icon}
                                    size={14}
                                    className={statusColor(tool.status)}
                                />
                                <span className="min-w-0 flex-1 text-foreground/90">
                                    {labelFor(tool.toolName)}
                                </span>
                                <Badge
                                    variant="secondary"
                                    className="text-[10px] font-normal capitalize"
                                >
                                    {tool.status.replace("_", " ")}
                                </Badge>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
