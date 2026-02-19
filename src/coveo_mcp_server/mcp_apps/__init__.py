from __future__ import annotations

from pathlib import Path
from mcp.server.fastmcp.resources.base import Resource
from pydantic import Field

SEARCH_APP_URI = "ui://coveo/search"
PASSAGES_APP_URI = "ui://coveo/passages"
ANSWER_APP_URI = "ui://coveo/answer"
COMMERCE_SEARCH_APP_URI = "ui://coveo/commerce-search"

MCP_APP_MIME_TYPE = "text/html;profile=mcp-app"

_TOOL_TO_RESOURCE_URI = {
    "search_coveo": SEARCH_APP_URI,
    "passage_retrieval": PASSAGES_APP_URI,
    "answer_question": ANSWER_APP_URI,
    "commerce_search_coveo": COMMERCE_SEARCH_APP_URI,
}

_RESOURCE_FILES = {
    SEARCH_APP_URI: "search.html",
    PASSAGES_APP_URI: "passages.html",
    ANSWER_APP_URI: "answer.html",
    COMMERCE_SEARCH_APP_URI: "commerce-search.html",
}

_RESOURCE_DIRECTORY = Path(__file__).resolve().parent


class McpAppHtmlResource(Resource):
    """Resource wrapper that serves compiled MCP App HTML with profile MIME type."""

    mcp_app_uri: str = Field(description="MCP App URI key used to load HTML content.")
    mime_type: str = Field(default=MCP_APP_MIME_TYPE)

    async def read(self) -> str:
        return load_app_html(self.mcp_app_uri)


def get_tool_resource_uri(tool_name: str) -> str:
    """Return the MCP App resource URI associated with a tool name."""
    if tool_name not in _TOOL_TO_RESOURCE_URI:
        raise ValueError(f"Unknown tool name for MCP App resource: {tool_name}")
    return _TOOL_TO_RESOURCE_URI[tool_name]


def list_app_resource_uris() -> tuple[str, ...]:
    """Return all MCP App resource URIs exposed by this server."""
    return tuple(_RESOURCE_FILES.keys())


def load_app_html(resource_uri: str) -> str:
    """Load a compiled MCP App HTML file for a resource URI."""
    if resource_uri not in _RESOURCE_FILES:
        raise ValueError(f"Unknown MCP App resource URI: {resource_uri}")

    resource_path = _RESOURCE_DIRECTORY / _RESOURCE_FILES[resource_uri]
    if not resource_path.exists():
        raise FileNotFoundError(
            f"MCP App asset not found for {resource_uri}: {resource_path}. "
            "Build the UI with `npm --prefix mcp_apps_ui run build`."
        )

    return resource_path.read_text(encoding="utf-8")


def build_mcp_app_resource(resource_uri: str, *, name: str, title: str, description: str) -> McpAppHtmlResource:
    """Create a resource instance with MCP App MIME type and lazy file loading."""
    return McpAppHtmlResource(
        uri=resource_uri,
        name=name,
        title=title,
        description=description,
        mcp_app_uri=resource_uri,
    )
