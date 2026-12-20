#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <SPI.h>

// Zero-dependency SX1276/RFM95 LoRa + nRF24L01+ ShockBurst + Wiegand GPIO TX module for DA-Deck (F-50).
class DeckRfExtModule {
 public:
  void begin(int loraCs, int loraRst, int loraDio0, int nrfCe, int nrfCsn, int wiegandD0, int wiegandD1) {
    loraCs_ = loraCs;
    loraRst_ = loraRst;
    loraDio0_ = loraDio0;
    nrfCe_ = nrfCe;
    nrfCsn_ = nrfCsn;
    wiegandD0_ = wiegandD0;
    wiegandD1_ = wiegandD1;

    if (loraCs_ >= 0) {
      pinMode(loraCs_, OUTPUT);
      digitalWrite(loraCs_, HIGH);
    }
    if (loraRst_ >= 0) {
      pinMode(loraRst_, OUTPUT);
      digitalWrite(loraRst_, HIGH);
    }
    if (nrfCe_ >= 0) {
      pinMode(nrfCe_, OUTPUT);
      digitalWrite(nrfCe_, LOW);
    }
    if (nrfCsn_ >= 0) {
      pinMode(nrfCsn_, OUTPUT);
      digitalWrite(nrfCsn_, HIGH);
    }
    // Idle = high impedance. The reader's pull-ups hold D0/D1 high; on the Pico
    // the same pins are logic-analyzer inputs CH0/CH1 and must not be driven.
    if (wiegandD0_ >= 0) pinMode(wiegandD0_, INPUT);
    if (wiegandD1_ >= 0) pinMode(wiegandD1_, INPUT);
  }

  // Transmit active-low Wiegand bits over D0 (bit '0') and D1 (bit '1') GPIOs.
  bool sendWiegand(const String& bits, int pulseUs, int intervalUs) {
    if (wiegandD0_ < 0 || wiegandD1_ < 0 || bits.length() < 8) return false;
    if (pulseUs < 20) pulseUs = 50;
    if (pulseUs > 300) pulseUs = 300;
    if (intervalUs < 300) intervalUs = 2000;
    if (intervalUs > 10000) intervalUs = 10000;

    pinMode(wiegandD0_, OUTPUT);
    pinMode(wiegandD1_, OUTPUT);
    digitalWrite(wiegandD0_, HIGH);
    digitalWrite(wiegandD1_, HIGH);
    delay(2);

    for (unsigned int i = 0; i < bits.length(); i++) {
      char c = bits[i];
      if (c != '0' && c != '1') continue;
      int pin = (c == '0') ? wiegandD0_ : wiegandD1_;
      digitalWrite(pin, LOW);
      delayMicroseconds(pulseUs);
      digitalWrite(pin, HIGH);
      delayMicroseconds(intervalUs);
    }
    pinMode(wiegandD0_, INPUT);
    pinMode(wiegandD1_, INPUT);
    return true;
  }

  // SX1276/SX1278 LoRa basic register probe & single-packet TX/RX
  bool loraProbe() {
    if (loraCs_ < 0) return false;
    if (loraRst_ >= 0) {
      digitalWrite(loraRst_, LOW);
      delay(5);
      digitalWrite(loraRst_, HIGH);
      delay(10);
    }
    uint8_t ver = loraReadReg(0x42); // RegVersion == 0x12 for SX1276/77/78/79
    return ver == 0x12;
  }

  bool loraConfigure(float freqMHz, int sf, float bwKHz, int cr, uint8_t syncWord, int txDbm) {
    if (!loraProbe()) return false;
    loraWriteReg(0x01, 0x80); // Sleep + LoRa mode
    delay(2);
    uint64_t frf = (uint64_t)((freqMHz * 1000000.0) / 61.03515625);
    loraWriteReg(0x06, (uint8_t)((frf >> 16) & 0xFF));
    loraWriteReg(0x07, (uint8_t)((frf >> 8) & 0xFF));
    loraWriteReg(0x08, (uint8_t)(frf & 0xFF));

    uint8_t bwBits = 0x70; // 125 kHz default
    if (bwKHz >= 450) bwBits = 0x90;
    else if (bwKHz >= 220) bwBits = 0x80;
    uint8_t crBits = (uint8_t)(((constrain(cr, 5, 8) - 4) & 0x07) << 1);
    loraWriteReg(0x1D, bwBits | crBits);
    loraWriteReg(0x1E, (uint8_t)(((constrain(sf, 7, 12) & 0x0F) << 4) | 0x04)); // CRC on
    // RegModemConfig3: AgcAutoOn, plus LowDataRateOptimize when a symbol lasts
    // longer than 16 ms (SF11/SF12 at 125 kHz) -- mandatory per the SX1276 datasheet.
    float bwActual = (bwBits == 0x90) ? 500000.0f : (bwBits == 0x80) ? 250000.0f : 125000.0f;
    float tSymMs = (float)(1UL << constrain(sf, 7, 12)) / bwActual * 1000.0f;
    loraWriteReg(0x26, (uint8_t)(0x04 | (tSymMs > 16.0f ? 0x08 : 0x00)));
    loraWriteReg(0x39, syncWord);
    int pwr = constrain(txDbm, 2, 17);
    loraWriteReg(0x09, (uint8_t)(0x80 | (pwr - 2))); // PA_BOOST
    loraWriteReg(0x01, 0x81); // Standby
    return true;
  }

