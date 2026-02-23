import asyncio
import base64
import ipaddress
import logging
import os
import socket
import time
from uuid import uuid4
from urllib.parse import urlparse
from typing import Any, Dict, List, Optional, Sequence, Tuple
import httpx
import json
from dotenv import load_dotenv
from dataclasses import dataclass, field

load_dotenv()

# Coveo API constants
COVEO_SEARCH_API_ENDPOINT = "https://{org_id}.org.coveo.com/rest/search/v3?organizationId={org_id}"
COVEO_PASSAGES_API_ENDPOINT = "https://{org_id}.org.coveo.com/rest/search/v3/passages/retrieve?organizationId={org_id}"
COVEO_ANSWER_API_ENDPOINT = "https://{org_id}.org.coveo.com/rest/organizations/{org_id}/answer/v1/configs/{config_id}/generate"
COVEO_COMMERCE_SEARCH_API_ENDPOINT = "https://platform.cloud.coveo.com/rest/organizations/{organization_id}/commerce/v2/search"
API_KEY = os.getenv("COVEO_API_KEY")
ORG_ID = os.getenv("COVEO_ORGANIZATION_ID")
ANSWER_CONFIG_ID = os.getenv("COVEO_ANSWER_CONFIG_ID", "default")
COMMERCE_TRACKING_ID = os.getenv("COVEO_COMMERCE_TRACKING_ID")
COMMERCE_CLIENT_ID = os.getenv("COVEO_COMMERCE_CLIENT_ID")
COMMERCE_VIEW_URL = os.getenv("COVEO_COMMERCE_VIEW_URL")
USER_AGENT = "coveo-mcp-server/1.0"
DEFAULT_COMMERCE_VIEW_URL = "https://www.example.com/"
COMMERCE_SEARCH_MIN_RESULTS = 1
COMMERCE_SEARCH_DEFAULT_RESULTS = 5
COMMERCE_SEARCH_MAX_RESULTS = 20
COMMERCE_THUMBNAIL_TIMEOUT_SECONDS = 2.0
COMMERCE_THUMBNAIL_MIN_BYTES = 4_096
COMMERCE_THUMBNAIL_DEFAULT_MAX_BYTES = 524_288
COMMERCE_THUMBNAIL_MAX_BYTES = 524_288
INLINE_IMAGE_ALLOWED_MIME_TYPES = {
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/webp",
}
LOGGER = logging.getLogger("coveo_mcp_server.commerce")

@dataclass
class SearchContext:
    """Search context for Coveo queries."""
    q: str
    bearer_token: str = field(default_factory=lambda: API_KEY)
    organization_id: str = field(default_factory=lambda: ORG_ID)
    filter: Optional[str] = None
    locale: str = "en-US"
    timezone: str = "America/New_York"
    context: Optional[Dict[str, Any]] = None
    additionalFields: Optional[List[str]] = None


def format_search_response(response: Dict[str, Any], fields_to_include: List[str]) -> Dict[str, Any]:
    """
    Format the Coveo search response to include only specified fields.
    
    Args:
        response (Dict[str, Any]): The raw response from Coveo API.
        fields_to_include (List[str]): List of fields to include in the formatted response.
        
    Returns:
        Dict[str, Any]: Formatted response with only specified fields.
    """
    if not response or "results" not in response:
        return {"results": []}
    
    formatted_results = []
    for result in response["results"]:
        formatted_result = {field: result.get(field) for field in fields_to_include if field in result}
        formatted_results.append(formatted_result)
    
    return {"results": formatted_results}

