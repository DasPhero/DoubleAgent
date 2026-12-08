//go:build !daemon

package main

import (
	"embed"
	"log"
	"os"
	goruntime "runtime"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func setEnvDefault(key, value string) {
	if os.Getenv(key) == "" {
		_ = os.Setenv(key, value)
	}
}

func configureLinuxWebViewPolicy() linux.WebviewGpuPolicy {
	if goruntime.GOOS != "linux" {
		return linux.WebviewGpuPolicyOnDemand
	}
	if isRemoteDisplayEnvironment() {
		setEnvDefault("WEBKIT_DISABLE_COMPOSITING_MODE", "1")
		setEnvDefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")
		setEnvDefault("LIBGL_ALWAYS_SOFTWARE", "1")
		return linux.WebviewGpuPolicyNever
	}
	return linux.WebviewGpuPolicyOnDemand
}

func main() {
	if hasDaemonCLIFlag(os.Args[1:]) {
		runDaemonCLI(os.Args[1:], false)
		return
	}
	gpuPolicy := configureLinuxWebViewPolicy()
	app := NewApp()

	err := wails.Run(&options.App{
		Title:     "DoubleAgent",
		Width:     1280,
		Height:    800,
		MinWidth:  900,
		MinHeight: 600,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 15, G: 17, B: 23, A: 1},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind: []interface{}{
			app,
		},
		Linux: &linux.Options{
			Icon:                appIcon,
			WindowIsTranslucent: false,
			WebviewGpuPolicy:    gpuPolicy,
			ProgramName:         "DoubleAgent",
		},
	})
	if err != nil {
		log.Fatal(err)
	}
}

