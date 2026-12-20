#include <Arduino.h>
#include <ArduinoJson.h>

#include "config_store.h"
#include "mod_bus.h"
#include "mod_collector.h"
#include "mod_ir.h"
#include "mod_rf_ext.h"
#include "mod_rfid_nfc.h"
#include "mod_subghz.h"
#include "mod_wireless.h"

static DeckConfigStore gStore;
static DeckIrModule gIr;
static DeckSubGhzModule gSubGhz;
static DeckEspBusModule gBus;
static DeckRfidNfcModule gRfidNfc;
static DeckRfExtModule gRfExt;
static DeckWirelessModule gWireless;
static DeckCollectorModule gCollector;
static String gLineBuf;
static uint32_t gLastBtnMs = 0;
static uint32_t gLastClickMs = 0;
static uint32_t gBtnDownSinceMs = 0;
static bool gBtnLongHandled = false;
static bool gHostSeen = false;
static bool gAutoCollectorChecked = false;
static uint32_t gBootMs = 0;
static int gActiveButtonSlot = 1;
static uint32_t gSlotLastRunMs[9] = {0};

static void sendOk(uint64_t id) {
  JsonDocument resp;
  resp["id"] = id;
  resp["ok"] = true;
  serializeJson(resp, Serial);
  Serial.println();
}

static void sendErr(uint64_t id, const char* msg) {
  JsonDocument resp;
  resp["id"] = id;
  resp["ok"] = false;
  resp["err"] = msg;
  serializeJson(resp, Serial);
  Serial.println();
}

// Numeric request fields may arrive as JSON numbers or as numeric strings
// (older hosts sent "868.35"); `req[k] | 433.92f` alone ignores strings.
static float jsonFloat(JsonVariantConst v, float def) {
  if (v.is<float>() || v.is<int>()) return v.as<float>();
  const char* s = v.as<const char*>();
  if (s && *s) {
    char* end = nullptr;
    float f = strtof(s, &end);
    if (end && end != s) return f;
  }
  return def;
}

// The bus tools and the PN532/RDM6300 driver must use the configured pins
// (they used to keep the classic-ESP32 defaults 21/22/18/19/23/5, which are
// SPI/CS lines on the ESP32-C6).
static void beginBusAndRfid(const DeckPinConfig& p) {
  gBus.begin(p.i2cSda, p.i2cScl, p.spiSck, p.spiMiso, p.spiMosi, -1);
  gRfidNfc.begin(p.rfidRx, p.rfidTx, p.i2cSda, p.i2cScl);
}

