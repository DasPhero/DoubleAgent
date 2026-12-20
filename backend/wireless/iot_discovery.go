package wireless

import (
	"context"
	"encoding/binary"
	"fmt"
	"net"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"doubleagent/backend/core"
)

// RunPassiveIotDiscovery performs pure-Go LAN multicast discovery (mDNS, SSDP/UPnP, ONVIF WS-Discovery)
// to identify IP cameras (RTSP/ONVIF), smart-home hubs, MQTT brokers, and IoT appliances (F-50).
// Runs inside the Go process (automatically executing on the remote host when attached via F-49 Remote Daemon).
func RunPassiveIotDiscovery(ctx context.Context, timeoutSec int, simulate bool) core.PassiveIotDiscoveryResult {
	start := time.Now()
	if timeoutSec <= 0 {
		timeoutSec = 3
	}
	if timeoutSec > 10 {
		timeoutSec = 10
	}

	if simulate {
		return simulatedPassiveIotDiscovery(start)
	}

	runCtx, cancel := context.WithTimeout(ctx, time.Duration(timeoutSec)*time.Second)
	defer cancel()

	var mu sync.Mutex
	found := make(map[string]core.PassiveIotDevice)
	addDev := func(d core.PassiveIotDevice) {
		key := fmt.Sprintf("%s|%s|%s", d.Protocol, d.IP, strings.ToLower(d.Name))
		mu.Lock()
		defer mu.Unlock()
		if existing, ok := found[key]; ok {
			// Merge unique endpoints
			epSet := make(map[string]bool)
			for _, e := range existing.Endpoints {
				epSet[e] = true
			}
			for _, e := range d.Endpoints {
				if !epSet[e] {
					existing.Endpoints = append(existing.Endpoints, e)
					epSet[e] = true
				}
			}
			found[key] = existing
			return
		}
		if d.ID == "" {
			d.ID = fmt.Sprintf("iot-%d", len(found)+1)
		}
		if d.DiscoveredAt == "" {
			d.DiscoveredAt = time.Now().UTC().Format(time.RFC3339)
		}
		found[key] = d
	}

	var wg sync.WaitGroup
	wg.Add(3)
	go func() {
		defer wg.Done()
		probeSSDP(runCtx, addDev)
	}()
	go func() {
		defer wg.Done()
		probeOnvifWSDiscovery(runCtx, addDev)
	}()
	go func() {
		defer wg.Done()
		probeMDNS(runCtx, addDev)
	}()
	wg.Wait()

	devices := make([]core.PassiveIotDevice, 0, len(found))
	camCnt, iotCnt, bcnCnt := 0, 0, 0
	for _, d := range found {
		devices = append(devices, d)
		switch d.Category {
		case "IP Camera":
			camCnt++
		case "BLE Tracker / Sensor":
			bcnCnt++
		default:
			iotCnt++
		}
	}
	sort.Slice(devices, func(i, j int) bool {
		if devices[i].Category != devices[j].Category {
			return devices[i].Category < devices[j].Category
		}
		return devices[i].IP < devices[j].IP
	})

	elapsed := int(time.Since(start).Milliseconds())
	return core.PassiveIotDiscoveryResult{
		ScannedAt:     time.Now().UTC().Format(time.RFC3339),
		Source:        "local-lan",
		DurationMS:    elapsed,
		CameraCount:   camCnt,
		SmartIoTCount: iotCnt,
		BeaconCount:   bcnCnt,
		Devices:       devices,
		Summary: fmt.Sprintf(
			"Discovered %d LAN/IoT device(s) in %d ms (%d IP Camera, %d Smart/IoT, %d Beacon)",
			len(devices), elapsed, camCnt, iotCnt, bcnCnt,
		),
	}
}

func probeSSDP(ctx context.Context, emit func(core.PassiveIotDevice)) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		return
	}
	defer conn.Close()

	req := "M-SEARCH * HTTP/1.1\r\n" +
		"HOST: 239.255.255.250:1900\r\n" +
		"MAN: \"ssdp:discover\"\r\n" +
		"MX: 2\r\n" +
		"ST: ssdp:all\r\n\r\n"
	dst := &net.UDPAddr{IP: net.IPv4(239, 255, 255, 250), Port: 1900}
	_, _ = conn.WriteToUDP([]byte(req), dst)

	deadline, ok := ctx.Deadline()
	if !ok {
		deadline = time.Now().Add(2 * time.Second)
	}
	_ = conn.SetReadDeadline(deadline)

	buf := make([]byte, 4096)
	for {
		n, addr, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		if dev, ok := ParseSSDPResponse(string(buf[:n]), addr.IP.String()); ok {
			emit(dev)
		}
	}
}

