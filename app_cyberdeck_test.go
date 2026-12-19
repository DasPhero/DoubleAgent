package main

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"doubleagent/backend/core"
	"doubleagent/backend/vault"
)

func TestApp_CyberdeckWorkflowAndVaultPersistence_F50(t *testing.T) {
	tmpDir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(tmpDir, "test.vault")})
	if err := store.Initialize(context.Background(), "MasterPass123!"); err != nil {
		t.Fatalf("vault init: %v", err)
	}

	app := NewApp()
	app.vaultStore = store
	app.skipGlobalVaultPointer = true
	app.quickhacksFilePath = filepath.Join(tmpDir, "quickhacks.json")
	app.ctx = context.Background()
	var emittedEvents []string
	app.emit = func(_ context.Context, eventName string, _ ...interface{}) {
		emittedEvents = append(emittedEvents, eventName)
	}

	boards := app.ListCyberdeckBoards()
	if len(boards) < 4 {
		t.Fatalf("expected >=4 board specs, got %d", len(boards))
	}

	// Connect simulator as ESP32
	info, err := app.ConnectCyberdeckSimulator("esp32")
	if err != nil {
		t.Fatalf("ConnectCyberdeckSimulator: %v", err)
	}
	if !info.Connected || !info.Simulated || info.BoardID != "esp32" {
		t.Fatalf("unexpected simulator status: %+v", info)
	}

	// Start IR capture and inject a simulated NEC frame
	if err := app.StartCyberdeckCapture("ir", nil); err != nil {
		t.Fatalf("StartCyberdeckCapture: %v", err)
	}
	cap, err := app.SimulateCyberdeckIRCapture("0x12", "0x34")
	if err != nil {
		t.Fatalf("SimulateCyberdeckIRCapture: %v", err)
	}
	if cap.Protocol != "NEC" || cap.Address != "0x12" || cap.Command != "0x34" {
		t.Fatalf("unexpected decoded capture: %+v", cap)
	}

	// Save captured signal as a custom Quickhack into Vault
	saved, err := app.SaveQuickhack(core.QuickhackItem{
		Name:        "IR: NEC 0x12/0x34 Replay",
		Kind:        core.SignalIR,
		Description: "Captured NEC signal for replay",
		HowItWorks:  "Transmits 38 kHz NEC frame over IR_TX.",
		Action:      "replay",
		ActiveTX:    true,
		TriggerMode: "button",
		Capture:     &cap,
	})
	if err != nil {
		t.Fatalf("SaveQuickhack: %v", err)
	}

	list, err := app.ListQuickhacks()
	if err != nil {
		t.Fatalf("ListQuickhacks: %v", err)
	}
	found := false
	for _, q := range list {
		if q.ID == saved.ID {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("saved quickhack %s not found in ListQuickhacks", saved.ID)
	}

	// Upload quickhack to deck flash slot 1 and verify deterministic code generation
	info, err = app.UploadCyberdeckSlot(1, saved)
	if err != nil {
		t.Fatalf("UploadCyberdeckSlot: %v", err)
	}
	if !info.Slots[0].Occupied {
		t.Fatalf("expected slot 1 to be occupied")
	}

	code := app.GenerateCyberdeckCode(saved, "esp32", info.Pins)
	if !strings.Contains(code.ArduinoINO, "IrSender.sendNEC(0x12, 0x34, 0);") {
		t.Fatalf("expected deterministic NEC sketch, got: %s", code.ArduinoINO)
	}

	// Save & retrieve a custom pinout profile in Vault
	pinProf, err := app.SaveDeckPinoutProfile(core.BoardPinoutProfile{
		Name:    "ESP32 Lab IR",
		BoardID: "esp32",
		Pins:    map[string]int{"ir_rx": 15, "ir_tx": 13},
	})
	if err != nil {
		t.Fatalf("SaveDeckPinoutProfile: %v", err)
	}
	profiles, err := app.ListDeckPinoutProfiles()
	if err != nil || len(profiles) != 1 || profiles[0].ID != pinProf.ID {
		t.Fatalf("unexpected pinout profiles: %+v, err=%v", profiles, err)
	}

	if err := app.DeleteQuickhack(saved.ID); err != nil {
		t.Fatalf("DeleteQuickhack: %v", err)
	}
	if err := app.DisconnectCyberdeck(); err != nil {
		t.Fatalf("DisconnectCyberdeck: %v", err)
	}
	if len(emittedEvents) == 0 {
		t.Fatal("expected cyberdeck events to be emitted during workflow")
	}
}

