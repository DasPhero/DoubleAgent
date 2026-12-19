#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <Wire.h>

// Zero-dependency 125 kHz RDM6300 UART + 13.56 MHz PN532 I2C (0x24) driver for DA-Deck (F-50).

#if defined(ESP32)
  // ESP32-C3/C6/H2 only have two HP UARTs (UART0 = console) -> use Serial1 there.
  #if defined(CONFIG_IDF_TARGET_ESP32C6) || defined(CONFIG_IDF_TARGET_ESP32C3) || defined(CONFIG_IDF_TARGET_ESP32H2)
    #define DA_RFID_UART Serial1
  #else
    #define DA_RFID_UART Serial2
  #endif
#endif
class DeckRfidNfcModule {
public:
  static constexpr uint8_t PN532_I2C_ADDR = 0x24;

  void begin(int rfidRxPin, int rfidTxPin, int sdaPin, int sclPin) {
    rfidRxPin_ = rfidRxPin;
    rfidTxPin_ = rfidTxPin;
    sdaPin_ = sdaPin;
    sclPin_ = sclPin;

#if defined(ESP32)
    if (rfidRxPin_ >= 0) {
      DA_RFID_UART.begin(9600, SERIAL_8N1, rfidRxPin_, rfidTxPin_);
    }
#elif defined(ARDUINO_ARCH_RP2040)
    if (rfidRxPin_ >= 0) {
      Serial1.setRX(rfidRxPin_);
      if (rfidTxPin_ >= 0) Serial1.setTX(rfidTxPin_);
      Serial1.begin(9600);
    }
#endif
  }

  // Update only the PN532 I2C pins (re-running begin() would re-route the UART,
  // which arduino-pico refuses while it is running).
  void setI2cPins(int sdaPin, int sclPin) {
    sdaPin_ = sdaPin;
    sclPin_ = sclPin;
  }

  // 10 hex chars (version + 4-byte tag) followed by 2 hex chars = XOR of the 5 bytes.
  // Without this check line noise on the 125 kHz UART was reported as a tag.
  static bool rdm6300ChecksumOk(const char* f) {
    uint8_t bytes[6];
    for (int i = 0; i < 6; i++) {
      char hi = f[2 * i], lo = f[2 * i + 1];
      if (!isxdigit((unsigned char)hi) || !isxdigit((unsigned char)lo)) return false;
      char tmp[3] = {hi, lo, 0};
      bytes[i] = (uint8_t)strtoul(tmp, nullptr, 16);
    }
    return (uint8_t)(bytes[0] ^ bytes[1] ^ bytes[2] ^ bytes[3] ^ bytes[4]) == bytes[5];
  }

  // Reads one 14-byte RDM6300 EM4100 frame (0x02 + 12 ASCII hex chars + 0x03).
  bool readRdm6300(uint32_t timeoutMs, String& outPayload12) {
    Stream* port = rfidPort();
    if (!port) return false;

    while (port->available()) port->read(); // flush stale bytes
    uint32_t start = millis();
    while ((millis() - start) < timeoutMs) {
      if (port->available() && port->read() == 0x02) {
        char buf[13] = {0};
        size_t got = port->readBytes(buf, 12);
        int etx = port->read();
        if (got == 12 && etx == 0x03 && rdm6300ChecksumOk(buf)) {
          outPayload12 = String(buf);
          return true;
        }
      }
      delay(5);
    }
    return false;
  }

  // Sends a 5-byte EM4100 UID write command to a 125 kHz T5577 UART R/W module.
  bool writeT5577(const String& uidHex) {
    Stream* port = rfidPort();
    if (!port || rfidTxPin_ < 0 || uidHex.length() != 10) return false;
    uint8_t cmd[9] = {0xAA, 0x00, 0x06, 0x21, 0, 0, 0, 0, 0};
    for (int i = 0; i < 5; i++) {
      cmd[4 + i] = (uint8_t)strtoul(uidHex.substring(i * 2, i * 2 + 2).c_str(), nullptr, 16);
    }
    port->write(cmd, sizeof(cmd));
    delay(150);
    return true;
  }

