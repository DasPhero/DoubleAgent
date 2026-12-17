# ">" instead of tab as recipe prefix, so copy & paste cannot break tabs
.RECIPEPREFIX = >

PROJECT := $(notdir $(CURDIR))
DIST    := $(HOME)/dist/$(PROJECT)

# Inside the container (/.dockerenv exists) run directly, on the host via devcontainer exec
IN_CONTAINER := $(wildcard /.dockerenv)
RUN := $(if $(IN_CONTAINER),,devcontainer exec --workspace-folder . )

.PHONY: up build build-linux build-windows build-daemon firmware firmware-pico tools-win frontend test dev publish

up:
> $(if $(IN_CONTAINER),@true,devcontainer up --workspace-folder . > /dev/null)

# ===== project-specific =====
# Mirrors scripts/build-all.sh, split into build and test targets.
# Outputs in build/bin/: DoubleAgent-linux-amd64, DoubleAgent.exe,
# doubleagent-daemon-linux-amd64, doubleagent-daemon-linux-arm64
OUT := build/bin/*

build: build-linux build-daemon build-windows

# Linux desktop app (Wails runs frontend install + build itself, see wails.json)
build-linux: up
> $(RUN)wails build -tags webkit2_41 -platform linux/amd64 -o DoubleAgent-linux-amd64

# Full headless remote daemons (pure Go, no CGO, no GTK/WebKit2GTK, stripped for fast SFTP deploy)
build-daemon: up
> $(RUN)env CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -tags daemon -ldflags="-s -w" -o build/bin/doubleagent-daemon-linux-amd64 .
> $(RUN)env CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -tags daemon -ldflags="-s -w" -o build/bin/doubleagent-daemon-linux-arm64 .

# Windows desktop app, cross-built (-s: reuse the frontend built by build-linux)
build-windows: up build-linux
> $(RUN)wails build -platform windows/amd64 -o DoubleAgent.exe -s

# Compile prebuilt DA-Deck micro-controller firmware images (.bin for ESP32/C6/8266, .uf2 for RP2040 Pico) -> build/firmware/
firmware: up
> $(RUN)bash -c 'set -euo pipefail; mkdir -p build/firmware; \
  pio run -d firmware/da-deck -e esp32; cp firmware/da-deck/.pio/build/esp32/firmware.bin build/firmware/da-deck-esp32.bin; \
  pio run -d firmware/da-deck -e esp32c6; cp firmware/da-deck/.pio/build/esp32c6/firmware.bin build/firmware/da-deck-esp32c6.bin; \
  pio run -d firmware/da-deck -e esp8266; cp firmware/da-deck/.pio/build/esp8266/firmware.bin build/firmware/da-deck-esp8266.bin; \
  pio run -d firmware/da-deck-pico -e pico; cp firmware/da-deck-pico/.pio/build/pico/firmware.uf2 build/firmware/da-deck-pico.uf2; \
  ls -lh build/firmware/'

firmware-pico: up
> $(RUN)bash -c 'set -euo pipefail; mkdir -p build/firmware; \
  pio run -d firmware/da-deck-pico -e pico; cp firmware/da-deck-pico/.pio/build/pico/firmware.uf2 build/firmware/da-deck-pico.uf2; \
  ls -lh build/firmware/da-deck-pico.uf2'

# Fetch official portable Windows rtl_433 x64 release into build/bin/tools/ (auto-discovered beside DoubleAgent.exe)
tools-win: up
> $(RUN)bash -c 'set -euo pipefail; mkdir -p build/bin/tools; \
  URL="$$(curl -fsSL https://api.github.com/repos/merbanan/rtl_433/releases/latest | grep -oE "https://[^\"]+win-x64[^\"]*\\.zip" | head -n1)"; \
  echo "Downloading $$URL"; \
  curl -fsSL "$$URL" -o /tmp/rtl_433-win-x64.zip; \
  unzip -oqj /tmp/rtl_433-win-x64.zip -d build/bin/tools; \
  rm -f /tmp/rtl_433-win-x64.zip; \
  ls -lh build/bin/tools'

# Frontend install + build; frontend/dist is needed by the Go embed in main.go
frontend: up
> $(RUN)npm --prefix frontend ci --prefer-offline
> $(RUN)npm --prefix frontend run build

test: frontend
> $(RUN)npm --prefix frontend run lint
> $(RUN)npm --prefix frontend run test
> $(RUN)go vet ./...
> $(RUN)go test -count=1 ./...

dev: up
> $(RUN)wails dev -tags webkit2_41
# ============================

publish: build
> mkdir -p $(DIST)
> cp -r $(OUT) $(DIST)/
> @if [ -d build/firmware ]; then mkdir -p $(DIST)/firmware && cp -r build/firmware/* $(DIST)/firmware/; fi
> @echo "Done: $(DIST)"
