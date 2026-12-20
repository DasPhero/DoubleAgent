#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#ifndef DA_DEFAULT_I2C_SDA
  #define DA_DEFAULT_I2C_SDA -1
#endif
#ifndef DA_DEFAULT_I2C_SCL
  #define DA_DEFAULT_I2C_SCL -1
#endif
#ifndef DA_DEFAULT_RFID_RX
  #define DA_DEFAULT_RFID_RX -1
#endif
#ifndef DA_DEFAULT_RFID_TX
  #define DA_DEFAULT_RFID_TX -1
#endif

#if defined(ESP32)
  #include <Preferences.h>
#else
  #include <LittleFS.h>
#endif

struct DeckPinConfig {
  int irRx = DA_DEFAULT_IR_RX;
  int irTx = DA_DEFAULT_IR_TX;
  int cc1101Cs = DA_DEFAULT_CC1101_CS;
  int cc1101Gdo0 = DA_DEFAULT_CC1101_GDO0;
  int spiSck = DA_DEFAULT_SPI_SCK;
  int spiMiso = DA_DEFAULT_SPI_MISO;
  int spiMosi = DA_DEFAULT_SPI_MOSI;
  int loraCs = DA_DEFAULT_LORA_CS;
  int loraRst = DA_DEFAULT_LORA_RST;
  int loraDio0 = DA_DEFAULT_LORA_DIO0;
  int nrf24Ce = DA_DEFAULT_NRF24_CE;
  int nrf24Csn = DA_DEFAULT_NRF24_CSN;
  int wiegandD0 = DA_DEFAULT_WIEGAND_D0;
  int wiegandD1 = DA_DEFAULT_WIEGAND_D1;
  int sdCs = DA_DEFAULT_SD_CS;
  int button = DA_DEFAULT_BTN;
  int i2cSda = DA_DEFAULT_I2C_SDA;   // PN532 + bus.i2c.*
  int i2cScl = DA_DEFAULT_I2C_SCL;
  int rfidRx = DA_DEFAULT_RFID_RX;   // RDM6300 TX (through a 5V->3.3V divider)
  int rfidTx = DA_DEFAULT_RFID_TX;   // optional T5577 R/W module
};

struct DeckSlotRecord {
  bool occupied = false;
  String name;
  String kind;
  String trigger;
  uint32_t carrierHz = 38000;
  String rawJson;
};

class DeckConfigStore {
public:
  void begin() {
#if defined(ESP32)
    prefs_.begin("da_deck", false);
#else
    LittleFS.begin();
#endif
    loadPins();
  }

  DeckPinConfig& pins() { return pins_; }

