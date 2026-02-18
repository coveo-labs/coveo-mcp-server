import os
from coveo_mcp_server.server import mcp

if __name__ == "__main__":
    # Check for transport type from environment variable
    use_stdio = os.getenv("USE_STDIO", "false").lower() == "true"
    transport = "stdio" if use_stdio else "streamable-http"

    print(f"✅ Running Coveo MCP Server on {transport} transport...")

    if transport == "streamable-http":
        print("🔗 Connect to the server using the streamable-http protocol.")
        print("📍 Server will be available at http://127.0.0.1:8000/mcp")
    else:
        print("🔗 Connect to the server using a standard input/output client.")

    mcp.run(transport=transport)
