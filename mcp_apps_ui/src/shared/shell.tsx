import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";

import {
  Alert,
  AppShell,
  Badge,
  BlankSlate,
  Code,
  Group,
  Plasmantine,
  Stack,
  Text,
  ThemeIcon
} from "./plasma";
import {
  AttentionSize16Px,
  ClockSize16Px,
  InfoSize16Px,
  WarningSize16Px
} from "@coveord/plasma-react-icons";
import { ReactNode } from "react";

import type { ToolRuntimePhase, ToolRuntimeState } from "./runtime";

type ToolAppShellProps = {
  toolIcon: ReactNode;
  title: string;
  state: ToolRuntimeState<unknown>;
  children: ReactNode;
};

function getPhaseLabel(phase: ToolRuntimePhase): string {
  switch (phase) {
    case "waiting":
      return "Waiting";
    case "loading":
      return "Loading";
    case "ready":
      return "Ready";
    case "empty":
      return "Empty";
    case "error":
      return "Error";
    case "cancelled":
      return "Cancelled";
    default:
      return "Idle";
  }
}

function getPhaseColor(phase: ToolRuntimePhase): string {
  switch (phase) {
    case "loading":
      return "blue";
    case "ready":
      return "teal";
    case "empty":
      return "gray";
    case "error":
      return "red";
    case "cancelled":
      return "orange";
    case "waiting":
    default:
      return "gray";
  }
}

function getQuery(argumentsPayload: Record<string, unknown> | undefined): string | undefined {
  const query = argumentsPayload?.query;
  return typeof query === "string" ? query : undefined;
}

function StatusContent({ state }: { state: ToolRuntimeState<unknown> }) {
  if (state.phase === "empty") {
    return (
      <BlankSlate>
        <Stack gap="xs" align="center">
          <ThemeIcon variant="light" color="gray" size={24} style={{ flexShrink: 0 }}>
            <InfoSize16Px width={16} height={16} />
          </ThemeIcon>
          <Text size="sm" c="dimmed">
            {state.message}
          </Text>
        </Stack>
      </BlankSlate>
    );
  }

  if (state.phase === "error") {
    return (
      <Alert color="red" title="Could not render tool output" icon={<WarningSize16Px width={16} height={16} />}>
        <Text size="sm">{state.message}</Text>
      </Alert>
    );
  }

  if (state.phase === "cancelled") {
    return (
      <Alert
        color="orange"
        title="Tool invocation cancelled"
        icon={<AttentionSize16Px width={16} height={16} />}
      >
        <Text size="sm">{state.message}</Text>
      </Alert>
    );
  }

  const title = state.phase === "waiting" ? "Waiting for tool input" : "Running tool";
  return (
    <Alert color="blue" title={title} icon={<ClockSize16Px width={16} height={16} />}>
      <Text size="sm">{state.message}</Text>
    </Alert>
  );
}

export function ToolAppShell({ toolIcon, title, state, children }: ToolAppShellProps) {
  const query = getQuery(state.arguments);
  const hasContent = state.phase === "ready";
  const headerHeight = 60;

  return (
    <Plasmantine theme={{ primaryColor: "teal", fontSmoothing: true }}>
      <AppShell padding="md" header={{ height: headerHeight }}>
        <AppShell.Header>
          <Group h="100%" px="md" py={6} gap="sm" justify="space-between" align="center" wrap="nowrap">
            <Group gap="xs" wrap="nowrap" style={{ minWidth: 0, flex: "1 1 auto" }}>
              <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
                {toolIcon}
              </ThemeIcon>
              <Text
                fw={600}
                size="lg"
                style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                {title}
              </Text>
            </Group>

            <Group gap="xs" wrap="nowrap" style={{ minWidth: 0, flex: "0 1 auto" }}>
              {query ? (
                <Code
                  c="bright"
                  style={{
                    minWidth: 0,
                    maxWidth: 320,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                  }}
                >
                  {query}
                </Code>
              ) : null}
              <Badge color={getPhaseColor(state.phase)} variant="light" style={{ flexShrink: 0 }}>
                {getPhaseLabel(state.phase)}
              </Badge>
            </Group>
          </Group>
        </AppShell.Header>

        <AppShell.Main>
          {hasContent ? children : <StatusContent state={state} />}
        </AppShell.Main>
      </AppShell>
    </Plasmantine>
  );
}
