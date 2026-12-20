# Base: Debian with current Go and user "vscode" (go.mod toolchain line pulls the exact Go version if needed)
FROM mcr.microsoft.com/devcontainers/go:1

# libgtk-3-dev, libwebkit2gtk-4.1-dev, pkg-config: Linux build of the Wails app (-tags webkit2_41)
# python3-venv, rtl-433: PlatformIO firmware builds (F-50) and ISM 433/868 MHz decoding (GPL allowed per AGENTS.md rule 5)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgtk-3-dev libwebkit2gtk-4.1-dev pkg-config \
    python3 python3-venv python3-pip rtl-433 \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/pio-venv \
    && /opt/pio-venv/bin/pip install --no-cache-dir --upgrade pip platformio \
    && ln -s /opt/pio-venv/bin/pio /usr/local/bin/pio

# Wails CLI as the regular user, pinned to the version in go.mod
USER vscode
RUN go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1