func TestApp_CyberdeckPhase2FlasherSdrAndSubImport_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}
	defer func() {
		if app.sdrEngine != nil {
			app.sdrEngine.Close()
		}
	}()

	if _, err := app.DetectFlashTargets(); err != nil {
		t.Fatalf("DetectFlashTargets: %v", err)
	}
	tools := app.DetectSdrTools()
	if tools.SetupHint == "" {
		t.Fatal("expected OS-aware SDR setup hint")
	}

	// Start simulated spectrum, extract targeted OOK channel at +80 kHz (434.00 MHz), and stop
	if err := app.StartSdrSpectrum(core.SdrSpectrumConfig{
		CenterFreqMHz: 433.92,
		SampleRateHz:  2048000,
		FFTSize:       512,
		Source:        "sim",
	}); err != nil {
		t.Fatalf("StartSdrSpectrum sim: %v", err)
	}
	extracted, err := app.ExtractSdrChannelOOK(core.SdrExtractRequest{
		CenterFreqMHz: 433.92,
		TargetFreqMHz: 434.00,
		SampleRateHz:  2048000,
		BandwidthHz:   35000,
		Source:        "sim",
	})
	if err != nil {
		t.Fatalf("ExtractSdrChannelOOK: %v", err)
	}
	if extracted.Kind != core.SignalSubGHz || extracted.PulseCount == 0 {
		t.Fatalf("unexpected extracted capture: %+v", extracted)
	}
	if err := app.StopSdrSpectrum(); err != nil {
		t.Fatalf("StopSdrSpectrum: %v", err)
	}

	// Import Flipper .sub RAW capture
	imported, err := app.ImportFlipperSubFile("Filetype: Flipper SubGhz RAW File\nFrequency: 433920000\nProtocol: RAW\nRAW_Data: 500 -500 1000 -500\n")
	if err != nil {
		t.Fatalf("ImportFlipperSubFile: %v", err)
	}
	if imported.Kind != core.SignalSubGHz || imported.PulseCount != 4 {
		t.Fatalf("unexpected imported .sub capture: %+v", imported)
	}
}

func TestApp_CyberdeckPhase3PicoLogicBusAndHid_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}

	if _, err := app.ConnectCyberdeckSimulator("pico"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator pico: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	cap, err := app.RunCyberdeckLogicCapture(core.LogicCaptureRequest{
		Channels:       8,
		SampleRateHz:   1000000,
		SampleCount:    1024,
		TriggerChannel: 0,
		TriggerEdge:    "falling",
	})
	if err != nil {
		t.Fatalf("RunCyberdeckLogicCapture: %v", err)
	}
	uart := app.DecodeCyberdeckLogic(cap, "UART", 0, 0, 0, 115200)
	if len(uart) != 2 {
		t.Fatalf("expected 2 decoded UART bytes, got %+v", uart)
	}

	i2cScan, err := app.RunCyberdeckI2CScan()
	if err != nil || len(i2cScan.Devices) == 0 {
		t.Fatalf("RunCyberdeckI2CScan failed: %v %+v", err, i2cScan)
	}

	spiRes, err := app.RunCyberdeckSpiTransfer(core.BusSpiTransferRequest{TxHex: "9F 00 00 00"})
	if err != nil || !strings.Contains(spiRes.RxHex, "EF 40 16") {
		t.Fatalf("RunCyberdeckSpiTransfer failed: %v %+v", err, spiRes)
	}

	if err := app.ExecuteCyberdeckHidMacro(core.HidMacroRequest{
		Name:         "Authorized Test",
		Script:       "STRING uname -a\nENTER",
		ConfirmArmed: true,
	}); err != nil {
		t.Fatalf("ExecuteCyberdeckHidMacro: %v", err)
	}
}