  bool loraTx(float freqMHz, int sf, float bwKHz, int cr, uint8_t syncWord, int txDbm, const uint8_t* data, size_t len) {
    if (!data || len == 0 || len > 250) return false;
    if (!loraConfigure(freqMHz, sf, bwKHz, cr, syncWord, txDbm)) return false;
    loraWriteReg(0x0E, 0x00); // FifoTxBaseAddr
    loraWriteReg(0x0D, 0x00); // FifoAddrPtr
    for (size_t i = 0; i < len; i++) loraWriteReg(0x00, data[i]);
    loraWriteReg(0x22, (uint8_t)len);
    loraWriteReg(0x12, 0xFF); // Clear IRQs
    loraWriteReg(0x01, 0x83); // TX mode
    // Wait for TxDone for the real time-on-air (SF12/250 B is ~8 s, more than
    // the old fixed 3 s) and report a failure instead of a silent success.
    uint32_t limitMs = loraAirtimeMs(sf, bwKHz, cr, len) * 3 / 2 + 500;
    unsigned long t0 = millis();
    bool done = false;
    while ((millis() - t0) < limitMs) {
      if (loraReadReg(0x12) & 0x08) {
        done = true;
        break;
      }
      delay(2);
    }
    loraWriteReg(0x12, 0xFF);
    loraWriteReg(0x01, 0x81); // Standby
    return done;
  }

  // Semtech time-on-air formula (explicit header, CRC on, 8 preamble symbols).
  static uint32_t loraAirtimeMs(int sf, float bwKHz, int cr, size_t len) {
    sf = constrain(sf, 7, 12);
    float bw = (bwKHz >= 450) ? 500000.0f : (bwKHz >= 220) ? 250000.0f : 125000.0f;
    float tSym = (float)(1UL << sf) / bw;
    int de = (tSym > 0.016f) ? 1 : 0;
    float num = 8.0f * (float)len - 4.0f * sf + 28.0f + 16.0f;
    float den = 4.0f * (sf - 2 * de);
    int payloadSym = 8 + max((int)ceilf(num / den) * constrain(cr, 5, 8), 0);
    float total = (8 + 4.25f) * tSym + payloadSym * tSym;
    return (uint32_t)(total * 1000.0f) + 1;
  }

  bool loraRxWindow(float freqMHz, int sf, float bwKHz, int cr, uint8_t syncWord, JsonArray& outPkts, uint32_t waitMs = 1500) {
    if (!loraConfigure(freqMHz, sf, bwKHz, cr, syncWord, 14)) return false;
    loraWriteReg(0x0F, 0x00); // FifoRxBaseAddr
    loraWriteReg(0x0D, 0x00);
    loraWriteReg(0x12, 0xFF);
    loraWriteReg(0x01, 0x85); // RXCONTINUOUS
    unsigned long t0 = millis();
    while ((millis() - t0) < waitMs) {
      uint8_t irq = loraReadReg(0x12);
      if ((irq & 0x40) && (irq & 0x20)) { // RxDone with PayloadCrcError: drop it
        loraWriteReg(0x12, 0xFF);
      } else if (irq & 0x40) { // RxDone, CRC ok
        uint8_t n = loraReadReg(0x13);
        uint8_t cur = loraReadReg(0x10);
        loraWriteReg(0x0D, cur);
        String hx;
        for (uint8_t i = 0; i < n; i++) {
          uint8_t b = loraReadReg(0x00);
          char buf[3];
          snprintf(buf, sizeof(buf), "%02X", b);
          hx += buf;
        }
        int rssi = (int)loraReadReg(0x1A) - (freqMHz < 525.0f ? 164 : 157);
        float snr = ((int8_t)loraReadReg(0x19)) / 4.0f;
        JsonObject o = outPkts.add<JsonObject>();
        o["hex"] = hx;
        o["rssi"] = rssi;
        o["snr"] = snr;
        loraWriteReg(0x12, 0xFF);
      }
      delay(5);
    }
    loraWriteReg(0x01, 0x81); // Standby
    return true;
  }

