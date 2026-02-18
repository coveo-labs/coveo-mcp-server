import {
  ActionIcon,
  Anchor,
  Badge,
  Card,
  Group,
  Stack,
  Text,
  ThemeIcon
} from "./shared/plasma";
import {
  ExternalSize16Px,
  ListSize16Px,
  SearchSize16Px
} from "@coveord/plasma-react-icons";
import { createRoot } from "react-dom/client";

import { extractPayloadCandidates } from "./shared/parsing";
import { ToolAppShell } from "./shared/shell";
import { ParsedPayload, useToolRuntime } from "./shared/runtime";

type SearchResult = {
  title?: string;
  uri?: string;
  clickUri?: string;
  printableUri?: string;
  excerpt?: string;
};

type SearchPayload = {
  results: SearchResult[];
};

function parseSearchPayload(toolResult: unknown): ParsedPayload<SearchPayload> {
  const candidates = extractPayloadCandidates(toolResult);

  for (const candidate of candidates) {
    if (typeof candidate.error === "string") {
      return { error: candidate.error };
    }

    if (Array.isArray(candidate.results)) {
      return { data: { results: candidate.results as SearchResult[] } };
    }
  }

  return { data: { results: [] } };
}

const runtimeOptions = {
  appName: "Coveo Search App",
  toolName: "search_coveo",
  waitingMessage: "Waiting for tool input...",
  loadingMessage: "Running search against Coveo...",
  emptyMessage: "No results returned by Coveo for this query.",
  cancelledMessage: "Search invocation was cancelled.",
  fallbackErrorMessage: "Failed to fetch search results",
  parsePayload: parseSearchPayload,
  isPayloadEmpty: (payload: SearchPayload) => payload.results.length === 0
};

function SearchApp() {
  const state = useToolRuntime<SearchPayload>(runtimeOptions);
  const results = state.payload?.results ?? [];

  return (
    <ToolAppShell
      title="Search Results"
      description="Results from the latest search_coveo tool call."
      navigationLabel="Search"
      navigationIcon={<SearchSize16Px width={20} height={20} />}
      state={state}
    >
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
              <ListSize16Px width={16} height={16} />
            </ThemeIcon>
            <Text fw={600}>Top matches</Text>
          </Group>
          <Badge color="teal" variant="light">
            {results.length} results
          </Badge>
        </Group>

        <Stack gap="sm">
          {results.map((result, index) => {
            const title = result.title?.trim() || "Untitled result";
            const href = result.clickUri ?? result.uri ?? result.printableUri;
            const displayedUri = result.printableUri ?? result.uri ?? result.clickUri ?? "";
            const excerpt = result.excerpt?.trim() || "No excerpt available.";

            return (
              <Card key={`${title}-${index}`} withBorder radius="md" padding="md">
                <Stack gap="xs">
                  <Group justify="space-between" align="flex-start" wrap="nowrap">
                    <Stack gap={4} style={{ minWidth: 0 }}>
                      {href ? (
                        <Anchor href={href} target="_blank" rel="noopener noreferrer" fw={600}>
                          {title}
                        </Anchor>
                      ) : (
                        <Text fw={600}>{title}</Text>
                      )}
                      {displayedUri ? (
                        <Text c="dimmed" ff="monospace" size="xs">
                          {displayedUri}
                        </Text>
                      ) : null}
                    </Stack>
                    {href ? (
                      <ActionIcon
                        component="a"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="subtle"
                        color="teal"
                        size="md"
                        aria-label="Open result"
                      >
                        <ExternalSize16Px width={16} height={16} />
                      </ActionIcon>
                    ) : null}
                  </Group>
                  <Text size="sm">{excerpt}</Text>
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

createRoot(rootElement).render(<SearchApp />);
