# DA-Deck Pico Firmware (`RP2040` / `DA-BRIDGE v1`)

Modular Raspberry Pi Pico companion firmware for DoubleAgent **Cyberdeck (`F-50`)**.

## Capabilities
- **8-Channel Digital Logic Analyzer (`logic.capture`):** Direct single-cycle SIO GPIO register sampling across `GP2..GP9` with rising/falling/any edge trigger and hex streaming into DoubleAgent's multi-channel Logic Analyzer + UART/I2C/SPI decoders.
- **Hardware Bus Tools (`bus.i2c.scan`, `bus.spi.xfer`, `gpio.set`, `pwm.set`):** I2C 7-bit bus sweep, full-duplex SPI Mode 0 transfers (e.g., JEDEC flash ID `9F 00 00 00`), digital GPIO read/write, and hardware PWM/servo output.
- **Native USB-HID Macros (`hid.run`):** TinyUSB keyboard automation macros (line-oriented `STRING`, `ENTER`, `TAB`, `DELAY`), strictly gated by explicit armed confirmation in DoubleAgent.

> **Voltage Warning:** RP2040 GPIOs are strictly **3.3V** (not 5V-tolerant). Always use a level shifter or resistor divider when probing 5V buses or sensors.

## Build & Flash (UF2)

```bash
cd firmware/da-deck-pico
pio run -e pico
# Output: .pio/build/pico/firmware.uf2
```

Hold **BOOTSEL** while plugging in the Raspberry Pi Pico until the `RPI-RP2` drive mounts, then flash directly inside DoubleAgent via **Cyberdeck → FLASH**.
