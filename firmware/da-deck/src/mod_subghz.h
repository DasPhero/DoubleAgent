#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <SPI.h>

// Lightweight, zero-dependency CC1101 SPI Sub-GHz OOK/ASK driver for DA-Deck (F-50).
// Supports 300-348, 387-464, and 779-928 MHz (26 MHz crystal) in asynchronous serial GDO0 mode.
class DeckSubGhzModule {
public:
  void begin(int csPin, int gdo0Pin, int sckPin, int misoPin, int mosiPin) {
    csPin_ = csPin;
    gdo0Pin_ = gdo0Pin;
    sckPin_ = sckPin;
    misoPin_ = misoPin;
    mosiPin_ = mosiPin;
    ready_ = false;

    if (csPin_ < 0 || gdo0Pin_ < 0) return;

    pinMode(csPin_, OUTPUT);
    digitalWrite(csPin_, HIGH);
#if defined(ESP32)
    SPI.begin(sckPin_, misoPin_, mosiPin_, csPin_);
#else
    SPI.begin();
#endif

    resetChip();
    uint8_t partnum = readStatusReg(0x30);
    uint8_t version = readStatusReg(0x31);
    // PARTNUM is 0x00 on every CC1101, so it proves nothing on its own: a missing
    // module with MISO held low also reads 0x00. Require a known VERSION.
    if (partnum == 0x00 && (version == 0x14 || version == 0x04)) {
      configureOokAsync(433.92f);
      ready_ = true;
    }
  }

  bool isReady() const { return ready_; }

  void setFrequencyMHz(float mhz) {
    freqMHz_ = mhz;
    if (!ready_) return;
    // F_carrier = (F_xosc / 2^16) * FREQ, F_xosc = 26 MHz
    uint32_t reg = (uint32_t)((mhz * 65536.0f) / 26.0f);
    strobe(0x36); // SIDLE
    writeReg(0x0D, (reg >> 16) & 0xFF); // FREQ2
    writeReg(0x0E, (reg >> 8) & 0xFF);  // FREQ1
    writeReg(0x0F, reg & 0xFF);         // FREQ0
  }

  void startCapture(float freqMHz, const String& modulation = "OOK") {
    if (!ready_) return;
    modulation_ = modulation.equalsIgnoreCase("2-FSK") ? "2-FSK" : "OOK";
    applyModulation(modulation_);
    setFrequencyMHz(freqMHz > 0 ? freqMHz : 433.92f);
    pinMode(gdo0Pin_, INPUT);
    strobe(0x34); // SRX
    captureActive_ = true;
    instance_ = this;
    pulseCount_ = 0;
    lastEdgeUs_ = micros();
    attachInterrupt(digitalPinToInterrupt(gdo0Pin_), handleEdgeISR, CHANGE);
  }

  void stopCapture() {
    if (captureActive_ && gdo0Pin_ >= 0) {
      detachInterrupt(digitalPinToInterrupt(gdo0Pin_));
    }
    captureActive_ = false;
    if (ready_) {
      strobe(0x36); // SIDLE
    }
  }

  // Harvest a completed Sub-GHz burst into caller-provided buffer (used by Collector Mode, F-50).
  bool consumeCapturedFrame(int32_t* outBuf, uint16_t maxLen, uint16_t& outCount, int& outRssi, uint16_t minEdges = 20, uint32_t silenceUs = 250000) {
    if (!captureActive_ || !outBuf || maxLen == 0) return false;
    uint32_t now = micros();
    if (pulseCount_ < minEdges || (now - lastEdgeUs_) <= silenceUs) {
      return false;
    }
    noInterrupts();
    uint16_t count = pulseCount_;
    if (count > maxLen) count = maxLen;
    if (count > 256) count = 256;
    for (uint16_t i = 0; i < count; i++) {
      outBuf[i] = pulseBuf_[i];
    }
    pulseCount_ = 0;
    interrupts();
    outCount = count;
    outRssi = readRssiDbm();
    return true;
  }

  bool hasRecentActivity(uint32_t windowUs = 300000) const {
    if (!captureActive_) return false;
    return pulseCount_ > 0 && (micros() - lastEdgeUs_) < windowUs;
  }

  float currentFrequencyMHz() const { return freqMHz_; }
  const String& currentModulation() const { return modulation_; }

  void pollCapture() {
    if (!captureActive_) return;
    uint32_t now = micros();
    if (pulseCount_ >= 12 && (now - lastEdgeUs_) > 25000) {
      // Frame gap reached -> flush captured OOK frame over DA-BRIDGE NDJSON
      noInterrupts();
      uint16_t count = pulseCount_;
      int32_t localBuf[256];
      for (uint16_t i = 0; i < count && i < 256; i++) {
        localBuf[i] = pulseBuf_[i];
      }
      pulseCount_ = 0;
      interrupts();

      JsonDocument ev;
      ev["ev"] = "signal";
      ev["kind"] = "subghz";
      ev["sig_proto"] = "RAW";
      ev["freq_mhz"] = freqMHz_;
      ev["mod"] = modulation_;
      ev["rssi"] = readRssiDbm();
      ev["name"] = String("Sub-GHz ") + String(freqMHz_, 2) + " MHz";
      JsonArray arr = ev["raw_us"].to<JsonArray>();
      for (uint16_t i = 0; i < count && i < 256; i++) {
        arr.add(localBuf[i]);
      }
      serializeJson(ev, Serial);
      Serial.println();
    }
  }

