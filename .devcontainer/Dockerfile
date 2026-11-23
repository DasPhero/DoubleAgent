# Base: Debian with current Go and user "vscode" (go.mod toolchain line pulls the exact Go version if needed)
FROM mcr.microsoft.com/devcontainers/go:1

# libgtk-3-dev, libwebkit2gtk-4.1-dev, pkg-config: Linux build of the Wails app (-tags webkit2_41)
RUN apt-get update && apt-get install -y --no-install-recommends libgtk-3-dev libwebkit2gtk-4.1-dev pkg-config && rm -rf /var/lib/apt/lists/*

# Wails CLI as the regular user, pinned to the version in go.mod
USER vscode
RUN go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1
