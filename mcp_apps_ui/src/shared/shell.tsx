import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";

import {
  Alert,
  AppShell,
  Badge,
  BlankSlate,
  Code,
  Group,
  Header,
  Paper,
  Plasmantine,
  Stack,
  Text,
  ThemeIcon
} from "./plasma";
import {
  AiSize16Px,
  AttentionSize16Px,
  ClockSize16Px,
  InfoSize16Px,
  WarningSize16Px
} from "@coveord/plasma-react-icons";
import { ReactNode } from "react";

import type { ToolRuntimePhase, ToolRuntimeState } from "./runtime";

type ToolAppShellProps = {
  title: string;
  description: string;
  navigationLabel: string;
  navigationIcon: ReactNode;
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

export function ToolAppShell({ title, description, navigationLabel, navigationIcon, state, children }: ToolAppShellProps) {
  const query = getQuery(state.arguments);
  const hasContent = state.phase === "ready";

  return (
    <Plasmantine theme={{ primaryColor: "teal", fontSmoothing: true }}>
      <AppShell
        padding="md"
        header={{ height: 64 }}
        navbar={{
          width: 280,
          breakpoint: "sm",
          collapsed: { mobile: true }
        }}
      >
        <AppShell.Header>
          <Group h="100%" px="md" justify="space-between" wrap="nowrap">
            <Group gap="sm" wrap="nowrap">
              <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
                <AiSize16Px width={20} height={20} />
              </ThemeIcon>
              <Text fw={600}>Coveo MCP Apps</Text>
            </Group>
            <Badge color={getPhaseColor(state.phase)} variant="light">
              {getPhaseLabel(state.phase)}
            </Badge>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar p="md">
          <Stack gap="md">
            <Group gap="sm" wrap="nowrap">
              <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
                {navigationIcon}
              </ThemeIcon>
              <Text fw={600}>{navigationLabel}</Text>
            </Group>
            <Text size="sm" c="dimmed">
              {description}
            </Text>
            {query ? (
              <Paper withBorder p="xs" radius="md">
                <Stack gap="xs">
                  <Text size="xs" c="dimmed">
                    Query
                  </Text>
                  <Code>{query}</Code>
                </Stack>
              </Paper>
            ) : null}
          </Stack>
        </AppShell.Navbar>

        <AppShell.Main>
          <Stack gap="lg">
            <Header description={description}>{title}</Header>
            {query ? (
              <Group gap="xs" wrap="nowrap">
                <Badge color="teal" variant="light">
                  Active Query
                </Badge>
                <Code>{query}</Code>
              </Group>
            ) : null}
            {hasContent ? children : <StatusContent state={state} />}
          </Stack>
        </AppShell.Main>
      </AppShell>
    </Plasmantine>
  );
}
