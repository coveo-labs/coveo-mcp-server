import {
  Badge,
  Button,
  CopyButton,
  Group,
  Paper,
  Stack,
  Text,
  ThemeIcon,
  Typography
} from "./shared/plasma";
import {
  CopySize16Px,
  GenerativeAnsweringSize16Px,
  ListSize16Px
} from "@coveord/plasma-react-icons";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";
import { createRoot } from "react-dom/client";

import { asRecord, readTextContentBlocks } from "./shared/parsing";
import { ToolAppShell } from "./shared/shell";
import { ParsedPayload, useToolRuntime } from "./shared/runtime";

type AnswerPayload = {
  answer: string;
};

function parseAnswerPayload(toolResult: unknown): ParsedPayload<AnswerPayload> {
  if (typeof toolResult === "string") {
    if (toolResult.startsWith("Error:")) {
      return { error: toolResult };
    }

    return { data: { answer: toolResult } };
  }

  const result = asRecord(toolResult);
  if (!result) {
    return { data: { answer: "" } };
  }

  if (typeof result.error === "string") {
    return { error: result.error };
  }

  if (typeof result.result === "string") {
    return { data: { answer: result.result } };
  }

  const wrappedResult = asRecord(result.result);
  if (wrappedResult) {
    if (typeof wrappedResult.error === "string") {
      return { error: wrappedResult.error };
    }

    if (typeof wrappedResult.answer === "string") {
      return { data: { answer: wrappedResult.answer } };
    }
  }

  if (typeof result.structuredContent === "string") {
    return { data: { answer: result.structuredContent } };
  }

  const structured = asRecord(result.structuredContent);
  if (structured) {
    if (typeof structured.error === "string") {
      return { error: structured.error };
    }

    if (typeof structured.answer === "string") {
      return { data: { answer: structured.answer } };
    }

    if (typeof structured.result === "string") {
      return { data: { answer: structured.result } };
    }

    const wrappedStructuredResult = asRecord(structured.result);
    if (wrappedStructuredResult) {
      if (typeof wrappedStructuredResult.error === "string") {
        return { error: wrappedStructuredResult.error };
      }

      if (typeof wrappedStructuredResult.answer === "string") {
        return { data: { answer: wrappedStructuredResult.answer } };
      }
    }
  }

  const textFromContentBlocks = readTextContentBlocks(result);
  if (textFromContentBlocks) {
    if (textFromContentBlocks.startsWith("Error:")) {
      return { error: textFromContentBlocks };
    }

    return { data: { answer: textFromContentBlocks } };
  }

  return { data: { answer: "" } };
}

const runtimeOptions = {
  appName: "Coveo Answer App",
  toolName: "answer_question",
  waitingMessage: "Waiting for tool input...",
  loadingMessage: "Generating answer from Coveo...",
  emptyMessage: "No answer content returned by Coveo.",
  cancelledMessage: "Answer generation was cancelled.",
  fallbackErrorMessage: "Failed to generate answer",
  parsePayload: parseAnswerPayload,
  isPayloadEmpty: (payload: AnswerPayload) => payload.answer.trim().length === 0
};

function AnswerApp() {
  const state = useToolRuntime<AnswerPayload>(runtimeOptions);
  const answer = state.payload?.answer ?? "";

  const sanitizedMarkdown = useMemo(() => {
    if (!answer.trim()) {
      return "";
    }

    const parsedMarkdown = marked.parse(answer, { async: false }) as string;
    return DOMPurify.sanitize(parsedMarkdown);
  }, [answer]);

  return (
    <ToolAppShell
      title="Generated Answer"
      description="Answer from the latest answer_question tool call."
      navigationLabel="Answer"
      navigationIcon={<GenerativeAnsweringSize16Px width={20} height={20} />}
      state={state}
    >
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
              <ListSize16Px width={16} height={16} />
            </ThemeIcon>
            <Text fw={600}>Generated response</Text>
          </Group>
          <Badge color="teal" variant="light">
            Markdown
          </Badge>
        </Group>

        <Paper withBorder p="lg" radius="md">
          <Stack gap="md">
            <Group justify="flex-end">
              <CopyButton value={answer}>
                {({ copied, copy }) => (
                  <Button
                    variant={copied ? "filled" : "light"}
                    color="teal"
                    size="sm"
                    leftSection={<CopySize16Px width={16} height={16} />}
                    onClick={copy}
                  >
                    {copied ? "Copied" : "Copy answer"}
                  </Button>
                )}
              </CopyButton>
            </Group>

            <Typography>
              <div dangerouslySetInnerHTML={{ __html: sanitizedMarkdown }} />
            </Typography>
          </Stack>
        </Paper>
      </Stack>
    </ToolAppShell>
  );
}

const rootElement = document.querySelector<HTMLElement>("#app");
if (!rootElement) {
  throw new Error("Missing #app root element");
}

createRoot(rootElement).render(<AnswerApp />);
