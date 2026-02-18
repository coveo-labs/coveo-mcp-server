import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";
import DOMPurify from "dompurify";
import { marked } from "marked";

type AnswerPayload = {
  answer: string;
  error?: string;
};

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("Missing #app root element");
}

const app = new App({
  name: "Coveo Answer App",
  version: "0.1.0"
});
let pendingFallbackTimer: number | null = null;
let latestInvocationId = 0;
let resultReceivedForInvocation = false;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

function shouldUseInspectorFallback(): boolean {
  const hostName = app.getHostVersion()?.name?.toLowerCase() ?? "";
  const userAgent = app.getHostContext()?.userAgent?.toLowerCase() ?? "";
  return hostName.includes("mcp-ui host") || userAgent.includes("mcp inspector");
}

function readTextBlocks(result: Record<string, unknown>): string {
  if (!Array.isArray(result.content)) {
    return "";
  }

  return result.content
    .filter((block) => block && typeof block === "object" && (block as { type?: string }).type === "text")
    .map((block) => ((block as { text?: unknown }).text ?? "") as string)
    .join("\n")
    .trim();
}

function parsePayload(toolResult: unknown): AnswerPayload {
  if (typeof toolResult === "string") {
    return { answer: toolResult };
  }

  if (toolResult && typeof toolResult === "object") {
    const result = toolResult as Record<string, unknown>;

    if (typeof result.error === "string") {
      return { answer: "", error: result.error };
    }

    if (result.result && typeof result.result === "string") {
      return { answer: result.result };
    }

    if (result.result && typeof result.result === "object") {
      const wrapped = result.result as Record<string, unknown>;
      if (typeof wrapped.error === "string") {
        return { answer: "", error: wrapped.error };
      }
      if (typeof wrapped.answer === "string") {
        return { answer: wrapped.answer };
      }
    }

    if (typeof result.structuredContent === "string") {
      return { answer: result.structuredContent };
    }

    if (result.structuredContent && typeof result.structuredContent === "object") {
      const structured = result.structuredContent as Record<string, unknown>;

      if (structured.result && typeof structured.result === "string") {
        return { answer: structured.result };
      }

      if (structured.result && typeof structured.result === "object") {
        const wrapped = structured.result as Record<string, unknown>;
        if (typeof wrapped.error === "string") {
          return { answer: "", error: wrapped.error };
        }
        if (typeof wrapped.answer === "string") {
          return { answer: wrapped.answer };
        }
      }

      if (typeof structured.error === "string") {
        return { answer: "", error: structured.error };
      }
      if (typeof structured.answer === "string") {
        return { answer: structured.answer };
      }
    }

    const textFromBlocks = readTextBlocks(result);
    if (textFromBlocks) {
      if (textFromBlocks.startsWith("Error:")) {
        return { answer: "", error: textFromBlocks };
      }
      return { answer: textFromBlocks };
    }
  }

  return { answer: "" };
}

function renderStatus(message: string): void {
  root.innerHTML = `
    <section class="panel">
      <h1>Generated Answer</h1>
      <p class="subtle">Answer from the latest \`answer_question\` tool call.</p>
      <p class="status">${escapeHtml(message)}</p>
    </section>
  `;
}

function renderPayload(payload: AnswerPayload): void {
  if (payload.error) {
    root.innerHTML = `
      <section class="panel">
        <h1>Generated Answer</h1>
        <p class="subtle">Answer from the latest \`answer_question\` tool call.</p>
        <p class="error">${escapeHtml(payload.error)}</p>
      </section>
    `;
    return;
  }

  if (!payload.answer.trim()) {
    renderStatus("No answer content returned by Coveo.");
    return;
  }

  const parsedMarkdown = marked.parse(payload.answer, { async: false }) as string;
  const sanitizedHtml = DOMPurify.sanitize(parsedMarkdown);

  root.innerHTML = `
    <section class="panel">
      <h1>Generated Answer</h1>
      <p class="subtle">Answer from the latest \`answer_question\` tool call.</p>
      <article class="answer">${sanitizedHtml}</article>
    </section>
  `;
}

app.ontoolinput = (params: { arguments?: Record<string, unknown> }) => {
  latestInvocationId += 1;
  resultReceivedForInvocation = false;
  renderStatus("Generating answer from Coveo...");

  const invocationId = latestInvocationId;
  if (pendingFallbackTimer !== null) {
    window.clearTimeout(pendingFallbackTimer);
  }

  if (!shouldUseInspectorFallback()) {
    return;
  }

  pendingFallbackTimer = window.setTimeout(async () => {
    if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
      return;
    }

    if (!params.arguments || typeof params.arguments !== "object") {
      return;
    }

    try {
      const fallback = await app.callServerTool({
        name: "answer_question",
        arguments: params.arguments
      });
      if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
        return;
      }
      renderPayload(parsePayload(fallback));
    } catch (error) {
      if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
        return;
      }
      const message = error instanceof Error ? error.message : "Failed to generate answer";
      renderPayload({ answer: "", error: message });
    }
  }, 450);
};

app.ontoolresult = (toolResult: unknown) => {
  resultReceivedForInvocation = true;
  if (pendingFallbackTimer !== null) {
    window.clearTimeout(pendingFallbackTimer);
    pendingFallbackTimer = null;
  }
  renderPayload(parsePayload(toolResult));
};

app.ontoolcancelled = () => {
  resultReceivedForInvocation = true;
  if (pendingFallbackTimer !== null) {
    window.clearTimeout(pendingFallbackTimer);
    pendingFallbackTimer = null;
  }
  renderStatus("Answer generation was cancelled.");
};

app.onhostcontextchanged = (context: unknown) => {
  applyHostContext(context);
};

app.onteardown = async () => {
  if (pendingFallbackTimer !== null) {
    window.clearTimeout(pendingFallbackTimer);
    pendingFallbackTimer = null;
  }
  return {};
};

renderStatus("Waiting for tool input...");
void app.connect().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown error while connecting app";
  root.innerHTML = `
    <section class="panel">
      <h1>Generated Answer</h1>
      <p class="subtle">Answer from the latest \`answer_question\` tool call.</p>
      <p class="error">${escapeHtml(message)}</p>
    </section>
  `;
});
