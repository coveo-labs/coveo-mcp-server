from unittest.mock import patch, AsyncMock
import os

import pytest

from coveo_mcp_server.server import (
    mcp,
    search_coveo,
    passage_retrieval,
    answer_question
)
from coveo_mcp_server.mcp_apps import (
    ANSWER_APP_URI,
    MCP_APP_MIME_TYPE,
    PASSAGES_APP_URI,
    SEARCH_APP_URI,
    list_app_resource_uris,
    load_app_html,
)


@pytest.fixture(autouse=True)
def mock_env_vars():
    """Fixture to mock environment variables for all tests."""
    with patch.dict(os.environ, {
        "COVEO_API_KEY": "mock-api-key",
        "COVEO_ORGANIZATION_ID": "mock-org-id",
        "COVEO_ANSWER_CONFIG_ID": "mock-config-id"
    }):
        yield


@pytest.mark.asyncio
async def test_search_coveo_success():
    """Test successful search."""
    # Setup mock response
    mock_make_request = AsyncMock()
    mock_make_request.return_value = {
        "results": [
            {
                "title": "Test Document",
                "excerpt": "This is a test excerpt",
                "uri": "https://example.com/doc"
            }
        ]
    }
    
    with patch('coveo_mcp_server.server.make_coveo_request', mock_make_request):
        # Call function
        result = await search_coveo("test query", numberOfResults=5)

        # Verify result
        assert "results" in result
        assert len(result["results"]) == 1
        assert result["results"][0]["title"] == "Test Document"
        assert result["results"][0]["excerpt"] == "This is a test excerpt"
        mock_make_request.assert_called_once()
        call_args = mock_make_request.call_args.args[0]
        assert call_args["q"] == "test query"
        assert call_args["numberOfResults"] == 5


@pytest.mark.asyncio
async def test_search_coveo_empty_results():
    """Test search with empty results."""
    # Setup mock response
    mock_make_request = AsyncMock()
    mock_make_request.return_value = {"results": []}
    
    with patch('coveo_mcp_server.server.make_coveo_request', mock_make_request):
        # Call function
        result = await search_coveo("test query")

        # Verify result
        assert result == {"results": []}


@pytest.mark.asyncio
async def test_search_coveo_error():
    """Test search with error."""
    # Setup mock response
    mock_make_request = AsyncMock()
    mock_make_request.return_value = {"error": "API error"}
    
    with patch('coveo_mcp_server.server.make_coveo_request', mock_make_request):
        # Call function
        result = await search_coveo("test query")

        # Verify result
        assert result == {"error": "API error"}


@pytest.mark.asyncio
async def test_passage_retrieval_success():
    """Test successful passage retrieval."""
    # Create mock passages as dictionaries (not MagicMock objects)
    mock_passages = [
        {
            "text": "This is a test passage",
            "document": {
                "title": "Test Document",
                "permanentid": "test-id",
                "clickableuri": "https://example.com/doc"
            }
        }
    ]
    mock_retrieve_passages = AsyncMock()
    mock_retrieve_passages.return_value = mock_passages
    
    with patch('coveo_mcp_server.server.retrieve_passages', mock_retrieve_passages):
        # Call function
        result = await passage_retrieval("test query")

        # Verify result
        assert "passages" in result
        assert len(result["passages"]) == 1
        assert result["passages"][0]["text"] == "This is a test passage"
        assert result["passages"][0]["document"]["title"] == "Test Document"
        mock_retrieve_passages.assert_called_once_with(query="test query", number_of_passages=5)


@pytest.mark.asyncio
async def test_passage_retrieval_empty():
    """Test passage retrieval with no results."""
    # Setup mock to return empty list
    mock_retrieve_passages = AsyncMock()
    mock_retrieve_passages.return_value = []
    
    with patch('coveo_mcp_server.server.retrieve_passages', mock_retrieve_passages):
        # Call function
        result = await passage_retrieval("test query")

        # Verify result
        assert result == {"passages": []}


@pytest.mark.asyncio
async def test_passage_retrieval_exception():
    """Test passage retrieval with exception."""
    # Setup mock to raise exception
    mock_retrieve_passages = AsyncMock()
    mock_retrieve_passages.side_effect = Exception("Test exception")
    
    with patch('coveo_mcp_server.server.retrieve_passages', mock_retrieve_passages):
        # Call function
        result = await passage_retrieval("test query")

        # Verify result
        assert "error" in result
        assert "Error retrieving passages:" in result["error"]
        assert "Test exception" in result["error"]


@pytest.mark.asyncio
async def test_answer_question_success():
    """Test successful answer generation."""
    # Setup mock response
    mock_generate_answer = AsyncMock()
    mock_generate_answer.return_value = "This is the answer."
    
    with patch('coveo_mcp_server.server.generate_answer', mock_generate_answer):
        # Call function
        result = await answer_question("test question")

        # Verify result
        assert result == "This is the answer."
        mock_generate_answer.assert_called_once_with("test question")


@pytest.mark.asyncio
async def test_answer_question_exception():
    """Test answer generation with exception."""
    # Setup mock to raise exception
    mock_generate_answer = AsyncMock()
    mock_generate_answer.side_effect = Exception("Test exception")
    
    with patch('coveo_mcp_server.server.generate_answer', mock_generate_answer):
        # Call function
        result = await answer_question("test question")

        # Verify result
        assert "Error generating answer:" in result
        assert "Test exception" in result

@pytest.mark.asyncio
async def test_empty_queries():
    """Test all tools with empty queries."""
    # Test passage_retrieval with empty query
    result = await passage_retrieval("")
    assert result == {"error": "Query cannot be empty"}

    # Test answer_question with empty query
    result = await answer_question("")
    assert result == "Error: Query cannot be empty"


@pytest.mark.asyncio
async def test_tool_metadata_contains_mcp_app_links():
    """Ensure each tool publishes MCP App metadata."""
    tools = await mcp.list_tools()
    tools_by_name = {tool.name: tool for tool in tools}

    expected_uris = {
        "search_coveo": SEARCH_APP_URI,
        "passage_retrieval": PASSAGES_APP_URI,
        "answer_question": ANSWER_APP_URI,
    }

    for tool_name, expected_uri in expected_uris.items():
        assert tool_name in tools_by_name
        metadata = tools_by_name[tool_name].model_dump(by_alias=True).get("_meta")
        assert metadata is not None
        assert metadata["ui"]["resourceUri"] == expected_uri
        assert metadata["ui/resourceUri"] == expected_uri
        assert isinstance(metadata["ui"]["toolInvocation"]["invoking"], str)
        assert isinstance(metadata["ui"]["toolInvocation"]["invoked"], str)


@pytest.mark.asyncio
async def test_list_resources_contains_mcp_apps():
    """Ensure MCP App resources are exposed with the expected MIME type."""
    resources = await mcp.list_resources()
    resources_by_uri = {str(resource.uri): resource for resource in resources}

    for resource_uri in list_app_resource_uris():
        assert resource_uri in resources_by_uri
        assert resources_by_uri[resource_uri].mimeType == MCP_APP_MIME_TYPE


def test_load_app_html_returns_compiled_assets():
    """Ensure all compiled MCP App HTML assets are readable."""
    expected_markers = {
        SEARCH_APP_URI: 'data-app="search"',
        PASSAGES_APP_URI: 'data-app="passages"',
        ANSWER_APP_URI: 'data-app="answer"',
    }

    for resource_uri in list_app_resource_uris():
        html = load_app_html(resource_uri)
        assert "<!doctype html>" in html.lower()
        assert "<main id=\"app\"" in html
        assert expected_markers[resource_uri] in html
