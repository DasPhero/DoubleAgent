#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <IRremote.hpp>

class DeckIrModule {
public:
  void begin(int rxPin, int txPin) {
    rxPin_ = rxPin;
    txPin_ = txPin;
    if (rxPin_ >= 0) {
      IrReceiver.begin(rxPin_, DISABLE_LED_FEEDBACK);
    }
    if (txPin_ >= 0) {
      IrSender.begin(txPin_);
    }
  }

  void setCaptureActive(bool active) {
    captureActive_ = active;
    if (captureActive_ && rxPin_ >= 0) {
      IrReceiver.resume();
    }
  }

  bool isCaptureActive() const { return captureActive_; }

  // Harvest one decoded/raw IR burst into caller-provided buffer (used by Collector Mode, F-50).
  bool consumeCapturedFrame(int32_t* outBuf, uint16_t maxLen, uint16_t& outCount, String& outProto) {
    if (!captureActive_ || rxPin_ < 0 || !outBuf || maxLen == 0) return false;
    if (!IrReceiver.decode()) return false;

    outProto = getProtocolString(IrReceiver.decodedIRData.protocol);
    auto& raw = IrReceiver.irparams.rawbuf;
    uint16_t rawLen = IrReceiver.decodedIRData.rawlen;
    if (rawLen == 0) rawLen = IrReceiver.irparams.rawlen;

    uint16_t n = 0;
    for (uint16_t i = 1; i < rawLen && n < maxLen && i < 512; i++) {
      int32_t us = (int32_t)raw[i] * MICROS_PER_TICK;
      outBuf[n++] = (i % 2 == 1) ? us : -us;
    }
    IrReceiver.resume();
    outCount = n;
    return n >= 8;
  }

  void pollCapture() {
    if (!captureActive_ || rxPin_ < 0) return;
    if (!IrReceiver.decode()) return;

    JsonDocument ev;
    ev["ev"] = "signal";
    ev["kind"] = "ir";
    ev["carrier_hz"] = 38000;

    if (IrReceiver.decodedIRData.protocol == NEC) {
      char addrBuf[10];
      char cmdBuf[10];
      snprintf(addrBuf, sizeof(addrBuf), "0x%02X", (unsigned)IrReceiver.decodedIRData.address);
      snprintf(cmdBuf, sizeof(cmdBuf), "0x%02X", (unsigned)IrReceiver.decodedIRData.command);
      ev["sig_proto"] = "NEC";
      ev["addr"] = addrBuf;
      ev["cmd_hex"] = cmdBuf;
      ev["name"] = String("IR NEC ") + addrBuf + "/" + cmdBuf;
    } else {
      ev["sig_proto"] = getProtocolString(IrReceiver.decodedIRData.protocol);
      ev["name"] = String("IR ") + getProtocolString(IrReceiver.decodedIRData.protocol);
    }

    JsonArray rawArr = ev["raw_us"].to<JsonArray>();
    auto& raw = IrReceiver.irparams.rawbuf;
    uint16_t rawLen = IrReceiver.decodedIRData.rawlen;
    if (rawLen == 0) {
      rawLen = IrReceiver.irparams.rawlen;
    }
    for (uint16_t i = 1; i < rawLen && i < 512; i++) {
      int32_t us = (int32_t)raw[i] * MICROS_PER_TICK;
      // Odd indices are marks (+), even indices are spaces (-)
      rawArr.add((i % 2 == 1) ? us : -us);
    }

    serializeJson(ev, Serial);
    Serial.println();
    IrReceiver.resume();
  }

  bool transmitRaw(JsonArrayConst rawUs, uint32_t carrierHz, int repeats) {
    if (txPin_ < 0) return false;
    size_t count = rawUs.size();
    if (count == 0 || count > 512) return false;

    uint16_t buf[512];
    for (size_t i = 0; i < count; i++) {
      int32_t v = rawUs[i].as<int32_t>();
      buf[i] = (uint16_t)(v < 0 ? -v : v);
    }

    uint8_t khz = (uint8_t)((carrierHz > 0 ? carrierHz : 38000) / 1000);
    if (repeats < 1) repeats = 1;
    if (repeats > 10) repeats = 10;

    for (int r = 0; r < repeats; r++) {
      IrSender.sendRaw(buf, count, khz);
      if (r + 1 < repeats) {
        delay(45);
      }
    }
    return true;
  }

private:
  int rxPin_ = -1;
  int txPin_ = -1;
  bool captureActive_ = false;
};