static void handleCaps(uint64_t id) {
  JsonDocument resp;
  resp["id"] = id;
  resp["ok"] = true;
  resp["board"] = DA_BOARD_ID;
  resp["fw"] = DA_FW_VERSION;
  resp["proto"] = DA_PROTO_VERSION;
  resp["slot_cap"] = DA_SLOT_CAPACITY;

  JsonArray mods = resp["mods"].to<JsonArray>();
  mods.add("ir");
  mods.add("bus");
  mods.add("rfid");
  mods.add("nfc");
  mods.add("wifi");
#if defined(ESP32)
  mods.add("lora");
  mods.add("nrf24");
  mods.add("wiegand");
  mods.add("sd");
  mods.add("collector");
#endif
  if (gSubGhz.isReady()) {
    mods.add("subghz");
  }

  JsonObject pins = resp["pins"].to<JsonObject>();
  pins["ir_rx"] = gStore.pins().irRx;
  pins["ir_tx"] = gStore.pins().irTx;
  pins["cc1101_cs"] = gStore.pins().cc1101Cs;
  pins["cc1101_gdo0"] = gStore.pins().cc1101Gdo0;
  pins["spi_sck"] = gStore.pins().spiSck;
  pins["spi_miso"] = gStore.pins().spiMiso;
  pins["spi_mosi"] = gStore.pins().spiMosi;
  pins["lora_cs"] = gStore.pins().loraCs;
  pins["lora_rst"] = gStore.pins().loraRst;
  pins["lora_dio0"] = gStore.pins().loraDio0;
  pins["nrf24_ce"] = gStore.pins().nrf24Ce;
  pins["nrf24_csn"] = gStore.pins().nrf24Csn;
  pins["wiegand_d0"] = gStore.pins().wiegandD0;
  pins["wiegand_d1"] = gStore.pins().wiegandD1;
  pins["sd_cs"] = gStore.pins().sdCs;
  pins["button"] = gStore.pins().button;
  pins["i2c_sda"] = gStore.pins().i2cSda;
  pins["i2c_scl"] = gStore.pins().i2cScl;
  pins["rfid_rx"] = gStore.pins().rfidRx;
  pins["rfid_tx"] = gStore.pins().rfidTx;

  JsonArray slots = resp["slots"].to<JsonArray>();
  for (int s = 1; s <= DA_SLOT_CAPACITY; s++) {
    JsonObject slotObj = slots.add<JsonObject>();
    slotObj["slot"] = s;
    String raw = gStore.loadSlotRaw(s);
    if (raw.length() > 0) {
      JsonDocument slotDoc;
      if (!deserializeJson(slotDoc, raw)) {
        slotObj["occupied"] = true;
        slotObj["name"] = slotDoc["name"] | "";
        slotObj["kind"] = slotDoc["kind"] | "ir";
        slotObj["triggerMode"] = slotDoc["trigger"] | "button";
        slotObj["intervalSec"] = slotDoc["interval_s"] | 0;
        slotObj["sizeBytes"] = (int)raw.length();
        continue;
      }
    }
    slotObj["occupied"] = false;
  }

  serializeJson(resp, Serial);
  Serial.println();
}

static bool executeSlot(int slot) {
  String raw = gStore.loadSlotRaw(slot);
  if (raw.length() == 0) return false;
  JsonDocument doc;
  if (deserializeJson(doc, raw)) return false;

  String kind = doc["kind"] | "ir";
  if (kind == "ir") {
    uint32_t carrier = doc["carrier_hz"] | 38000;
    return gIr.transmitRaw(doc["raw_us"].as<JsonArrayConst>(), carrier, 1);
  }
  if (kind == "subghz") {
    float freq = jsonFloat(doc["freq_mhz"], 433.92f);
    String mod = doc["modulation"] | "OOK";
    return gSubGhz.transmitRaw(doc["raw_us"].as<JsonArrayConst>(), freq, 1, mod);
  }
  return false;
}