// ParseSSDPResponse extracts structured IoT device metadata from an SSDP/UPnP UDP reply (F-50).
func ParseSSDPResponse(raw, sourceIP string) (core.PassiveIotDevice, bool) {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	headers := make(map[string]string)
	for _, ln := range lines[1:] {
		idx := strings.IndexByte(ln, ':')
		if idx <= 0 {
			continue
		}
		k := strings.ToUpper(strings.TrimSpace(ln[:idx]))
		v := strings.TrimSpace(ln[idx+1:])
		headers[k] = v
	}
	loc := headers["LOCATION"]
	srv := headers["SERVER"]
	st := headers["ST"]
	usn := headers["USN"]
	if loc == "" && srv == "" && st == "" {
		return core.PassiveIotDevice{}, false
	}

	low := strings.ToLower(srv + " " + st + " " + loc + " " + usn)
	cat := "Smart Home / Hub"
	var hints []string
	switch {
	case strings.Contains(low, "camera") || strings.Contains(low, "ipcam") || strings.Contains(low, "nvr") || strings.Contains(low, "hikvision") || strings.Contains(low, "dahua"):
		cat = "IP Camera"
		hints = append(hints, "Check ONVIF/HTTP description XML and default RTSP stream (:554)")
	case strings.Contains(low, "internetgatewaydevice") || strings.Contains(low, "wanipconnection"):
		cat = "Network Device"
		hints = append(hints, "UPnP IGD exposed — verify WAN port-mapping exposure")
	case strings.Contains(low, "hue") || strings.Contains(low, "bridge") || strings.Contains(low, "sonos") || strings.Contains(low, "chromecast"):
		cat = "Smart Home / Hub"
		hints = append(hints, "Local REST/UPnP API reachable — inspect XML description URL")
	}

	name := srv
	if name == "" {
		name = st
	}
	if name == "" {
		name = "UPnP Device " + sourceIP
	}
	var eps []string
	if loc != "" {
		eps = append(eps, loc)
	}
	return core.PassiveIotDevice{
		Protocol:      "SSDP/UPnP",
		Name:          name,
		IP:            sourceIP,
		Category:      cat,
		Endpoints:     eps,
		Details:       strings.TrimSpace(st + " " + usn),
		SecurityHints: hints,
	}, true
}

func probeOnvifWSDiscovery(ctx context.Context, emit func(core.PassiveIotDevice)) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		return
	}
	defer conn.Close()

	probeXML := `<?xml version="1.0" encoding="UTF-8"?>` +
		`<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" ` +
		`xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" ` +
		`xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" ` +
		`xmlns:dn="http://www.onvif.org/ver10/network/wsdl">` +
		`<e:Header><w:MessageID>uuid:da-onvif-probe-0001</w:MessageID>` +
		`<w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>` +
		`<w:Action a:mustUnderstand="true" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>` +
		`<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>`

	dst := &net.UDPAddr{IP: net.IPv4(239, 255, 255, 250), Port: 3702}
	_, _ = conn.WriteToUDP([]byte(probeXML), dst)

	deadline, ok := ctx.Deadline()
	if !ok {
		deadline = time.Now().Add(2 * time.Second)
	}
	_ = conn.SetReadDeadline(deadline)

	buf := make([]byte, 8192)
	for {
		n, addr, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		if dev, ok := ParseOnvifProbeMatch(string(buf[:n]), addr.IP.String()); ok {
			emit(dev)
		}
	}
}

var (
	reOnvifXAddrs = regexp.MustCompile(`(?is)<[^:>]*:?XAddrs[^>]*>(.*?)</[^:>]*:?XAddrs>`)
	reOnvifScopes = regexp.MustCompile(`(?is)<[^:>]*:?Scopes[^>]*>(.*?)</[^:>]*:?Scopes>`)
)