  bool transmitRaw(JsonArrayConst rawUs, float freqMHz, int repeats, const String& modulation = "OOK") {
    if (!ready_ || gdo0Pin_ < 0) return false;
    size_t count = rawUs.size();
    if (count == 0 || count > 512) return false;

    bool wasCapturing = captureActive_;
    if (wasCapturing) stopCapture();

    applyModulation(modulation.equalsIgnoreCase("2-FSK") ? "2-FSK" : "OOK");
    setFrequencyMHz(freqMHz > 0 ? freqMHz : 433.92f);
    writeReg(0x02, 0x0D); // IOCFG0 = asynchronous serial data input in TX
    pinMode(gdo0Pin_, OUTPUT);
    digitalWrite(gdo0Pin_, LOW);
    strobe(0x35); // STX

    if (repeats < 1) repeats = 1;
    if (repeats > 10) repeats = 10;

    for (int r = 0; r < repeats; r++) {
      for (size_t i = 0; i < count; i++) {
        int32_t v = rawUs[i].as<int32_t>();
        bool high = (v > 0);
        uint32_t dur = (uint32_t)(v < 0 ? -v : v);
        if (dur > 50000) dur = 50000;
        digitalWrite(gdo0Pin_, high ? HIGH : LOW);
        delayMicroseconds(dur);
      }
      digitalWrite(gdo0Pin_, LOW);
      if (r + 1 < repeats) delay(20);
    }

    strobe(0x36); // SIDLE
    if (wasCapturing) startCapture(freqMHz_);
    return true;
  }

  int readRssiDbm() {
    if (!ready_) return -100;
    uint8_t raw = readStatusReg(0x34);
    int signedVal = (raw >= 128) ? ((int)raw - 256) : (int)raw;
    return (signedVal / 2) - 74;
  }

private:
  static DeckSubGhzModule* instance_;
  int csPin_ = -1;
  int gdo0Pin_ = -1;
  int sckPin_ = -1;
  int misoPin_ = -1;
  int mosiPin_ = -1;
  bool ready_ = false;
  bool captureActive_ = false;
  float freqMHz_ = 433.92f;
  String modulation_ = "OOK";

  volatile uint32_t lastEdgeUs_ = 0;
  volatile uint16_t pulseCount_ = 0;
  volatile int32_t pulseBuf_[256];

  static void handleEdgeISR();

  void resetChip() {
    digitalWrite(csPin_, LOW);
    delayMicroseconds(5);
    digitalWrite(csPin_, HIGH);
    delayMicroseconds(40);
    strobe(0x30); // SRES
    delay(5);
  }

  void strobe(uint8_t cmd) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(csPin_, LOW);
    SPI.transfer(cmd);
    digitalWrite(csPin_, HIGH);
    SPI.endTransaction();
  }

  void writeReg(uint8_t addr, uint8_t val) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(csPin_, LOW);
    SPI.transfer(addr);
    SPI.transfer(val);
    digitalWrite(csPin_, HIGH);
    SPI.endTransaction();
  }

  uint8_t readStatusReg(uint8_t addr) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(csPin_, LOW);
    SPI.transfer(addr | 0xC0);
    uint8_t v = SPI.transfer(0x00);
    digitalWrite(csPin_, HIGH);
    SPI.endTransaction();
    return v;
  }

  void applyModulation(const String& mod) {
    if (mod.equalsIgnoreCase("2-FSK")) {
      writeReg(0x12, 0x00); // MDMCFG2: 2-FSK, no sync word
      writeReg(0x15, 0x47); // DEVIATN: ~47 kHz deviation
      writeReg(0x22, 0x10); // FREND0: single PA power index 0
      writeReg(0x3E, 0xC0); // PATABLE[0] = +10 dBm
    } else {
      writeReg(0x12, 0x30); // MDMCFG2: ASK/OOK, no sync word
      writeReg(0x22, 0x11); // FREND0: PA power index 1 for OOK ON
      SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
      digitalWrite(csPin_, LOW);
      SPI.transfer(0x7E);
      SPI.transfer(0x00);
      SPI.transfer(0xC0);
      digitalWrite(csPin_, HIGH);
      SPI.endTransaction();
    }
  }

  void configureOokAsync(float mhz) {
    writeReg(0x02, 0x0D); // IOCFG0: async serial data output
    writeReg(0x08, 0x32); // PKTCTRL0: async serial mode, infinite length
    writeReg(0x10, 0x57); // MDMCFG4: ~325 kHz RX bandwidth
    writeReg(0x11, 0x93); // MDMCFG3
    writeReg(0x12, 0x30); // MDMCFG2: ASK/OOK, no sync word
    writeReg(0x18, 0x18); // MCSM0: auto-calibrate on IDLE->RX/TX
    writeReg(0x22, 0x11); // FREND0: PA power index 1 for OOK ON
    // PA Table: 0x00 for OFF, 0xC0 (+10 dBm) for ON
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(csPin_, LOW);
    SPI.transfer(0x7E); // PATABLE burst write
    SPI.transfer(0x00);
    SPI.transfer(0xC0);
    digitalWrite(csPin_, HIGH);
    SPI.endTransaction();
    setFrequencyMHz(mhz);
  }
};

DeckSubGhzModule* DeckSubGhzModule::instance_ = nullptr;

void IRAM_ATTR DeckSubGhzModule::handleEdgeISR() {
  if (!instance_) return;
  uint32_t now = micros();
  uint32_t dt = now - instance_->lastEdgeUs_;
  instance_->lastEdgeUs_ = now;
  if (dt < 80 || dt > 30000) return;
  if (instance_->pulseCount_ < 256) {
    bool prevHigh = (digitalRead(instance_->gdo0Pin_) == LOW);
    instance_->pulseBuf_[instance_->pulseCount_++] = prevHigh ? (int32_t)dt : -(int32_t)dt;
  }
}