func TestApp_CyberdeckPhase4RfidAndNfcReadWrite_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}

	if _, err := app.ConnectCyberdeckSimulator("esp32"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	rfidTag, err := app.ReadCyberdeckRfid125k()
	if err != nil || !rfidTag.ChecksumValid || rfidTag.Band != "lf_125k" {
		t.Fatalf("ReadCyberdeckRfid125k failed: %v %+v", err, rfidTag)
	}

	writtenRfid, err := app.WriteCyberdeckRfid125k(core.RfidWriteRequest{
		Standard:     "T5577",
		UIDHex:       "AA BB CC DD EE",
		ConfirmWrite: true,
	})
	if err != nil || writtenRfid.UIDHex != "AA BB CC DD EE" {
		t.Fatalf("WriteCyberdeckRfid125k failed: %v %+v", err, writtenRfid)
	}

	nfcTag, err := app.ReadCyberdeckNfcTag()
	if err != nil || nfcTag.Band != "hf_13m56" || nfcTag.NdefType != "uri" {
		t.Fatalf("ReadCyberdeckNfcTag failed: %v %+v", err, nfcTag)
	}

	writtenNfc, err := app.WriteCyberdeckNfcNdef(core.NfcWriteNdefRequest{
		RecordType:   "text",
		Content:      "Lab Badge 01",
		Language:     "en",
		ConfirmWrite: true,
	})
	if err != nil || writtenNfc.NdefPayload != "Lab Badge 01" {
		t.Fatalf("WriteCyberdeckNfcNdef failed: %v %+v", err, writtenNfc)
	}
}

func TestApp_CyberdeckPhase5WirelessBleAndZigbee_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}

	tools := app.DetectWirelessHostTools()
	if tools.SetupHint == "" {
		t.Fatal("expected non-empty wireless host setup hint")
	}

	if _, err := app.ConnectCyberdeckSimulator("esp32c6"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator esp32c6: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	audit, err := app.RunCyberdeckWifiAudit("deck", "")
	if err != nil || audit.TotalAPs == 0 {
		t.Fatalf("RunCyberdeckWifiAudit failed: %v %+v", err, audit)
	}
	md := app.FormatCyberdeckWifiReport(audit)
	if !strings.Contains(md, "Wireless Security Posture Audit") {
		t.Fatalf("unexpected audit markdown: %s", md)
	}

	devs, err := app.RunCyberdeckBleScan("deck", 5)
	if err != nil || len(devs) == 0 {
		t.Fatalf("RunCyberdeckBleScan failed: %v %+v", err, devs)
	}
	chars, err := app.InspectCyberdeckBleGatt(devs[0].Address)
	if err != nil || len(chars) == 0 {
		t.Fatalf("InspectCyberdeckBleGatt failed: %v %+v", err, chars)
	}

	zb, err := app.RunCyberdeckZigbeeScan()
	if err != nil || len(zb.Channels) != 16 {
		t.Fatalf("RunCyberdeckZigbeeScan failed: %v %+v", err, zb)
	}

	// Active Wi-Fi deauth (F-50 Phase 6): confirmation-gated, bound on *App (F-49 parity).
	if _, err := app.RunCyberdeckWifiDeauth(core.WifiDeauthRequest{
		BSSID:   audit.AccessPoints[0].BSSID,
		Channel: 6,
		Count:   16,
	}); err == nil {
		t.Fatal("expected unconfirmed RunCyberdeckWifiDeauth to fail")
	}
	deauth, err := app.RunCyberdeckWifiDeauth(core.WifiDeauthRequest{
		BSSID:         audit.AccessPoints[0].BSSID,
		Channel:       6,
		Count:         16,
		ConfirmDeauth: true,
	})
	if err != nil || deauth.FramesSent != 16 {
		t.Fatalf("RunCyberdeckWifiDeauth failed: %v %+v", err, deauth)
	}
}

