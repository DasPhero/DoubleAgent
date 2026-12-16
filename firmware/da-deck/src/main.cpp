#include <Arduino.h>
#include <ArduinoJson.h>

#include "config_store.h"
#include "mod_ir.h"
#include "mod_subghz.h"

static DeckConfigStore gStore;
static DeckIrModule gIr;
static DeckSubGhzModule gSubGhz;
static String gLineBuf;
static uint32_t gLastBtnMs = 0;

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
    gSubGhz.startCapture(freq);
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
    if (gSubGhz.transmitRaw(req["raw_us"].as<JsonArrayConst>(), freq, repeats)) {
      sendOk(id);
    } else {
      sendErr(id, "Sub-GHz transmit failed (check GDO0 pin and raw_us payload)");
    }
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

  // Standalone button trigger for slot #1 (active-low BOOT/user button with 350ms debounce)
  int btnPin = gStore.pins().button;
  if (btnPin >= 0 && digitalRead(btnPin) == LOW && (millis() - gLastBtnMs) > 350) {
    gLastBtnMs = millis();
    executeSlot(1);
  }
}