  void loadPins() {
#if defined(ESP32)
    pins_.irRx = prefs_.getInt("pin_ir_rx", DA_DEFAULT_IR_RX);
    pins_.irTx = prefs_.getInt("pin_ir_tx", DA_DEFAULT_IR_TX);
    pins_.cc1101Cs = prefs_.getInt("pin_cc_cs", DA_DEFAULT_CC1101_CS);
    pins_.cc1101Gdo0 = prefs_.getInt("pin_cc_gdo0", DA_DEFAULT_CC1101_GDO0);
    pins_.spiSck = prefs_.getInt("pin_spi_sck", DA_DEFAULT_SPI_SCK);
    pins_.spiMiso = prefs_.getInt("pin_spi_miso", DA_DEFAULT_SPI_MISO);
    pins_.spiMosi = prefs_.getInt("pin_spi_mosi", DA_DEFAULT_SPI_MOSI);
    pins_.loraCs = prefs_.getInt("pin_lora_cs", DA_DEFAULT_LORA_CS);
    pins_.loraRst = prefs_.getInt("pin_lora_rst", DA_DEFAULT_LORA_RST);
    pins_.loraDio0 = prefs_.getInt("pin_lora_dio0", DA_DEFAULT_LORA_DIO0);
    pins_.nrf24Ce = prefs_.getInt("pin_nrf_ce", DA_DEFAULT_NRF24_CE);
    pins_.nrf24Csn = prefs_.getInt("pin_nrf_csn", DA_DEFAULT_NRF24_CSN);
    pins_.wiegandD0 = prefs_.getInt("pin_wg_d0", DA_DEFAULT_WIEGAND_D0);
    pins_.wiegandD1 = prefs_.getInt("pin_wg_d1", DA_DEFAULT_WIEGAND_D1);
    pins_.sdCs = prefs_.getInt("pin_sd_cs", DA_DEFAULT_SD_CS);
    pins_.button = prefs_.getInt("pin_btn", DA_DEFAULT_BTN);
    pins_.i2cSda = prefs_.getInt("pin_i2c_sda", DA_DEFAULT_I2C_SDA);
    pins_.i2cScl = prefs_.getInt("pin_i2c_scl", DA_DEFAULT_I2C_SCL);
    pins_.rfidRx = prefs_.getInt("pin_rfid_rx", DA_DEFAULT_RFID_RX);
    pins_.rfidTx = prefs_.getInt("pin_rfid_tx", DA_DEFAULT_RFID_TX);
#else
    if (LittleFS.exists("/pins.json")) {
      File f = LittleFS.open("/pins.json", "r");
      if (f) {
        JsonDocument doc;
        if (!deserializeJson(doc, f)) {
          pins_.irRx = doc["ir_rx"] | DA_DEFAULT_IR_RX;
          pins_.irTx = doc["ir_tx"] | DA_DEFAULT_IR_TX;
          pins_.cc1101Cs = doc["cc1101_cs"] | DA_DEFAULT_CC1101_CS;
          pins_.cc1101Gdo0 = doc["cc1101_gdo0"] | DA_DEFAULT_CC1101_GDO0;
          pins_.spiSck = doc["spi_sck"] | DA_DEFAULT_SPI_SCK;
          pins_.spiMiso = doc["spi_miso"] | DA_DEFAULT_SPI_MISO;
          pins_.spiMosi = doc["spi_mosi"] | DA_DEFAULT_SPI_MOSI;
          pins_.loraCs = doc["lora_cs"] | DA_DEFAULT_LORA_CS;
          pins_.loraRst = doc["lora_rst"] | DA_DEFAULT_LORA_RST;
          pins_.loraDio0 = doc["lora_dio0"] | DA_DEFAULT_LORA_DIO0;
          pins_.nrf24Ce = doc["nrf24_ce"] | DA_DEFAULT_NRF24_CE;
          pins_.nrf24Csn = doc["nrf24_csn"] | DA_DEFAULT_NRF24_CSN;
          pins_.wiegandD0 = doc["wiegand_d0"] | DA_DEFAULT_WIEGAND_D0;
          pins_.wiegandD1 = doc["wiegand_d1"] | DA_DEFAULT_WIEGAND_D1;
          pins_.sdCs = doc["sd_cs"] | DA_DEFAULT_SD_CS;
          pins_.button = doc["button"] | DA_DEFAULT_BTN;
          pins_.i2cSda = doc["i2c_sda"] | DA_DEFAULT_I2C_SDA;
          pins_.i2cScl = doc["i2c_scl"] | DA_DEFAULT_I2C_SCL;
          pins_.rfidRx = doc["rfid_rx"] | DA_DEFAULT_RFID_RX;
          pins_.rfidTx = doc["rfid_tx"] | DA_DEFAULT_RFID_TX;
        }
        f.close();
      }
    }
#endif
  }

