#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <SPI.h>
#include <Wire.h>

class DeckBusModule {
public:
  void begin(int sdaPin, int sclPin, int sckPin, int misoPin, int mosiPin, int csPin) {
    sdaPin_ = sdaPin;
    sclPin_ = sclPin;
    sckPin_ = sckPin;
    misoPin_ = misoPin;
    mosiPin_ = mosiPin;
    csPin_ = csPin;
  }

  void scanI2C(JsonArray outAddrs, uint32_t clockHz = 100000) {
#if defined(ARDUINO_ARCH_RP2040)
    Wire.end();  // arduino-pico panics on pin changes while the bus runs
    Wire.setSDA(sdaPin_);
    Wire.setSCL(sclPin_);
    Wire.begin();
#else
    Wire.begin(sdaPin_, sclPin_);
#endif
    Wire.setClock(clockHz > 0 ? clockHz : 100000);
    for (uint8_t addr = 0x08; addr <= 0x77; addr++) {
      Wire.beginTransmission(addr);
      if (Wire.endTransmission() == 0) {
        outAddrs.add((int)addr);
      }
    }
  }

  bool i2cTransferHex(uint8_t addr, const String& writeHex, int readLen, uint32_t clockHz, String& rxHexOut) {
    if (addr < 0x08 || addr > 0x77 || readLen < 0 || readLen > 128) {
      return false;
    }
    String clean = writeHex;
    clean.replace(" ", "");
    if ((clean.length() % 2) != 0 || clean.length() > 256) {
      return false;
    }
#if defined(ARDUINO_ARCH_RP2040)
    Wire.end();  // arduino-pico panics on pin changes while the bus runs
    Wire.setSDA(sdaPin_);
    Wire.setSCL(sclPin_);
    Wire.begin();
#else
    Wire.begin(sdaPin_, sclPin_);
#endif
    Wire.setClock(clockHz > 0 ? clockHz : 100000);

    if (clean.length() > 0) {
      Wire.beginTransmission(addr);
      for (size_t i = 0; i < clean.length(); i += 2) {
        uint8_t b = (uint8_t)strtoul(clean.substring(i, i + 2).c_str(), nullptr, 16);
        Wire.write(b);
      }
      if (Wire.endTransmission(readLen == 0) != 0) {
        return false;
      }
    }

    static const char hexChars[] = "0123456789ABCDEF";
    rxHexOut = "";
    if (readLen > 0) {
      int got = Wire.requestFrom((int)addr, readLen);
      rxHexOut.reserve((size_t)got * 2);
      while (Wire.available()) {
        uint8_t b = (uint8_t)Wire.read();
        rxHexOut += hexChars[(b >> 4) & 0x0F];
        rxHexOut += hexChars[b & 0x0F];
      }
    }
    return true;
  }

  bool spiTransferHex(const String& txHex, uint32_t clockHz, int mode, int csOverride, String& rxHexOut) {
    String clean = txHex;
    clean.replace(" ", "");
    if (clean.length() == 0 || (clean.length() % 2) != 0 || clean.length() > 512) {
      return false;
    }

    int cs = (csOverride >= 0) ? csOverride : csPin_;
    if (cs >= 0) {
      pinMode(cs, OUTPUT);
      digitalWrite(cs, HIGH);
    }

#if defined(ARDUINO_ARCH_RP2040)
    SPI.setSCK(sckPin_);
    SPI.setRX(misoPin_);
    SPI.setTX(mosiPin_);
    SPI.begin();
#elif defined(ESP32)
    SPI.begin(sckPin_, misoPin_, mosiPin_, cs);
#else
    SPI.begin();
#endif

    uint8_t spiMode = SPI_MODE0;
    if (mode == 1) spiMode = SPI_MODE1;
    else if (mode == 2) spiMode = SPI_MODE2;
    else if (mode == 3) spiMode = SPI_MODE3;

    SPI.beginTransaction(SPISettings(clockHz > 0 ? clockHz : 1000000, MSBFIRST, spiMode));
    if (cs >= 0) digitalWrite(cs, LOW);

    static const char hexChars[] = "0123456789ABCDEF";
    rxHexOut = "";
    rxHexOut.reserve(clean.length());

    for (size_t i = 0; i < clean.length(); i += 2) {
      uint8_t txByte = (uint8_t)strtoul(clean.substring(i, i + 2).c_str(), nullptr, 16);
      uint8_t rxByte = SPI.transfer(txByte);
      rxHexOut += hexChars[(rxByte >> 4) & 0x0F];
      rxHexOut += hexChars[rxByte & 0x0F];
    }

    if (cs >= 0) digitalWrite(cs, HIGH);
    SPI.endTransaction();
    return true;
  }

  int setGpio(int pin, const String& mode, int value) {
    if (pin < 0) return 0;
    if (mode == "output") {
      pinMode(pin, OUTPUT);
      digitalWrite(pin, value ? HIGH : LOW);
      return value ? 1 : 0;
    }
    if (mode == "input_pullup") {
      pinMode(pin, INPUT_PULLUP);
    } else {
      pinMode(pin, INPUT);
    }
    return digitalRead(pin) == HIGH ? 1 : 0;
  }

  void setPwm(int pin, uint32_t freqHz, int dutyPct) {
    if (pin < 0) return;
    if (dutyPct < 0) dutyPct = 0;
    if (dutyPct > 100) dutyPct = 100;
    pinMode(pin, OUTPUT);
#if defined(ARDUINO_ARCH_RP2040)
    analogWriteFreq(freqHz);
    analogWriteRange(100);
    analogWrite(pin, dutyPct);
#elif defined(ESP32)
    analogWriteFrequency(pin, freqHz);
    analogWrite(pin, (dutyPct * 255) / 100);
#else
    analogWriteFreq(freqHz);
    analogWrite(pin, (dutyPct * 255) / 100);
#endif
  }

private:
  int sdaPin_ = 4;
  int sclPin_ = 5;
  int sckPin_ = 18;
  int misoPin_ = 16;
  int mosiPin_ = 19;
  int csPin_ = 17;
};
