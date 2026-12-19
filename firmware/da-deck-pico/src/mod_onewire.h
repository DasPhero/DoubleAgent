#pragma once

#include <Arduino.h>

// Minimal bit-banged Dallas/Maxim 1-Wire master for DA-Deck (F-50): bus reset,
// ROM search (Maxim AN187 algorithm) and READ ROM. Open-drain emulation: the
// line is only ever driven LOW or released; the 4.7 kOhm pull-up (R10 on the
// Cyberbox carrier, EXT2 pin 12) pulls it HIGH. Standard-speed timings (AN126).
class DeckOneWire {
 public:
  void begin(int pin) {
    pin_ = pin;
    if (pin_ >= 0) release();
  }

  int pin() const { return pin_; }

  // Returns true if at least one device answered with a presence pulse.
  bool reset() {
    if (pin_ < 0) return false;
    release();
    // Line must idle high; a shorted/missing pull-up reads low.
    uint32_t t0 = micros();
    while (!digitalRead(pin_)) {
      if (micros() - t0 > 250) return false;
    }
    noInterrupts();
    drive();
    delayMicroseconds(480);
    release();
    delayMicroseconds(70);
    bool presence = !digitalRead(pin_);
    interrupts();
    delayMicroseconds(410);
    return presence;
  }

  void writeByte(uint8_t v) {
    for (int i = 0; i < 8; i++) {
      writeBit(v & 0x01);
      v >>= 1;
    }
  }

  uint8_t readByte() {
    uint8_t v = 0;
    for (int i = 0; i < 8; i++) {
      if (readBit()) v |= (uint8_t)(1U << i);
    }
    return v;
  }

  // READ ROM (0x33): only valid with exactly one device (e.g. an iButton).
  bool readRom(uint8_t rom[8]) {
    if (!reset()) return false;
    writeByte(0x33);
    for (int i = 0; i < 8; i++) rom[i] = readByte();
    return crc8(rom, 7) == rom[7];
  }

  // SEARCH ROM (0xF0) over the whole bus; returns the number of ROMs found.
  int search(uint8_t roms[][8], int maxRoms) {
    int found = 0;
    uint8_t rom[8] = {0};
    int lastDiscrepancy = 0;
    bool lastDevice = false;
    while (!lastDevice && found < maxRoms) {
      if (!reset()) break;
      writeByte(0xF0);
      int lastZero = 0;
      for (int bit = 1; bit <= 64; bit++) {
        bool idBit = readBit();
        bool cmpBit = readBit();
        if (idBit && cmpBit) return found;  // no device participating
        int byteIdx = (bit - 1) / 8;
        uint8_t mask = (uint8_t)(1U << ((bit - 1) % 8));
        bool dir;
        if (idBit != cmpBit) {
          dir = idBit;
        } else {
          dir = (bit < lastDiscrepancy) ? ((rom[byteIdx] & mask) != 0) : (bit == lastDiscrepancy);
          if (!dir) lastZero = bit;
        }
        if (dir) rom[byteIdx] |= mask;
        else rom[byteIdx] &= (uint8_t)~mask;
        writeBit(dir);
      }
      lastDiscrepancy = lastZero;
      if (lastDiscrepancy == 0) lastDevice = true;
      memcpy(roms[found], rom, 8);
      found++;
    }
    return found;
  }

  static uint8_t crc8(const uint8_t* data, int len) {
    uint8_t crc = 0;
    for (int i = 0; i < len; i++) {
      uint8_t in = data[i];
      for (int b = 0; b < 8; b++) {
        uint8_t mix = (crc ^ in) & 0x01;
        crc >>= 1;
        if (mix) crc ^= 0x8C;
        in >>= 1;
      }
    }
    return crc;
  }

 private:
  int pin_ = -1;

  void drive() {
    digitalWrite(pin_, LOW);
    pinMode(pin_, OUTPUT);
  }
  void release() { pinMode(pin_, INPUT); }

  void writeBit(bool v) {
    noInterrupts();
    drive();
    if (v) {
      delayMicroseconds(6);
      release();
      interrupts();
      delayMicroseconds(64);
    } else {
      delayMicroseconds(60);
      release();
      interrupts();
      delayMicroseconds(10);
    }
  }

  bool readBit() {
    noInterrupts();
    drive();
    delayMicroseconds(6);
    release();
    delayMicroseconds(9);
    bool v = digitalRead(pin_);
    interrupts();
    delayMicroseconds(55);
    return v;
  }
};
