import os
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


def _normalize_commerce_product(product: Dict[str, Any]) -> Dict[str, Any]:
    price, currency = _extract_price_and_currency(product)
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


async def search_commerce(query: str, number_of_results: int = 5, page: int = 0) -> Dict[str, Any]:
    """Search products in Coveo Commerce API and return a normalized payload."""
    api_key = (os.getenv("COVEO_API_KEY") or API_KEY or "").strip()
    organization_id = (os.getenv("COVEO_ORGANIZATION_ID") or ORG_ID or "").strip()
    tracking_id = (os.getenv("COVEO_COMMERCE_TRACKING_ID") or COMMERCE_TRACKING_ID or "").strip()
    client_id = (os.getenv("COVEO_COMMERCE_CLIENT_ID") or COMMERCE_CLIENT_ID or "").strip()
    view_url = (os.getenv("COVEO_COMMERCE_VIEW_URL") or COMMERCE_VIEW_URL or "").strip() or "https://www.example.com/"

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
