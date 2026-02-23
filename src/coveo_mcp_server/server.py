import os
from typing import Any, Dict
from dotenv import load_dotenv
from mcp.server.fastmcp import FastMCP
from coveo_mcp_server.coveo_api import (
    COMMERCE_SEARCH_DEFAULT_RESULTS,
    COMMERCE_SEARCH_MAX_RESULTS,
    COMMERCE_SEARCH_MIN_RESULTS,
    COMMERCE_THUMBNAIL_DEFAULT_MAX_BYTES,
    COMMERCE_THUMBNAIL_MAX_BYTES,
    COMMERCE_THUMBNAIL_MIN_BYTES,
    generate_answer,
    get_commerce_thumbnail,
    make_coveo_request,
    retrieve_passages,
    search_commerce,
)
from coveo_mcp_server.mcp_apps import (
    ANSWER_APP_URI,
    COMMERCE_SEARCH_APP_URI,
    PASSAGES_APP_URI,
    SEARCH_APP_URI,
    build_mcp_app_resource,
)

load_dotenv()

mcp = FastMCP("coveo_mcp_server", stateless_http=True, json_response=True)

def _env_true(name: str, default: str = "true") -> bool:
    return os.getenv(name, default).strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


ENABLE_MCP_APPS = _env_true("ENABLE_MCP_APPS", "true")
ENABLE_MCP_APP_RESOURCES = ENABLE_MCP_APPS and _env_true(
    "ENABLE_MCP_APP_RESOURCES", "true"
)
ENABLE_MCP_APP_TOOL_META = ENABLE_MCP_APPS and _env_true(
    "ENABLE_MCP_APP_TOOL_META", "true"
)

if ENABLE_MCP_APP_RESOURCES:
    mcp.add_resource(
        build_mcp_app_resource(
            SEARCH_APP_URI,
            name="coveo-search-app",
            title="Coveo Search App",
            description="MCP App UI for search_coveo results.",
        )
    )
    mcp.add_resource(
        build_mcp_app_resource(
            PASSAGES_APP_URI,
            name="coveo-passages-app",
            title="Coveo Passages App",
            description="MCP App UI for passage_retrieval results.",
        )
    )
    mcp.add_resource(
        build_mcp_app_resource(
            ANSWER_APP_URI,
            name="coveo-answer-app",
            title="Coveo Answer App",
            description="MCP App UI for answer_question results.",
        )
    )
    mcp.add_resource(
        build_mcp_app_resource(
            COMMERCE_SEARCH_APP_URI,
            name="coveo-commerce-search-app",
            title="Coveo Commerce Search App",
            description="MCP App UI for commerce_search_coveo results.",
        )
    )

def _tool_meta(resource_uri: str, invoking: str, invoked: str) -> Dict[str, Any]:
    """Build MCP App metadata for a tool."""
    if not ENABLE_MCP_APP_TOOL_META:
        return {}

    return {
        "ui": {
            "resourceUri": resource_uri,
            "toolInvocation": {
                "invoking": invoking,
                "invoked": invoked,
            },
        },
        "ui/resourceUri": resource_uri,
        "ui/toolInvocation/invoking": invoking,
        "ui/toolInvocation/invoked": invoked,
    }


def _app_only_tool_meta(resource_uri: str, invoking: str, invoked: str) -> Dict[str, Any]:
    """Build MCP App metadata for tools intended to be called only from an app."""
    if not ENABLE_MCP_APP_TOOL_META:
        return {}

    return {
        "ui": {
            "resourceUri": resource_uri,
            "visibility": ["app"],
            "toolInvocation": {
                "invoking": invoking,
                "invoked": invoked,
            },
        },
        "ui/resourceUri": resource_uri,
        "ui/visibility": ["app"],
        "ui/toolInvocation/invoking": invoking,
        "ui/toolInvocation/invoked": invoked,
    }


SEARCH_TOOL_META = _tool_meta(
    resource_uri=SEARCH_APP_URI,
    invoking="Searching Coveo...",
    invoked="Search results ready",
)
PASSAGES_TOOL_META = _tool_meta(
    resource_uri=PASSAGES_APP_URI,
    invoking="Retrieving passages...",
    invoked="Passages ready",
)
ANSWER_TOOL_META = _tool_meta(
    resource_uri=ANSWER_APP_URI,
    invoking="Generating answer...",
    invoked="Answer ready",
)
COMMERCE_SEARCH_TOOL_META = _tool_meta(
    resource_uri=COMMERCE_SEARCH_APP_URI,
    invoking="Searching Coveo Commerce...",
    invoked="Commerce results ready",
)
COMMERCE_THUMBNAIL_TOOL_META = _app_only_tool_meta(
    resource_uri=COMMERCE_SEARCH_APP_URI,
    invoking="Loading product thumbnail...",
    invoked="Thumbnail ready",
)


