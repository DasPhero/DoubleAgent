#include <Arduino.h>
#include <ArduinoJson.h>
#include <Keyboard.h>

#include "mod_bus.h"
#include "mod_logic.h"
#include "mod_rfid_nfc.h"

static PicoLogicModule gLogic;
static DeckBusModule gBus;
static DeckRfidNfcModule gRfidNfc;
static String gLineBuf;

static int gPinSda = 4;
static int gPinScl = 5;
static int gPinSck = 18;
static int gPinMiso = 16;
static int gPinMosi = 19;
static int gPinCs = 17;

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

  serializeJson(resp, Serial);
  Serial.println();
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
    if (line.length() == 0 || line.startsWith("#")) continue;

    if (line.startsWith("STRING ")) {
      String text = line.substring(7);
      for (size_t i = 0; i < text.length(); i++) {
        Keyboard.write((uint8_t)text[i]);
        delay(keyDelayMs);
      }
    } else if (line == "ENTER") {
      Keyboard.write(KEY_RETURN);
      delay(keyDelayMs);
    } else if (line == "TAB") {
      Keyboard.write(KEY_TAB);
      delay(keyDelayMs);
    } else if (line.startsWith("DELAY ")) {
      int ms = line.substring(6).toInt();
      if (ms > 0 && ms <= 10000) delay(ms);
    }
  }
  Keyboard.end();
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

  sendErr(id, "unknown DA-BRIDGE Pico command");
}

void setup() {
  Serial.begin(115200);
  gLogic.begin();
  gBus.begin(gPinSda, gPinScl, gPinSck, gPinMiso, gPinMosi, gPinCs);
  gRfidNfc.begin(1, 0, gPinSda, gPinScl);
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
}
