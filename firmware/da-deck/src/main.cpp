#include <Arduino.h>
#include <ArduinoJson.h>

#include "config_store.h"
#include "mod_bus.h"
#include "mod_ir.h"
#include "mod_rfid_nfc.h"
#include "mod_subghz.h"
#include "mod_wireless.h"

static DeckConfigStore gStore;
static DeckIrModule gIr;
static DeckSubGhzModule gSubGhz;
static DeckEspBusModule gBus;
static DeckRfidNfcModule gRfidNfc;
static DeckWirelessModule gWireless;
static String gLineBuf;
static uint32_t gLastBtnMs = 0;
static uint32_t gLastClickMs = 0;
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
  pins["button"] = gStore.pins().button;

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
    float freq = doc["freq_mhz"] | 433.92f;
    return gSubGhz.transmitRaw(doc["raw_us"].as<JsonArrayConst>(), freq, 1);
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
      if (pins["button"].is<int>()) next.button = pins["button"].as<int>();
    }
    gStore.savePins(next);
    gIr.begin(next.irRx, next.irTx);
    gSubGhz.begin(next.cc1101Cs, next.cc1101Gdo0, next.spiSck, next.spiMiso, next.spiMosi);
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
    float freq = req["freq_mhz"] | 433.92f;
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
    float freq = req["freq_mhz"] | 433.92f;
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
    String bssid = req["bssid"] | "";
    String client = req["client"] | "FF:FF:FF:FF:FF:FF";
    int channel = req["channel"] | 0;
    int count = req["count"] | 1;
    int reason = req["reason"] | 7;
    int sent = gWireless.deauth(bssid, client, channel, count, reason);
    if (sent < 0) {
      sendErr(id, "wifi.deauth failed (check BSSID, channel 1..14 and Wi-Fi radio)");
      return;
    }
    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["deauth_sent"] = sent;
    serializeJson(resp, Serial);
    Serial.println();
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

  sendErr(id, "unknown DA-BRIDGE command");
}

void setup() {
  Serial.begin(115200);
  delay(150);
  gStore.begin();
  gIr.begin(gStore.pins().irRx, gStore.pins().irTx);
  gSubGhz.begin(
    gStore.pins().cc1101Cs,
    gStore.pins().cc1101Gdo0,
    gStore.pins().spiSck,
    gStore.pins().spiMiso,
    gStore.pins().spiMosi
  );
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

  gIr.pollCapture();
  gSubGhz.pollCapture();

  // Standalone button trigger: single-click executes active slot, double-click (<450ms) cycles active occupied slot 1..N
  int btnPin = gStore.pins().button;
  uint32_t nowMs = millis();
  if (btnPin >= 0 && digitalRead(btnPin) == LOW && (nowMs - gLastBtnMs) > 250) {
    gLastBtnMs = nowMs;
    if ((nowMs - gLastClickMs) < 450) {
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
