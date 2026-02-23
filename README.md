# Coveo MCP Server

> **Disclaimer**  
The Coveo MCP Server is provided as-is, intended purely for educational and exploratory purposes. It’s not a production-ready product.

## Overview
This is a simple MCP server that connects to **Coveo** and executes queries. It provides tools for:

- Search functionality
- Passage retrieval
- Question answering

## How It Works
The Coveo MCP Server acts as a bridge, exposing powerful Coveo APIs as simple, consumable tools for any MCP-compatible client, like Anthropic's Claude.

```mermaid
flowchart TD
    subgraph Your Application
        MCP_CLIENT["MCP Client (e.g., Claude)"]
    end
    
    subgraph This Project
        MCP_SERVER["Coveo MCP Server"]
    end

    subgraph Coveo Platform
        SEARCH_API["Search API"]
        COMMERCE_API["Commerce Search API"]
        PASSAGE_API["Passage Retrieval API"]
        ANSWER_API["Generative Answering API"]
    end

    MCP_CLIENT -- "Requests tools" --> MCP_SERVER
    MCP_SERVER -- "Calls API" --> SEARCH_API
    MCP_SERVER -- "Calls API" --> COMMERCE_API
    MCP_SERVER -- "Calls API" --> PASSAGE_API
    MCP_SERVER -- "Calls API" --> ANSWER_API
```

## What You Can Build

By connecting your AI agents to Coveo's unified index, you can build powerful, secure, and accurate applications. For example:

- **A Customer Support Agent**: An automated agent that answers customer questions using your official knowledge base and product documentation, complete with citations.

- **An Internal Knowledge Chatbot**: A secure chatbot for employees to query internal resources like HR policies, technical documentation, or sales enablement materials, while respecting all user permissions.

- **A Commerce Copilot**: An assistant that helps shoppers find the best product by understanding natural language queries and retrieving precise information from product catalogs.

- **A Research Assistant**: An agent that can quickly summarize and synthesize information from a vast repository of documents by using `passage_retrieval` to gather context before generating a report.

## Available Tools

Expose Coveo's powerful APIs as simple, easy-to-use tools for your agents.

### 🛠️ search_coveo

Use search_coveo to retrieve metadata, titles, or URLs. Ideal for broadly exploring information, navigating sources, or presenting lists of content.

**Input:**
- `query` (string)
- `numberOfResults` (int, optional, default: 5)

**Output:** JSON formatted search results or an error message.

### 🛠️ commerce_search_coveo

Use commerce_search_coveo to retrieve normalized product results from Coveo Commerce Search. Ideal for shopper-facing product discovery workflows.

**Input:**
- `query` (string)
- `numberOfResults` (int, optional, default: 5, min: 1, max: 20, inclusive)
- `page` (int, optional, default: 0)

**Output:** JSON payload containing `query`, `page`, `perPage`, `totalCount`, and normalized `products`.
Requests with `numberOfResults` outside `1..20` return a validation error.

### 🛠️ commerce_thumbnail_coveo

Use commerce_thumbnail_coveo as a UI utility tool to fetch one product image as a compact `imageDataUrl`. This keeps `commerce_search_coveo` payloads small while allowing MCP apps to lazy-load thumbnails.

**Input:**
- `imageUrl` (string)
- `maxBytes` (int, optional, default: 524288, min: 4096, max: 524288)

**Output:** JSON payload containing `imageUrl` and `imageDataUrl` (or `null` when not retrievable).

### 🛠️ passage_retrieval

Use passage_retrieval to extract highly relevant text snippets. Useful for building answers, summaries, or new documents from source material.

**Input:**
- `query` (string)
- `numberOfPassages` (int, optional, default: 5)

**Output:** JSON formatted passages or an error message.

### 🛠️ answer_question

Use answer_question when you need a complete, consistent, and well-structured answer, powered by Coveo's Relevance Generative Answering engine.

**Input:**
- `query` (string)

**Output:** A generated answer from Coveo sources with citations.

## MCP Apps (Interactive Tool Views)

MCP Apps use three different protocol concepts together. They are intentionally separate:

- **Tools**: executable server operations. In this project, tools call Coveo APIs and return data.
- **Resources**: retrievable content blobs. In this project, resources are HTML app bundles (`ui://...`) rendered by compatible hosts.
- **Apps**: host-side behavior that links a tool to a UI resource, then sends tool lifecycle events (`tool-input`, `tool-result`) to that UI.

### Why We Need Tools, Resources, and Apps

- Tools are the source of truth for business logic and data access.
- Resources keep UI delivery separate from tool execution.
- Apps let a host combine both: execute a tool and render a view for the result.
- This separation keeps text-only clients fully compatible, because they can use tools without rendering resources.

### Runtime Flow

1. Host lists tools and finds `_meta.ui.resourceUri` (and `ui/resourceUri`) on a tool.
2. Host reads the referenced `ui://...` resource (HTML app).
3. Host executes the tool and sends input/result notifications to the app iframe.
4. App renders the result.
5. Non-UI hosts skip steps 2-4 and use the normal tool output directly.