def format_passage_retrieval_response(response: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Format the Coveo passage retrieval response to extract relevant passages.
    
    Args:
        response (List[Dict[str, Any]]): The raw list of passage items.
        
    Returns:
        List[Dict[str, Any]]: List of formatted passages without relevanceScore.
    """
    if not response:
        return []
    
    formatted_passages = []
    for item in response:
        passage = {
            "text": item.get("text", ""),
            "document": item.get("document", {})
        }
        formatted_passages.append(passage)
    
    return formatted_passages


def _coerce_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None

    if isinstance(value, (int, float)):
        return float(value)

    if isinstance(value, str):
        candidate = value.strip().replace(",", "")
        if not candidate:
            return None
        try:
            return float(candidate)
        except ValueError:
            return None

    return None


def _coerce_int(value: Any) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None

    if isinstance(value, int):
        return value

    if isinstance(value, float):
        return int(value)

    if isinstance(value, str):
        candidate = value.strip().replace(",", "")
        if not candidate:
            return None
        try:
            return int(float(candidate))
        except ValueError:
            return None

    return None


def _first_non_empty_string(record: Dict[str, Any], keys: Sequence[str]) -> Optional[str]:
    for key in keys:
        value = record.get(key)
        if isinstance(value, str):
            stripped_value = value.strip()
            if stripped_value:
                return stripped_value
    return None


def _thumbnail_trace_enabled() -> bool:
    return os.getenv("COVEO_COMMERCE_THUMBNAIL_TRACE", "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def _elapsed_ms(start_time: float) -> int:
    return int((time.perf_counter() - start_time) * 1000)


def _sanitize_url_for_trace(image_url: str) -> str:
    parsed = urlparse(image_url)
    if not parsed.scheme or not parsed.hostname:
        return image_url[:120]

    path = parsed.path or "/"
    normalized_path = path[:117] + "..." if len(path) > 120 else path
    return f"{parsed.scheme}://{parsed.hostname}{normalized_path}"


def _extract_image_url(product: Dict[str, Any]) -> Optional[str]:
    for key in (
        "ec_images",
        "ec_image",
        "ec_image_url",
        "ec_thumbnail",
        "imageUrl",
        "image",
        "thumbnailUrl",
        "thumbnail",
        "mainImage",
        "images",
    ):
        value = product.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()

        if isinstance(value, dict):
            nested_url = _first_non_empty_string(value, ("url", "src", "href", "uri"))
            if nested_url:
                return nested_url

        if isinstance(value, list):
            for item in value:
                if isinstance(item, str) and item.strip():
                    return item.strip()
                if isinstance(item, dict):
                    nested_url = _first_non_empty_string(item, ("url", "src", "href", "uri"))
                    if nested_url:
                        return nested_url

    return None


def _extract_price_and_currency(product: Dict[str, Any]) -> Tuple[Optional[float], Optional[str]]:
    currency = _first_non_empty_string(product, ("ec_currency", "ec_currency_code", "currency", "currencyCode"))

    for key in ("ec_price", "ec_promo_price", "ec_sale_price", "price", "currentPrice", "salePrice", "listPrice"):
        value = product.get(key)

        if isinstance(value, dict):
            if not currency:
                currency = _first_non_empty_string(
                    value,
                    ("ec_currency", "ec_currency_code", "currency", "currencyCode"),
                )

            for nested_key in ("value", "amount", "price"):
                parsed_value = _coerce_float(value.get(nested_key))
                if parsed_value is not None:
                    return parsed_value, currency
        else:
            parsed_value = _coerce_float(value)
            if parsed_value is not None:
                return parsed_value, currency

    return None, currency


def _extract_first_dict(product: Dict[str, Any], keys: Sequence[str]) -> Optional[Dict[str, Any]]:
    for key in keys:
        value = product.get(key)
        if isinstance(value, dict) and value:
            return value
    return None


def _coerce_float_from_product(product: Dict[str, Any], keys: Sequence[str]) -> Optional[float]:
    nested_keys = ("value", "amount", "rating", "score", "avg", "average", "count")
    for key in keys:
        value = product.get(key)
        if isinstance(value, dict):
            for nested_key in nested_keys:
                parsed = _coerce_float(value.get(nested_key))
                if parsed is not None:
                    return parsed
        else:
            parsed = _coerce_float(value)
            if parsed is not None:
                return parsed
    return None


def _coerce_int_from_product(product: Dict[str, Any], keys: Sequence[str]) -> Optional[int]:
    nested_keys = ("value", "amount", "count", "total")
    for key in keys:
        value = product.get(key)
        if isinstance(value, dict):
            for nested_key in nested_keys:
                parsed = _coerce_int(value.get(nested_key))
                if parsed is not None:
                    return parsed
        else:
            parsed = _coerce_int(value)
            if parsed is not None:
                return parsed
    return None


def _sanitize_metadata_value(value: Any, depth: int = 0) -> Any:
    if depth > 2:
        return None

    if isinstance(value, str):
        stripped = value.strip()
        return stripped if stripped else None

    if isinstance(value, (int, float, bool)):
        return value

    if isinstance(value, dict):
        sanitized: Dict[str, Any] = {}
        for key, nested_value in value.items():
            sanitized_value = _sanitize_metadata_value(nested_value, depth + 1)
            if sanitized_value is not None:
                sanitized[key] = sanitized_value
        return sanitized or None

    if isinstance(value, list):
        sanitized_items = []
        for item in value[:20]:
            sanitized_value = _sanitize_metadata_value(item, depth + 1)
            if sanitized_value is not None:
                sanitized_items.append(sanitized_value)
        return sanitized_items or None

    return None


def _extract_compact_metadata(product: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    excluded_keys = {
        "productId",
        "id",
        "permanentid",
        "sku",
        "ec_product_id",
        "ec_productid",
        "name",
        "title",
        "ec_name",
        "ec_title",
        "brand",
        "ec_brand",
        "manufacturer",
        "vendor",
        "description",
        "shortDescription",
        "excerpt",
        "ec_description",
        "imageUrl",
        "image",
        "images",
        "thumbnail",
        "thumbnailUrl",
        "mainImage",
        "ec_images",
        "ec_image",
        "ec_image_url",
        "ec_thumbnail",
        "clickUri",
        "clickableuri",
        "ec_url",
        "ec_product_url",
        "productUrl",
        "uri",
        "url",
        "price",
        "currentPrice",
        "salePrice",
        "listPrice",
        "ec_price",
        "ec_promo_price",
        "ec_sale_price",
        "currency",
        "currencyCode",
        "ec_currency",
        "ec_currency_code",
        "attributes",
        "ec_attributes",
        "specifications",
        "ec_specifications",
        "specs",
        "details",
        "metadata",
        "ec_metadata",
    }
    metadata: Dict[str, Any] = {}
    for key, value in product.items():
        if key in excluded_keys:
            continue

        sanitized_value = _sanitize_metadata_value(value)
        if sanitized_value is not None:
            metadata[key] = sanitized_value

    return metadata or None


def _extract_commerce_products(response: Dict[str, Any], depth: int = 0) -> List[Dict[str, Any]]:
    if depth > 4:
        return []

    for key in ("products", "items", "results"):
        value = response.get(key)
        if isinstance(value, list):
            return [item for item in value if isinstance(item, dict)]

    for key in ("productListing", "response", "result", "data"):
        nested = response.get(key)
        if isinstance(nested, dict):
            nested_products = _extract_commerce_products(nested, depth + 1)
            if nested_products:
                return nested_products

    return []


def _extract_total_count(response: Dict[str, Any], depth: int = 0) -> Optional[int]:
    if depth > 4:
        return None

    for key in ("totalCount", "total", "totalEntries", "totalNumberOfResults", "totalNumberOfProducts"):
        parsed_value = _coerce_int(response.get(key))
        if parsed_value is not None:
            return max(parsed_value, 0)

    pagination = response.get("pagination")
    if isinstance(pagination, dict):
        parsed_value = _extract_total_count(pagination, depth + 1)
        if parsed_value is not None:
            return parsed_value

    for key in ("productListing", "response", "result", "data"):
        nested = response.get(key)
        if isinstance(nested, dict):
            parsed_value = _extract_total_count(nested, depth + 1)
            if parsed_value is not None:
                return parsed_value

    return None


async def _is_safe_remote_image_url(image_url: str) -> bool:
    parsed = urlparse(image_url)
    if parsed.scheme.lower() not in {"http", "https"}:
        return False

    hostname = parsed.hostname
    if not hostname:
        return False

    normalized_host = hostname.strip().lower().rstrip(".")
    if not normalized_host:
        return False

    if normalized_host == "localhost" or normalized_host.endswith(".localhost"):
        return False

    try:
        host_ip = ipaddress.ip_address(normalized_host)
        return host_ip.is_global
    except ValueError:
        pass

    loop = asyncio.get_running_loop()
    try:
        address_info = await asyncio.wait_for(
            loop.getaddrinfo(normalized_host, None, proto=socket.IPPROTO_TCP),
            timeout=1.5,
        )
    except (socket.gaierror, asyncio.TimeoutError):
        return False
    except Exception:
        return False

    if not address_info:
        return False

    for _, _, _, _, sockaddr in address_info:
        if not sockaddr:
            return False

        try:
            resolved_ip = ipaddress.ip_address(sockaddr[0])
        except ValueError:
            return False

        if not resolved_ip.is_global:
            return False

    return True


async def _fetch_image_data_url(
    client: httpx.AsyncClient, image_url: str, *, timeout_seconds: float, max_bytes: int
) -> Optional[str]:
    trace_enabled = _thumbnail_trace_enabled()
    trace_id = uuid4().hex[:10]
    start_time = time.perf_counter()
    safe_url = _sanitize_url_for_trace(image_url)

    if trace_enabled:
        LOGGER.info(
            "commerce_thumbnail trace_id=%s event=start url=%s max_bytes=%d timeout_ms=%d",
            trace_id,
            safe_url,
            max_bytes,
            int(timeout_seconds * 1000),
        )

    if not await _is_safe_remote_image_url(image_url):
        if trace_enabled:
            LOGGER.info(
                "commerce_thumbnail trace_id=%s event=fail reason=unsafe_url url=%s elapsed_ms=%d",
                trace_id,
                safe_url,
                _elapsed_ms(start_time),
            )
        return None

    try:
        async with client.stream(
            "GET",
            image_url,
            headers={"User-Agent": USER_AGENT},
            timeout=timeout_seconds,
            follow_redirects=False,
        ) as response:
            status_code = int(getattr(response, "status_code", 200))

            if 300 <= status_code < 400:
                if trace_enabled:
                    LOGGER.info(
                        "commerce_thumbnail trace_id=%s event=fail reason=redirect_status url=%s status=%d elapsed_ms=%d",
                        trace_id,
                        safe_url,
                        status_code,
                        _elapsed_ms(start_time),
                    )
                return None

            response.raise_for_status()

            mime_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
            if mime_type not in INLINE_IMAGE_ALLOWED_MIME_TYPES:
                if trace_enabled:
                    LOGGER.info(
                        "commerce_thumbnail trace_id=%s event=fail reason=mime_not_allowed url=%s mime=%s elapsed_ms=%d",
                        trace_id,
                        safe_url,
                        mime_type or "unknown",
                        _elapsed_ms(start_time),
                    )
                return None

            content_length = _coerce_int(response.headers.get("content-length"))
            if content_length is not None and content_length > max_bytes:
                if trace_enabled:
                    LOGGER.info(
                        "commerce_thumbnail trace_id=%s event=fail reason=content_length_over_limit url=%s content_length=%d max_bytes=%d elapsed_ms=%d",
                        trace_id,
                        safe_url,
                        content_length,
                        max_bytes,
                        _elapsed_ms(start_time),
                    )
                return None

            image_bytes = bytearray()
            async for chunk in response.aiter_bytes():
                if not chunk:
                    continue
                image_bytes.extend(chunk)
                if len(image_bytes) > max_bytes:
                    if trace_enabled:
                        LOGGER.info(
                            "commerce_thumbnail trace_id=%s event=fail reason=payload_over_limit url=%s bytes_read=%d max_bytes=%d elapsed_ms=%d",
                            trace_id,
                            safe_url,
                            len(image_bytes),
                            max_bytes,
                            _elapsed_ms(start_time),
                        )
                    return None

            if not image_bytes:
                if trace_enabled:
                    LOGGER.info(
                        "commerce_thumbnail trace_id=%s event=fail reason=empty_body url=%s elapsed_ms=%d",
                        trace_id,
                        safe_url,
                        _elapsed_ms(start_time),
                    )
                return None

            encoded = base64.b64encode(bytes(image_bytes)).decode("ascii")
            if trace_enabled:
                LOGGER.info(
                    "commerce_thumbnail trace_id=%s event=success url=%s status=%d mime=%s bytes_read=%d elapsed_ms=%d",
                    trace_id,
                    safe_url,
                    status_code,
                    mime_type,
                    len(image_bytes),
                    _elapsed_ms(start_time),
                )
            return f"data:{mime_type};base64,{encoded}"
    except httpx.TimeoutException:
        if trace_enabled:
            LOGGER.info(
                "commerce_thumbnail trace_id=%s event=fail reason=timeout url=%s elapsed_ms=%d",
                trace_id,
                safe_url,
                _elapsed_ms(start_time),
            )
        return None
    except httpx.HTTPStatusError as exception:
        status_code = exception.response.status_code if exception.response is not None else -1
        if trace_enabled:
            LOGGER.info(
                "commerce_thumbnail trace_id=%s event=fail reason=http_error url=%s status=%d elapsed_ms=%d",
                trace_id,
                safe_url,
                status_code,
                _elapsed_ms(start_time),
            )
        return None
    except Exception:
        # Best effort only. A thumbnail fetch failure must not fail the tool call.
        if trace_enabled:
            LOGGER.info(
                "commerce_thumbnail trace_id=%s event=fail reason=exception url=%s elapsed_ms=%d",
                trace_id,
                safe_url,
                _elapsed_ms(start_time),
            )
        return None


async def get_commerce_thumbnail(
    image_url: str,
    max_bytes: int = COMMERCE_THUMBNAIL_DEFAULT_MAX_BYTES,
) -> Dict[str, Any]:
    """Fetch a single Commerce product image as a base64 data URL."""
    normalized_url = image_url.strip() if isinstance(image_url, str) else ""
    if not normalized_url:
        return {"error": "imageUrl cannot be empty"}

    bounded_max_bytes = max(COMMERCE_THUMBNAIL_MIN_BYTES, min(COMMERCE_THUMBNAIL_MAX_BYTES, max_bytes))

    async with httpx.AsyncClient() as client:
        image_data_url = await _fetch_image_data_url(
            client,
            normalized_url,
            timeout_seconds=COMMERCE_THUMBNAIL_TIMEOUT_SECONDS,
            max_bytes=bounded_max_bytes,
        )

    return {
        "imageUrl": normalized_url,
        "imageDataUrl": image_data_url,
    }


def _normalize_commerce_product(product: Dict[str, Any]) -> Dict[str, Any]:
    price, currency = _extract_price_and_currency(product)
    customer_rating = _coerce_float_from_product(
        product,
        ("customerRating", "rating", "averageRating", "score", "ec_rating"),
    )
    review_count = _coerce_int_from_product(
        product,
        ("reviewCount", "reviews", "ratingCount", "numberOfReviews", "ec_reviews"),
    )
    metadata: Dict[str, Any] = {}
    explicit_metadata = _extract_first_dict(product, ("metadata", "ec_metadata"))
    compact_metadata = _extract_compact_metadata(product)
    if explicit_metadata:
        metadata.update(explicit_metadata)
    if compact_metadata:
        for key, value in compact_metadata.items():
            metadata.setdefault(key, value)

    return {
        "productId": _first_non_empty_string(
            product,
            ("ec_product_id", "ec_productid", "productId", "id", "permanentid", "sku"),
        ),
        "name": _first_non_empty_string(product, ("ec_name", "name", "title", "ec_title")),
        "brand": _first_non_empty_string(product, ("ec_brand", "brand", "manufacturer", "vendor")),
        "description": _first_non_empty_string(product, ("ec_description", "description", "shortDescription", "excerpt")),
        "imageUrl": _extract_image_url(product),
        "clickUri": _first_non_empty_string(
            product,
            ("clickUri", "clickableuri", "ec_url", "ec_product_url", "productUrl", "url", "uri"),
        ),
        "price": price,
        "currency": currency,
        "customerRating": customer_rating,
        "reviewCount": review_count,
        "attributes": _extract_first_dict(product, ("attributes", "ec_attributes")),
        "specifications": _extract_first_dict(
            product,
            ("specifications", "ec_specifications", "specs", "details"),
        ),
        "metadata": metadata or None,
    }


def format_commerce_search_response(
    response: Dict[str, Any], *, query: str, page: int, per_page: int
) -> Dict[str, Any]:
    """Format the Coveo Commerce Search response to a stable product payload."""
    products = _extract_commerce_products(response)
    normalized_products = [_normalize_commerce_product(product) for product in products]
    total_count = _extract_total_count(response)

    return {
        "query": query,
        "page": page,
        "perPage": per_page,
        "totalCount": total_count if total_count is not None else len(normalized_products),
        "products": normalized_products,
    }

async def make_coveo_request(payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Make a request to the Coveo API with proper error handling."""
    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT
    }

    params = {}
    params["organizationId"] = ORG_ID

    endpoint = COVEO_SEARCH_API_ENDPOINT.format(
        org_id=ORG_ID
    )
    
    async with httpx.AsyncClient() as client:
        try:
            response = await client.post(endpoint, headers=headers, json=payload, params=params, timeout=30.0)
            response.raise_for_status()
            formatted_response = format_search_response(response.json(), payload.get("fieldsToInclude", []))
            return formatted_response
        except httpx.HTTPStatusError as e:
            return {"error": f"HTTP {e.response.status_code}: {e.response.text}"}
        except Exception as e:
            return {"error": f"Request failed: {str(e)}"}


