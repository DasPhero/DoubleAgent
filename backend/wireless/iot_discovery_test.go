package wireless

import (
	"context"
	"strings"
	"testing"

	"doubleagent/backend/core"
)

func TestF50_PassiveIotDiscoveryParsersAndSim(t *testing.T) {
	// 1. ONVIF WS-Discovery XML parser
	onvifXML := `<?xml version="1.0"?><Envelope><Body><ProbeMatches><ProbeMatch>` +
		`<Scopes>onvif://www.onvif.org/name/IPC-Dome-Pro onvif://www.onvif.org/hardware/HIK-2CD</Scopes>` +
		`<XAddrs>http://192.168.1.50:80/onvif/device_service</XAddrs>` +
		`</ProbeMatch></ProbeMatches></Body></Envelope>`
	cam, ok := ParseOnvifProbeMatch(onvifXML, "192.168.1.50")
	if !ok || cam.Category != "IP Camera" || cam.Name != "IPC-Dome-Pro" || len(cam.Endpoints) < 2 {
		t.Fatalf("ParseOnvifProbeMatch failed: ok=%v dev=%+v", ok, cam)
	}
	if !strings.Contains(cam.Endpoints[1], "rtsp://192.168.1.50:554") {
		t.Fatalf("expected inferred RTSP URL, got %+v", cam.Endpoints)
	}

	// 2. SSDP / UPnP parser
	ssdpRaw := "HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.32:80/description.xml\r\nSERVER: Linux/3.14 UPnP/1.0 IpBridge/1.26.0 Hue\r\nST: upnp:rootdevice\r\n\r\n"
	hub, ok := ParseSSDPResponse(ssdpRaw, "192.168.1.32")
	if !ok || hub.Protocol != "SSDP/UPnP" || len(hub.Endpoints) != 1 {
		t.Fatalf("ParseSSDPResponse failed: ok=%v dev=%+v", ok, hub)
	}

	// 3. BLE Beacon classifier
	bcn := ClassifyBleDeviceAsBeacon(core.BleDeviceEntry{
		Address:      "DE:AD:BE:EF:E4:A2",
		Name:         "RuuviTag-E4A2",
		RSSI:         -58,
		Manufacturer: "Ruuvi Innovations",
	})
	if bcn.Category != "BLE Tracker / Sensor" || !strings.Contains(bcn.SecurityHints[0], "Environmental Sensor") {
		t.Fatalf("ClassifyBleDeviceAsBeacon failed: %+v", bcn)
	}

	// 4. Simulated offline LAN sweep
	sim := RunPassiveIotDiscovery(context.Background(), 2, true)
	if sim.Source != "simulated" || sim.CameraCount < 1 || len(sim.Devices) < 4 {
		t.Fatalf("simulated PassiveIotDiscovery failed: %+v", sim)
	}
}