@mcp.tool(meta=SEARCH_TOOL_META)
async def search_coveo(query: str, numberOfResults: int = 5) -> Dict[str, Any]:
    """
    Use search_coveo when the goal is to retrieve metadata, titles, or URLs related to documents.
    Ideal for exploring information broadly, navigating multiple sources, or presenting lists of content without needing the content itself.

    Args:

        query (str): The search query.

        numberOfResults (int, optional): How many results to retrieve. Default: 5.

    Returns:
        Dict[str, Any]: Search results or an error payload.
    """

    payload = {
        "q": query,
        "numberOfResults": numberOfResults,
        "fieldsToExclude": [
            "rankingInfo"
        ],
        "fieldsToInclude": [
            "title",
            "uri",
            "excerpt",
            "printableUri",
            "clickUri"
        ],
        "excerptLength": 500,
        "debugRankingInformation": False
    }

    data = await make_coveo_request(payload)
    
    if data and "error" not in data:
        return {"results": data.get("results", [])}

    return {"error": data.get("error", "Unknown error occurred") if data else "Unknown error occurred"}


@mcp.tool(meta=COMMERCE_SEARCH_TOOL_META)
async def commerce_search_coveo(
    query: str,
    numberOfResults: int = COMMERCE_SEARCH_DEFAULT_RESULTS,
    page: int = 0,
) -> Dict[str, Any]:
    """
    Use commerce_search_coveo to search products in Coveo Commerce and return normalized product results.

    Args:
        query (str): The product search query.
        numberOfResults (int, optional): Number of products to retrieve.
            Default: 5. Range: 1-20.
        page (int, optional): Zero-based result page. Default: 0.

    Returns:
        Dict[str, Any]: Normalized product search response or an error payload.
    """
    query_value = query.strip() if isinstance(query, str) else ""
    if not query_value:
        return {"error": "Query cannot be empty"}

    if numberOfResults < COMMERCE_SEARCH_MIN_RESULTS or numberOfResults > COMMERCE_SEARCH_MAX_RESULTS:
        return {
            "error": (
                "numberOfResults must be between "
                f"{COMMERCE_SEARCH_MIN_RESULTS} and {COMMERCE_SEARCH_MAX_RESULTS}"
            )
        }

    if page < 0:
        return {"error": "page must be greater than or equal to 0"}

    data = await search_commerce(query=query_value, number_of_results=numberOfResults, page=page)
    if data and "error" not in data:
        return data

    return {"error": data.get("error", "Unknown error occurred") if data else "Unknown error occurred"}


@mcp.tool(meta=COMMERCE_THUMBNAIL_TOOL_META)
async def commerce_thumbnail_coveo(
    imageUrl: str,
    maxBytes: int = COMMERCE_THUMBNAIL_DEFAULT_MAX_BYTES,
) -> Dict[str, Any]:
    """
    Use commerce_thumbnail_coveo to fetch one product thumbnail as a compact data URL.
    Intended for MCP app UI calls (lazy thumbnail loading), not model-facing retrieval.

    Args:
        imageUrl (str): Source product image URL.
        maxBytes (int, optional): Maximum source image bytes to fetch.
        Default: 524288.

    Returns:
        Dict[str, Any]: imageUrl + imageDataUrl (or error payload).
    """
    image_url_value = imageUrl.strip() if isinstance(imageUrl, str) else ""
    if not image_url_value:
        return {"error": "imageUrl cannot be empty"}

    if maxBytes < COMMERCE_THUMBNAIL_MIN_BYTES or maxBytes > COMMERCE_THUMBNAIL_MAX_BYTES:
        return {
            "error": (
                "maxBytes must be between "
                f"{COMMERCE_THUMBNAIL_MIN_BYTES} and {COMMERCE_THUMBNAIL_MAX_BYTES}"
            )
        }

    data = await get_commerce_thumbnail(image_url_value, max_bytes=maxBytes)
    if data and "error" not in data:
        return data

    return {"error": data.get("error", "Unknown error occurred") if data else "Unknown error occurred"}


@mcp.tool(meta=PASSAGES_TOOL_META)
async def passage_retrieval(query: str, numberOfPassages: int = 5) -> Dict[str, Any]:
    """
    Use passage_retrieval to extract highly relevant text snippets from documents.
    Useful when building answers, summaries, or even new documents from source material.
    Choose this tool when you need accurate, content-rich inputs to support generation beyond what a single answer can provide.
    
    Args:
        query (str): The search query.

        numberOfPassages (int, optional): How many passages to retrieve. Default: 5. Maximum: 20.
        
    Returns:
        Dict[str, Any]: Passage retrieval results or an error payload.
    """
    if not query:
        return {"error": "Query cannot be empty"}
    
    try:
        passages = await retrieve_passages(query=query, number_of_passages=numberOfPassages)

        return {"passages": passages}
    except Exception as e:
        return {"error": f"Error retrieving passages: {str(e)}"}


@mcp.tool(meta=ANSWER_TOOL_META)
async def answer_question(query: str) -> str:
    """
    Use answer_question when the query requires a complete, consistent, and well-structured answer.
    This tool uses a prompt-engineered LLM, combining passages and documents, with safeguards to reduce hallucinations, ensure factual accuracy, and enforce security constraints.
    Designed for delivering clear, direct answers that are ready to consume.
    
    Args:
        query (str): The question to answer.
        
    Returns:
        str: The generated answer with citations or error message.
    """
    if not query:
        return "Error: Query cannot be empty"
    
    try:
        return await generate_answer(query)
    except Exception as e:
        return f"Error generating answer: {str(e)}"
