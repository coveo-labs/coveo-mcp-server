#!/usr/bin/env python3
"""
Transport Testing Script for Coveo MCP Server

This script tests all available transport modes to ensure they are working correctly:
- streamable-http (default)
- STDIO (direct communication)

Usage:
    python test_transports.py
"""

import subprocess
import sys
from typing import Tuple


def test_streamable_http_app() -> Tuple[bool, str]:
    """
    Test streamable-http transport by building the Starlette app and verifying /mcp exists.
    """
    print("Testing streamable-http app initialization...")
    
    try:
        result = subprocess.run(
            [
                "python",
                "-c",
                (
                    "from coveo_mcp_server.server import mcp; "
                    "app = mcp.streamable_http_app(); "
                    "paths = [getattr(route, 'path', '') for route in app.routes]; "
                    "print('streamable_http_app_ok' if '/mcp' in paths else 'missing_mcp_route')"
                ),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=5,
        )

        if "streamable_http_app_ok" in result.stdout:
            return True, "✅ streamable-http transport: SUCCESS"
        else:
            return (
                False,
                f"❌ streamable-http transport: FAILED - Unexpected output: {result.stdout}",
            )
    except subprocess.CalledProcessError as e:
        return False, f"❌ streamable-http transport: FAILED - Process error: {e.stderr}"
    except subprocess.TimeoutExpired:
        return False, "❌ streamable-http transport: FAILED - Import timeout"
    except Exception as e:
        return False, f"❌ streamable-http transport: FAILED - Exception: {str(e)}"


def test_stdio_import() -> Tuple[bool, str]:
    """
    Test STDIO transport by checking if the server can be imported.
    We don't start the STDIO server as it would block waiting for input.
    """
    print("Testing STDIO transport import...")
    
    try:
        result = subprocess.run(
            ['python', '-c', 'from coveo_mcp_server.server import mcp; print("STDIO import works")'], 
            check=True, 
            capture_output=True, 
            text=True, 
            timeout=5
        )
        
        if "STDIO import works" in result.stdout:
            return True, "✅ STDIO transport: SUCCESS"
        else:
            return False, f"❌ STDIO transport: FAILED - Unexpected output: {result.stdout}"
            
    except subprocess.CalledProcessError as e:
        return False, f"❌ STDIO transport: FAILED - Process error: {e.stderr}"
    except subprocess.TimeoutExpired:
        return False, "❌ STDIO transport: FAILED - Import timeout"
    except Exception as e:
        return False, f"❌ STDIO transport: FAILED - Exception: {str(e)}"


def main():
    """Main test function."""
    print("🧪 Testing supported transport modes for Coveo MCP Server...")
    print("=" * 60)
    
    results = []
    
    # Test streamable-http app initialization
    success, message = test_streamable_http_app()
    results.append((success, message))
    print(message)
    
    print()
    
    # Test STDIO transport (import only)
    success, message = test_stdio_import()
    results.append((success, message))
    print(message)
    
    print()
    print("=" * 60)
    
    # Summary
    passed = sum(1 for success, _ in results if success)
    total = len(results)
    
    if passed == total:
        print(f"🎉 All {total} supported transport modes tested successfully!")
        sys.exit(0)
    else:
        print(f"⚠️  {passed}/{total} transport modes passed")
        print("\nFailed tests:")
        for success, message in results:
            if not success:
                print(f"  {message}")
        sys.exit(1)


if __name__ == "__main__":
    main()
