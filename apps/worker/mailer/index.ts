import { storage } from "@certjs/storage";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import { Resend } from "resend";
import type { EmailInput } from "../types";
import path from "node:path";
import { formatEmailBody, interpolateEmailTemplate } from "../utils/mail-parser";

const connection = new IORedis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: null,
});

export const dispatchedEmails: Array<{
    from: string;
    to: string[];
    subject: string;
    html: string;
    attachmentFilename?: string;
    attachmentSize?: number;
}> = [];

const resendApiKey = process.env.RESEND_API_KEY;
const isMockMode = process.env.RESEND_MOCK === "true" || !resendApiKey || resendApiKey === "mock";
console.log(`RESEND MOCK MODE IS ${isMockMode}`)
const resend = !isMockMode ? new Resend(resendApiKey) : null;

export const mailWorker = new Worker("email", async (job) => {
    const { sender, reciver, subject, body, attachmentKey, attachmentFilename, replacements } =
        job.data.input as EmailInput;

    const attachmentBuffer = await storage.get(attachmentKey);

    const filename = attachmentFilename ?? path.basename(attachmentKey);

    const { subject: personalizedSubject, body: personalizedBody } = interpolateEmailTemplate(subject, body, replacements);

    const { html: htmlBody } = formatEmailBody(personalizedBody);
    const from = process.env.CERTJS_DEFAULT_MAIL ?? "certificates@mail.hrishi-developer.in";
    console.log(`FROM: ${from}`)

    if (!from) {
        throw new Error("Email sender is required");
    }

    const mailData = {
        from,
        to: [reciver],
        subject: personalizedSubject,
        html: htmlBody,
        attachments: attachmentBuffer ? [
            {
                filename,
                content: attachmentBuffer
            }
        ] : []
    };

    console.log(`sending email: ${mailData}`)

    if (isMockMode) {
        console.log(`[MOCK EMAIL SENT] To: ${reciver} | Subject: "${personalizedSubject}" | Attachment: ${filename} (${attachmentBuffer?.length ?? 0} bytes)`);
        dispatchedEmails.push({
            from,
            to: [reciver],
            subject: personalizedSubject,
            html: htmlBody,
            attachmentFilename: filename,
            attachmentSize: attachmentBuffer?.length
        });
        return { mock: true, to: reciver, subject: personalizedSubject };
    }

    const { data, error } = await resend!.emails.send(mailData, {
        headers: {
            "Idempotency-Key": `certjs-email-${job.id}`
        }
    });

    if (error) {
        throw new Error(`Resend email delivery failed: ${error.message}`);
    }

    console.log(`Email dispatched successfully to ${reciver}:`, data?.id);
    return data;
}, {
    connection,
    concurrency: 2,
    limiter: {
        max: 2,
        duration: 1000,
    },
});