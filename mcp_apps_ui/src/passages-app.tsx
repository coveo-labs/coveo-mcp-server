import {
  Anchor,
  Badge,
  Card,
  Group,
  Spoiler,
  Stack,
  Text,
  ThemeIcon,
  Typography
} from "./shared/plasma";
import {
  ExternalSize16Px,
  FileSize16Px,
  SfArticleSize16Px
} from "@coveord/plasma-react-icons";
import { useState } from "react";
import { createRoot } from "react-dom/client";

import { ContentViewMode, ContentViewToggle } from "./shared/content-view-toggle";
import { renderSanitizedMarkdown } from "./shared/markdown";
import { extractPayloadCandidates } from "./shared/parsing";
import { ToolAppShell } from "./shared/shell";
import { ParsedPayload, useToolRuntime } from "./shared/runtime";

type PassageDocument = {
  title?: string;
  permanentid?: string;
  clickableuri?: string;
  clickUri?: string;
  uri?: string;
};

type Passage = {
  text?: string;
  document?: PassageDocument;
};

type PassagePayload = {
  passages: Passage[];
};

function parsePassagesPayload(toolResult: unknown): ParsedPayload<PassagePayload> {
  const candidates = extractPayloadCandidates(toolResult);

  for (const candidate of candidates) {
    if (typeof candidate.error === "string") {
      return { error: candidate.error };
    }

    if (Array.isArray(candidate.passages)) {
      return { data: { passages: candidate.passages as Passage[] } };
    }
  }

  return { data: { passages: [] } };
}

const runtimeOptions = {
  appName: "Coveo Passage App",
  toolName: "passage_retrieval",
  waitingMessage: "Waiting for tool input...",
  loadingMessage: "Retrieving results from Coveo...",
  emptyMessage: "No results returned by Coveo for this query.",
  cancelledMessage: "Retrieval was cancelled.",
  fallbackErrorMessage: "Failed to fetch results",
  parsePayload: parsePassagesPayload,
  isPayloadEmpty: (payload: PassagePayload) => payload.passages.length === 0
};

function PassagesApp() {
  const state = useToolRuntime<PassagePayload>(runtimeOptions);
  const passages = state.payload?.passages ?? [];
  const [viewMode, setViewMode] = useState<ContentViewMode>("formatted");

  return (
    <ToolAppShell
      toolIcon={<SfArticleSize16Px width={16} height={16} />}
      title="Passage Retrieval"
      state={state}
    >
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
              <FileSize16Px width={16} height={16} />
            </ThemeIcon>
            <Text fw={600}>Retrieved content</Text>
          </Group>
          <Group gap="sm" wrap="nowrap">
            <Badge color="teal" variant="light">
              {passages.length} results
            </Badge>
            <ContentViewToggle mode={viewMode} onChange={setViewMode} />
          </Group>
        </Group>

        <Stack gap="sm">
          {passages.map((passage, index) => {
            const document = passage.document ?? {};
            const title = document.title?.trim() || "Untitled document";
            const permanentId = document.permanentid?.trim();
            const href = document.clickableuri ?? document.clickUri ?? document.uri;
            const text = passage.text?.trim() || "No content available.";
            const sanitizedPassage = viewMode === "formatted" ? renderSanitizedMarkdown(text) : "";

            return (
              <Card key={`${title}-${index}`} withBorder radius="md" padding="md">
                <Stack gap="sm">
                  <Group justify="space-between" align="flex-start" wrap="nowrap">
                    <Stack gap={4} style={{ minWidth: 0 }}>
                      <Text fw={600}>{title}</Text>
                      {permanentId ? (
                        <Badge color="gray" variant="light">
                          {permanentId}
                        </Badge>
                      ) : null}
                    </Stack>
                    {href ? (
                      <Anchor href={href} target="_blank" rel="noopener noreferrer" size="sm">
                        <Group gap={6} wrap="nowrap">
                          <ExternalSize16Px width={16} height={16} />
                          <Text size="sm">Open source</Text>
                        </Group>
                      </Anchor>
                    ) : null}
                  </Group>

                  <Spoiler maxHeight={144} showLabel="Show more" hideLabel="Show less">
                    {viewMode === "formatted" ? (
                      <Typography>
                        <div dangerouslySetInnerHTML={{ __html: sanitizedPassage }} />
                      </Typography>
                    ) : (
                      <Text size="sm" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>
                        {text}
                      </Text>
                    )}
                  </Spoiler>
                </Stack>
              </Card>
            );
          })}
        </Stack>
      </Stack>
    </ToolAppShell>
  );
}

const rootElement = document.querySelector<HTMLElement>("#app");
if (!rootElement) {
  throw new Error("Missing #app root element");
}

createRoot(rootElement).render(<PassagesApp />);
