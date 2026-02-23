import importlib.metadata as importlib_metadata
import logging
import os
import re
import sys
from coveo_mcp_server.server import mcp

MCP_MIN_VERSION = (1, 26, 0)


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


def _parse_semver(version: str) -> tuple[int, int, int] | None:
    match = re.match(r"^\s*(\d+)\.(\d+)\.(\d+)", version)
    if not match:
        return None

    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


def _is_mcp_version_supported(
    version: str,
    minimum: tuple[int, int, int] = MCP_MIN_VERSION,
) -> bool:
    parsed_version = _parse_semver(version)
    if parsed_version is None:
        # If version format is unknown, avoid blocking startup.
        return True

    return parsed_version >= minimum


def _verify_mcp_runtime_version(logger: logging.Logger) -> bool:
    try:
        current_version = importlib_metadata.version("mcp")
    except importlib_metadata.PackageNotFoundError:
        logger.error(
            "Package 'mcp' is not installed. Install dependencies with `uv pip install -e '.[dev]'`."
        )
        return False

    if _is_mcp_version_supported(current_version):
        return True

    minimum_version = ".".join(str(part) for part in MCP_MIN_VERSION)
    logger.error(
        "Unsupported mcp version %s detected (requires >= %s). "
        "Run `uv pip install -e '.[dev]'` and start with `.venv/bin/python -m coveo_mcp_server` "
        "or `uv run python -m coveo_mcp_server`.",
        current_version,
        minimum_version,
    )
    return False


if __name__ == "__main__":
    logger = _configure_logging()
    if not _verify_mcp_runtime_version(logger):
        raise SystemExit(1)

    use_stdio = _is_true(os.getenv("USE_STDIO", "false"))
    transport = "stdio" if use_stdio else "streamable-http"
    logger.info("Starting Coveo MCP Server (transport=%s)", transport)

    if transport == "streamable-http":
        logger.info("Streamable HTTP endpoint: http://127.0.0.1:8000/mcp")

    mcp.run(transport=transport)
