#include <Arduino.h>
#include <ArduinoJson.h>
#include <Keyboard.h>
#include <LittleFS.h>

#include "mod_bus.h"
#include "mod_logic.h"
#include "mod_rfid_nfc.h"

static PicoLogicModule gLogic;
static DeckBusModule gBus;
static DeckRfidNfcModule gRfidNfc;
static String gLineBuf;
static unsigned long gSlotLastRunMs[DA_SLOT_CAPACITY + 1] = {0};

static int gPinSda = 4;
static int gPinScl = 5;
static int gPinSck = 18;
static int gPinMiso = 16;
static int gPinMosi = 19;
static int gPinCs = 17;

static String picoSlotPath(int slot) {
  return String("/slot_") + String(slot) + String(".json");
}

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
  mods.add("logic");
  mods.add("bus");
  mods.add("hid");
  mods.add("rfid");
  mods.add("nfc");

  JsonObject pins = resp["pins"].to<JsonObject>();
  pins["i2c_sda"] = gPinSda;
  pins["i2c_scl"] = gPinScl;
  pins["spi_sck"] = gPinSck;
  pins["spi_miso"] = gPinMiso;
  pins["spi_mosi"] = gPinMosi;
  pins["cc1101_cs"] = gPinCs;

  JsonArray slots = resp["slots"].to<JsonArray>();
  for (int s = 1; s <= DA_SLOT_CAPACITY; s++) {
    JsonObject so = slots.add<JsonObject>();
    so["slot"] = s;
    String p = picoSlotPath(s);
    if (LittleFS.exists(p)) {
      File f = LittleFS.open(p, "r");
      JsonDocument doc;
      if (f && !deserializeJson(doc, f)) {
        so["occupied"] = true;
        so["name"] = doc["name"] | "Slot";
        so["kind"] = doc["kind"] | "hid";
        so["triggerMode"] = doc["trigger"] | "button";
        so["intervalSec"] = doc["interval_s"] | 0;
        so["sizeBytes"] = (int)f.size();
      } else {
        so["occupied"] = false;
      }
      if (f) f.close();
    } else {
      so["occupied"] = false;
    }
  }

  serializeJson(resp, Serial);
  Serial.println();
}

static uint8_t mapSpecialKey(const String& token) {
  if (token == "ENTER" || token == "RETURN") return KEY_RETURN;
  if (token == "TAB") return KEY_TAB;
  if (token == "ESC" || token == "ESCAPE") return KEY_ESC;
  if (token == "BACKSPACE") return KEY_BACKSPACE;
  if (token == "UP") return KEY_UP_ARROW;
  if (token == "DOWN") return KEY_DOWN_ARROW;
  if (token == "LEFT") return KEY_LEFT_ARROW;
  if (token == "RIGHT") return KEY_RIGHT_ARROW;
  if (token == "F4") return KEY_F4;
  if (token == "F12") return KEY_F12;
  if (token.length() == 1) return (uint8_t)token[0];
  return 0;
}

static void pressCombo(uint8_t modKey, const String& rest, int keyDelayMs) {
  Keyboard.press(modKey);
  uint8_t k = mapSpecialKey(rest);
  if (k != 0) {
    Keyboard.press(k);
  }
  delay(keyDelayMs);
  Keyboard.releaseAll();
  delay(keyDelayMs);
}

static void runHidScript(const String& script, int keyDelayMs) {
  Keyboard.begin();
  int start = 0;
  while (start < (int)script.length()) {
    int nl = script.indexOf('\n', start);
    if (nl < 0) nl = script.length();
    String line = script.substring(start, nl);
    line.trim();
    start = nl + 1;
    if (line.length() == 0 || line.startsWith("#") || line.startsWith("REM ")) continue;

    if (line.startsWith("STRING ")) {
      String text = line.substring(7);
      for (size_t i = 0; i < text.length(); i++) {
        Keyboard.write((uint8_t)text[i]);
        delay(keyDelayMs);
      }
    } else if (line == "ENTER" || line == "TAB" || line == "ESC" || line == "BACKSPACE" ||
               line == "UP" || line == "DOWN" || line == "LEFT" || line == "RIGHT") {
      uint8_t k = mapSpecialKey(line);
      if (k != 0) {
        Keyboard.write(k);
        delay(keyDelayMs);
      }
    } else if (line.startsWith("GUI ") || line.startsWith("WINDOWS ")) {
      String rest = line.startsWith("GUI ") ? line.substring(4) : line.substring(8);
      rest.trim();
      pressCombo(KEY_LEFT_GUI, rest, keyDelayMs);
    } else if (line == "GUI" || line == "WINDOWS") {
      Keyboard.write(KEY_LEFT_GUI);
      delay(keyDelayMs);
    } else if (line.startsWith("CTRL ") || line.startsWith("CONTROL ")) {
      String rest = line.startsWith("CTRL ") ? line.substring(5) : line.substring(8);
      rest.trim();
      pressCombo(KEY_LEFT_CTRL, rest, keyDelayMs);
    } else if (line.startsWith("ALT ")) {
      String rest = line.substring(4);
      rest.trim();
      pressCombo(KEY_LEFT_ALT, rest, keyDelayMs);
    } else if (line.startsWith("SHIFT ")) {
      String rest = line.substring(6);
      rest.trim();
      pressCombo(KEY_LEFT_SHIFT, rest, keyDelayMs);
    } else if (line.startsWith("DELAY ")) {
      int ms = line.substring(6).toInt();
      if (ms > 0 && ms <= 10000) delay(ms);
    }
  }
  Keyboard.end();
}