  // Detects and reads an ISO 14443A / NTAG21x tag via PN532 over I2C (0x24).
  bool readPn532(uint32_t timeoutMs, String& uidHex, String& atqaHex, String& sakHex, JsonArray pagesOut) {
    initWire();
    if (!pn532SamConfig()) return false;

    // InListPassiveTarget (1 target, 106 kbps Type A)
    uint8_t cmd[] = {0xD4, 0x4A, 0x01, 0x00};
    uint8_t resp[32];
    size_t respLen = 0;
    if (!pn532Exchange(cmd, sizeof(cmd), resp, sizeof(resp), respLen, timeoutMs)) {
      return false;
    }
    if (respLen < 12 || resp[0] != 0xD5 || resp[1] != 0x4B || resp[2] < 1) {
      return false;
    }

    char hexBuf[8];
    snprintf(hexBuf, sizeof(hexBuf), "%02X%02X", resp[4], resp[5]);
    atqaHex = String(hexBuf);
    snprintf(hexBuf, sizeof(hexBuf), "%02X", resp[6]);
    sakHex = String(hexBuf);

    uint8_t uidLen = resp[7];
    if (uidLen > 10 || (size_t)(8 + uidLen) > respLen) return false;
    uidHex = "";
    for (uint8_t i = 0; i < uidLen; i++) {
      snprintf(hexBuf, sizeof(hexBuf), "%02X", resp[8 + i]);
      uidHex += hexBuf;
    }

    // Read NTAG user memory pages 4..15 (3 reads of 4 pages each via InDataExchange 0x30)
    for (uint8_t page = 4; page <= 12; page += 4) {
      uint8_t rdCmd[] = {0xD4, 0x40, 0x01, 0x30, page};
      uint8_t rdResp[24];
      size_t rdLen = 0;
      if (!pn532Exchange(rdCmd, sizeof(rdCmd), rdResp, sizeof(rdResp), rdLen, 300)) break;
      if (rdLen < 19 || rdResp[0] != 0xD5 || rdResp[1] != 0x41 || rdResp[2] != 0x00) break;
      for (int p = 0; p < 4; p++) {
        char pHex[12];
        int base = 3 + p * 4;
        snprintf(pHex, sizeof(pHex), "%02X%02X%02X%02X", rdResp[base], rdResp[base + 1], rdResp[base + 2], rdResp[base + 3]);
        pagesOut.add(String(pHex));
      }
    }
    return true;
  }

  // Writes a 4-byte-aligned NDEF TLV hex payload starting at NTAG page 4 via PN532.
  bool writePn532Ndef(const String& tlvHex) {
    initWire();
    if (!pn532SamConfig()) return false;
    if (tlvHex.length() == 0 || (tlvHex.length() % 8) != 0 || tlvHex.length() > 256) return false;

    uint8_t selCmd[] = {0xD4, 0x4A, 0x01, 0x00};
    uint8_t selResp[32];
    size_t selLen = 0;
    if (!pn532Exchange(selCmd, sizeof(selCmd), selResp, sizeof(selResp), selLen, 2500)) return false;
    if (selLen < 8 || selResp[2] < 1) return false;

    size_t numPages = tlvHex.length() / 8;
    for (size_t i = 0; i < numPages; i++) {
      uint8_t page = (uint8_t)(4 + i);
      uint8_t wrCmd[9] = {0xD4, 0x40, 0x01, 0xA2, page, 0, 0, 0, 0};
      for (int b = 0; b < 4; b++) {
        size_t off = i * 8 + b * 2;
        wrCmd[5 + b] = (uint8_t)strtoul(tlvHex.substring(off, off + 2).c_str(), nullptr, 16);
      }
      uint8_t wrResp[12];
      size_t wrLen = 0;
      if (!pn532Exchange(wrCmd, sizeof(wrCmd), wrResp, sizeof(wrResp), wrLen, 400)) return false;
      if (wrLen < 3 || wrResp[2] != 0x00) return false;
    }
    return true;
  }