```mermaid
sequenceDiagram
    participant Host as MCP Host
    participant Server as Coveo MCP Server
    participant App as MCP App (iframe)

    Host->>Server: tools/list
    Server-->>Host: tools + _meta.ui.resourceUri
    Host->>Server: resources/read ui://coveo/tool
    Server-->>Host: MIME text/html profile mcp-app
    Host->>Server: tools/call tool
    Server-->>Host: tool result (Coveo data)
    Host->>App: ui/notifications/tool-input
    Host->>App: ui/notifications/tool-result
    Note over Host,App: Non-UI hosts skip resource/app steps and use tool output directly.
```

### Tool-to-Resource Mapping

- `search_coveo` -> `ui://coveo/search`
- `commerce_search_coveo` -> `ui://coveo/commerce-search`
- `passage_retrieval` -> `ui://coveo/passages`
- `answer_question` -> `ui://coveo/answer`

The Commerce Search app currently supports eight product display layouts: `List`, `Grid`, `Tile`, `Carousel`, `Gallery`, `Recommended`, `Featured`, and `Comparison`.

`commerce_thumbnail_coveo` is app-only (`ui.visibility=["app"]`) and is used by the Commerce app for lazy thumbnail loading.
The tool is intentionally byte-bounded to reduce host payload overflow risk while still supporting larger catalog images.

Each tool includes UI metadata and invocation status labels. Tool names, inputs, and outputs remain unchanged.

### Build MCP App Assets

The UI source code lives in `mcp_apps_ui/` (TypeScript + Vite). Built HTML artifacts are copied to `src/coveo_mcp_server/mcp_apps/` and served directly by the Python server.

```bash
npm --prefix mcp_apps_ui install
npm --prefix mcp_apps_ui run build
```

Run this build whenever you change files in `mcp_apps_ui/`.
After rebuilding app HTML, restart the MCP server, reconnect your host (VS Code/Claude/Desktop), and start a fresh tool invocation to avoid stale cached UI bundles.

## Get Started in 4 steps
Go from zero to a running Coveo MCP server in minutes.

### 1. Clone the Repository
Get the source code on your local machine.
```bash
git clone https://github.com/coveo-labs/coveo-mcp-server.git
cd coveo-mcp-server
```

### 2. Configure Your Environment
Copy the example environment file and add your Coveo API credentials.
```bash
cp .env.example .env
```

Then, edit the `.env` file with your credentials:
```
COVEO_API_KEY="<your-api-key>"
COVEO_ORGANIZATION_ID="<your-organization-id>"
COVEO_ANSWER_CONFIG_ID="<your-answer-config-id>"
COVEO_COMMERCE_TRACKING_ID="<your-commerce-tracking-id>"
COVEO_COMMERCE_CLIENT_ID="<your-commerce-client-id>"
COVEO_COMMERCE_VIEW_URL="mcp://commerce/view"
COVEO_COMMERCE_THUMBNAIL_TRACE="false"
ENABLE_MCP_APPS="true"
ENABLE_MCP_APP_RESOURCES="true"
ENABLE_MCP_APP_TOOL_META="true"
MCP_LOG_LEVEL="INFO"
MCP_DEBUG="false"
```

`COVEO_COMMERCE_TRACKING_ID` and `COVEO_COMMERCE_CLIENT_ID` are required when calling `commerce_search_coveo`.
`COVEO_COMMERCE_VIEW_URL` sets `context.view.url` in Commerce requests. The sample `mcp://commerce/view` is a placeholder context URL.
Set `COVEO_COMMERCE_THUMBNAIL_TRACE=true` to emit per-thumbnail trace logs (success/failure reason, status, mime, bytes, elapsed time) on server stderr.

### 3. Install Dependencies
We recommend using uv for fast dependency management.
```bash
# Install in editable mode with development dependencies
# Note the quotes around '.[dev]' to prevent shell errors
uv pip install -e '.[dev]'
```

### 4. Run the Server
Start the server. By default, it uses the modern streamable-http transport.
```bash
uv run python -m coveo_mcp_server
```

The server will be available at http://127.0.0.1:8000/mcp.

If you run with a global Python interpreter, make sure it resolves this project's dependencies (`mcp>=1.26.0`).
Using an older global `mcp` package can produce shutdown traces such as `ClosedResourceError` in `streamable_http.py`.

#### Alternative Transport Options
The server supports multiple transport methods:

- **Streamable HTTP** (Default): The new standard for MCP servers
    ```bash
    uv run python -m coveo_mcp_server
    ```

- **STDIO Transport**: For direct stdio communication
    ```bash
    USE_STDIO=true uv run python -m coveo_mcp_server
    ```

## Core Features