// ParseOnvifProbeMatch extracts ONVIF camera service URLs, vendor/model scopes, and inferred RTSP endpoint (F-50).
func ParseOnvifProbeMatch(xmlBody, sourceIP string) (core.PassiveIotDevice, bool) {
	xMatch := reOnvifXAddrs.FindStringSubmatch(xmlBody)
	sMatch := reOnvifScopes.FindStringSubmatch(xmlBody)
	if len(xMatch) < 2 && len(sMatch) < 2 {
		return core.PassiveIotDevice{}, false
	}

	var endpoints []string
	if len(xMatch) >= 2 {
		for _, tok := range strings.Fields(strings.TrimSpace(xMatch[1])) {
			if strings.HasPrefix(tok, "http://") || strings.HasPrefix(tok, "https://") {
				endpoints = append(endpoints, tok)
			}
		}
	}
	if sourceIP != "" {
		endpoints = append(endpoints, fmt.Sprintf("rtsp://%s:554/stream1", sourceIP))
	}

	name := "ONVIF IP Camera (" + sourceIP + ")"
	vendor := ""
	details := ""
	if len(sMatch) >= 2 {
		details = strings.TrimSpace(sMatch[1])
		for _, sc := range strings.Fields(details) {
			low := strings.ToLower(sc)
			if strings.Contains(low, "onvif://www.onvif.org/name/") {
				name = sc[strings.LastIndex(sc, "/")+1:]
			} else if strings.Contains(low, "onvif://www.onvif.org/hardware/") {
				vendor = sc[strings.LastIndex(sc, "/")+1:]
			}
		}
	}

	return core.PassiveIotDevice{
		Protocol:  "ONVIF/RTSP",
		Name:      name,
		IP:        sourceIP,
		Port:      554,
		Category:  "IP Camera",
		Vendor:    vendor,
		Endpoints: endpoints,
		Details:   details,
		SecurityHints: []string{
			"ONVIF Device Service exposed — test GetDeviceInformation / GetStreamUri in API Tester",
			"Check RTSP stream authentication on TCP/554",
		},
	}, true
}

func probeMDNS(ctx context.Context, emit func(core.PassiveIotDevice)) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		return
	}
	defer conn.Close()

	dst := &net.UDPAddr{IP: net.IPv4(224, 0, 0, 251), Port: 5353}
	queries := []string{
		"_http._tcp.local",
		"_rtsp._tcp.local",
		"_mqtt._tcp.local",
		"_esphome._tcp.local",
		"_hap._tcp.local",
		"_services._dns-sd._udp.local",
	}
	for _, q := range queries {
		_, _ = conn.WriteToUDP(buildMdnsPtrQuery(q), dst)
	}

	deadline, ok := ctx.Deadline()
	if !ok {
		deadline = time.Now().Add(2 * time.Second)
	}
	_ = conn.SetReadDeadline(deadline)

	buf := make([]byte, 4096)
	for {
		n, addr, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		for _, dev := range ParseMdnsResponse(buf[:n], addr.IP.String()) {
			emit(dev)
		}
	}
}

func buildMdnsPtrQuery(name string) []byte {
	pkt := make([]byte, 12)
	binary.BigEndian.PutUint16(pkt[4:6], 1) // QDCOUNT = 1
	for _, label := range strings.Split(strings.TrimSuffix(name, "."), ".") {
		pkt = append(pkt, byte(len(label)))
		pkt = append(pkt, []byte(label)...)
	}
	pkt = append(pkt, 0x00)       // root
	pkt = append(pkt, 0x00, 0x0C) // QTYPE = PTR
	pkt = append(pkt, 0x00, 0x01) // QCLASS = IN
	return pkt
}