static bool executePicoSlot(int slot) {
  String p = picoSlotPath(slot);
  if (!LittleFS.exists(p)) return false;
  File f = LittleFS.open(p, "r");
  if (!f) return false;
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, f);
  f.close();
  if (err) return false;

  String kind = doc["kind"] | "hid";
  if (kind == "hid") {
    String script = doc["script"] | "";
    int delayMs = doc["key_delay_ms"] | 15;
    if (delayMs < 5) delayMs = 5;
    if (delayMs > 200) delayMs = 200;
    if (script.length() > 0) {
      runHidScript(script, delayMs);
      return true;
    }
  }
  return false;
}

static void processLine(const String& line) {
  if (line.length() == 0 || line[0] != '{') return;

  JsonDocument req;
  if (deserializeJson(req, line)) {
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
    JsonObjectConst pins = req["pins"];
    if (!pins.isNull()) {
      if (pins["i2c_sda"].is<int>()) gPinSda = pins["i2c_sda"].as<int>();
      if (pins["i2c_scl"].is<int>()) gPinScl = pins["i2c_scl"].as<int>();
      if (pins["spi_sck"].is<int>()) gPinSck = pins["spi_sck"].as<int>();
      if (pins["spi_miso"].is<int>()) gPinMiso = pins["spi_miso"].as<int>();
      if (pins["spi_mosi"].is<int>()) gPinMosi = pins["spi_mosi"].as<int>();
      if (pins["cc1101_cs"].is<int>()) gPinCs = pins["cc1101_cs"].as<int>();
      gBus.begin(gPinSda, gPinScl, gPinSck, gPinMiso, gPinMosi, gPinCs);
    }
    sendOk(id);
    return;
  }

  if (cmd == "logic.capture") {
    uint32_t rate = req["sample_rate_hz"] | 1000000;
    uint16_t count = req["sample_count"] | 1024;
    int trigCh = req["trigger_ch"] | -1;
    String trigEdge = req["trigger_edge"] | "none";

    String hexSamples;
    int trigIdx = 0;
    if (!gLogic.capture(rate, count, trigCh, trigEdge, hexSamples, trigIdx)) {
      sendErr(id, "logic trigger timed out (3s)");
      return;
    }

    JsonDocument resp;
    resp["id"] = id;
    resp["ok"] = true;
    resp["sample_width"] = 1;
    resp["trigger_idx"] = trigIdx;
    resp["samples_hex"] = hexSamples;
    serializeJson(resp, Serial);
    Serial.println();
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

  if (cmd == "hid.run") {
    String script = req["script"] | "";
    int delayMs = req["key_delay_ms"] | 15;
    if (delayMs < 5) delayMs = 5;
    if (delayMs > 200) delayMs = 200;
    runHidScript(script, delayMs);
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
      sendErr(id, "125 kHz T5577 write failed");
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
      sendErr(id, "PN532 NDEF write failed");
      return;
    }
    sendOk(id);
    return;
  }

  if (cmd == "slot.save") {
    int slot = req["slot"] | 0;
    if (slot < 1 || slot > DA_SLOT_CAPACITY) {
      sendErr(id, "slot out of range");
      return;
    }
    File f = LittleFS.open(picoSlotPath(slot), "w");
    if (!f) {
      sendErr(id, "LittleFS write failed");
      return;
    }
    serializeJson(req, f);
    f.close();
    gSlotLastRunMs[slot] = millis();
    sendOk(id);
    return;
  }

  if (cmd == "slot.delete") {
    int slot = req["slot"] | 0;
    if (slot < 1 || slot > DA_SLOT_CAPACITY) {
      sendErr(id, "slot out of range");
      return;
    }
    LittleFS.remove(picoSlotPath(slot));
    sendOk(id);
    return;
  }

  if (cmd == "slot.run") {
    int slot = req["slot"] | 0;
    if (!executePicoSlot(slot)) {
      sendErr(id, "slot empty or unsupported kind on Pico");
      return;
    }
    sendOk(id);
    return;
  }

  sendErr(id, "unknown DA-BRIDGE Pico command");
}

void setup() {
  Serial.begin(115200);
  LittleFS.begin();
  gLogic.begin();
  gBus.begin(gPinSda, gPinScl, gPinSck, gPinMiso, gPinMosi, gPinCs);
  gRfidNfc.begin(1, 0, gPinSda, gPinScl);

  // Execute any standalone "boot" slots persisted in RP2040 LittleFS
  for (int s = 1; s <= DA_SLOT_CAPACITY; s++) {
    String p = picoSlotPath(s);
    if (!LittleFS.exists(p)) continue;
    File f = LittleFS.open(p, "r");
    if (!f) continue;
    JsonDocument doc;
    if (!deserializeJson(doc, f)) {
      String trig = doc["trigger"] | "button";
      if (trig == "boot") {
        f.close();
        delay(800);
        executePicoSlot(s);
        continue;
      }
    }
    f.close();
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

  // Periodic check for "interval" flash slots
  static unsigned long lastIntervalCheck = 0;
  unsigned long now = millis();
  if (now - lastIntervalCheck >= 1000) {
    lastIntervalCheck = now;
    for (int s = 1; s <= DA_SLOT_CAPACITY; s++) {
      String p = picoSlotPath(s);
      if (!LittleFS.exists(p)) continue;
      File f = LittleFS.open(p, "r");
      if (!f) continue;
      JsonDocument doc;
      if (!deserializeJson(doc, f)) {
        String trig = doc["trigger"] | "";
        uint32_t intervalSec = doc["interval_s"] | 0;
        if (trig == "interval" && intervalSec > 0 && (now - gSlotLastRunMs[s]) >= (unsigned long)intervalSec * 1000UL) {
          gSlotLastRunMs[s] = now;
          f.close();
          executePicoSlot(s);
          continue;
        }
      }
      f.close();
    }
  }
}