func TestApp_CyberdeckUxPolishSweepCropAndMifare_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}
	if _, err := app.ConnectCyberdeckSimulator("esp32"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator failed: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	// 1. Auto-trim noisy NEC capture
	noisy := append([]int{-30000, 15}, core.EncodeNECPulseTimings(0x00, 0x45)...)
	trimmed, err := app.AutoTrimCyberdeckCapture(core.SignalCapture{
		Kind:         core.SignalIR,
		Name:         "Noisy IR",
		RawTimingsUS: noisy,
	})
	if err != nil || trimmed.Protocol != "NEC" {
		t.Fatalf("AutoTrimCyberdeckCapture failed: %v %+v", err, trimmed)
	}

	// 2. Stepped SDR Range Sweep in SIM mode
	sweep, err := app.RunSdrSweep(core.SdrSweepConfig{
		StartFreqMHz: 432.0,
		StopFreqMHz:  436.0,
		StepMHz:      2.0,
		Source:       "sim",
	})
	if err != nil || len(sweep.Points) == 0 || len(sweep.TopPeaks) == 0 {
		t.Fatalf("RunSdrSweep failed: %v %+v", err, sweep)
	}

	// 3. MIFARE Classic 1K simulated dump + BCC-guarded Magic Card write
	dump, err := app.ReadCyberdeckMifareClassic([]string{"112233445566"})
	if err != nil || dump.UnlockedSectors != 16 || len(dump.Sectors) != 16 {
		t.Fatalf("ReadCyberdeckMifareClassic failed: %v %+v", err, dump)
	}
	if txt := app.FormatCyberdeckMifareDump(dump); !strings.Contains(txt, "MIFARE Classic 1K") {
		t.Fatalf("unexpected formatted dump: %s", txt)
	}
	if err := app.WriteCyberdeckMifareMagic(core.MifareWriteMagicRequest{
		MagicType:    "gen2_cuid",
		Block0Hex:    "04A23F11880804006263646566676869",
		ConfirmWrite: true,
	}); err != nil {
		t.Fatalf("WriteCyberdeckMifareMagic failed: %v", err)
	}
}

func TestApp_CyberdeckPhaseV2_2LogicFingerprintCropAndExtract_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}
	if _, err := app.ConnectCyberdeckSimulator("pico"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator failed: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	cap, err := app.RunCyberdeckLogicCapture(core.LogicCaptureRequest{
		Channels:     8,
		SampleRateHz: 1000000,
		SampleCount:  1024,
	})
	if err != nil || len(cap.Samples) == 0 {
		t.Fatalf("RunCyberdeckLogicCapture failed: %v", err)
	}

	fps := app.AnalyzeCyberdeckLogicChannels(cap)
	if len(fps) != 8 {
		t.Fatalf("expected 8 fingerprints, got %d", len(fps))
	}
	if !fps[0].Active || !fps[6].Active {
		t.Fatalf("expected CH0 and CH6 active in demo capture: %+v", fps)
	}

	cropped, err := app.CropCyberdeckLogicCapture(cap, 40, 260)
	if err != nil || len(cropped.Samples) != 221 {
		t.Fatalf("CropCyberdeckLogicCapture failed: %v (len=%d)", err, len(cropped.Samples))
	}

	extracted, err := app.ExtractCyberdeckLogicChannelToSignal(cropped, 6, 0, len(cropped.Samples)-1, "subghz", false, "Wired CH6 Clock")
	if err != nil || extracted.ID == "" || extracted.Kind != core.SignalSubGHz || len(extracted.RawTimingsUS) < 4 {
		t.Fatalf("ExtractCyberdeckLogicChannelToSignal failed: %v %+v", err, extracted)
	}
	if extracted.Name != "Wired CH6 Clock" {
		t.Fatalf("expected extracted name preserved, got %q", extracted.Name)
	}
}

func TestApp_CyberdeckPhaseV2_3ForgeEncoderAndBusXfer_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}
	if _, err := app.ConnectCyberdeckSimulator("pico"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator failed: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	// 1. Forge EV1527 at 868.35 MHz
	ev, err := app.ForgeCyberdeckProtocolSignal(core.ForgeProtocolRequest{
		Protocol:     "EV1527",
		CodeHex:      "0xA1B2C3",
		FrequencyMHz: 868.35,
	})
	if err != nil || ev.Protocol != "EV1527" || ev.FrequencyMHz != 868.35 || ev.ID == "" {
		t.Fatalf("ForgeCyberdeckProtocolSignal failed: %v %+v", err, ev)
	}

	// 2. Multi-Carrier Message Encoder -> Sub-GHz OOK
	enc, err := app.EncodeCyberdeckMessage(core.EncodeMessageRequest{
		Carrier:      "subghz_ook",
		Input:        "LAB",
		InputFormat:  "text",
		FrequencyMHz: 433.92,
	})
	if err != nil || enc.Capture == nil || enc.ByteCount != 3 {
		t.Fatalf("EncodeCyberdeckMessage failed: %v %+v", err, enc)
	}

	// 3. MIFARE Block 0 Live-BCC
	b0, err := app.BuildCyberdeckMifareBlock0("04 A2 3F 11", "08", "0400", "")
	if err != nil || b0.BccHex != "88" {
		t.Fatalf("BuildCyberdeckMifareBlock0 failed: %v %+v", err, b0)
	}

	// 4. I2C Register Read/Write + UART Raw Xfer
	i2cRes, err := app.RunCyberdeckI2CXfer(core.BusI2CXferRequest{
		Address:  0x76,
		WriteHex: "D0",
		ReadLen:  1,
	})
	if err != nil || i2cRes.RxHex != "60" {
		t.Fatalf("RunCyberdeckI2CXfer failed: %v %+v", err, i2cRes)
	}

	uartRes, err := app.RunCyberdeckUartXfer(core.BusUartXferRequest{
		TxText:   "AT\r\n",
		BaudRate: 115200,
	})
	if err != nil || !strings.Contains(uartRes.RxAscii, "OK: AT") {
		t.Fatalf("RunCyberdeckUartXfer failed: %v %+v", err, uartRes)
	}
}

