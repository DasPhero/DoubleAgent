# ">" instead of tab as recipe prefix, so copy & paste cannot break tabs
.RECIPEPREFIX = >

PROJECT := $(notdir $(CURDIR))
DIST    := $(HOME)/dist/$(PROJECT)

# Inside the container (/.dockerenv exists) run directly, on the host via devcontainer exec
IN_CONTAINER := $(wildcard /.dockerenv)
RUN := $(if $(IN_CONTAINER),,devcontainer exec --workspace-folder . )

.PHONY: up build build-linux build-windows build-agent build-daemon frontend test dev publish

up:
> $(if $(IN_CONTAINER),@true,devcontainer up --workspace-folder . > /dev/null)

# ===== project-specific =====
# Mirrors scripts/build-all.sh, split into build and test targets.
# Outputs in build/bin/: DoubleAgent-linux-amd64, DoubleAgent.exe,
# doubleagent-agent-linux-amd64, doubleagent-agent-linux-arm64,
# doubleagent-daemon-linux-amd64, doubleagent-daemon-linux-arm64
OUT := build/bin/*

build: build-linux build-agent build-daemon build-windows

# Linux desktop app (Wails runs frontend install + build itself, see wails.json)
build-linux: up
> $(RUN)wails build -tags webkit2_41 -platform linux/amd64 -o DoubleAgent-linux-amd64

# Headless remote companion agents (pure Go, no CGO)
build-agent: up
> $(RUN)env CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o build/bin/doubleagent-agent-linux-amd64 ./cmd/doubleagent-agent
> $(RUN)env CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -o build/bin/doubleagent-agent-linux-arm64 ./cmd/doubleagent-agent

# Full headless remote daemons (pure Go, no CGO, no GTK/WebKit2GTK, stripped for fast SFTP deploy)
build-daemon: up
> $(RUN)env CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -tags daemon -ldflags="-s -w" -o build/bin/doubleagent-daemon-linux-amd64 .
> $(RUN)env CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -tags daemon -ldflags="-s -w" -o build/bin/doubleagent-daemon-linux-arm64 .

# Windows desktop app, cross-built (-s: reuse the frontend built by build-linux)
build-windows: up build-linux
> $(RUN)wails build -platform windows/amd64 -o DoubleAgent.exe -s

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
> @echo "Done: $(DIST)"