// ParseMdnsResponse extracts advertised service names and ports from a raw mDNS UDP packet (F-50).
func ParseMdnsResponse(pkt []byte, sourceIP string) []core.PassiveIotDevice {
	if len(pkt) < 12 {
		return nil
	}
	qdCount := int(binary.BigEndian.Uint16(pkt[4:6]))
	anCount := int(binary.BigEndian.Uint16(pkt[6:8]))
	nsCount := int(binary.BigEndian.Uint16(pkt[8:10]))
	arCount := int(binary.BigEndian.Uint16(pkt[10:12]))
	if anCount+arCount == 0 {
		return nil
	}

	off := 12
	for i := 0; i < qdCount && off < len(pkt); i++ {
		_, next := decodeDNSName(pkt, off)
		if next <= off || next+4 > len(pkt) {
			return nil
		}
		off = next + 4
	}

	var devices []core.PassiveIotDevice
	totalRR := anCount + nsCount + arCount
	for i := 0; i < totalRR && off < len(pkt); i++ {
		rrName, next := decodeDNSName(pkt, off)
		if next <= off || next+10 > len(pkt) {
			break
		}
		rrType := binary.BigEndian.Uint16(pkt[next : next+2])
		rdLen := int(binary.BigEndian.Uint16(pkt[next+8 : next+10]))
		rdataOff := next + 10
		if rdataOff+rdLen > len(pkt) {
			break
		}

		switch rrType {
		case 12: // PTR
			target, _ := decodeDNSName(pkt, rdataOff)
			if target != "" && !strings.HasPrefix(target, "_services.") {
				devices = append(devices, classifyMdnsService(target, sourceIP, 0))
			}
		case 33: // SRV
			if rdLen >= 6 {
				port := int(binary.BigEndian.Uint16(pkt[rdataOff+4 : rdataOff+6]))
				devices = append(devices, classifyMdnsService(rrName, sourceIP, port))
			}
		}
		off = rdataOff + rdLen
	}
	return devices
}

func decodeDNSName(pkt []byte, off int) (string, int) {
	var labels []string
	origNext := -1
	jumped := 0
	for off < len(pkt) && jumped < 16 {
		l := int(pkt[off])
		if l == 0 {
			if origNext < 0 {
				origNext = off + 1
			}
			break
		}
		if l&0xC0 == 0xC0 {
			if off+1 >= len(pkt) {
				break
			}
			ptr := int(binary.BigEndian.Uint16(pkt[off:off+2]) & 0x3FFF)
			if origNext < 0 {
				origNext = off + 2
			}
			off = ptr
			jumped++
			continue
		}
		off++
		if off+l > len(pkt) {
			break
		}
		labels = append(labels, string(pkt[off:off+l]))
		off += l
	}
	if origNext < 0 {
		origNext = off
	}
	return strings.Join(labels, "."), origNext
}

func classifyMdnsService(serviceName, ip string, port int) core.PassiveIotDevice {
	low := strings.ToLower(serviceName)
	dev := core.PassiveIotDevice{
		Protocol: "mDNS",
		Name:     serviceName,
		IP:       ip,
		Port:     port,
		Category: "Smart Home / Hub",
	}
	switch {
	case strings.Contains(low, "_rtsp"):
		dev.Protocol = "ONVIF/RTSP"
		dev.Category = "IP Camera"
		if port == 0 {
			port = 554
		}
		dev.Port = port
		dev.Endpoints = []string{fmt.Sprintf("rtsp://%s:%d/", ip, port)}
		dev.SecurityHints = []string{"RTSP video stream advertised via mDNS"}
	case strings.Contains(low, "_mqtt"):
		dev.Protocol = "MQTT"
		dev.Category = "MQTT Broker"
		if port == 0 {
			port = 1883
		}
		dev.Port = port
		dev.Endpoints = []string{fmt.Sprintf("mqtt://%s:%d", ip, port)}
		dev.SecurityHints = []string{"Test anonymous '#' wildcard subscription (authorized lab only)"}
	case strings.Contains(low, "_esphome") || strings.Contains(low, "_hap"):
		dev.Category = "Smart Home / Hub"
		if port > 0 {
			dev.Endpoints = []string{fmt.Sprintf("tcp://%s:%d", ip, port)}
		}
		dev.SecurityHints = []string{"Smart-Home / ESPHome / HomeKit node discovered on LAN"}
	case strings.Contains(low, "_http"):
		if port == 0 {
			port = 80
		}
		dev.Port = port
		dev.Endpoints = []string{fmt.Sprintf("http://%s:%d/", ip, port)}
	}
	return dev
}