  // Reads MIFARE Classic 1K sectors (0..15) via PN532 InDataExchange using supplied 6-byte keys (F-50).
  bool readPn532MifareClassic(JsonArrayConst keys, String& uidHex, String& atqaHex, String& sakHex, JsonArray sectorsOut) {
    initWire();
    if (!pn532SamConfig()) return false;

    uint8_t selCmd[] = {0xD4, 0x4A, 0x01, 0x00};
    uint8_t selResp[32];
    size_t selLen = 0;
    if (!pn532Exchange(selCmd, sizeof(selCmd), selResp, sizeof(selResp), selLen, 2500)) return false;
    if (selLen < 12 || selResp[0] != 0xD5 || selResp[1] != 0x4B || selResp[2] < 1) return false;

    char hexBuf[8];
    snprintf(hexBuf, sizeof(hexBuf), "%02X%02X", selResp[4], selResp[5]);
    atqaHex = String(hexBuf);
    snprintf(hexBuf, sizeof(hexBuf), "%02X", selResp[6]);
    sakHex = String(hexBuf);

    uint8_t uidLen = selResp[7];
    if (uidLen < 4 || uidLen > 10 || (size_t)(8 + uidLen) > selLen) return false;
    uint8_t uidBytes[10];
    uidHex = "";
    for (uint8_t i = 0; i < uidLen; i++) {
      uidBytes[i] = selResp[8 + i];
      snprintf(hexBuf, sizeof(hexBuf), "%02X", uidBytes[i]);
      uidHex += hexBuf;
    }

    for (uint8_t sector = 0; sector < 16; sector++) {
      uint8_t firstBlock = sector * 4;
      JsonObject secObj = sectorsOut.add<JsonObject>();
      secObj["sector"] = sector;
      bool authed = false;
      String matchedKey = "";

      for (JsonVariantConst kv : keys) {
        String kStr = kv.as<String>();
        if (kStr.length() != 12) continue;
        uint8_t authCmd[15] = {0xD4, 0x40, 0x01, 0x60, firstBlock};
        for (int b = 0; b < 6; b++) {
          authCmd[5 + b] = (uint8_t)strtoul(kStr.substring(b * 2, b * 2 + 2).c_str(), nullptr, 16);
        }
        for (int b = 0; b < 4; b++) {
          authCmd[11 + b] = uidBytes[b];
        }
        uint8_t authResp[8];
        size_t authLen = 0;
        if (pn532Exchange(authCmd, sizeof(authCmd), authResp, sizeof(authResp), authLen, 250) &&
            authLen >= 3 && authResp[2] == 0x00) {
          authed = true;
          matchedKey = kStr;
          break;
        }
        // Re-select card after failed auth
        pn532Exchange(selCmd, sizeof(selCmd), selResp, sizeof(selResp), selLen, 200);
      }

      JsonArray blks = secObj["blocks"].to<JsonArray>();
      if (!authed) {
        secObj["locked"] = true;
        continue;
      }
      secObj["locked"] = false;
      secObj["keyA"] = matchedKey;

      for (uint8_t b = 0; b < 4; b++) {
        uint8_t rdCmd[] = {0xD4, 0x40, 0x01, 0x30, (uint8_t)(firstBlock + b)};
        uint8_t rdResp[24];
        size_t rdLen = 0;
        if (!pn532Exchange(rdCmd, sizeof(rdCmd), rdResp, sizeof(rdResp), rdLen, 250) ||
            rdLen < 19 || rdResp[2] != 0x00) {
          blks.add("00000000000000000000000000000000");
          continue;
        }
        String bHex = "";
        for (int i = 0; i < 16; i++) {
          snprintf(hexBuf, sizeof(hexBuf), "%02X", rdResp[3 + i]);
          bHex += hexBuf;
        }
        blks.add(bHex);
      }
    }
    return true;
  }

  // Writes a BCC-validated 16-byte Block 0 to a Gen2 CUID MIFARE Classic Magic Card via PN532 (F-50).
  bool writePn532MagicBlock0(const String& block0Hex) {
    initWire();
    if (!pn532SamConfig()) return false;
    if (block0Hex.length() != 32) return false;

    uint8_t selCmd[] = {0xD4, 0x4A, 0x01, 0x00};
    uint8_t selResp[32];
    size_t selLen = 0;
    if (!pn532Exchange(selCmd, sizeof(selCmd), selResp, sizeof(selResp), selLen, 2500)) return false;
    if (selLen < 12 || selResp[2] < 1) return false;

    // Authenticate Block 0 with default key FFFFFFFFFFFF (Gen2 CUID cards allow direct Block 0 write after auth)
    uint8_t authCmd[15] = {0xD4, 0x40, 0x01, 0x60, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
                           selResp[8], selResp[9], selResp[10], selResp[11]};
    uint8_t authResp[8];
    size_t authLen = 0;
    if (!pn532Exchange(authCmd, sizeof(authCmd), authResp, sizeof(authResp), authLen, 300) ||
        authLen < 3 || authResp[2] != 0x00) {
      return false;
    }

    uint8_t wrCmd[21] = {0xD4, 0x40, 0x01, 0xA0, 0x00};
    for (int i = 0; i < 16; i++) {
      wrCmd[5 + i] = (uint8_t)strtoul(block0Hex.substring(i * 2, i * 2 + 2).c_str(), nullptr, 16);
    }
    uint8_t wrResp[12];
    size_t wrLen = 0;
    return pn532Exchange(wrCmd, sizeof(wrCmd), wrResp, sizeof(wrResp), wrLen, 400) &&
           wrLen >= 3 && wrResp[2] == 0x00;
  }

private:
  int rfidRxPin_ = -1;
  int rfidTxPin_ = -1;
  int sdaPin_ = -1;
  int sclPin_ = -1;

