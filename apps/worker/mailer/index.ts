import { storage } from "@certjs/storage";
import { Worker } from "bullmq"
import { Resend } from "resend";
import { EmailInput } from "../types";

const resend = new Resend(process.env.RESEND_API_KEY);

export const mailWorker = new Worker("mailer", async (job) => {
    const { sender, reciver, subject, body, attachmentKey, replacements } = job.data;

    const AttachmentBuffer = await storage.get(attachmentKey);

    const mailData = {
        sender: sender !== null ? sender : process.env.CERTJS_DEFAULT_MAIL,
        reciver: reciver,
        subject: subject,
        body: body,
        attachment: AttachmentBuffer,
        replacements: replacements
    }

})