async def search_commerce(
    query: str,
    number_of_results: int = COMMERCE_SEARCH_DEFAULT_RESULTS,
    page: int = 0,
) -> Dict[str, Any]:
    """Search products in Coveo Commerce API and return a normalized payload."""
    if number_of_results < COMMERCE_SEARCH_MIN_RESULTS or number_of_results > COMMERCE_SEARCH_MAX_RESULTS:
        return {
            "error": (
                "number_of_results must be between "
                f"{COMMERCE_SEARCH_MIN_RESULTS} and {COMMERCE_SEARCH_MAX_RESULTS}"
            )
        }

    if page < 0:
        return {"error": "page must be greater than or equal to 0"}

    api_key = (os.getenv("COVEO_API_KEY") or API_KEY or "").strip()
    organization_id = (os.getenv("COVEO_ORGANIZATION_ID") or ORG_ID or "").strip()
    tracking_id = (os.getenv("COVEO_COMMERCE_TRACKING_ID") or COMMERCE_TRACKING_ID or "").strip()
    client_id = (os.getenv("COVEO_COMMERCE_CLIENT_ID") or COMMERCE_CLIENT_ID or "").strip()
    view_url = (os.getenv("COVEO_COMMERCE_VIEW_URL") or COMMERCE_VIEW_URL or "").strip() or DEFAULT_COMMERCE_VIEW_URL

    if not api_key:
        return {"error": "COVEO_API_KEY is not configured"}
    if not organization_id:
        return {"error": "COVEO_ORGANIZATION_ID is not configured"}
    if not tracking_id:
        return {"error": "COVEO_COMMERCE_TRACKING_ID is not configured"}
    if not client_id:
        return {"error": "COVEO_COMMERCE_CLIENT_ID is not configured"}

    endpoint = COVEO_COMMERCE_SEARCH_API_ENDPOINT.format(organization_id=organization_id)
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
    }
    payload = {
        "trackingId": tracking_id,
        "clientId": client_id,
        "query": query,
        "page": page,
        "perPage": number_of_results,
        "country": "US",
        "currency": "USD",
        "language": "en",
        "context": {
            "view": {
                "url": view_url,
            },
        },
    }

    async with httpx.AsyncClient() as client:
        try:
            response = await client.post(endpoint, headers=headers, json=payload, timeout=30.0)
            response.raise_for_status()
            return format_commerce_search_response(
                response.json(),
                query=query,
                page=page,
                per_page=number_of_results,
            )
        except httpx.HTTPStatusError as e:
            return {"error": f"HTTP {e.response.status_code}: {e.response.text}"}
        except Exception as e:
            return {"error": f"Request failed: {str(e)}"}