  Stream* rfidPort() {
#if defined(ESP32)
    return (rfidRxPin_ >= 0) ? &DA_RFID_UART : nullptr;
#elif defined(ARDUINO_ARCH_RP2040)
    return (rfidRxPin_ >= 0) ? &Serial1 : nullptr;
#else
    return nullptr;
#endif
  }

  void initWire() {
#if defined(ARDUINO_ARCH_RP2040)
    if (sdaPin_ >= 0 && sclPin_ >= 0) {
      Wire.end();  // arduino-pico panics on pin changes while the bus runs
      Wire.setSDA(sdaPin_);
      Wire.setSCL(sclPin_);
      Wire.begin();
    }
#else
    if (sdaPin_ >= 0 && sclPin_ >= 0) {
      Wire.begin(sdaPin_, sclPin_);
    }
#endif
  }

  bool pn532SamConfig() {
    uint8_t cmd[] = {0xD4, 0x14, 0x01, 0x14, 0x01};
    uint8_t resp[8];
    size_t respLen = 0;
    return pn532Exchange(cmd, sizeof(cmd), resp, sizeof(resp), respLen, 400);
  }

  bool pn532Exchange(const uint8_t* data, size_t len, uint8_t* out, size_t maxOut, size_t& outLen, uint32_t timeoutMs) {
    uint8_t lcs = (uint8_t)(0x100 - len);
    uint8_t dcs = 0;
    for (size_t i = 0; i < len; i++) dcs += data[i];
    dcs = (uint8_t)(0x100 - dcs);

    Wire.beginTransmission(PN532_I2C_ADDR);
    Wire.write(0x00);
    Wire.write(0x00);
    Wire.write(0xFF);
    Wire.write((uint8_t)len);
    Wire.write(lcs);
    for (size_t i = 0; i < len; i++) Wire.write(data[i]);
    Wire.write(dcs);
    Wire.write(0x00);
    if (Wire.endTransmission() != 0) return false;

    // Wait for ACK: status 0x01 + 00 00 FF 00 FF 00 (a NACK/error frame must not pass)
    if (!pn532WaitReady(200)) return false;
    Wire.requestFrom(PN532_I2C_ADDR, (uint8_t)7);
    static const uint8_t kAck[7] = {0x01, 0x00, 0x00, 0xFF, 0x00, 0xFF, 0x00};
    for (int i = 0; i < 7; i++) {
      if (!Wire.available() || Wire.read() != kAck[i]) return false;
    }

    // Wait for response frame
    if (!pn532WaitReady(timeoutMs)) return false;
    uint8_t reqLen = (uint8_t)min((size_t)32, maxOut + 8);
    Wire.requestFrom(PN532_I2C_ADDR, reqLen);
    if (!Wire.available()) return false;
    Wire.read(); // ready status byte 0x01
    uint8_t raw[40];
    size_t n = 0;
    while (Wire.available() && n < sizeof(raw)) raw[n++] = Wire.read();
    if (n < 7 || raw[1] != 0x00 || raw[2] != 0xFF) return false;
    size_t frameLen = raw[3];
    if (frameLen == 0 || 6 + frameLen > n || frameLen > maxOut) return false;
    if ((uint8_t)(raw[3] + raw[4]) != 0) return false;  // LCS
    uint8_t sum = raw[5 + frameLen];                     // DCS
    for (size_t i = 0; i < frameLen; i++) sum += raw[5 + i];
    if (sum != 0) return false;
    memcpy(out, &raw[5], frameLen);
    outLen = frameLen;
    return true;
  }

  bool pn532WaitReady(uint32_t timeoutMs) {
    uint32_t start = millis();
    while ((millis() - start) < timeoutMs) {
      Wire.requestFrom(PN532_I2C_ADDR, (uint8_t)1);
      if (Wire.available() && Wire.read() == 0x01) return true;
      delay(5);
    }
    return false;
  }
};
