export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    return asRecord(parsed);
  } catch {
    return null;
  }
}

export function extractPayloadCandidates(toolResult: unknown): Record<string, unknown>[] {
  const candidates: Record<string, unknown>[] = [];
  const result = asRecord(toolResult);

  if (!result) {
    return candidates;
  }

  const structured = asRecord(result.structuredContent);
  if (structured) {
    const wrappedStructured = asRecord(structured.result);
    if (wrappedStructured) {
      candidates.push(wrappedStructured);
    }
    candidates.push(structured);
  }

  const wrappedResult = asRecord(result.result);
  if (wrappedResult) {
    candidates.push(wrappedResult);
  }

  candidates.push(result);

  if (Array.isArray(result.content)) {
    for (const block of result.content) {
      const contentBlock = asRecord(block);
      if (!contentBlock || contentBlock.type !== "text" || typeof contentBlock.text !== "string") {
        continue;
      }

      const parsed = parseJsonObject(contentBlock.text);
      if (!parsed) {
        continue;
      }

      const wrappedParsed = asRecord(parsed.result);
      if (wrappedParsed) {
        candidates.push(wrappedParsed);
      }
      candidates.push(parsed);
    }
  }

  return candidates;
}

export function readTextContentBlocks(result: Record<string, unknown>): string {
  if (!Array.isArray(result.content)) {
    return "";
  }

  return result.content
    .filter((block) => block && typeof block === "object" && (block as { type?: string }).type === "text")
    .map((block) => ((block as { text?: unknown }).text ?? "") as string)
    .join("\n")
    .trim();
}