async def retrieve_passages(query: str, number_of_passages: int = 5) -> Dict:
    """
    Retrieves passages from Coveo API.
    
    Args:
        query (str): The search query.
        number_of_passages (int): Maximum number of passages to retrieve.
        
    Returns:
        List[Passage]: List of retrieved passages.
    """
    search_context = SearchContext(q=query)
    endpoint = COVEO_PASSAGES_API_ENDPOINT.format(
        org_id=ORG_ID
    )
    
    is_oauth_token = search_context.bearer_token.startswith('x') and not search_context.bearer_token.startswith('xx')

    headers = {
        'Authorization': f'Bearer {search_context.bearer_token}',
        'Content-Type': 'application/json',
        'accept': 'application/json'
    }
    
    # Add organizationId in headers if using API Key
    if not is_oauth_token:
        headers['organizationId'] = search_context.organization_id

    # Only add organizationId as query parameter for OAuth tokens
    params = {}
    if is_oauth_token:
        params['organizationId'] = search_context.organization_id

    payload = {
        "query": search_context.q,
        "filter": search_context.filter,
        "maxPassages": number_of_passages,
        "localization": {
            "locale": search_context.locale,
            "timezone": search_context.timezone
        },
        "context": search_context.context or {},
        "additionalFields": search_context.additionalFields or [],
    }
    
    async with httpx.AsyncClient() as client:
        try:
            response = await client.post(endpoint, headers=headers, json=payload, params=params, timeout=30.0)
            response.raise_for_status()
            data = response.json()

            formatted_passages = format_passage_retrieval_response(data.get('items', []))
            
            return formatted_passages
            
        except httpx.HTTPStatusError as e:
            print(f"HTTP {e.response.status_code}: {e.response.text}")
            return []
        except Exception as e:
            print(f"Error retrieving passages: {str(e)}")
            return []

