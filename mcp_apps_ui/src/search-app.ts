import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";

type SearchResult = {
  title?: string;
  uri?: string;
  clickUri?: string;
  printableUri?: string;
  excerpt?: string;
};

type SearchPayload = {
  results?: SearchResult[];
  error?: string;
};

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("Missing #app root element");
}

const app = new App({
  name: "Coveo Search App",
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

function parsePayload(toolResult: unknown): SearchPayload {
  if (toolResult && typeof toolResult === "object") {
    const result = toolResult as Record<string, unknown>;

    if (result.structuredContent && typeof result.structuredContent === "object") {
      const structured = result.structuredContent as Record<string, unknown>;
      if (structured.result && typeof structured.result === "object") {
        return structured.result as SearchPayload;
      }
      return structured as SearchPayload;
    }

    if (result.result && typeof result.result === "object") {
      return result.result as SearchPayload;
    }

    if ("results" in result || "error" in result) {
      return result as SearchPayload;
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
              return parsed.result as SearchPayload;
            }
            return parsed as SearchPayload;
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
      <h1>Search Results</h1>
      <p class="subtle">Results from the latest \`search_coveo\` tool call.</p>
      <p class="status">${escapeHtml(message)}</p>
    </section>
  `;
}

function renderPayload(payload: SearchPayload): void {
  if (payload.error) {
    root.innerHTML = `
      <section class="panel">
        <h1>Search Results</h1>
        <p class="subtle">Results from the latest \`search_coveo\` tool call.</p>
        <p class="error">${escapeHtml(payload.error)}</p>
      </section>
    `;
    return;
  }

  const results = payload.results ?? [];
  if (results.length === 0) {
    renderStatus("No results returned by Coveo for this query.");
    return;
  }

  const items = results
    .map((result) => {
      const title = escapeHtml(result.title ?? "Untitled result");
      const href = result.clickUri ?? result.uri ?? result.printableUri;
      const displayedUri = escapeHtml(result.printableUri ?? result.uri ?? result.clickUri ?? "");
      const excerpt = escapeHtml(result.excerpt ?? "No excerpt available.");

      const renderedTitle = href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${title}</a>`
        : title;

      const renderedUri = displayedUri ? `<span class="uri">${displayedUri}</span>` : "";

      return `
        <li>
          <div class="title">${renderedTitle}</div>
          ${renderedUri}
          <p class="excerpt">${excerpt}</p>
        </li>
      `;
    })
    .join("");

  root.innerHTML = `
    <section class="panel">
      <h1>Search Results</h1>
      <p class="subtle">Results from the latest \`search_coveo\` tool call.</p>
      <ul>${items}</ul>
    </section>
  `;
}

app.ontoolinput = (params: { arguments?: Record<string, unknown> }) => {
  latestInvocationId += 1;
  resultReceivedForInvocation = false;
  renderStatus("Running search against Coveo...");

  const invocationId = latestInvocationId;
  if (pendingFallbackTimer !== null) {
    window.clearTimeout(pendingFallbackTimer);
  }

  if (!shouldUseInspectorFallback()) {
    return;
  }

  // Inspector v0.20.0 can deliver tool-input without forwarding tool-result.
  // If no tool-result arrives quickly, fetch the result through serverTools.
  pendingFallbackTimer = window.setTimeout(async () => {
    if (resultReceivedForInvocation || invocationId !== latestInvocationId) {
      return;
    }

    if (!params.arguments || typeof params.arguments !== "object") {
      return;
    }

    try {
      const fallback = await app.callServerTool({
        name: "search_coveo",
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
      const message = error instanceof Error ? error.message : "Failed to fetch search results";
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
  renderStatus("Search invocation was cancelled.");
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
      <h1>Search Results</h1>
      <p class="subtle">Results from the latest \`search_coveo\` tool call.</p>
      <p class="error">${escapeHtml(message)}</p>
    </section>
  `;
});