static void processLine(const String& line) {
  if (line.length() == 0 || line[0] != '{') return;

  JsonDocument req;
  DeserializationError err = deserializeJson(req, line);
  if (err) {
    sendErr(0, "invalid JSON");
    return;
  }

  uint64_t id = req["id"] | 0;
  String cmd = req["cmd"] | "";
  gHostSeen = true;

  if (cmd == "caps") {
    handleCaps(id);
    return;
  }

  if (cmd == "config.set") {
    DeckPinConfig next = gStore.pins();
    JsonObjectConst pins = req["pins"];
    if (!pins.isNull()) {
      if (pins["ir_rx"].is<int>()) next.irRx = pins["ir_rx"].as<int>();
      if (pins["ir_tx"].is<int>()) next.irTx = pins["ir_tx"].as<int>();
      if (pins["cc1101_cs"].is<int>()) next.cc1101Cs = pins["cc1101_cs"].as<int>();
      if (pins["cc1101_gdo0"].is<int>()) next.cc1101Gdo0 = pins["cc1101_gdo0"].as<int>();
      if (pins["spi_sck"].is<int>()) next.spiSck = pins["spi_sck"].as<int>();
      if (pins["spi_miso"].is<int>()) next.spiMiso = pins["spi_miso"].as<int>();
      if (pins["spi_mosi"].is<int>()) next.spiMosi = pins["spi_mosi"].as<int>();
      if (pins["lora_cs"].is<int>()) next.loraCs = pins["lora_cs"].as<int>();
      if (pins["lora_rst"].is<int>()) next.loraRst = pins["lora_rst"].as<int>();
      if (pins["lora_dio0"].is<int>()) next.loraDio0 = pins["lora_dio0"].as<int>();
      if (pins["nrf24_ce"].is<int>()) next.nrf24Ce = pins["nrf24_ce"].as<int>();
      if (pins["nrf24_csn"].is<int>()) next.nrf24Csn = pins["nrf24_csn"].as<int>();
      if (pins["wiegand_d0"].is<int>()) next.wiegandD0 = pins["wiegand_d0"].as<int>();
      if (pins["wiegand_d1"].is<int>()) next.wiegandD1 = pins["wiegand_d1"].as<int>();
      if (pins["sd_cs"].is<int>()) next.sdCs = pins["sd_cs"].as<int>();
      if (pins["button"].is<int>()) next.button = pins["button"].as<int>();
      if (pins["i2c_sda"].is<int>()) next.i2cSda = pins["i2c_sda"].as<int>();
      if (pins["i2c_scl"].is<int>()) next.i2cScl = pins["i2c_scl"].as<int>();
      if (pins["rfid_rx"].is<int>()) next.rfidRx = pins["rfid_rx"].as<int>();
      if (pins["rfid_tx"].is<int>()) next.rfidTx = pins["rfid_tx"].as<int>();
    }
    gStore.savePins(next);
    if (next.sdCs >= 0) {
      pinMode(next.sdCs, OUTPUT);
      digitalWrite(next.sdCs, HIGH);
    }
    gRfExt.begin(next.loraCs, next.loraRst, next.loraDio0, next.nrf24Ce, next.nrf24Csn, next.wiegandD0, next.wiegandD1);
    gIr.begin(next.irRx, next.irTx);
    gSubGhz.begin(next.cc1101Cs, next.cc1101Gdo0, next.spiSck, next.spiMiso, next.spiMosi);
    gCollector.begin(next.sdCs);
    beginBusAndRfid(next);
    if (next.button >= 0) {
      pinMode(next.button, INPUT_PULLUP);
    }
    sendOk(id);
    return;
  }

  if (cmd == "ir.rx.start") {
    gIr.setCaptureActive(true);
    sendOk(id);
    return;
  }

  if (cmd == "ir.rx.stop") {
    gIr.setCaptureActive(false);
    sendOk(id);
    return;
  }

  if (cmd == "ir.tx") {
    uint32_t carrier = req["carrier_hz"] | 38000;
    int repeats = req["repeats"] | 1;
    if (gIr.transmitRaw(req["raw_us"].as<JsonArrayConst>(), carrier, repeats)) {
      sendOk(id);
    } else {
      sendErr(id, "IR transmit failed (check IR_TX pin and raw_us payload)");
    }
    return;
  }

  if (cmd == "subghz.rx.start") {
    if (!gSubGhz.isReady()) {
      sendErr(id, "CC1101 transceiver not detected on configured SPI pins");
      return;
    }
    float freq = jsonFloat(req["freq_mhz"], 433.92f);
    String mod = req["modulation"] | "OOK";
    gSubGhz.startCapture(freq, mod);
    sendOk(id);
    return;
  }

  if (cmd == "subghz.rx.stop") {
    gSubGhz.stopCapture();
    sendOk(id);
    return;
  }

  if (cmd == "subghz.tx") {
    if (!gSubGhz.isReady()) {
      sendErr(id, "CC1101 transceiver not detected on configured SPI pins");
      return;
    }
    float freq = jsonFloat(req["freq_mhz"], 433.92f);
    int repeats = req["repeats"] | 1;
    String mod = req["modulation"] | "OOK";
    if (gSubGhz.transmitRaw(req["raw_us"].as<JsonArrayConst>(), freq, repeats, mod)) {
      sendOk(id);
    } else {
      sendErr(id, "Sub-GHz transmit failed (check GDO0 pin and raw_us payload)");
    }
    return;
  }

  if (cmd == "bus.i2c.scan") {
    uint32_t clk = req["clock_hz"] | 100000;
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    JsonArray addrs = resp["addrs"].to<JsonArray>();
    gBus.scanI2C(addrs, clk);
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "bus.i2c.xfer") {
    int addr = req["addr"] | 0;
    String writeHex = req["write_hex"] | "";
    int readLen = req["read_len"] | 0;
    uint32_t clk = req["clock_hz"] | 100000;
    String rxHex;
    if (!gBus.i2cTransferHex((uint8_t)addr, writeHex, readLen, clk, rxHex)) {
      sendErr(id, "I2C transfer failed (check wiring/address)");
      return;
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["rx_hex"] = rxHex;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "bus.spi.xfer") {
    String txHex = req["tx_hex"] | "";
    uint32_t clk = req["clock_hz"] | 1000000;
    int mode = req["mode"] | 0;
    int csPin = req["cs_pin"] | -1;
    String rxHex;
    if (!gBus.spiTransferHex(txHex, clk, mode, csPin, rxHex)) {
      sendErr(id, "invalid SPI transfer hex payload");
      return;
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["rx_hex"] = rxHex;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "gpio.set") {
    int pin = req["pin"] | -1;
    String mode = req["mode"] | "input";
    int val = req["val"] | 0;
    int readVal = gBus.setGpio(pin, mode, val);
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["val"] = readVal;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "pwm.set") {
    int pin = req["pin"] | -1;
    uint32_t freq = req["freq_hz"] | 1000;
    int duty = req["duty_pct"] | 50;
    gBus.setPwm(pin, freq, duty);
    sendOk(id);
    return;
  }

  if (cmd == "rfid.read") {
    uint32_t timeoutMs = req["timeout_ms"] | 5000;
    String payload;
    if (!gRfidNfc.readRdm6300(timeoutMs, payload)) {
      sendErr(id, "no 125 kHz EM4100 tag detected before timeout");
      return;
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["raw_hex"] = payload;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "rfid.write") {
    String uidHex = req["uid_hex"] | "";
    if (!gRfidNfc.writeT5577(uidHex)) {
      sendErr(id, "125 kHz T5577 write failed (check rfid_tx pin and R/W module)");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "nfc.read") {
    uint32_t timeoutMs = req["timeout_ms"] | 5000;
    JsonDocument resp;
    resp["id"] = id;
    String uidHex, atqaHex, sakHex;
    JsonArray pages = resp["pages_hex"].to<JsonArray>();
    if (!gRfidNfc.readPn532(timeoutMs, uidHex, atqaHex, sakHex, pages)) {
      sendErr(id, "no 13.56 MHz NFC tag detected on PN532 (I2C 0x24)");
      return;
    }
    resp["ok"] = true;
    resp["uid_hex"] = uidHex;
    resp["atqa_hex"] = atqaHex;
    resp["sak_hex"] = sakHex;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "nfc.write_ndef") {
    String tlvHex = req["tlv_hex"] | "";
    if (!gRfidNfc.writePn532Ndef(tlvHex)) {
      sendErr(id, "PN532 NDEF write failed (ensure writable NTAG21x tag is present)");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "nfc.mifare.read") {
    JsonDocument resp;
    resp["id"] = id;
    String uidHex, atqaHex, sakHex;
    JsonArray sectors = resp["mifare_sectors"].to<JsonArray>();
    if (!gRfidNfc.readPn532MifareClassic(req["keys"].as<JsonArrayConst>(), uidHex, atqaHex, sakHex, sectors)) {
      sendErr(id, "PN532 MIFARE Classic read failed (check I2C 0x24 and card presence)");
      return;
    }
    resp["ok"] = true;
    resp["uid_hex"] = uidHex;
    resp["atqa_hex"] = atqaHex;
    resp["sak_hex"] = sakHex;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "nfc.mifare.write_magic") {
    String block0 = req["block0_hex"] | "";
    if (!gRfidNfc.writePn532MagicBlock0(block0)) {
      sendErr(id, "PN532 Magic Card Block 0 write failed (ensure Gen2 CUID card is present)");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "wifi.scan") {
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    JsonArray aps = resp["aps"].to<JsonArray>();
    gWireless.scanWifi(aps);
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "wifi.deauth") {
    sendErr(id, "wifi.deauth is disabled in standard DA-Deck firmware");
    return;
  }

  if (cmd == "wiegand.tx") {
    String bits = req["bits"] | "";
    int pulseUs = req["pulse_us"] | 50;
    int intervalUs = req["interval_us"] | 2000;
    if (!gRfExt.sendWiegand(bits, pulseUs, intervalUs)) {
      sendErr(id, "wiegand.tx failed: invalid bits or pins");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "lora.rx") {
    float freq = req["freq_mhz"] | 868.1f;
    int sf = req["sf"] | 7;
    float bw = req["bw_khz"] | 125.0f;
    int cr = req["cr"] | 5;
    String swStr = req["sync_word"] | "0x34";
    uint8_t sw = (uint8_t)strtoul(swStr.c_str(), nullptr, 16);
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    JsonArray pkts = resp["packets"].to<JsonArray>();
    if (!gRfExt.loraRxWindow(freq, sf, bw, cr, sw, pkts, 1200)) {
      sendErr(id, "SX1276/RFM95 LoRa module not detected on SPI");
      return;
    }
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "lora.tx") {
    float freq = req["freq_mhz"] | 868.1f;
    int sf = req["sf"] | 7;
    float bw = req["bw_khz"] | 125.0f;
    int cr = req["cr"] | 5;
    int dbm = req["tx_dbm"] | 14;
    String swStr = req["sync_word"] | "0x34";
    uint8_t sw = (uint8_t)strtoul(swStr.c_str(), nullptr, 16);
    String hexStr = req["hex"] | "";
    uint8_t buf[250];
    size_t n = 0;
    for (unsigned int i = 0; i + 1 < hexStr.length() && n < sizeof(buf); i += 2) {
      char pair[3] = {hexStr[i], hexStr[i + 1], 0};
      buf[n++] = (uint8_t)strtoul(pair, nullptr, 16);
    }
    if (!gRfExt.loraTx(freq, sf, bw, cr, sw, dbm, buf, n)) {
      sendErr(id, "SX1276/RFM95 LoRa TX failed (module not connected?)");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "nrf24.scan") {
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    JsonArray chs = resp["channels"].to<JsonArray>();
    resp["packets"].to<JsonArray>();
    if (!gRfExt.nrf24Scan(chs)) {
      sendErr(id, "nRF24L01+ module not detected on SPI");
      return;
    }
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "nrf24.tx") {
    int ch = req["ch"] | 76;
    String addrHex = req["addr"] | "";
    String payHex = req["hex"] | "";
    String rate = req["rate"] | "2M";
    uint8_t addr[5], pay[32];
    size_t aLen = 0, pLen = 0;
    for (unsigned int i = 0; i + 1 < addrHex.length() && aLen < 5; i += 2) {
      char pair[3] = {addrHex[i], addrHex[i + 1], 0};
      addr[aLen++] = (uint8_t)strtoul(pair, nullptr, 16);
    }
    for (unsigned int i = 0; i + 1 < payHex.length() && pLen < 32; i += 2) {
      char pair[3] = {payHex[i], payHex[i + 1], 0};
      pay[pLen++] = (uint8_t)strtoul(pair, nullptr, 16);
    }
    if (!gRfExt.nrf24Tx(ch, addr, aLen, pay, pLen, rate)) {
      sendErr(id, "nRF24L01+ TX failed (module not connected?)");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "slot.save") {
    int slot = req["slot"] | 0;
    String serialized;
    serializeJson(req, serialized);
    if (gStore.saveSlot(slot, serialized)) {
      sendOk(id);
    } else {
      sendErr(id, "failed to store quickhack slot");
    }
    return;
  }

  if (cmd == "slot.delete") {
    int slot = req["slot"] | 0;
    if (gStore.deleteSlot(slot)) {
      sendOk(id);
    } else {
      sendErr(id, "invalid slot index");
    }
    return;
  }

  if (cmd == "slot.run") {
    int slot = req["slot"] | 0;
    if (executeSlot(slot)) {
      sendOk(id);
    } else {
      sendErr(id, "slot empty or execution failed");
    }
    return;
  }

  if (cmd == "collector.status") {
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    gCollector.writeStatusJson(resp.as<JsonObject>());
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "collector.start") {
    if (!gCollector.start(gSubGhz, gIr)) {
      sendErr(id, gCollector.lastError().length() > 0 ? gCollector.lastError().c_str() : "failed to start collector");
      return;
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    gCollector.writeStatusJson(resp.as<JsonObject>());
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "collector.stop") {
    gCollector.stop(gSubGhz, gIr);
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    gCollector.writeStatusJson(resp.as<JsonObject>());
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "collector.config.get") {
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    gCollector.writeConfigJson(resp["config"].to<JsonObject>());
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "collector.config.set") {
    if (req["config"].is<JsonObjectConst>()) {
      gCollector.applyConfigJson(req["config"].as<JsonObjectConst>());
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    gCollector.writeStatusJson(resp.as<JsonObject>());
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "sd.list") {
    String path = req["path"] | "/captures";
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    JsonArray entries = resp["entries"].to<JsonArray>();
    if (!gCollector.listDir(path, entries)) {
      sendErr(id, "sd.list failed (MicroSD not mounted or invalid path)");
      return;
    }
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "sd.read") {
    String path = req["path"] | "";
    uint32_t offset = req["offset"] | 0;
    uint32_t maxBytes = req["max_bytes"] | 2048;
    String data;
    bool eof = true;
    if (!gCollector.readFileChunk(path, offset, maxBytes, data, eof)) {
      sendErr(id, "sd.read failed (file missing or invalid path)");
      return;
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["data"] = data;
    resp["eof"] = eof;
    serializeJson(resp, Serial);
    Serial.println();
    return;
  }

  if (cmd == "sd.delete") {
    String path = req["path"] | "";
    if (gCollector.isActive()) {
      gCollector.stop(gSubGhz, gIr);
    }
    if (!gCollector.deletePath(path)) {
      sendErr(id, "sd.delete failed (only paths inside /captures/ may be deleted)");
      return;
    }
    sendOk(id);
    return;
  }

  sendErr(id, "unknown DA-BRIDGE command");
}

void setup() {
  // The default 256 B RX buffer overflowed when the host sent a long slot or
  // raw_us payload while the deck was busy; lines then arrived as broken JSON.
#if defined(ESP32)
  Serial.setRxBufferSize(8192);
#elif defined(ESP8266)
  Serial.setRxBufferSize(2048);
#endif
  Serial.begin(115200);
  delay(150);
  gStore.begin();
  // De-assert every shared SPI CS pin HIGH before initializing any SPI slave.
  if (gStore.pins().sdCs >= 0) {
    pinMode(gStore.pins().sdCs, OUTPUT);
    digitalWrite(gStore.pins().sdCs, HIGH);
  }
  gRfExt.begin(
    gStore.pins().loraCs,
    gStore.pins().loraRst,
    gStore.pins().loraDio0,
    gStore.pins().nrf24Ce,
    gStore.pins().nrf24Csn,
    gStore.pins().wiegandD0,
    gStore.pins().wiegandD1
  );
  gIr.begin(gStore.pins().irRx, gStore.pins().irTx);
  gSubGhz.begin(
    gStore.pins().cc1101Cs,
    gStore.pins().cc1101Gdo0,
    gStore.pins().spiSck,
    gStore.pins().spiMiso,
    gStore.pins().spiMosi
  );
  gCollector.begin(gStore.pins().sdCs);
  beginBusAndRfid(gStore.pins());
  gBootMs = millis();
  if (gStore.pins().button >= 0) {
    pinMode(gStore.pins().button, INPUT_PULLUP);
  }

  // Trigger any slot configured with trigger == "boot"
  for (int s = 1; s <= DA_SLOT_CAPACITY; s++) {
    String raw = gStore.loadSlotRaw(s);
    if (raw.length() == 0) continue;
    JsonDocument doc;
    if (!deserializeJson(doc, raw) && String(doc["trigger"] | "") == "boot") {
      executeSlot(s);
    }
  }
}

void loop() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') {
      gLineBuf.trim();
      if (gLineBuf.length() > 0) {
        processLine(gLineBuf);
      }
      gLineBuf = "";
    } else if (c != '\r' && gLineBuf.length() < 8192) {
      gLineBuf += c;
    }
  }

  uint32_t nowMs = millis();

  // Auto-enter autonomous Collector Mode on powerbank boot (no USB DA-BRIDGE host seen within timeout)
  if (!gAutoCollectorChecked && !gHostSeen && gCollector.isMounted() && gCollector.config().autoStartNoUsbMs > 0) {
    if ((nowMs - gBootMs) >= gCollector.config().autoStartNoUsbMs) {
      gAutoCollectorChecked = true;
      gCollector.start(gSubGhz, gIr);
    }
  }

  if (gCollector.isActive()) {
    gCollector.poll(gSubGhz, gIr, gRfExt, gRfidNfc, gWireless);
  } else {
    gIr.pollCapture();
    gSubGhz.pollCapture();
  }

  // Standalone button: 3s hold toggles Collector Mode; short click drops marker (Collector) or runs/cycles flash slots (Bridge)
  int btnPin = gStore.pins().button;
  if (btnPin >= 0) {
    bool pressed = (digitalRead(btnPin) == LOW);
    if (pressed) {
      if (gBtnDownSinceMs == 0) {
        gBtnDownSinceMs = nowMs;
        gBtnLongHandled = false;
      } else if (!gBtnLongHandled && (nowMs - gBtnDownSinceMs) >= 3000UL) {
        gBtnLongHandled = true;
        if (gCollector.isActive()) {
          gCollector.stop(gSubGhz, gIr);
        } else {
          gCollector.start(gSubGhz, gIr);
        }
      }
    } else if (gBtnDownSinceMs > 0) {
      bool wasLong = gBtnLongHandled;
      gBtnDownSinceMs = 0;
      gBtnLongHandled = false;
      if (!wasLong && (nowMs - gLastBtnMs) > 250) {
        gLastBtnMs = nowMs;
        if (gCollector.isActive()) {
          gCollector.dropMarker();
        } else if ((nowMs - gLastClickMs) < 450) {
          for (int offset = 1; offset <= DA_SLOT_CAPACITY; offset++) {
            int cand = ((gActiveButtonSlot - 1 + offset) % DA_SLOT_CAPACITY) + 1;
            if (gStore.loadSlotRaw(cand).length() > 0) {
              gActiveButtonSlot = cand;
              break;
            }
          }
          gLastClickMs = 0;
        } else {
          gLastClickMs = nowMs;
          executeSlot(gActiveButtonSlot);
        }
      }
    }
  }

  // Standalone periodic interval trigger check (throttled once per second)
  static uint32_t lastIntervalCheckMs = 0;
  if ((nowMs - lastIntervalCheckMs) >= 1000) {
    lastIntervalCheckMs = nowMs;
    for (int s = 1; s <= DA_SLOT_CAPACITY && s <= 8; s++) {
      String raw = gStore.loadSlotRaw(s);
      if (raw.length() == 0) continue;
      JsonDocument doc;
      if (deserializeJson(doc, raw)) continue;
      if (String(doc["trigger"] | "") == "interval") {
        uint32_t intervalMs = (uint32_t)(doc["interval_s"] | 30) * 1000UL;
        if (intervalMs < 1000UL) intervalMs = 1000UL;
        if ((nowMs - gSlotLastRunMs[s]) >= intervalMs) {
          gSlotLastRunMs[s] = nowMs;
          executeSlot(s);
        }
      }
    }
  }
}
