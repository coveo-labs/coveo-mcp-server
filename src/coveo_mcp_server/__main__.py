import logging
import os
import sys
from coveo_mcp_server.server import mcp


def _is_true(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _configure_logging() -> logging.Logger:
    # Keep logs on stderr so stdio JSON-RPC on stdout stays clean.
    default_level = "DEBUG" if _is_true(os.getenv("MCP_DEBUG", "false")) else "INFO"
    level_name = os.getenv("MCP_LOG_LEVEL", default_level).upper()
    level = getattr(logging, level_name, logging.INFO)
    logging.basicConfig(
        level=level,
        stream=sys.stderr,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    return logging.getLogger("coveo_mcp_server")


if __name__ == "__main__":
    logger = _configure_logging()

    use_stdio = _is_true(os.getenv("USE_STDIO", "false"))
    transport = "stdio" if use_stdio else "streamable-http"
    logger.info("Starting Coveo MCP Server (transport=%s)", transport)

    if transport == "streamable-http":
        logger.info("Streamable HTTP endpoint: http://127.0.0.1:8000/mcp")

    mcp.run(transport=transport)