  // nRF24L01+ 126-channel RPD carrier energy scanner (2400..2525 MHz)
  bool nrf24Scan(JsonArray& outChannels) {
    if (nrfCe_ < 0 || nrfCsn_ < 0) return false;
    nrfWriteReg(0x00, 0x03); // PWR_UP | PRIM_RX
    delay(2);
    uint8_t cfg = nrfReadReg(0x00);
    if ((cfg & 0x03) != 0x03) return false; // No nRF24L01+ detected on SPI
    nrfWriteReg(0x01, 0x00); // Disable auto-ack
    nrfWriteReg(0x06, 0x0F); // 2 Mbps

    for (int ch = 0; ch <= 125; ch++) {
      nrfWriteReg(0x05, (uint8_t)ch);
      int hits = 0;
      for (int s = 0; s < 16; s++) {
        digitalWrite(nrfCe_, HIGH);
        delayMicroseconds(160);
        digitalWrite(nrfCe_, LOW);
        if (nrfReadReg(0x09) & 0x01) hits++; // RPD bit
      }
      if (hits > 0) {
        JsonObject o = outChannels.add<JsonObject>();
        o["channel"] = ch;
        o["freqMHz"] = 2400 + ch;
        o["energyHits"] = hits;
      }
    }
    nrfWriteReg(0x00, 0x00); // Power down
    return true;
  }

  bool nrf24Tx(int ch, const uint8_t* addr, size_t addrLen, const uint8_t* payload, size_t payLen, const String& rate) {
    if (nrfCe_ < 0 || nrfCsn_ < 0 || !addr || addrLen < 3 || addrLen > 5 || !payload || payLen == 0 || payLen > 32) {
      return false;
    }
    nrfWriteReg(0x00, 0x0E); // PWR_UP, CRC 2B, PTX
    delay(2);
    if ((nrfReadReg(0x00) & 0x02) == 0) return false;
    nrfWriteReg(0x03, (uint8_t)(addrLen - 2)); // AW
    nrfWriteReg(0x05, (uint8_t)constrain(ch, 0, 125));
    uint8_t rfSetup = 0x0E; // 2M 0dBm
    if (rate == "1M") rfSetup = 0x06;
    else if (rate == "250K") rfSetup = 0x26;
    nrfWriteReg(0x06, rfSetup);
    nrfWriteBuf(0x10, addr, addrLen); // TX_ADDR
    nrfWriteBuf(0x0A, addr, addrLen); // RX_ADDR_P0
    nrfCmd(0xE1); // FLUSH_TX
    nrfWritePayload(payload, payLen);
    digitalWrite(nrfCe_, HIGH);
    delayMicroseconds(25);
    digitalWrite(nrfCe_, LOW);
    delay(2);
    nrfWriteReg(0x07, 0x70); // Clear status
    return true;
  }

 private:
  int loraCs_ = -1, loraRst_ = -1, loraDio0_ = -1;
  int nrfCe_ = -1, nrfCsn_ = -1;
  int wiegandD0_ = -1, wiegandD1_ = -1;

  uint8_t loraReadReg(uint8_t reg) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(loraCs_, LOW);
    SPI.transfer(reg & 0x7F);
    uint8_t v = SPI.transfer(0x00);
    digitalWrite(loraCs_, HIGH);
    SPI.endTransaction();
    return v;
  }

  void loraWriteReg(uint8_t reg, uint8_t val) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(loraCs_, LOW);
    SPI.transfer(reg | 0x80);
    SPI.transfer(val);
    digitalWrite(loraCs_, HIGH);
    SPI.endTransaction();
  }

  uint8_t nrfReadReg(uint8_t reg) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(nrfCsn_, LOW);
    SPI.transfer(reg & 0x1F);
    uint8_t v = SPI.transfer(0xFF);
    digitalWrite(nrfCsn_, HIGH);
    SPI.endTransaction();
    return v;
  }

  void nrfWriteReg(uint8_t reg, uint8_t val) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(nrfCsn_, LOW);
    SPI.transfer(0x20 | (reg & 0x1F));
    SPI.transfer(val);
    digitalWrite(nrfCsn_, HIGH);
    SPI.endTransaction();
  }

  void nrfWriteBuf(uint8_t reg, const uint8_t* buf, size_t len) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(nrfCsn_, LOW);
    SPI.transfer(0x20 | (reg & 0x1F));
    for (size_t i = 0; i < len; i++) SPI.transfer(buf[i]);
    digitalWrite(nrfCsn_, HIGH);
    SPI.endTransaction();
  }

  void nrfCmd(uint8_t cmd) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(nrfCsn_, LOW);
    SPI.transfer(cmd);
    digitalWrite(nrfCsn_, HIGH);
    SPI.endTransaction();
  }

  void nrfWritePayload(const uint8_t* buf, size_t len) {
    SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
    digitalWrite(nrfCsn_, LOW);
    SPI.transfer(0xA0); // W_TX_PAYLOAD
    for (size_t i = 0; i < len; i++) SPI.transfer(buf[i]);
    digitalWrite(nrfCsn_, HIGH);
    SPI.endTransaction();
  }
};
