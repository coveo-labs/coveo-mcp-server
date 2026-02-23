import unittest
from unittest.mock import patch, AsyncMock, MagicMock
import json
import os
from typing import Dict, Any

import pytest
import httpx

from coveo_mcp_server.coveo_api import (
    _fetch_image_data_url,
    _is_safe_remote_image_url,
    format_commerce_search_response,
    get_commerce_thumbnail,
    generate_answer,
    make_coveo_request,
    format_search_response,
    format_passage_retrieval_response,
    retrieve_passages,
    search_commerce,
    SearchContext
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
        "COVEO_COMMERCE_VIEW_URL": "https://www.example.com/",
    }):
        yield


def test_format_search_response():
    """Test formatting of search responses."""
    # Test with complete data
    response = {
        "results": [
            {
                "title": "Test Document",
                "excerpt": "This is a test excerpt",
                "uri": "https://example.com/doc",
                "extra_field": "should be excluded"
            }
        ]
    }
    fields_to_include = ["title", "excerpt", "uri"]
    formatted = format_search_response(response, fields_to_include)
    
    assert "results" in formatted
    assert len(formatted["results"]) == 1
    assert formatted["results"][0]["title"] == "Test Document"
    assert formatted["results"][0]["excerpt"] == "This is a test excerpt"
    assert formatted["results"][0]["uri"] == "https://example.com/doc"
    assert "extra_field" not in formatted["results"][0]

    # Test with missing data
    response = {"results": [{}]}
    formatted = format_search_response(response, fields_to_include)
    assert "results" in formatted
    assert len(formatted["results"]) == 1
    
    # Test with empty response
    response = {}
    formatted = format_search_response(response, fields_to_include)
    assert formatted == {"results": []}


@pytest.mark.asyncio
async def test_make_coveo_request_success():
    """Test successful Coveo API request."""
    # Setup mock response
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {"results": [{"title": "Test Result"}]}
    
    # Mock the AsyncClient as context manager
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    with patch('httpx.AsyncClient', return_value=mock_client):
        # Call function
        params = {"q": "test query", "numberOfResults": 5, "fieldsToInclude": ["title"]}
        result = await make_coveo_request(params)
        
        # Verify result
        expected = {"results": [{"title": "Test Result"}]}
        assert result == expected


@pytest.mark.asyncio
async def test_make_coveo_request_http_error():
    """Test Coveo API request with HTTP error."""
    # Setup mock response that raises HTTP error
    mock_response = MagicMock()
    mock_response.raise_for_status.side_effect = httpx.HTTPStatusError(
        "HTTP Error", request=MagicMock(), response=MagicMock()
    )
    
    # Mock the AsyncClient as context manager
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    with patch('httpx.AsyncClient', return_value=mock_client):
        # Call function
        params = {"q": "test query"}
        result = await make_coveo_request(params)
        
        # Verify result contains error
        assert "error" in result


