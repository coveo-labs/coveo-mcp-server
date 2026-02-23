from unittest.mock import patch, AsyncMock
import os

import pytest

from coveo_mcp_server.server import (
    commerce_thumbnail_coveo,
    commerce_search_coveo,
    mcp,
    search_coveo,
    passage_retrieval,
    answer_question
)
from coveo_mcp_server.mcp_apps import (
    ANSWER_APP_URI,
    COMMERCE_SEARCH_APP_URI,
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
        "COVEO_ANSWER_CONFIG_ID": "mock-config-id",
        "COVEO_COMMERCE_TRACKING_ID": "mock-tracking-id",
        "COVEO_COMMERCE_CLIENT_ID": "58bb4b98-1daa-4767-8c15-90a0ea67645c",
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
async def test_commerce_search_coveo_success():
    """Test successful commerce search."""
    mock_search_commerce = AsyncMock()
    mock_search_commerce.return_value = {
        "query": "backpack",
        "page": 0,
        "perPage": 5,
        "totalCount": 1,
        "products": [
            {
                "productId": "prod-1",
                "name": "Premium Backpack",
                "brand": "Coveo",
                "price": 149.99,
                "currency": "USD",
                "clickUri": "https://example.com/products/prod-1",
            }
        ],
    }

    with patch("coveo_mcp_server.server.search_commerce", mock_search_commerce):
        result = await commerce_search_coveo("backpack", numberOfResults=5, page=0)

    assert result["query"] == "backpack"
    assert result["perPage"] == 5
    assert result["totalCount"] == 1
    assert len(result["products"]) == 1
    mock_search_commerce.assert_called_once_with(query="backpack", number_of_results=5, page=0)


@pytest.mark.asyncio
async def test_commerce_search_coveo_default_number_of_results():
    """Default numberOfResults should be 5 when omitted."""
    mock_search_commerce = AsyncMock()
    mock_search_commerce.return_value = {
        "query": "backpack",
        "page": 0,
        "perPage": 5,
        "totalCount": 0,
        "products": [],
    }

    with patch("coveo_mcp_server.server.search_commerce", mock_search_commerce):
        result = await commerce_search_coveo("backpack")

    assert result["perPage"] == 5
    mock_search_commerce.assert_called_once_with(query="backpack", number_of_results=5, page=0)


@pytest.mark.asyncio
async def test_commerce_search_coveo_accepts_min_and_max_number_of_results():
    """The tool should allow values from 1 to 20 inclusive."""
    mock_search_commerce = AsyncMock()
    mock_search_commerce.side_effect = [
        {
            "query": "backpack",
            "page": 0,
            "perPage": 1,
            "totalCount": 1,
            "products": [],
        },
        {
            "query": "backpack",
            "page": 0,
            "perPage": 20,
            "totalCount": 20,
            "products": [],
        },
    ]

    with patch("coveo_mcp_server.server.search_commerce", mock_search_commerce):
        min_result = await commerce_search_coveo("backpack", numberOfResults=1)
        max_result = await commerce_search_coveo("backpack", numberOfResults=20)

    assert min_result["perPage"] == 1
    assert max_result["perPage"] == 20
    assert mock_search_commerce.await_args_list[0].kwargs == {
        "query": "backpack",
        "number_of_results": 1,
        "page": 0,
    }
    assert mock_search_commerce.await_args_list[1].kwargs == {
        "query": "backpack",
        "number_of_results": 20,
        "page": 0,
    }


@pytest.mark.asyncio
async def test_commerce_search_coveo_error():
    """Test commerce search with upstream error."""
    mock_search_commerce = AsyncMock()
    mock_search_commerce.return_value = {"error": "API error"}

    with patch("coveo_mcp_server.server.search_commerce", mock_search_commerce):
        result = await commerce_search_coveo("backpack")

    assert result == {"error": "API error"}


@pytest.mark.asyncio
async def test_commerce_search_coveo_validation_errors():
    """Test commerce search validation errors."""
    result = await commerce_search_coveo("")
    assert result == {"error": "Query cannot be empty"}

    result = await commerce_search_coveo("backpack", numberOfResults=0)
    assert result == {"error": "numberOfResults must be between 1 and 20"}

    result = await commerce_search_coveo("backpack", page=-1)
    assert result == {"error": "page must be greater than or equal to 0"}


@pytest.mark.asyncio
async def test_commerce_thumbnail_coveo_success():
    """Test successful commerce thumbnail retrieval."""
    mock_thumbnail_tool = AsyncMock()
    mock_thumbnail_tool.return_value = {
        "imageUrl": "https://cdn.example.com/kayak.jpg",
        "imageDataUrl": "data:image/jpeg;base64,AAA",
    }

    with patch("coveo_mcp_server.server.get_commerce_thumbnail", mock_thumbnail_tool):
        result = await commerce_thumbnail_coveo("https://cdn.example.com/kayak.jpg", maxBytes=65536)

    assert result["imageUrl"] == "https://cdn.example.com/kayak.jpg"
    assert result["imageDataUrl"] == "data:image/jpeg;base64,AAA"
    mock_thumbnail_tool.assert_called_once_with("https://cdn.example.com/kayak.jpg", max_bytes=65536)


@pytest.mark.asyncio
async def test_commerce_thumbnail_coveo_uses_default_max_bytes():
    """Thumbnail tool should use configured default maxBytes when omitted."""
    mock_thumbnail_tool = AsyncMock()
    mock_thumbnail_tool.return_value = {
        "imageUrl": "https://cdn.example.com/kayak.jpg",
        "imageDataUrl": "data:image/jpeg;base64,AAA",
    }

    with patch("coveo_mcp_server.server.get_commerce_thumbnail", mock_thumbnail_tool):
        result = await commerce_thumbnail_coveo("https://cdn.example.com/kayak.jpg")

    assert result["imageDataUrl"] == "data:image/jpeg;base64,AAA"
    mock_thumbnail_tool.assert_called_once_with("https://cdn.example.com/kayak.jpg", max_bytes=524288)


@pytest.mark.asyncio
async def test_commerce_thumbnail_coveo_validation_errors():
    """Test thumbnail tool validation errors."""
    result = await commerce_thumbnail_coveo("")
    assert result == {"error": "imageUrl cannot be empty"}

    result = await commerce_thumbnail_coveo("https://cdn.example.com/kayak.jpg", maxBytes=2048)
    assert result == {"error": "maxBytes must be between 4096 and 524288"}

    result = await commerce_thumbnail_coveo("https://cdn.example.com/kayak.jpg", maxBytes=524289)
    assert result == {"error": "maxBytes must be between 4096 and 524288"}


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

    # Test commerce_search_coveo with empty query
    result = await commerce_search_coveo("")
    assert result == {"error": "Query cannot be empty"}


@pytest.mark.asyncio
async def test_tool_metadata_contains_mcp_app_links():
    """Ensure each tool publishes MCP App metadata."""
    tools = await mcp.list_tools()
    tools_by_name = {tool.name: tool for tool in tools}

    expected_uris = {
        "search_coveo": SEARCH_APP_URI,
        "passage_retrieval": PASSAGES_APP_URI,
        "answer_question": ANSWER_APP_URI,
        "commerce_search_coveo": COMMERCE_SEARCH_APP_URI,
    }

    for tool_name, expected_uri in expected_uris.items():
        assert tool_name in tools_by_name
        metadata = tools_by_name[tool_name].model_dump(by_alias=True).get("_meta")
        assert metadata is not None
        assert metadata["ui"]["resourceUri"] == expected_uri
        assert metadata["ui/resourceUri"] == expected_uri
        assert isinstance(metadata["ui"]["toolInvocation"]["invoking"], str)
        assert isinstance(metadata["ui"]["toolInvocation"]["invoked"], str)

    thumbnail_tool = tools_by_name["commerce_thumbnail_coveo"]
    thumbnail_meta = thumbnail_tool.model_dump(by_alias=True).get("_meta")
    assert thumbnail_meta is not None
    assert thumbnail_meta["ui"]["resourceUri"] == COMMERCE_SEARCH_APP_URI
    assert thumbnail_meta["ui/resourceUri"] == COMMERCE_SEARCH_APP_URI
    assert thumbnail_meta["ui"]["visibility"] == ["app"]
    assert thumbnail_meta["ui/visibility"] == ["app"]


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
        COMMERCE_SEARCH_APP_URI: 'data-app="commerce-search"',
    }

    for resource_uri in list_app_resource_uris():
        html = load_app_html(resource_uri)
        assert "<!doctype html>" in html.lower()
        assert "<main id=\"app\"" in html
        assert expected_markers[resource_uri] in html
