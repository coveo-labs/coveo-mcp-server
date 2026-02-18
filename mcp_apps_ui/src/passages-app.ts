import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";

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
  passages?: Passage[];
  error?: string;
};

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("Missing #app root element");
}

const app = new App({
  name: "Coveo Passage App",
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

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function parsePayload(toolResult: unknown): PassagePayload {
  if (toolResult && typeof toolResult === "object") {
    const result = toolResult as Record<string, unknown>;

    if (result.structuredContent && typeof result.structuredContent === "object") {
      const structured = result.structuredContent as Record<string, unknown>;
      if (structured.result && typeof structured.result === "object") {
        return structured.result as PassagePayload;
      }
      return structured as PassagePayload;
    }

    if (result.result && typeof result.result === "object") {
      return result.result as PassagePayload;
    }

    if ("passages" in result || "error" in result) {
      return result as PassagePayload;
    }

    if (Array.isArray(result.content)) {
      for (const block of result.content) {
        if (
          block &&
          typeof block === "object" &&
          "type" in block &&
          (block as { type: string }).type === "text" &&
          "text" in block &&
          typeof (block as { text: unknown }).text === "string"
        ) {
          const parsed = parseJson((block as { text: string }).text);
          if (parsed) {
            if (parsed.result && typeof parsed.result === "object") {
              return parsed.result as PassagePayload;
            }
            return parsed as PassagePayload;
          }
        }
      }
    }
  }

  return {};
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

function renderStatus(message: string): void {
  root.innerHTML = `
    <section class="panel">
      <h1>Passage Retrieval</h1>
      <p class="subtle">Passages from the latest \`passage_retrieval\` tool call.</p>
      <p class="status">${escapeHtml(message)}</p>
    </section>
  `;
}

function renderPayload(payload: PassagePayload): void {
  if (payload.error) {
    root.innerHTML = `
      <section class="panel">
        <h1>Passage Retrieval</h1>
        <p class="subtle">Passages from the latest \`passage_retrieval\` tool call.</p>
        <p class="error">${escapeHtml(payload.error)}</p>
      </section>
    `;
    return;
  }

  const passages = payload.passages ?? [];
  if (passages.length === 0) {
    renderStatus("No passages returned by Coveo for this query.");
    return;
  }

  const items = passages
    .map((passage) => {
      const document = passage.document ?? {};
      const title = escapeHtml(document.title ?? "Untitled document");
      const permanentId = escapeHtml(document.permanentid ?? "");
      const href = document.clickableuri ?? document.clickUri ?? document.uri ?? "";
      const excerpt = escapeHtml(passage.text ?? "");
      const renderedLink = href
        ? `<a class="link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a>`
        : "";

      return `
        <li>
          <div class="meta">
            <p class="title">${title}</p>
            <span class="id">${permanentId}</span>
          </div>
          ${renderedLink}
          <p class="text">${excerpt}</p>
        </li>
      `;
    })
    .join("");

  root.innerHTML = `
    <section class="panel">
      <h1>Passage Retrieval</h1>
      <p class="subtle">Passages from the latest \`passage_retrieval\` tool call.</p>
      <ul>${items}</ul>
    </section>
  `;
}

app.ontoolinput = (params: { arguments?: Record<string, unknown> }) => {
  latestInvocationId += 1;
  resultReceivedForInvocation = false;
  renderStatus("Retrieving passages from Coveo...");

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
        name: "passage_retrieval",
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
      const message = error instanceof Error ? error.message : "Failed to fetch passages";
      renderPayload({ error: message });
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
  renderStatus("Passage retrieval was cancelled.");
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
      <h1>Passage Retrieval</h1>
      <p class="subtle">Passages from the latest \`passage_retrieval\` tool call.</p>
      <p class="error">${escapeHtml(message)}</p>
    </section>
  `;
});
