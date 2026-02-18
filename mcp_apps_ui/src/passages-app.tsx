import {
  Anchor,
  Badge,
  Card,
  Group,
  Spoiler,
  Stack,
  Text,
  ThemeIcon
} from "./shared/plasma";
import {
  ExternalSize16Px,
  FileSize16Px,
  SfArticleSize16Px
} from "@coveord/plasma-react-icons";
import { createRoot } from "react-dom/client";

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
  loadingMessage: "Retrieving passages from Coveo...",
  emptyMessage: "No passages returned by Coveo for this query.",
  cancelledMessage: "Passage retrieval was cancelled.",
  fallbackErrorMessage: "Failed to fetch passages",
  parsePayload: parsePassagesPayload,
  isPayloadEmpty: (payload: PassagePayload) => payload.passages.length === 0
};

function PassagesApp() {
  const state = useToolRuntime<PassagePayload>(runtimeOptions);
  const passages = state.payload?.passages ?? [];

  return (
    <ToolAppShell
      title="Passage Retrieval"
      description="Passages from the latest passage_retrieval tool call."
      navigationLabel="Passages"
      navigationIcon={<SfArticleSize16Px width={20} height={20} />}
      state={state}
    >
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
              <FileSize16Px width={16} height={16} />
            </ThemeIcon>
            <Text fw={600}>Retrieved passages</Text>
          </Group>
          <Badge color="teal" variant="light">
            {passages.length} passages
          </Badge>
        </Group>

        <Stack gap="sm">
          {passages.map((passage, index) => {
            const document = passage.document ?? {};
            const title = document.title?.trim() || "Untitled document";
            const permanentId = document.permanentid?.trim();
            const href = document.clickableuri ?? document.clickUri ?? document.uri;
            const text = passage.text?.trim() || "No passage text available.";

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
                    <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
                      {text}
                    </Text>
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