func TestApp_CyberdeckSignalReverseEngineeringWorkflow_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}

	// 1. Load built-in 433 MHz multi-button demo bundle
	demo, err := app.LoadCyberdeckDemoSignal("433-multibutton")
	if err != nil || len(demo.Captures) != 4 {
		t.Fatalf("LoadCyberdeckDemoSignal failed: %v %+v", err, demo)
	}

	// 2. Analyze structure & isolate best frame
	st := app.AnalyzeCyberdeckSignalStructure(demo.PrimaryCapture, false, false)
	if st.UniqueFrameCount < 1 || st.UnitTimeUS < 300 || st.UnitTimeUS > 500 {
		t.Fatalf("unexpected structure analysis: %+v", st)
	}
	iso, err := app.IsolateCyberdeckSignalFrame(demo.PrimaryCapture, -1, false, false)
	if err != nil || iso.ID == "" || iso.Protocol != "EV1527" {
		t.Fatalf("IsolateCyberdeckSignalFrame failed: %v %+v", err, iso)
	}

	// 3. Bit-level diff & multi-capture bit matrix
	diff := app.DiffCyberdeckSignalBits(demo.Captures[0], demo.Captures[1], false, false)
	if diff.ComparedBits != 24 || diff.ChangedBitCount != 2 {
		t.Fatalf("DiffCyberdeckSignalBits failed: %+v", diff)
	}
	mat := app.BuildCyberdeckBitMatrix(demo.Captures, false, false)
	if mat.BitCount != 24 || len(mat.Rows) != 4 || mat.DynamicCount != 3 {
		t.Fatalf("BuildCyberdeckBitMatrix failed: %+v", mat)
	}

	// 4. Universal file importer (raw microsecond list)
	rawImp, err := app.ImportCyberdeckSignalFile("562 -562 562 -1687 562 -562 562 -1687", core.SignalImportOptions{
		Name: "Raw Test",
		Kind: core.SignalIR,
	})
	if err != nil || rawImp.PrimaryCapture.PulseCount != 8 {
		t.Fatalf("ImportCyberdeckSignalFile raw failed: %v %+v", err, rawImp)
	}
}