@pytest.mark.asyncio
async def test_make_coveo_request_exception():
    """Test Coveo API request with general exception."""
    # Mock the AsyncClient to raise exception
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(side_effect=Exception("Test exception"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    with patch('httpx.AsyncClient', return_value=mock_client):
        # Call function
        params = {"q": "test query"}
        result = await make_coveo_request(params)
        
        # Verify result contains error
        assert "error" in result
        assert "Test exception" in result["error"]


@pytest.mark.asyncio
async def test_retrieve_passages_success():
    """Test successful retrieval of passages."""
    # Setup mock response
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {
        "items": [
            {
                "text": "This is a test passage",
                "relevanceScore": 0.95,
                "document": {
                    "title": "Test Document",
                    "permanentid": "test-id",
                    "clickableuri": "https://example.com/doc"
                }
            }
        ]
    }
    
    # Mock the AsyncClient as context manager
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    # Patch the global variables and the client
    with patch('coveo_mcp_server.coveo_api.API_KEY', 'mock-api-key'), \
         patch('coveo_mcp_server.coveo_api.ORG_ID', 'mock-org-id'), \
         patch('httpx.AsyncClient', return_value=mock_client):
        
        # Call function
        result = await retrieve_passages("test query")
        
        # Verify result
        assert len(result) == 1
        assert isinstance(result[0], dict)
        assert result[0]["text"] == "This is a test passage"
        assert result[0]["document"]["title"] == "Test Document"
        assert result[0]["document"]["permanentid"] == "test-id"
        assert result[0]["document"]["clickableuri"] == "https://example.com/doc"


@pytest.mark.asyncio
async def test_retrieve_passages_http_error():
    """Test passage retrieval with HTTP error."""
    # Setup mock response that raises HTTP error
    mock_response = MagicMock()
    mock_response.raise_for_status.side_effect = httpx.HTTPStatusError(
        "HTTP Error", request=MagicMock(), response=MagicMock()
    )
    
    # Mock the AsyncClient as context manager
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    # Patch the global variables and the client
    with patch('coveo_mcp_server.coveo_api.API_KEY', 'mock-api-key'), \
         patch('coveo_mcp_server.coveo_api.ORG_ID', 'mock-org-id'), \
         patch('httpx.AsyncClient', return_value=mock_client):
        
        # Call function
        result = await retrieve_passages("test query")
        
        # Verify result is empty list on HTTP error
        assert result == []


@pytest.mark.asyncio
async def test_retrieve_passages_exception():
    """Test passage retrieval with general exception."""
    # Mock the AsyncClient to raise exception
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(side_effect=Exception("Test exception"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    # Patch the global variables and the client
    with patch('coveo_mcp_server.coveo_api.API_KEY', 'mock-api-key'), \
         patch('coveo_mcp_server.coveo_api.ORG_ID', 'mock-org-id'), \
         patch('httpx.AsyncClient', return_value=mock_client):
        
        # Call function
        result = await retrieve_passages("test query")
        
        # Verify result is empty list on exception
        assert result == []


@pytest.mark.asyncio
async def test_generate_answer_success():
    """Test successful answer generation."""
    # Create a proper async context manager mock
    class MockStreamResponse:
        async def __aenter__(self):
            return self
        
        async def __aexit__(self, exc_type, exc_val, exc_tb):
            return None
        
        def raise_for_status(self):
            pass
        
        async def aiter_lines(self):
            lines = [
                'data:{"payloadType":"genqa.messageType","payload":"{\\"textDelta\\":\\"This is \\"}"}',
                'data:{"payloadType":"genqa.messageType","payload":"{\\"textDelta\\":\\"a test answer\\"}"}',
                'data:{"payloadType":"genqa.citationsType","payload":"{\\"citations\\":[{\\"title\\":\\"Citation Title\\",\\"clickUri\\":\\"https://example.com/citation\\"}]}"}',
                'data:{"payloadType":"genqa.endOfStreamType"}'
            ]
            for line in lines:
                yield line
    
    # Mock the AsyncClient as context manager
    mock_client = AsyncMock()
    mock_client.stream = MagicMock(return_value=MockStreamResponse())
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    with patch('httpx.AsyncClient', return_value=mock_client):
        # Call function
        result = await generate_answer("test question")
        
        # Verify result
        assert "This is a test answer" in result
        assert "Citation Title" in result
        assert "https://example.com/citation" in result


@pytest.mark.asyncio
async def test_generate_answer_http_error():
    """Test answer generation with HTTP error."""
    # Create a proper async context manager mock that raises HTTPStatusError
    class MockStreamResponse:
        async def __aenter__(self):
            return self
        
        async def __aexit__(self, exc_type, exc_val, exc_tb):
            return None
        
        def raise_for_status(self):
            response_mock = MagicMock()
            response_mock.status_code = 400
            response_mock.text = "Bad Request"
            raise httpx.HTTPStatusError(
                "HTTP Error", request=MagicMock(), response=response_mock
            )
        
        async def aiter_lines(self):
            # This should not be reached since raise_for_status should raise
            return []
    
    mock_client = AsyncMock()
    mock_client.stream = MagicMock(return_value=MockStreamResponse())
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    with patch('httpx.AsyncClient', return_value=mock_client):
        # Call function
        result = await generate_answer("test question")
        
        # Verify result contains error
        assert "Error: HTTP 400" in result


@pytest.mark.asyncio
async def test_generate_answer_exception():
    """Test answer generation with general exception."""
    # Mock the AsyncClient to raise exception during stream call
    mock_client = AsyncMock()
    mock_client.stream = MagicMock(side_effect=Exception("Test exception"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    
    with patch('httpx.AsyncClient', return_value=mock_client):
        # Call function
        result = await generate_answer("test question")
        
        # Verify result contains error
        assert "Error generating answer: Test exception" in result


def test_format_commerce_search_response_with_fallbacks():
    """Test formatting of commerce search responses with fallback extraction."""
    response = {
        "result": {
            "products": [
                {
                    "productId": "prod-1",
                    "name": "Premium Backpack",
                    "brand": "Coveo",
                    "description": "Durable and lightweight",
                    "imageUrl": "https://example.com/bag.jpg",
                    "clickUri": "https://example.com/products/prod-1",
                    "price": 149.99,
                    "currency": "USD",
                },
                {
                    "id": "prod-2",
                    "title": "Unnamed",
                    "price": {"amount": "25.00"},
                },
            ],
            "pagination": {"totalEntries": 23},
        }
    }

    formatted = format_commerce_search_response(response, query="backpack", page=1, per_page=5)

    assert formatted["query"] == "backpack"
    assert formatted["page"] == 1
    assert formatted["perPage"] == 5
    assert formatted["totalCount"] == 23
    assert len(formatted["products"]) == 2

    first_product = formatted["products"][0]
    assert first_product["productId"] == "prod-1"
    assert first_product["name"] == "Premium Backpack"
    assert first_product["brand"] == "Coveo"
    assert first_product["price"] == 149.99
    assert first_product["currency"] == "USD"

    second_product = formatted["products"][1]
    assert second_product["productId"] == "prod-2"
    assert second_product["price"] == 25.0
    assert second_product["currency"] is None


def test_format_commerce_search_response_maps_ec_fields():
    """Test formatting of commerce responses containing ec_* fields."""
    response = {
        "products": [
            {
                "ec_product_id": "gid://shopify/ProductVariant/50677279588626",
                "ec_name": "Bakt 9520 Kayak",
                "ec_brand": "Barca",
                "ec_description": "Inflatable touring kayak",
                "ec_images": [{"uri": "https://cdn.example.com/kayak.jpg"}],
                "ec_price": "499.90",
                "ec_currency": "USD",
                "ec_url": "https://barca-sports.myshopify.com/products/bakt_9520",
            }
        ],
        "totalCount": 1,
    }

    formatted = format_commerce_search_response(response, query="kayak", page=0, per_page=5)
    assert formatted["totalCount"] == 1
    assert len(formatted["products"]) == 1

    product = formatted["products"][0]
    assert product["productId"] == "gid://shopify/ProductVariant/50677279588626"
    assert product["name"] == "Bakt 9520 Kayak"
    assert product["brand"] == "Barca"
    assert product["description"] == "Inflatable touring kayak"
    assert product["imageUrl"] == "https://cdn.example.com/kayak.jpg"
    assert product["clickUri"] == "https://barca-sports.myshopify.com/products/bakt_9520"
    assert product["price"] == 499.9
    assert product["currency"] == "USD"


def test_format_commerce_search_response_includes_comparison_metadata():
    """Comparison-related metadata should be preserved from commerce products."""
    response = {
        "products": [
            {
                "productId": "prod-1",
                "name": "Hydra Suit",
                "material": "Recycled Nylon",
                "uvProtection": "UPF 50+",
                "dryingSpeed": "Quick Dry",
                "customerRating": "4.6",
                "reviewCount": "132",
                "attributes": {
                    "fit": "Slim",
                    "season": "Summer",
                },
                "specifications": {
                    "thicknessMm": 3,
                },
            }
        ],
        "totalCount": 1,
    }

    formatted = format_commerce_search_response(response, query="hydra", page=0, per_page=5)
    product = formatted["products"][0]

    assert product["customerRating"] == 4.6
    assert product["reviewCount"] == 132
    assert product["attributes"]["fit"] == "Slim"
    assert product["specifications"]["thicknessMm"] == 3
    assert product["metadata"]["material"] == "Recycled Nylon"
    assert product["metadata"]["uvProtection"] == "UPF 50+"
    assert product["metadata"]["dryingSpeed"] == "Quick Dry"


@pytest.mark.asyncio
async def test_search_commerce_success():
    """Test successful commerce search request and normalization."""
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {
        "products": [
            {
                "productId": "prod-1",
                "name": "Premium Backpack",
                "price": {"amount": "149.99", "currency": "USD"},
                "clickUri": "https://example.com/products/prod-1",
            }
        ],
        "totalCount": 1,
    }

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("httpx.AsyncClient", return_value=mock_client), \
         patch("coveo_mcp_server.coveo_api.API_KEY", "mock-api-key"), \
         patch("coveo_mcp_server.coveo_api.ORG_ID", "mock-org-id"), \
         patch("coveo_mcp_server.coveo_api.COMMERCE_TRACKING_ID", "mock-tracking-id"):
        result = await search_commerce("backpack", number_of_results=5, page=0)

    assert result["query"] == "backpack"
    assert result["perPage"] == 5
    assert result["page"] == 0
    assert result["totalCount"] == 1
    assert len(result["products"]) == 1
    assert result["products"][0]["productId"] == "prod-1"

    post_call = mock_client.post.call_args
    assert "commerce/v2/search" in post_call.args[0]
    assert post_call.kwargs["json"]["query"] == "backpack"
    assert post_call.kwargs["json"]["trackingId"] == "mock-tracking-id"
    assert post_call.kwargs["json"]["clientId"] == "58bb4b98-1daa-4767-8c15-90a0ea67645c"
    assert post_call.kwargs["json"]["perPage"] == 5
    assert post_call.kwargs["json"]["context"] == {"view": {"url": "https://www.example.com/"}}


@pytest.mark.asyncio
async def test_search_commerce_accepts_max_number_of_results():
    """Commerce search should support requesting up to 20 products."""
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {"products": [], "totalCount": 0}

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("httpx.AsyncClient", return_value=mock_client), \
         patch("coveo_mcp_server.coveo_api.API_KEY", "mock-api-key"), \
         patch("coveo_mcp_server.coveo_api.ORG_ID", "mock-org-id"), \
         patch("coveo_mcp_server.coveo_api.COMMERCE_TRACKING_ID", "mock-tracking-id"):
        result = await search_commerce("backpack", number_of_results=20, page=0)

    assert result["perPage"] == 20
    post_call = mock_client.post.call_args
    assert post_call.kwargs["json"]["perPage"] == 20


@pytest.mark.asyncio
async def test_search_commerce_rejects_out_of_range_number_of_results():
    """Out-of-range product limits should be rejected before network requests."""
    with patch("httpx.AsyncClient") as mock_client:
        low_result = await search_commerce("backpack", number_of_results=0)
        high_result = await search_commerce("backpack", number_of_results=21)

    assert low_result == {"error": "number_of_results must be between 1 and 20"}
    assert high_result == {"error": "number_of_results must be between 1 and 20"}
    mock_client.assert_not_called()


@pytest.mark.asyncio
async def test_search_commerce_http_error():
    """Test commerce search request with HTTP error."""
    mock_http_response = MagicMock()
    mock_http_response.status_code = 403
    mock_http_response.text = "Forbidden"

    mock_response = MagicMock()
    mock_response.raise_for_status.side_effect = httpx.HTTPStatusError(
        "HTTP Error", request=MagicMock(), response=mock_http_response
    )

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("httpx.AsyncClient", return_value=mock_client), \
         patch("coveo_mcp_server.coveo_api.API_KEY", "mock-api-key"), \
         patch("coveo_mcp_server.coveo_api.ORG_ID", "mock-org-id"), \
         patch("coveo_mcp_server.coveo_api.COMMERCE_TRACKING_ID", "mock-tracking-id"):
        result = await search_commerce("backpack")

    assert result == {"error": "HTTP 403: Forbidden"}


@pytest.mark.asyncio
async def test_search_commerce_exception():
    """Test commerce search request with general exception."""
    mock_client = AsyncMock()
    mock_client.post = AsyncMock(side_effect=Exception("Connection failure"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("httpx.AsyncClient", return_value=mock_client), \
         patch("coveo_mcp_server.coveo_api.API_KEY", "mock-api-key"), \
         patch("coveo_mcp_server.coveo_api.ORG_ID", "mock-org-id"), \
         patch("coveo_mcp_server.coveo_api.COMMERCE_TRACKING_ID", "mock-tracking-id"):
        result = await search_commerce("backpack")

    assert "error" in result
    assert "Connection failure" in result["error"]


@pytest.mark.asyncio
async def test_search_commerce_blank_tracking_id_is_rejected_locally():
    """Whitespace tracking IDs should not be sent to Coveo."""
    with patch.dict(
        os.environ,
        {
            "COVEO_API_KEY": "mock-api-key",
            "COVEO_ORGANIZATION_ID": "mock-org-id",
            "COVEO_COMMERCE_TRACKING_ID": "   ",
        },
        clear=False,
    ):
        result = await search_commerce("backpack")

    assert result == {"error": "COVEO_COMMERCE_TRACKING_ID is not configured"}


@pytest.mark.asyncio
async def test_search_commerce_blank_client_id_is_rejected_locally():
    """Whitespace client IDs should not be sent to Coveo."""
    with patch.dict(
        os.environ,
        {
            "COVEO_API_KEY": "mock-api-key",
            "COVEO_ORGANIZATION_ID": "mock-org-id",
            "COVEO_COMMERCE_TRACKING_ID": "mock-tracking-id",
            "COVEO_COMMERCE_CLIENT_ID": "  ",
        },
        clear=False,
    ):
        result = await search_commerce("backpack")

    assert result == {"error": "COVEO_COMMERCE_CLIENT_ID is not configured"}


@pytest.mark.asyncio
async def test_search_commerce_uses_view_url_from_env():
    """Commerce view URL can be overridden through environment variables."""
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {"products": [], "totalCount": 0}

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("httpx.AsyncClient", return_value=mock_client), patch.dict(
        os.environ,
        {
            "COVEO_API_KEY": "mock-api-key",
            "COVEO_ORGANIZATION_ID": "mock-org-id",
            "COVEO_COMMERCE_TRACKING_ID": "mock-tracking-id",
            "COVEO_COMMERCE_VIEW_URL": "https://shop.example.com/category/backpacks",
        },
        clear=False,
    ):
        await search_commerce("backpack")

    post_call = mock_client.post.call_args
    assert post_call.kwargs["json"]["context"]["view"]["url"] == "https://shop.example.com/category/backpacks"


@pytest.mark.asyncio
async def test_is_safe_remote_image_url_blocks_local_and_non_http_targets():
    """Only public http/https hosts are accepted for inline thumbnail fetches."""
    assert not await _is_safe_remote_image_url("data:image/png;base64,AAA")
    assert not await _is_safe_remote_image_url("https://127.0.0.1/image.png")
    assert not await _is_safe_remote_image_url("https://10.0.0.10/image.png")
    assert await _is_safe_remote_image_url("https://8.8.8.8/image.png")


@pytest.mark.asyncio
async def test_fetch_image_data_url_success():
    """A valid image response should be converted to a base64 data URL."""

    class MockImageResponse:
        def __init__(self, headers, chunks):
            self.headers = headers
            self._chunks = chunks

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            return None

        def raise_for_status(self):
            return None

        async def aiter_bytes(self):
            for chunk in self._chunks:
                yield chunk

    class MockImageClient:
        def __init__(self, response):
            self._response = response

        def stream(self, *_args, **_kwargs):
            return self._response

    response = MockImageResponse(
        headers={"content-type": "image/png; charset=utf-8"},
        chunks=[b"\x89PNG\r\n", b"fake-image-bytes"],
    )
    client = MockImageClient(response)

    result = await _fetch_image_data_url(
        client,
        "https://8.8.8.8/image.png",
        timeout_seconds=2.0,
        max_bytes=1_024,
    )

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")


@pytest.mark.asyncio
async def test_fetch_image_data_url_rejects_non_image_mime_and_oversize():
    """Inline conversion should reject invalid MIME types and oversized payloads."""

    class MockImageResponse:
        def __init__(self, headers, chunks):
            self.headers = headers
            self._chunks = chunks

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            return None

        def raise_for_status(self):
            return None

        async def aiter_bytes(self):
            for chunk in self._chunks:
                yield chunk

    class MockImageClient:
        def __init__(self, response):
            self._response = response

        def stream(self, *_args, **_kwargs):
            return self._response

    non_image_result = await _fetch_image_data_url(
        MockImageClient(MockImageResponse({"content-type": "text/html"}, [b"<html>"])),
        "https://8.8.8.8/asset",
        timeout_seconds=2.0,
        max_bytes=1_024,
    )
    assert non_image_result is None

    oversized_result = await _fetch_image_data_url(
        MockImageClient(MockImageResponse({"content-type": "image/jpeg"}, [b"a" * 50])),
        "https://8.8.8.8/asset.jpg",
        timeout_seconds=2.0,
        max_bytes=16,
    )
    assert oversized_result is None


@pytest.mark.asyncio
async def test_get_commerce_thumbnail_success():
    """Thumbnail helper should return normalized image data URL payload."""
    with patch(
        "coveo_mcp_server.coveo_api._fetch_image_data_url",
        AsyncMock(return_value="data:image/png;base64,AAA"),
    ):
        result = await get_commerce_thumbnail("https://cdn.example.com/kayak.png", max_bytes=65536)

    assert result == {
        "imageUrl": "https://cdn.example.com/kayak.png",
        "imageDataUrl": "data:image/png;base64,AAA",
    }


@pytest.mark.asyncio
async def test_get_commerce_thumbnail_clamps_max_bytes_to_configured_limit():
    """Thumbnail helper clamps oversized max_bytes input to configured max."""
    mock_fetch = AsyncMock(return_value="data:image/png;base64,AAA")

    with patch("coveo_mcp_server.coveo_api._fetch_image_data_url", mock_fetch):
        await get_commerce_thumbnail("https://cdn.example.com/kayak.png", max_bytes=999_999)

    assert mock_fetch.call_count == 1
    assert mock_fetch.call_args.kwargs["max_bytes"] == 524_288


@pytest.mark.asyncio
async def test_get_commerce_thumbnail_validation_error():
    """Thumbnail helper validates non-empty image URL."""
    result = await get_commerce_thumbnail("   ")
    assert result == {"error": "imageUrl cannot be empty"}