  void savePins(const DeckPinConfig& next) {
    pins_ = next;
#if defined(ESP32)
    prefs_.putInt("pin_ir_rx", pins_.irRx);
    prefs_.putInt("pin_ir_tx", pins_.irTx);
    prefs_.putInt("pin_cc_cs", pins_.cc1101Cs);
    prefs_.putInt("pin_cc_gdo0", pins_.cc1101Gdo0);
    prefs_.putInt("pin_spi_sck", pins_.spiSck);
    prefs_.putInt("pin_spi_miso", pins_.spiMiso);
    prefs_.putInt("pin_spi_mosi", pins_.spiMosi);
    prefs_.putInt("pin_lora_cs", pins_.loraCs);
    prefs_.putInt("pin_lora_rst", pins_.loraRst);
    prefs_.putInt("pin_lora_dio0", pins_.loraDio0);
    prefs_.putInt("pin_nrf_ce", pins_.nrf24Ce);
    prefs_.putInt("pin_nrf_csn", pins_.nrf24Csn);
    prefs_.putInt("pin_wg_d0", pins_.wiegandD0);
    prefs_.putInt("pin_wg_d1", pins_.wiegandD1);
    prefs_.putInt("pin_sd_cs", pins_.sdCs);
    prefs_.putInt("pin_btn", pins_.button);
    prefs_.putInt("pin_i2c_sda", pins_.i2cSda);
    prefs_.putInt("pin_i2c_scl", pins_.i2cScl);
    prefs_.putInt("pin_rfid_rx", pins_.rfidRx);
    prefs_.putInt("pin_rfid_tx", pins_.rfidTx);
#else
    JsonDocument doc;
    doc["ir_rx"] = pins_.irRx;
    doc["ir_tx"] = pins_.irTx;
    doc["cc1101_cs"] = pins_.cc1101Cs;
    doc["cc1101_gdo0"] = pins_.cc1101Gdo0;
    doc["spi_sck"] = pins_.spiSck;
    doc["spi_miso"] = pins_.spiMiso;
    doc["spi_mosi"] = pins_.spiMosi;
    doc["lora_cs"] = pins_.loraCs;
    doc["lora_rst"] = pins_.loraRst;
    doc["lora_dio0"] = pins_.loraDio0;
    doc["nrf24_ce"] = pins_.nrf24Ce;
    doc["nrf24_csn"] = pins_.nrf24Csn;
    doc["wiegand_d0"] = pins_.wiegandD0;
    doc["wiegand_d1"] = pins_.wiegandD1;
    doc["sd_cs"] = pins_.sdCs;
    doc["button"] = pins_.button;
    doc["i2c_sda"] = pins_.i2cSda;
    doc["i2c_scl"] = pins_.i2cScl;
    doc["rfid_rx"] = pins_.rfidRx;
    doc["rfid_tx"] = pins_.rfidTx;
    File f = LittleFS.open("/pins.json", "w");
    if (f) {
      serializeJson(doc, f);
      f.close();
    }
#endif
  }

  bool saveSlot(int slot, const String& payloadJson) {
    if (slot < 1 || slot > DA_SLOT_CAPACITY) return false;
#if defined(ESP32)
    String key = "slot_" + String(slot);
    return prefs_.putString(key.c_str(), payloadJson) > 0;
#else
    String path = "/slot_" + String(slot) + ".json";
    File f = LittleFS.open(path, "w");
    if (!f) return false;
    f.print(payloadJson);
    f.close();
    return true;
#endif
  }

  bool deleteSlot(int slot) {
    if (slot < 1 || slot > DA_SLOT_CAPACITY) return false;
#if defined(ESP32)
    String key = "slot_" + String(slot);
    prefs_.remove(key.c_str());
    return true;
#else
    String path = "/slot_" + String(slot) + ".json";
    if (LittleFS.exists(path)) {
      return LittleFS.remove(path);
    }
    return true;
#endif
  }

  String loadSlotRaw(int slot) {
    if (slot < 1 || slot > DA_SLOT_CAPACITY) return "";
#if defined(ESP32)
    String key = "slot_" + String(slot);
    return prefs_.getString(key.c_str(), "");
#else
    String path = "/slot_" + String(slot) + ".json";
    if (!LittleFS.exists(path)) return "";
    File f = LittleFS.open(path, "r");
    if (!f) return "";
    String out = f.readString();
    f.close();
    return out;
#endif
  }

private:
  DeckPinConfig pins_;
#if defined(ESP32)
  Preferences prefs_;
#endif
};