func TestApp_CyberdeckWiegandSmartMeterLoRaNrf24AndPassiveIot_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}

	if _, err := app.ConnectCyberdeckSimulator("pico"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator pico: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	// 1. Wiegand encode + TX
	w, err := app.SendCyberdeckWiegand(core.WiegandTxRequest{BitLength: 26, FacilityCode: 42, CardNumber: 1337})
	if err != nil || !w.ParityValid || w.FacilityCode != 42 || w.CardNumber != 1337 {
		t.Fatalf("SendCyberdeckWiegand failed: %v %+v", err, w)
	}

	// 2. Smart-Meter wM-Bus samples
	meters := app.ListCyberdeckSampleSmartMeters()
	if len(meters) != 2 || meters[0].Encrypted {
		t.Fatalf("ListCyberdeckSampleSmartMeters failed: %+v", meters)
	}

	// 3. LoRa simulated scan + TX
	loraPkts, err := app.RunCyberdeckLoRaScan(core.LoRaConfig{FrequencyMHz: 868.1, SpreadingFactor: 7, BandwidthKHz: 125})
	if err != nil || len(loraPkts) < 2 {
		t.Fatalf("RunCyberdeckLoRaScan failed: %v %+v", err, loraPkts)
	}
	txLoRa, err := app.SendCyberdeckLoRaPacket(core.LoRaTxRequest{
		Config:     core.LoRaConfig{FrequencyMHz: 868.1, SpreadingFactor: 7, BandwidthKHz: 125},
		PayloadTxt: "PING",
	})
	if err != nil || txLoRa.RawHex == "" {
		t.Fatalf("SendCyberdeckLoRaPacket failed: %v %+v", err, txLoRa)
	}

	// 4. nRF24L01+ simulated scan + TX
	nrfRes, err := app.RunCyberdeckNrf24Scan()
	if err != nil || len(nrfRes.DetectedDevices) < 1 {
		t.Fatalf("RunCyberdeckNrf24Scan failed: %v %+v", err, nrfRes)
	}
	txNrf, err := app.SendCyberdeckNrf24Packet(core.Nrf24TxRequest{
		Channel:    76,
		AddressHex: "E7:E7:E7:E7:E7",
		DataRate:   "2M",
		PayloadHex: "01 02 03 04",
	})
	if err != nil || txNrf.Channel != 76 {
		t.Fatalf("SendCyberdeckNrf24Packet failed: %v %+v", err, txNrf)
	}

	// 5. Passive LAN/IoT Discovery (simulated offline)
	iotRes := app.RunCyberdeckPassiveIotDiscovery(2, true)
	if iotRes.CameraCount < 1 || len(iotRes.Devices) < 4 {
		t.Fatalf("RunCyberdeckPassiveIotDiscovery failed: %+v", iotRes)
	}
}

func TestApp_CyberdeckCollectorWorkflow_F50(t *testing.T) {
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, _ string, _ ...interface{}) {}

	if _, err := app.ConnectCyberdeckSimulator("esp32c6"); err != nil {
		t.Fatalf("ConnectCyberdeckSimulator esp32c6: %v", err)
	}
	defer func() { _ = app.DisconnectCyberdeck() }()

	st, err := app.GetCyberdeckCollectorStatus()
	if err != nil || !st.Supported || !st.SdMounted || st.SdCsPin != 23 {
		t.Fatalf("GetCyberdeckCollectorStatus failed: err=%v st=%+v", err, st)
	}

	// Save custom profile
	nextCfg := st.Config
	nextCfg.SubGhzRssiSquelch = -72
	nextCfg.SubGhzFreqsMHz = []float64{433.92, 868.35, 315.0}
	st, err = app.SetCyberdeckCollectorConfig(nextCfg)
	if err != nil || st.Config.SubGhzRssiSquelch != -72 || len(st.Config.SubGhzFreqsMHz) != 3 {
		t.Fatalf("SetCyberdeckCollectorConfig failed: err=%v cfg=%+v", err, st.Config)
	}

	// Start & Stop Collector Mode
	st, err = app.StartCyberdeckCollector()
	if err != nil || !st.Active || st.Mode != "collector" {
		t.Fatalf("StartCyberdeckCollector failed: err=%v st=%+v", err, st)
	}
	st, err = app.StopCyberdeckCollector()
	if err != nil || st.Active || st.Mode != "bridge" {
		t.Fatalf("StopCyberdeckCollector failed: err=%v st=%+v", err, st)
	}

	// List sessions and browse Sub-GHz files
	sessions, err := app.ListCyberdeckSdFiles("/captures")
	if err != nil || len(sessions) == 0 || sessions[0].Name != "session_001" {
		t.Fatalf("ListCyberdeckSdFiles(/captures) failed: err=%v entries=%+v", err, sessions)
	}
	subFiles, err := app.ListCyberdeckSdFiles("/captures/session_001/subghz/433.92")
	if err != nil || len(subFiles) < 2 {
		t.Fatalf("ListCyberdeckSdFiles(433.92) failed: err=%v entries=%+v", err, subFiles)
	}

	// Import EV1527 .sub file directly into Analyze
	imp, err := app.ImportCyberdeckSdCapture("/captures/session_001/subghz/433.92/0001_OOK_433920000_r-61.sub")
	if err != nil || imp.Kind != "signal" || len(imp.Captures) == 0 || imp.Captures[0].Protocol != "EV1527" {
		t.Fatalf("ImportCyberdeckSdCapture EV1527 failed: err=%v imp=%+v", err, imp)
	}

	// Import IR NEC .sub file
	irImp, err := app.ImportCyberdeckSdCapture("/captures/session_001/ir/0001_IR_38k.sub")
	if err != nil || irImp.Kind != "signal" || len(irImp.Captures) == 0 || irImp.Captures[0].Kind != core.SignalIR || irImp.Captures[0].Protocol != "NEC" {
		t.Fatalf("ImportCyberdeckSdCapture IR NEC failed: err=%v imp=%+v", err, irImp)
	}

	// Import JSONL log
	wifiImp, err := app.ImportCyberdeckSdCapture("/captures/session_001/wireless/wifi_aps.jsonl")
	if err != nil || wifiImp.Kind != "jsonl" || wifiImp.Records != 3 {
		t.Fatalf("ImportCyberdeckSdCapture JSONL failed: err=%v imp=%+v", err, wifiImp)
	}

	// Security check: deleting outside /captures/ must fail
	if err := app.DeleteCyberdeckSdPath("/collector.json"); err == nil {
		t.Fatalf("expected DeleteCyberdeckSdPath(/collector.json) to fail")
	}

	// Deleting a file under /captures/ must succeed
	if err := app.DeleteCyberdeckSdPath("/captures/session_001/ir/0001_IR_38k.sub"); err != nil {
		t.Fatalf("DeleteCyberdeckSdPath failed: %v", err)
	}
}

