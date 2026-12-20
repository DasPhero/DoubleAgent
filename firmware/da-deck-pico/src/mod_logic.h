#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <hardware/clocks.h>
#include <hardware/structs/sio.h>
#include <hardware/structs/systick.h>
#include <hardware/timer.h>

// Fast 8-channel RP2040 digital logic capture across GP2..GP9 (CH0=GP2 .. CH7=GP9).
class PicoLogicModule {
public:
  static constexpr uint16_t MAX_SAMPLES = 4096;
  static constexpr uint8_t BASE_GPIO = 2;

  void begin() {
    for (uint8_t ch = 0; ch < 8; ch++) {
      pinMode(BASE_GPIO + ch, INPUT);
    }
  }

  bool capture(
    uint32_t sampleRateHz,
    uint16_t sampleCount,
    int triggerCh,
    const String& triggerEdge,
    String& outHex,
    int& outTriggerIdx,
    uint32_t& outActualRateHz
  ) {
    if (sampleCount < 64) sampleCount = 64;
    if (sampleCount > MAX_SAMPLES) sampleCount = MAX_SAMPLES;
    if (sampleRateHz < 10000) sampleRateHz = 10000;
    if (sampleRateHz > 2000000) sampleRateHz = 2000000;

    outTriggerIdx = 0;
    outActualRateHz = 0;

    // Optional edge trigger wait (bounded to 3 seconds so the deck never hangs)
    if (triggerCh >= 0 && triggerCh < 8 && triggerEdge != "none") {
      uint8_t mask = (uint8_t)(1U << triggerCh);
      uint8_t prev = read8() & mask;
      uint32_t startMs = millis();
      bool triggered = false;
      while ((millis() - startMs) < 3000) {
        uint8_t cur = read8() & mask;
        if (triggerEdge == "rising" && prev == 0 && cur != 0) {
          triggered = true;
          break;
        }
        if (triggerEdge == "falling" && prev != 0 && cur == 0) {
          triggered = true;
          break;
        }
        if (triggerEdge == "any" && prev != cur) {
          triggered = true;
          break;
        }
        prev = cur;
      }
      if (!triggered) {
        return false;
      }
    }

    // Pace samples on the CPU cycle counter (SysTick, free-running 24 bit) with
    // drift-free accumulation, and measure the real rate with the 1 MHz timer.
    // If the loop cannot keep up, samples run back-to-back and the reported
    // rate is the measured one -- never the requested one (old code claimed
    // 1-2 MHz while sampling as fast as the CPU could).
    const uint32_t cyclesPerSample = clock_get_hz(clk_sys) / sampleRateHz;
    systick_hw->rvr = 0x00FFFFFF;
    systick_hw->cvr = 0;
    systick_hw->csr = 0x5;  // enable, processor clock, no interrupt
    noInterrupts();
    const uint64_t t0 = time_us_64();
    uint32_t last = systick_hw->cvr;
    uint32_t acc = 0;
    for (uint16_t i = 0; i < sampleCount; i++) {
      for (;;) {
        const uint32_t now = systick_hw->cvr;
        acc += (last - now) & 0x00FFFFFF;  // SysTick counts down
        last = now;
        if (acc >= cyclesPerSample) break;
      }
      acc -= cyclesPerSample;
      buf_[i] = read8();
    }
    const uint64_t t1 = time_us_64();
    interrupts();
    const uint64_t elapsed = (t1 > t0) ? (t1 - t0) : 1;
    outActualRateHz = (uint32_t)(((uint64_t)sampleCount * 1000000ULL) / elapsed);

    static const char hexChars[] = "0123456789ABCDEF";
    outHex = "";
    outHex.reserve(sampleCount * 2);
    for (uint16_t i = 0; i < sampleCount; i++) {
      uint8_t v = buf_[i];
      outHex += hexChars[(v >> 4) & 0x0F];
      outHex += hexChars[v & 0x0F];
    }
    return true;
  }

private:
  uint8_t buf_[MAX_SAMPLES];

  static inline uint8_t read8() {
    return (uint8_t)((sio_hw->gpio_in >> BASE_GPIO) & 0xFF);
  }
};
