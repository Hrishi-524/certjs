"use client";

import { Key01Icon } from "@hugeicons/core-free-icons";

import { AppIcon } from "@/components/shared/app-icon";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardTitle,
} from "@/components/ui/card";

type ApiKeysEmptyProps = {
    onCreate: () => void;
};

export default function ApiKeysEmpty({
    onCreate,
}: ApiKeysEmptyProps) {
    return (
        <Card className="w-full border-dashed border-border/80 bg-muted/20 shadow-sm">
            <CardContent className="flex flex-col items-center justify-center px-6 py-10 text-center sm:px-10 sm:py-12">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border bg-background text-primary shadow-sm">
                    <AppIcon
                        icon={Key01Icon}
                        size={22}
                    />
                </div>

                <div className="w-full max-w-lg space-y-2">
                    <CardTitle className="text-lg font-semibold tracking-tight">
                        No API keys yet
                    </CardTitle>

                    <CardDescription className="text-sm leading-6">
                        Create a key to authenticate requests from your
                        application and start generating certificates via the
                        CertJS REST API.
                    </CardDescription>
                </div>

                <Button
                    className="mt-6"
                    size="sm"
                    onClick={onCreate}
                >
                    <AppIcon icon={Key01Icon} />
                    Create API Key
                </Button>
            </CardContent>
        </Card>
    );
}
