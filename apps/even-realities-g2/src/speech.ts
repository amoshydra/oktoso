import type { Message } from "@amoshydra/oktoso-contracts";

/**
 * The newest completed assistant message with prose. Tool-only turns and
 * streaming text are skipped. This is what the glasses read aloud.
 */
export function latestAssistantSpeech(
  messages: Message[],
): { id: string; text: string } | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "assistant" || message.streaming) continue;
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n")
      .trim();
    if (text) return { id: message.id, text };
  }
  return undefined;
}