- **Asynchronous by Design**: Leverages `httpx` and `asyncio` for non-blocking API requests.
- **Grounded Generative Answering**: Go beyond search results with AI-generated answers complete with citations from your indexed content.
- **Commerce Product Search**: Query Coveo Commerce Search API and receive normalized product payloads ready for UI rendering.
- **Host-Agnostic Thumbnails**: The Commerce app lazy-loads thumbnails through `commerce_thumbnail_coveo` so main search payloads stay compact.
- **Semantic Passage Retrieval**: Intelligently extracts the most relevant text snippets, not just whole documents.
- **Easy Configuration**: Simple setup using a `.env` file for your Coveo credentials.
- **Multiple Transports**: Supports modern `streamable-http` and direct `STDIO` for client compatibility.
- **Fully Tested**: Includes a comprehensive test suite with `pytest` to ensure reliability.

### Commerce Thumbnail Troubleshooting

When `COVEO_COMMERCE_THUMBNAIL_TRACE=true`, each thumbnail fetch logs `event=start|success|fail` with a `reason` on failures:

- `content_length_over_limit`: response `Content-Length` exceeds `maxBytes`.
- `payload_over_limit`: streamed image bytes exceeded `maxBytes`.
- `mime_not_allowed`: response MIME type is not an allowed image type.

Interpretation tips:

- If many failures are `content_length_over_limit`, increase `maxBytes` in app calls only if host payload limits allow it.
- If traces show an unexpected old `maxBytes` value, your host may be serving a cached app bundle; rebuild, restart server, and reconnect host.

## Development & Testing

### Development Setup
If you want to edit the source code or contribute to this project, set up a local development environment.

1. **Create and Activate a Virtual Environment**

   First, create a virtual environment in the project's root directory. This will keep all the necessary dependencies isolated.

   ```bash
   # Create the virtual environment
   python -m venv .venv

   # Activate it (macOS/Linux)
   source .venv/bin/activate

   # Or activate it (Windows)
   # .\.venv\Scripts\activate
   ```

2. **Install Dependencies**

   With the virtual environment active, install the project in "editable" mode. This allows you to make changes to the code and have them immediately reflected without reinstalling.

   ```bash
   # Install in editable mode with development dependencies
   # Note the quotes around '.[dev]' to prevent shell errors
   uv pip install -e '.[dev]'
   ```

   This command installs the package in editable mode (`-e`) and includes the extra development dependencies (`[dev]`), such as pytest, which are defined in the `pyproject.toml` file.

## Testing Your Server

### Testing with MCP Inspector
Start MCP Inspector:
```bash
mcp dev src/coveo_mcp_server/__main__.py
```

This starts the Inspector UI and proxy (for MCP Inspector `v0.20.0`, the UI is typically on `http://localhost:6274` with an auth token in the URL).

#### Streamable HTTP (recommended)
1. In a separate terminal, start the server:
```bash
python -m coveo_mcp_server
```
2. In MCP Inspector, use:
   - **Transport Type**: `Streamable HTTP`
   - **URL**: `http://127.0.0.1:8000/mcp`
   - **Connection Type**: `Via Proxy` (or `Direct` if your local setup allows it)
3. Click **Connect**, then **List Tools** in the Tools tab.

Notes:
- A browser `GET /mcp` can return `406 Not Acceptable`; this is expected.
- `OPTIONS /mcp` can return `405 Method Not Allowed`; this is also expected.
- The actual MCP traffic is `POST /mcp`.

#### STDIO
In MCP Inspector, use:
- **Transport Type**: `STDIO`
- **Command**: `uv`
- **Arguments**: `run --with mcp mcp run src/coveo_mcp_server/__main__.py`

### Testing your server with Claude for Desktop

First, make sure you have Claude for Desktop installed. You can install the latest version here. If you already have Claude for Desktop, make sure it's updated to the latest version.

We'll need to configure Claude for Desktop for whichever MCP servers you want to use. To do this, open your Claude for Desktop App configuration at `~/Library/Application Support/Claude/claude_desktop_config.json` in a text editor. Make sure to create the file if it doesn't exist.

Here's an example configuration:

```json
{
    "mcpServers": {
        "coveo_mcp_server": {
            "command": "uv",
            "args": [
                "--directory",
                "/ABSOLUTE/PATH/TO/PARENT/FOLDER/coveo-mcp-server/src/coveo_mcp_server",
                "run",
                "__main__.py"
            ]
        }
    }
}
```

Note: If Claude for Desktop cannot find the `uv` command, you may need to specify the full path in the configuration:
```json
"command": "/opt/homebrew/bin/uv"
```

### Running the Test Suite

This project includes comprehensive unit tests.

#### Running All Tests
To run the tests and generate a coverage report:
```bash
./run_tests.sh
```

Or use pytest directly:
```bash
pytest tests/ -v --cov=src/coveo_mcp_server
```

#### Testing Transport Modes

To verify all transport modes are working correctly:

```bash
python test_transports.py
```

This script will verify that:
- Streamable-HTTP transport starts correctly (default)
- STDIO transport can be imported and initialized
