import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";
import { useEffect, useState } from "react";

export type CallToolFn = (name: string, argumentsPayload: Record<string, unknown>) => Promise<unknown>;

export type ToolRuntimePhase = "waiting" | "loading" | "ready" | "empty" | "error" | "cancelled";

export type ToolRuntimeState<TPayload> = {
  phase: ToolRuntimePhase;
  message: string;
  payload?: TPayload;
  arguments?: Record<string, unknown>;
  callTool?: CallToolFn;
};

export type ParsedPayload<TPayload> = {
  data?: TPayload;
  error?: string;
};

type UseToolRuntimeOptions<TPayload> = {
  appName: string;
  toolName: string;
  waitingMessage: string;
  loadingMessage: string;
  emptyMessage: string;
  cancelledMessage: string;
  fallbackErrorMessage: string;
  parsePayload: (toolResult: unknown) => ParsedPayload<TPayload>;
  isPayloadEmpty: (payload: TPayload) => boolean;
};

const APP_VERSION = "0.2.0";
const INSPECTOR_FALLBACK_DELAY_MS = 450;

function shouldUseInspectorFallback(app: App): boolean {
  const hostName = app.getHostVersion()?.name?.toLowerCase() ?? "";
  const userAgent = app.getHostContext()?.userAgent?.toLowerCase() ?? "";
  return hostName.includes("mcp-ui host") || userAgent.includes("mcp inspector");
}

function applyHostContext(context: unknown): void {
  const hostContext = (context ?? {}) as {
    theme?: unknown;
    styles?: { variables?: Record<string, string>; css?: { fonts?: string } };
    safeAreaInsets?: { top: number; right: number; bottom: number; left: number };
  };

  if (hostContext.theme) {
    applyDocumentTheme(hostContext.theme as "light" | "dark");
  }

  if (hostContext.styles?.variables) {
    applyHostStyleVariables(hostContext.styles.variables);
  }

  if (hostContext.styles?.css?.fonts) {
    applyHostFonts(hostContext.styles.css.fonts);
  }

  if (hostContext.safeAreaInsets) {
    const { top, right, bottom, left } = hostContext.safeAreaInsets;
    document.body.style.padding = `${top}px ${right}px ${bottom}px ${left}px`;
  }
}

export function useToolRuntime<TPayload>(options: UseToolRuntimeOptions<TPayload>): ToolRuntimeState<TPayload> {
  const [state, setState] = useState<ToolRuntimeState<TPayload>>({
    phase: "waiting",
    message: options.waitingMessage
  });
  const [callTool, setCallTool] = useState<CallToolFn | undefined>(undefined);

  useEffect(() => {
    const app = new App({
      name: options.appName,
      version: APP_VERSION
    });

    let pendingFallbackTimer: number | null = null;
    let latestInvocationId = 0;
    let resultReceivedForInvocation = false;
    let latestArguments: Record<string, unknown> | undefined;

    const clearPendingFallback = () => {
      if (pendingFallbackTimer !== null) {
        window.clearTimeout(pendingFallbackTimer);
        pendingFallbackTimer = null;
      }
    };

    const applyParsedPayload = (toolResult: unknown) => {
      try {
        const parsed = options.parsePayload(toolResult);

        if (parsed.error) {
          setState({
            phase: "error",
            message: parsed.error,
            arguments: latestArguments
          });
          return;
        }

        if (!parsed.data || options.isPayloadEmpty(parsed.data)) {
          setState({
            phase: "empty",
            message: options.emptyMessage,
            arguments: latestArguments
          });
          return;
        }

        setState({
          phase: "ready",
          message: "",
          payload: parsed.data,
          arguments: latestArguments
        });
      } catch (error) {
        const details = error instanceof Error ? `: ${error.message}` : "";
        setState({
          phase: "error",
          message: `${options.fallbackErrorMessage}${details}`,
          arguments: latestArguments
        });
      }
    };

    app.ontoolinput = (params: { arguments?: Record<string, unknown> }) => {
      latestInvocationId += 1;
      resultReceivedForInvocation = false;
      latestArguments = params.arguments;

      setState({
        phase: "loading",
        message: options.loadingMessage,
        arguments: latestArguments
      });

      const invocationId = latestInvocationId;
      clearPendingFallback();

      if (!shouldUseInspectorFallback(app)) {
        return;
      }

      if (!params.arguments || typeof params.arguments !== "object") {
        return;
      }

      pendingFallbackTimer = window.setTimeout(async () => {
        if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
          return;
        }

        try {
          const fallbackResult = await app.callServerTool({
            name: options.toolName,
            arguments: params.arguments
          });

          if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
            return;
          }

          applyParsedPayload(fallbackResult);
        } catch (error) {
          if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
            return;
          }

          const message = error instanceof Error ? error.message : options.fallbackErrorMessage;
          setState({
            phase: "error",
            message,
            arguments: latestArguments
          });
        }
      }, INSPECTOR_FALLBACK_DELAY_MS);
    };

    app.ontoolresult = (toolResult: unknown) => {
      resultReceivedForInvocation = true;
      clearPendingFallback();
      applyParsedPayload(toolResult);
    };

    app.ontoolcancelled = () => {
      resultReceivedForInvocation = true;
      clearPendingFallback();
      setState({
        phase: "cancelled",
        message: options.cancelledMessage,
        arguments: latestArguments
      });
    };

    app.onhostcontextchanged = (context: unknown) => {
      applyHostContext(context);
    };

    app.onteardown = async () => {
      clearPendingFallback();
      return {};
    };

    void app
      .connect()
      .then(() => {
        applyHostContext(app.getHostContext());
        setCallTool(() => {
          return (name: string, argumentsPayload: Record<string, unknown>) =>
            app.callServerTool({ name, arguments: argumentsPayload });
        });
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Unknown error while connecting app";
        setState({
          phase: "error",
          message,
          arguments: latestArguments
        });
      });

    return () => {
      clearPendingFallback();
      setCallTool(undefined);
    };
  }, [
    options.appName,
    options.cancelledMessage,
    options.emptyMessage,
    options.fallbackErrorMessage,
    options.isPayloadEmpty,
    options.loadingMessage,
    options.parsePayload,
    options.toolName,
    options.waitingMessage
  ]);

  return {
    ...state,
    callTool
  };
}