func TestApp_QuickhackJSONOnlyWhileVaultLocked_F50(t *testing.T) {
	tmpDir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(tmpDir, "test.vault")})
	if err := store.Initialize(context.Background(), "MasterPass123!"); err != nil {
		t.Fatalf("vault init: %v", err)
	}
	app := NewApp()
	app.vaultStore = store
	app.skipGlobalVaultPointer = true
	app.quickhacksFilePath = filepath.Join(tmpDir, "quickhacks.json")
	app.ctx = context.Background()
	app.emit = func(context.Context, string, ...interface{}) {}

	newQH := func(name string) core.QuickhackItem {
		return core.QuickhackItem{Name: name, Kind: core.SignalIR, Action: "replay", Category: "IR",
			Capture: &core.SignalCapture{Kind: core.SignalIR, Protocol: "NEC", Address: "0x01", Command: "0x02"}}
	}
	fileItems := func() []core.QuickhackItem {
		items, _ := core.LoadQuickhacksFromFile(app.getQuickhacksFilePath())
		return items
	}

	inVault, err := app.SaveQuickhack(newQH("Vault Item"))
	if err != nil {
		t.Fatalf("SaveQuickhack (unlocked): %v", err)
	}
	if len(fileItems()) != 0 {
		t.Fatal("an unlocked vault must not write the plaintext quickhacks.json")
	}

	if err := app.LockVault(); err != nil {
		t.Fatalf("LockVault: %v", err)
	}
	buffered, err := app.SaveQuickhack(newQH("Saved While Locked"))
	if err != nil {
		t.Fatalf("SaveQuickhack (locked): %v", err)
	}
	if items := fileItems(); len(items) != 1 || items[0].ID != buffered.ID {
		t.Fatalf("locked save should land in the JSON buffer, got %+v", items)
	}
	if err := app.DeleteQuickhack(inVault.ID); err == nil {
		t.Fatal("deleting a vault-only quickhack while locked must fail instead of silently succeeding")
	}

	if err := app.UnlockVault("MasterPass123!"); err != nil {
		t.Fatalf("UnlockVault: %v", err)
	}
	if len(fileItems()) != 0 {
		t.Fatal("unlock must migrate and empty the plaintext buffer")
	}
	payload, err := store.GetPayload()
	if err != nil {
		t.Fatalf("GetPayload: %v", err)
	}
	found := map[string]bool{}
	for _, item := range payload.Quickhacks {
		found[item.ID] = true
	}
	if !found[inVault.ID] || !found[buffered.ID] {
		t.Fatalf("vault should hold both quickhacks after migration, got %+v", payload.Quickhacks)
	}
}