// ClassifyBleDeviceAsBeacon converts scanned BLE peripherals (Apple FindMy/AirTag, Tile, RuuviTag, Xiaomi) into PassiveIotDevice entries (F-50).
func ClassifyBleDeviceAsBeacon(b core.BleDeviceEntry) core.PassiveIotDevice {
	low := strings.ToLower(b.Name + " " + b.Manufacturer + " " + strings.Join(b.ServiceUUIDs, " "))
	hint := "BLE peripheral advertising locally"
	if strings.Contains(low, "apple") || strings.Contains(low, "fd6f") || strings.Contains(low, "airtag") {
		hint = "Apple Continuity / FindMy beacon signature"
	} else if strings.Contains(low, "fe95") || strings.Contains(low, "xiaomi") || strings.Contains(low, "ruuvi") {
		hint = "BLE Environmental Sensor broadcast (often cleartext temperature/humidity)"
	} else if strings.Contains(low, "feed") || strings.Contains(low, "tile") || strings.Contains(low, "smarttag") {
		hint = "Personal BLE Tracker Beacon (Tile / SmartTag)"
	}
	return core.PassiveIotDevice{
		ID:            "ble-" + strings.ReplaceAll(b.Address, ":", ""),
		Protocol:      "BLE Beacon",
		Name:          b.Name,
		IP:            b.Address,
		Category:      "BLE Tracker / Sensor",
		Vendor:        b.Manufacturer,
		Details:       fmt.Sprintf("RSSI %d dBm · Connectable=%v", b.RSSI, b.Connectable),
		SecurityHints: []string{hint},
		DiscoveredAt:  time.Now().UTC().Format(time.RFC3339),
	}
}

func simulatedPassiveIotDiscovery(start time.Time) core.PassiveIotDiscoveryResult {
	now := time.Now().UTC().Format(time.RFC3339)
	devices := []core.PassiveIotDevice{
		{
			ID:        "sim-iot-cam-1",
			Protocol:  "ONVIF/RTSP",
			Name:      "IPC-HDW4431C-A (Simulated Dome Camera)",
			IP:        "192.168.1.50",
			Port:      554,
			Category:  "IP Camera",
			Vendor:    "ONVIF NVT",
			Endpoints: []string{"http://192.168.1.50:80/onvif/device_service", "rtsp://192.168.1.50:554/stream1"},
			Details:   "onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/Profile/Streaming",
			SecurityHints: []string{
				"ONVIF Device Service exposed — test GetDeviceInformation / GetStreamUri in API Tester",
				"Check RTSP stream authentication on TCP/554",
			},
			DiscoveredAt: now,
		},
		{
			ID:            "sim-iot-mqtt-1",
			Protocol:      "MQTT",
			Name:          "mosquitto._mqtt._tcp.local",
			IP:            "192.168.1.20",
			Port:          1883,
			Category:      "MQTT Broker",
			Vendor:        "Eclipse Mosquitto",
			Endpoints:     []string{"mqtt://192.168.1.20:1883"},
			Details:       "Plaintext MQTT broker advertised via mDNS",
			SecurityHints: []string{"Unencrypted TCP/1883 — verify authentication & topic ACLs"},
			DiscoveredAt:  now,
		},
		{
			ID:            "sim-iot-hue-1",
			Protocol:      "SSDP/UPnP",
			Name:          "Philips Hue Bridge 2015 (UPnP/1.0)",
			IP:            "192.168.1.32",
			Port:          80,
			Category:      "Smart Home / Hub",
			Vendor:        "Signify / Philips",
			Endpoints:     []string{"http://192.168.1.32:80/description.xml"},
			Details:       "urn:schemas-upnp-org:device:basic:1",
			SecurityHints: []string{"Local REST API /api reachable — inspect /description.xml"},
			DiscoveredAt:  now,
		},
		{
			ID:            "sim-iot-ble-1",
			Protocol:      "BLE Beacon",
			Name:          "RuuviTag-E4A2 (BLE Sensor)",
			IP:            "DE:AD:BE:EF:E4:A2",
			Category:      "BLE Tracker / Sensor",
			Vendor:        "Ruuvi Innovations",
			Details:       "RSSI -58 dBm · Manufacturer Data 0x0499 (Cleartext Temp 21.8 C, RH 46%)",
			SecurityHints: []string{"BLE Environmental Sensor broadcast (cleartext telemetry)"},
			DiscoveredAt:  now,
		},
	}
	return core.PassiveIotDiscoveryResult{
		ScannedAt:     now,
		Source:        "simulated",
		DurationMS:    int(time.Since(start).Milliseconds()) + 45,
		CameraCount:   1,
		SmartIoTCount: 2,
		BeaconCount:   1,
		Devices:       devices,
		Summary:       "Simulated LAN/IoT sweep: 4 device(s) (1 IP Camera, 2 Smart/IoT, 1 BLE Beacon)",
	}
}
