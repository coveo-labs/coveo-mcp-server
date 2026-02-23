import importlib.metadata as importlib_metadata
import logging

from coveo_mcp_server import __main__ as main_module


def test_parse_semver():
    assert main_module._parse_semver("1.26.0") == (1, 26, 0)
    assert main_module._parse_semver("1.26.0rc1") == (1, 26, 0)
    assert main_module._parse_semver("version-1.26.0") is None


def test_is_mcp_version_supported():
    assert main_module._is_mcp_version_supported("1.26.0")
    assert main_module._is_mcp_version_supported("2.0.0")
    assert not main_module._is_mcp_version_supported("1.23.1")


def test_verify_mcp_runtime_version_allows_supported_version(monkeypatch):
    monkeypatch.setattr(main_module.importlib_metadata, "version", lambda _: "1.26.0")

    assert main_module._verify_mcp_runtime_version(logging.getLogger("test")) is True


def test_verify_mcp_runtime_version_rejects_unsupported_version(monkeypatch, caplog):
    monkeypatch.setattr(main_module.importlib_metadata, "version", lambda _: "1.23.1")

    with caplog.at_level(logging.ERROR):
        is_valid = main_module._verify_mcp_runtime_version(logging.getLogger("test"))

    assert is_valid is False
    assert "Unsupported mcp version 1.23.1 detected" in caplog.text


def test_verify_mcp_runtime_version_handles_missing_package(monkeypatch, caplog):
    def raise_package_not_found(_: str) -> str:
        raise importlib_metadata.PackageNotFoundError("mcp")

    monkeypatch.setattr(main_module.importlib_metadata, "version", raise_package_not_found)

    with caplog.at_level(logging.ERROR):
        is_valid = main_module._verify_mcp_runtime_version(logging.getLogger("test"))

    assert is_valid is False
    assert "Package 'mcp' is not installed" in caplog.text