async def generate_answer(query: str) -> str:
    """
    Generates an answer using Coveo Answer API's streaming endpoint.
    
    Args:
        query (str): The question to answer.
        
    Returns:
        str: The generated answer or error message.
    """
    if not query:
        return "Error: Query cannot be empty"
    
    # Format the endpoint URL with organization ID and config ID
    endpoint = COVEO_ANSWER_API_ENDPOINT.format(
        org_id=ORG_ID,
        config_id=ANSWER_CONFIG_ID
    )
    
    headers = {
        'Authorization': f'Bearer {API_KEY}',
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Accept-Language': 'en-US',
        'User-Agent': USER_AGENT,
    }
    
    payload = {
        'q': query,
        'context': '',
        'pipelineRuleParameters': {
            'mlGenerativeQuestionAnswering': {
                'responseFormat': {
                    'contentFormat': ['text/markdown', 'text/plain']
                }
            }
        }
    }
    
    try:
        complete_answer = []
        citations = []
        
        async with httpx.AsyncClient() as client:
            async with client.stream('POST', endpoint, headers=headers, json=payload, timeout=60.0) as response:
                response.raise_for_status()
                
                async for line in response.aiter_lines():
                    if not line.strip() or not line.startswith('data:'):
                        continue
                    
                    # Extract the JSON data part
                    json_data = line.replace('data:', '').strip()
                    try:
                        data = json.loads(json_data)
                        payload_type = data.get('payloadType')
                        
                        # Process different types of responses
                        if payload_type == 'genqa.messageType':
                            payload = json.loads(data.get('payload', '{}'))
                            text_delta = payload.get('textDelta', '')
                            if text_delta:
                                complete_answer.append(text_delta)
                        
                        # Extract citations if available
                        elif payload_type == 'genqa.citationsType':
                            payload = json.loads(data.get('payload', '{}'))
                            citations = payload.get('citations', [])
                        
                        # Check for end of stream or errors
                        elif payload_type == 'genqa.endOfStreamType':
                            break
                        
                    except Exception as e:
                        print(f"Error parsing stream data: {str(e)}")
        
        # Combine answer parts
        answer_text = ''.join(complete_answer)
        
        # Format citations if available
        if citations:
            citation_text = "\n\n**Sources:**\n"
            for i, citation in enumerate(citations):
                title = citation.get('title', 'Untitled')
                click_uri = citation.get('clickUri', '#')
                citation_text += f"{i+1}. [{title}]({click_uri})\n"
            
            answer_text += citation_text
        
        return answer_text
    
    except httpx.HTTPStatusError as e:
        return f"Error: HTTP {e.response.status_code}: {e.response.text}"
    except Exception as e:
        return f"Error generating answer: {str(e)}"
