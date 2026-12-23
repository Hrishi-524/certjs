import AiChatPage from "@/components/ai/chat-page";

export default async function Page({
    params,
}: {
    params: Promise<{ conversationId: string }>;
}) {
    const { conversationId } = await params;
    return <AiChatPage conversationId={conversationId} />;
}
