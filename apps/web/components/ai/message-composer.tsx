"use client";

import { useEffect, useRef, useState } from "react";
import {
    ArrowUp01Icon,
    Attachment01Icon,
    Cancel01Icon,
    Loading03Icon,
} from "@hugeicons/core-free-icons";
import { AppIcon } from "@/components/shared/app-icon";
import { Button } from "@/components/ui/button";
import { uploadAiDataset } from "@/lib/api/ai";
import type { AiDatasetAttachment } from "@/types/ai.types";

const accepted = ".csv,.xlsx,.xls,.json,.png,.jpg,.jpeg,.webp";

type StagedDataset = {
    localId: string;
    filename: string;
    size: number;
    status: "uploading" | "ready" | "error";
    attachment?: AiDatasetAttachment;
    error?: string;
};

export function MessageComposer({
    disabled,
    isSending,
    onSend,
}: {
    disabled: boolean;
    isSending: boolean;
    onSend: (prompt: string, attachments?: AiDatasetAttachment[]) => Promise<void>;
}) {
    const [value, setValue] = useState("");
    const [datasets, setDatasets] = useState<StagedDataset[]>([]);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.style.height = "auto";
        textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
    }, [value]);

    const isUploading = datasets.some((d) => d.status === "uploading");
    const readyAttachments = datasets
        .filter((d): d is StagedDataset & { attachment: AiDatasetAttachment } =>
            d.status === "ready" && Boolean(d.attachment),
        )
        .map((d) => d.attachment);

    async function submit() {
        const prompt = value.trim();
        if (!prompt || disabled || isSending || isUploading) return;
        await onSend(
            prompt,
            readyAttachments.length > 0 ? readyAttachments : undefined,
        );
        setValue("");
        setDatasets([]);
    }

    function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void submit();
        }
    }

    async function handleFilesSelected(event: React.ChangeEvent<HTMLInputElement>) {
        const selected = Array.from(event.target.files ?? []);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
        if (selected.length === 0) return;

        for (const file of selected) {
            const localId = `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`;
            setDatasets((current) => [
                ...current,
                {
                    localId,
                    filename: file.name,
                    size: file.size,
                    status: "uploading",
                },
            ]);

            try {
                const uploaded = await uploadAiDataset(file, value.trim() || undefined);
                setDatasets((current) =>
                    current.map((item) =>
                        item.localId === localId
                            ? {
                                  ...item,
                                  status: "ready",
                                  attachment: {
                                      kind: uploaded.kind ?? "dataset",
                                      ...(uploaded.datasetRef
                                          ? { datasetRef: uploaded.datasetRef }
                                          : {}),
                                      ...(uploaded.fileRef
                                          ? { fileRef: uploaded.fileRef }
                                          : {}),
                                      filename: uploaded.filename,
                                      ...(uploaded.rowCount !== undefined
                                          ? { rowCount: uploaded.rowCount }
                                          : {}),
                                      ...(uploaded.columns
                                          ? { columns: uploaded.columns }
                                          : {}),
                                      ...(uploaded.width !== undefined
                                          ? { width: uploaded.width }
                                          : {}),
                                      ...(uploaded.height !== undefined
                                          ? { height: uploaded.height }
                                          : {}),
                                      reviewState: uploaded.reviewState,
                                      summary: uploaded.summary,
                                  },
                              }
                            : item,
                    ),
                );
            } catch (err) {
                setDatasets((current) =>
                    current.map((item) =>
                        item.localId === localId
                            ? {
                                  ...item,
                                  status: "error",
                                  error:
                                      err instanceof Error
                                          ? err.message
                                          : "Upload failed",
                              }
                            : item,
                    ),
                );
            }
        }
    }

    return (
        <div className="rounded-2xl border bg-background shadow-sm transition focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
            {datasets.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-b border-border/50 px-3.5 py-2.5">
                    {datasets.map((item) => (
                        <div
                            key={item.localId}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                                item.status === "error"
                                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                                    : "bg-muted/60"
                            }`}
                        >
                            {item.status === "uploading" && (
                                <AppIcon
                                    icon={Loading03Icon}
                                    size={13}
                                    className="animate-spin text-primary"
                                />
                            )}
                            <span className="max-w-44 truncate font-medium">
                                {item.filename}
                            </span>
                            <span className="text-muted-foreground">
                                {item.status === "uploading"
                                    ? "Uploading..."
                                    : item.status === "ready" && item.attachment
                                      ? item.attachment.kind === "image"
                                          ? `${item.attachment.width ?? "?"}×${item.attachment.height ?? "?"}`
                                          : `${item.attachment.rowCount ?? 0} rows`
                                      : item.error ?? "Failed"}
                            </span>
                            <button
                                type="button"
                                onClick={() =>
                                    setDatasets((current) =>
                                        current.filter(
                                            (d) => d.localId !== item.localId,
                                        ),
                                    )
                                }
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                aria-label={`Remove ${item.filename}`}
                            >
                                <AppIcon icon={Cancel01Icon} size={13} />
                            </button>
                        </div>
                    ))}
                </div>
            )}

            <textarea
                ref={textareaRef}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={onKeyDown}
                rows={2}
                disabled={disabled || isSending}
                placeholder={
                    disabled
                        ? "Waiting for the current run to finish..."
                        : "Message AI Assistant..."
                }
                className="max-h-[180px] min-h-12 w-full resize-none overflow-y-auto bg-transparent px-4 pt-3 pb-2 text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Message AI Assistant"
            />

            <div className="flex items-center justify-between px-3 py-2">
                <label
                    className={`inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground ${
                        disabled || isSending ? "pointer-events-none opacity-50" : ""
                    }`}
                    title="Attach dataset or template image"
                >
                    <AppIcon icon={Attachment01Icon} size={17} />
                    <input
                        ref={fileInputRef}
                        type="file"
                        className="sr-only"
                        accept={accepted}
                        multiple
                        disabled={disabled || isSending}
                        onChange={(e) => void handleFilesSelected(e)}
                    />
                </label>

                <Button
                    type="button"
                    size="icon-sm"
                    disabled={
                        !value.trim() || disabled || isSending || isUploading
                    }
                    onClick={() => void submit()}
                    aria-label="Send message"
                >
                    <AppIcon
                        icon={isSending ? Loading03Icon : ArrowUp01Icon}
                        size={16}
                        className={isSending ? "animate-spin" : undefined}
                    />
                </Button>
            </div>
        </div>
    );
}
