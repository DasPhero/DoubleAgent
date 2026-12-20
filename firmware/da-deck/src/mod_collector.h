#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <SPI.h>

#if defined(ESP32)
  #include <SD.h>
#endif

#include "mod_ir.h"
#include "mod_rf_ext.h"
#include "mod_rfid_nfc.h"
#include "mod_subghz.h"
#include "mod_wireless.h"

struct CollectorConfigData {
  uint32_t autoStartNoUsbMs = 3000;
  bool subGhzEnabled = true;
  float freqsMHz[6] = {433.92f, 868.35f, 0, 0, 0, 0};
  int freqCount = 2;
  uint32_t dwellMs = 400;
  int rssiSquelchDbm = -75;
  int minEdges = 20;
  uint32_t silenceMs = 250;
  String modulation = "OOK";
  bool irEnabled = true;
  bool loraEnabled = false;
  float loraFreqMHz = 868.1f;
  int loraSf = 7;
  bool rfidNfcEnabled = true;
  uint32_t wifiIntervalSec = 15;
};

// Autonomous MicroSD Field Recorder / Collector Mode for DA-Deck ESP32 / ESP32-C6 (F-50).
class DeckCollectorModule {
 public:
  bool begin(int sdCsPin) {
    sdCs_ = sdCsPin;
    sdMounted_ = false;
    active_ = false;
    lastErr_ = "";
#if defined(ESP32)
    if (sdCs_ < 0) {
      lastErr_ = "sd_cs pin disabled (-1)";
      return false;
    }
    pinMode(sdCs_, OUTPUT);
    digitalWrite(sdCs_, HIGH);
    if (!SD.begin(sdCs_, SPI, 4000000)) {
      lastErr_ = "MicroSD card not detected or FAT32 mount failed";
      return false;
    }
    sdMounted_ = true;
    ensureDir("/captures");
    loadConfigFromSd();
    return true;
#else
    lastErr_ = "MicroSD Collector Mode requires ESP32 / ESP32-C6";
    return false;
#endif
  }

  bool isSupported() const {
#if defined(ESP32)
    return true;
#else
    return false;
#endif
  }

  bool isMounted() const { return sdMounted_; }
  bool isActive() const { return active_; }
  int sdCsPin() const { return sdCs_; }
  const CollectorConfigData& config() const { return cfg_; }
  const String& activeSession() const { return sessionDir_; }
  const String& lastError() const { return lastErr_; }

  bool start(DeckSubGhzModule& subghz, DeckIrModule& ir) {
#if defined(ESP32)
    if (!sdMounted_ && !begin(sdCs_)) return false;
    if (freeMB() < 32) {
      lastErr_ = "MicroSD free space below 32 MB safety floor";
      return false;
    }
    sessionDir_ = allocateNextSessionDir();
    if (sessionDir_.length() == 0) {
      lastErr_ = "failed to create /captures/session_NNN directory";
      return false;
    }
    seqSubGhz_ = 0;
    seqIr_ = 0;
    cntLora_ = 0;
    cntRfid_ = 0;
    cntWifi_ = 0;
    freqIdx_ = 0;
    lastHopMs_ = millis();
    lastWifiMs_ = 0;
    lastRfidMs_ = 0;
    lastLoraMs_ = 0;
    seenBssidCount_ = 0;
    lastUid_ = "";
    lastUidMs_ = 0;
    lastErr_ = "";
    active_ = true;

    if (cfg_.irEnabled) {
      ir.setCaptureActive(true);
    }
    if (cfg_.subGhzEnabled && subghz.isReady() && cfg_.freqCount > 0) {
      subghz.startCapture(cfg_.freqsMHz[0], cfg_.modulation);
    }
    writeManifest("started");
    return true;
#else
    (void)subghz;
    (void)ir;
    lastErr_ = "Collector Mode unsupported on ESP8266";
    return false;
#endif
  }

  void stop(DeckSubGhzModule& subghz, DeckIrModule& ir) {
    if (!active_) return;
    active_ = false;
    subghz.stopCapture();
    ir.setCaptureActive(false);
#if defined(ESP32)
    if (sdMounted_ && sessionDir_.length() > 0) {
      writeManifest("stopped");
    }
#endif
  }

  void dropMarker() {
#if defined(ESP32)
    if (!active_ || !sdMounted_ || sessionDir_.length() == 0) return;
    writeManifest("marker");
#endif
  }

  void poll(DeckSubGhzModule& subghz, DeckIrModule& ir, DeckRfExtModule& rfExt,
            DeckRfidNfcModule& rfidNfc, DeckWirelessModule& wireless) {
#if defined(ESP32)
    if (!active_ || !sdMounted_) return;

    uint32_t now = millis();

    // 1. Drain completed IR burst -> /captures/session_NNN/ir/NNNN_IR_38k.sub
    if (cfg_.irEnabled) {
      int32_t irBuf[256];
      uint16_t irCount = 0;
      String proto;
      if (ir.consumeCapturedFrame(irBuf, 256, irCount, proto)) {
        if (irCount >= 16) {
          bool restartSub = cfg_.subGhzEnabled && subghz.isReady();
          if (restartSub) subghz.stopCapture();
          writeIrSubFile(irBuf, irCount, proto);
          if (restartSub) subghz.startCapture(cfg_.freqsMHz[freqIdx_ % cfg_.freqCount], cfg_.modulation);
        }
      }
    }

    // 2. Drain completed Sub-GHz burst (with RSSI squelch) & smart-dwell frequency hopping
    if (cfg_.subGhzEnabled && subghz.isReady() && cfg_.freqCount > 0) {
      int32_t rfBuf[256];
      uint16_t rfCount = 0;
      int rssi = -100;
      if (subghz.consumeCapturedFrame(rfBuf, 256, rfCount, rssi,
                                      (uint16_t)cfg_.minEdges, cfg_.silenceMs * 1000UL)) {
        if (rssi >= cfg_.rssiSquelchDbm) {
          float fMHz = subghz.currentFrequencyMHz();
          String mod = subghz.currentModulation();
          subghz.stopCapture(); // Release SPI cleanly before writing to MicroSD
          writeSubGhzFile(rfBuf, rfCount, fMHz, mod, rssi);
          subghz.startCapture(fMHz, mod);
        }
      }

      // Multi-frequency hopping with smart dwell hold (do not hop mid-burst)
      if (cfg_.freqCount > 1 && (now - lastHopMs_) >= cfg_.dwellMs && !subghz.hasRecentActivity(cfg_.silenceMs * 1000UL)) {
        lastHopMs_ = now;
        freqIdx_ = (freqIdx_ + 1) % cfg_.freqCount;
        subghz.startCapture(cfg_.freqsMHz[freqIdx_], cfg_.modulation);
      }
    }

    // 3. Optional periodic LoRa RX window (shared SPI -> briefly pause CC1101)
    if (cfg_.loraEnabled && (now - lastLoraMs_) >= 10000UL) {
      lastLoraMs_ = now;
      bool restartSub = cfg_.subGhzEnabled && subghz.isReady();
      if (restartSub) subghz.stopCapture();
      JsonDocument doc;
      JsonArray pkts = doc.to<JsonArray>();
      if (rfExt.loraRxWindow(cfg_.loraFreqMHz, cfg_.loraSf, 125.0f, 5, 0x34, pkts, 400)) {
        for (JsonObject p : pkts) {
          appendLoraPacket(p);
        }
      }
      if (restartSub) subghz.startCapture(cfg_.freqsMHz[freqIdx_ % cfg_.freqCount], cfg_.modulation);
    }

    // 4. Optional periodic RFID / NFC poll (500 ms, deduplicated 5 s)
    if (cfg_.rfidNfcEnabled && (now - lastRfidMs_) >= 1500UL) {
      lastRfidMs_ = now;
      String uidHex, atqaHex, sakHex;
      JsonDocument tmpDoc;
      JsonArray pages = tmpDoc.to<JsonArray>();
      if (rfidNfc.readPn532(40, uidHex, atqaHex, sakHex, pages) && uidHex.length() > 0) {
        if (uidHex != lastUid_ || (now - lastUidMs_) > 5000UL) {
          lastUid_ = uidHex;
          lastUidMs_ = now;
          bool restartSub = cfg_.subGhzEnabled && subghz.isReady();
          if (restartSub) subghz.stopCapture();
          appendRfidTag("nfc_13.56mhz", uidHex, atqaHex, sakHex);
          if (restartSub) subghz.startCapture(cfg_.freqsMHz[freqIdx_ % cfg_.freqCount], cfg_.modulation);
        }
      }
    }

    // 5. Optional periodic passive 2.4 GHz Wi-Fi survey (deduplicated by BSSID)
    if (cfg_.wifiIntervalSec > 0 && (now - lastWifiMs_) >= cfg_.wifiIntervalSec * 1000UL) {
      lastWifiMs_ = now;
      JsonDocument doc;
      JsonArray aps = doc.to<JsonArray>();
      wireless.scanWifi(aps);
      bool restartSub = cfg_.subGhzEnabled && subghz.isReady();
      if (restartSub) subghz.stopCapture();
      for (JsonObject ap : aps) {
        String bssid = ap["bssid"] | "";
        if (bssid.length() > 0 && !isBssidSeen(bssid)) {
          rememberBssid(bssid);
          appendWifiAp(ap);
        }
      }
      if (restartSub) subghz.startCapture(cfg_.freqsMHz[freqIdx_ % cfg_.freqCount], cfg_.modulation);
    }
#else
    (void)subghz;
    (void)ir;
    (void)rfExt;
    (void)rfidNfc;
    (void)wireless;
#endif
  }

  void writeStatusJson(JsonObject out) {
    out["supported"] = isSupported();
    out["active"] = active_;
    out["mode"] = active_ ? "collector" : "bridge";
    out["sd_mounted"] = sdMounted_;
    out["sd_cs"] = sdCs_;
    out["free_mb"] = freeMB();
    out["total_mb"] = totalMB();
    out["session"] = sessionDir_;
    if (lastErr_.length() > 0) {
      out["last_err"] = lastErr_;
    }
    JsonObject cnt = out["counts"].to<JsonObject>();
    cnt["subghz"] = seqSubGhz_;
    cnt["ir"] = seqIr_;
    cnt["lora"] = cntLora_;
    cnt["rfid"] = cntRfid_;
    cnt["wifi"] = cntWifi_;
    JsonObject cfgObj = out["config"].to<JsonObject>();
    writeConfigJson(cfgObj);
  }

  void writeConfigJson(JsonObject out) const {
    out["autoStartNoUsbMs"] = cfg_.autoStartNoUsbMs;
    out["subGhzEnabled"] = cfg_.subGhzEnabled;
    JsonArray fArr = out["subGhzFreqsMHz"].to<JsonArray>();
    for (int i = 0; i < cfg_.freqCount && i < 6; i++) {
      fArr.add(cfg_.freqsMHz[i]);
    }
    out["subGhzDwellMs"] = cfg_.dwellMs;
    out["subGhzRssiSquelch"] = cfg_.rssiSquelchDbm;
    out["subGhzMinEdges"] = cfg_.minEdges;
    out["subGhzSilenceMs"] = cfg_.silenceMs;
    out["subGhzModulation"] = cfg_.modulation;
    out["irEnabled"] = cfg_.irEnabled;
    out["loRaEnabled"] = cfg_.loraEnabled;
    out["loRaFreqMHz"] = cfg_.loraFreqMHz;
    out["loRaSF"] = cfg_.loraSf;
    out["rfidNfcEnabled"] = cfg_.rfidNfcEnabled;
    out["wifiIntervalSec"] = cfg_.wifiIntervalSec;
  }

  bool applyConfigJson(JsonObjectConst in) {
    if (in["autoStartNoUsbMs"].is<int>()) cfg_.autoStartNoUsbMs = (uint32_t)max(0, in["autoStartNoUsbMs"].as<int>());
    if (in["subGhzEnabled"].is<bool>()) cfg_.subGhzEnabled = in["subGhzEnabled"].as<bool>();
    if (in["subGhzFreqsMHz"].is<JsonArrayConst>()) {
      int n = 0;
      for (JsonVariantConst v : in["subGhzFreqsMHz"].as<JsonArrayConst>()) {
        float f = v.as<float>();
        if (f >= 300.0f && f <= 928.0f && n < 6) {
          cfg_.freqsMHz[n++] = f;
        }
      }
      if (n > 0) cfg_.freqCount = n;
    }
    if (in["subGhzDwellMs"].is<int>()) cfg_.dwellMs = (uint32_t)constrain(in["subGhzDwellMs"].as<int>(), 150, 5000);
    if (in["subGhzRssiSquelch"].is<int>()) cfg_.rssiSquelchDbm = constrain(in["subGhzRssiSquelch"].as<int>(), -105, -30);
    if (in["subGhzMinEdges"].is<int>()) cfg_.minEdges = constrain(in["subGhzMinEdges"].as<int>(), 8, 200);
    if (in["subGhzSilenceMs"].is<int>()) cfg_.silenceMs = (uint32_t)constrain(in["subGhzSilenceMs"].as<int>(), 50, 2000);
    if (in["subGhzModulation"].is<const char*>()) {
      String m = in["subGhzModulation"].as<String>();
      cfg_.modulation = m.equalsIgnoreCase("2-FSK") ? "2-FSK" : "OOK";
    }
    if (in["irEnabled"].is<bool>()) cfg_.irEnabled = in["irEnabled"].as<bool>();
    if (in["loRaEnabled"].is<bool>()) cfg_.loraEnabled = in["loRaEnabled"].as<bool>();
    if (in["loRaFreqMHz"].is<float>()) cfg_.loraFreqMHz = in["loRaFreqMHz"].as<float>();
    if (in["loRaSF"].is<int>()) cfg_.loraSf = constrain(in["loRaSF"].as<int>(), 7, 12);
    if (in["rfidNfcEnabled"].is<bool>()) cfg_.rfidNfcEnabled = in["rfidNfcEnabled"].as<bool>();
    if (in["wifiIntervalSec"].is<int>()) cfg_.wifiIntervalSec = (uint32_t)constrain(in["wifiIntervalSec"].as<int>(), 0, 600);
#if defined(ESP32)
    return saveConfigToSd();
#else
    return false;
#endif
  }

  static bool isValidSdPath(const String& p, bool forDelete) {
    if (p.length() == 0 || p[0] != '/') return false;
    if (p.indexOf("..") >= 0 || p.indexOf('\\') >= 0) return false;
    if (forDelete) {
      return p.startsWith("/captures/") && p.length() > 10;
    }
    return p == "/" || p == "/collector.json" || p == "/captures" || p.startsWith("/captures/");
  }

  bool listDir(const String& dirPath, JsonArray outEntries) {
#if defined(ESP32)
    if (!sdMounted_ && !begin(sdCs_)) return false;
    String p = dirPath.length() > 0 ? dirPath : "/captures";
    if (!isValidSdPath(p, false)) return false;
    if (!SD.exists(p)) return true;
    File dir = SD.open(p);
    if (!dir || !dir.isDirectory()) {
      if (dir) dir.close();
      return false;
    }
    File f = dir.openNextFile();
    int count = 0;
    while (f && count < 128) {
      JsonObject e = outEntries.add<JsonObject>();
      String full = String(f.path());
      if (!full.startsWith("/")) {
        full = (p == "/" ? "/" : p + "/") + String(f.name());
      }
      int slash = full.lastIndexOf('/');
      String base = (slash >= 0) ? full.substring(slash + 1) : full;
      e["name"] = base;
      e["path"] = full;
      e["size"] = (long)f.size();
      e["isDir"] = f.isDirectory();
      f.close();
      f = dir.openNextFile();
      count++;
    }
    dir.close();
    return true;
#else
    (void)dirPath;
    (void)outEntries;
    return false;
#endif
  }

  bool readFileChunk(const String& filePath, uint32_t offset, uint32_t maxBytes, String& outData, bool& outEof) {
#if defined(ESP32)
    if (!sdMounted_ && !begin(sdCs_)) return false;
    if (!isValidSdPath(filePath, false)) return false;
    if (maxBytes == 0 || maxBytes > 2048) maxBytes = 2048;
    File f = SD.open(filePath, FILE_READ);
    if (!f || f.isDirectory()) {
      if (f) f.close();
      return false;
    }
    uint32_t total = (uint32_t)f.size();
    if (offset >= total) {
      outData = "";
      outEof = true;
      f.close();
      return true;
    }
    f.seek(offset);
    outData = "";
    outData.reserve(min(maxBytes, total - offset));
    uint32_t readN = 0;
    while (f.available() && readN < maxBytes) {
      outData += (char)f.read();
      readN++;
    }
    outEof = (offset + readN >= total);
    f.close();
    return true;
#else
    (void)filePath;
    (void)offset;
    (void)maxBytes;
    (void)outData;
    (void)outEof;
    return false;
#endif
  }

  bool deletePath(const String& targetPath) {
#if defined(ESP32)
    if (!sdMounted_ && !begin(sdCs_)) return false;
    if (!isValidSdPath(targetPath, true)) return false;
    return removeRecursive(targetPath);
#else
    (void)targetPath;
    return false;
#endif
  }

  int freeMB() const {
#if defined(ESP32)
    if (!sdMounted_) return 0;
    uint64_t total = SD.totalBytes();
    uint64_t used = SD.usedBytes();
    if (total <= used) return 0;
    return (int)((total - used) / (1024ULL * 1024ULL));
#else
    return 0;
#endif
  }

  int totalMB() const {
#if defined(ESP32)
    if (!sdMounted_) return 0;
    return (int)(SD.totalBytes() / (1024ULL * 1024ULL));
#else
    return 0;
#endif
  }

 private:
  int sdCs_ = -1;
  bool sdMounted_ = false;
  bool active_ = false;
  String sessionDir_;
  String lastErr_;
  CollectorConfigData cfg_;

  int seqSubGhz_ = 0;
  int seqIr_ = 0;
  int cntLora_ = 0;
  int cntRfid_ = 0;
  int cntWifi_ = 0;
  int freqIdx_ = 0;
  uint32_t lastHopMs_ = 0;
  uint32_t lastWifiMs_ = 0;
  uint32_t lastRfidMs_ = 0;
  uint32_t lastLoraMs_ = 0;

  String seenBssids_[32];
  int seenBssidCount_ = 0;
  String lastUid_;
  uint32_t lastUidMs_ = 0;

  bool isBssidSeen(const String& b) const {
    for (int i = 0; i < seenBssidCount_; i++) {
      if (seenBssids_[i] == b) return true;
    }
    return false;
  }

  void rememberBssid(const String& b) {
    if (seenBssidCount_ < 32) {
      seenBssids_[seenBssidCount_++] = b;
    } else {
      seenBssids_[cntWifi_ % 32] = b;
    }
  }

#if defined(ESP32)
  void ensureDir(const String& p) {
    if (!SD.exists(p)) {
      SD.mkdir(p);
    }
  }

  bool removeRecursive(const String& p) {
    if (!SD.exists(p)) return true;
    File f = SD.open(p);
    if (!f) return false;
    bool isDir = f.isDirectory();
    if (!isDir) {
      f.close();
      return SD.remove(p);
    }
    File child = f.openNextFile();
    while (child) {
      String cpath = String(child.path());
      if (!cpath.startsWith("/")) {
        cpath = p + "/" + String(child.name());
      }
      child.close();
      removeRecursive(cpath);
      child = f.openNextFile();
    }
    f.close();
    return SD.rmdir(p);
  }

  void loadConfigFromSd() {
    if (!SD.exists("/collector.json")) {
      saveConfigToSd();
      return;
    }
    File f = SD.open("/collector.json", FILE_READ);
    if (!f) return;
    JsonDocument doc;
    if (!deserializeJson(doc, f)) {
      applyConfigJson(doc.as<JsonObjectConst>());
    }
    f.close();
  }

  bool saveConfigToSd() {
    if (!sdMounted_) return false;
    JsonDocument doc;
    writeConfigJson(doc.to<JsonObject>());
    File f = SD.open("/collector.json", FILE_WRITE);
    if (!f) return false;
    serializeJsonPretty(doc, f);
    f.flush();
    f.close();
    return true;
  }

  String allocateNextSessionDir() {
    ensureDir("/captures");
    for (int i = 1; i <= 999; i++) {
      char buf[32];
      snprintf(buf, sizeof(buf), "/captures/session_%03d", i);
      if (!SD.exists(buf)) {
        if (SD.mkdir(buf)) return String(buf);
      }
    }
    return "";
  }

  void writeManifest(const char* state) {
    if (!sdMounted_ || sessionDir_.length() == 0) return;
    JsonDocument doc;
    doc["session"] = sessionDir_;
    doc["state"] = state;
    doc["uptime_ms"] = millis();
    doc["subghz"] = seqSubGhz_;
    doc["ir"] = seqIr_;
    doc["lora"] = cntLora_;
    doc["rfid"] = cntRfid_;
    doc["wifi"] = cntWifi_;
    File f = SD.open(sessionDir_ + "/manifest.json", FILE_WRITE);
    if (!f) return;
    serializeJsonPretty(doc, f);
    f.flush();
    f.close();
  }

  void writeSubGhzFile(const int32_t* raw, uint16_t count, float freqMHz, const String& mod, int rssi) {
    if (freeMB() < 32) {
      lastErr_ = "MicroSD low space (<32 MB); stopping collector";
      active_ = false;
      return;
    }
    seqSubGhz_++;
    String subRoot = sessionDir_ + "/subghz";
    ensureDir(subRoot);
    char freqDirBuf[16];
    snprintf(freqDirBuf, sizeof(freqDirBuf), "%.2f", freqMHz);
    String freqDir = subRoot + "/" + String(freqDirBuf);
    ensureDir(freqDir);

    uint32_t freqHz = (uint32_t)(freqMHz * 1000000.0f);
    char fname[64];
    snprintf(fname, sizeof(fname), "%04d_%s_%lu_r%d.sub", seqSubGhz_, mod.c_str(), (unsigned long)freqHz, rssi);
    String tmpPath = freqDir + "/write.tmp";
    String finalPath = freqDir + "/" + String(fname);

    File f = SD.open(tmpPath, FILE_WRITE);
    if (!f) return;
    f.println("Filetype: Flipper SubGhz RAW File");
    f.println("Version: 1");
    f.print("Frequency: ");
    f.println((unsigned long)freqHz);
    f.println(mod.equalsIgnoreCase("2-FSK") ? "Preset: FuriHalSubGhzPreset2FSKDev476Async" : "Preset: FuriHalSubGhzPresetOok650Async");
    f.println("Protocol: RAW");
    f.print("# DA-Collector: uptime_ms=");
    f.print(millis());
    f.print(" rssi_dbm=");
    f.print(rssi);
    f.print(" edges=");
    f.println(count);
    f.print("RAW_Data:");
    for (uint16_t i = 0; i < count; i++) {
      f.print(' ');
      f.print(raw[i]);
    }
    f.println();
    f.flush();
    f.close();
    SD.rename(tmpPath, finalPath);
    writeManifest("active");
  }

  void writeIrSubFile(const int32_t* raw, uint16_t count, const String& proto) {
    if (freeMB() < 32) return;
    seqIr_++;
    String irDir = sessionDir_ + "/ir";
    ensureDir(irDir);
    char fname[48];
    snprintf(fname, sizeof(fname), "%04d_IR_38k.sub", seqIr_);
    String tmpPath = irDir + "/write.tmp";
    String finalPath = irDir + "/" + String(fname);

    File f = SD.open(tmpPath, FILE_WRITE);
    if (!f) return;
    f.println("Filetype: Flipper SubGhz RAW File");
    f.println("Version: 1");
    f.println("Frequency: 38000");
    f.println("Preset: DA_IR_38K");
    f.println("Protocol: RAW");
    f.print("# DA-Collector: kind=ir proto=");
    f.print(proto);
    f.print(" uptime_ms=");
    f.println(millis());
    f.print("RAW_Data:");
    for (uint16_t i = 0; i < count; i++) {
      f.print(' ');
      f.print(raw[i]);
    }
    f.println();
    f.flush();
    f.close();
    SD.rename(tmpPath, finalPath);
    writeManifest("active");
  }

  void appendLoraPacket(JsonObject pkt) {
    if (freeMB() < 32) return;
    cntLora_++;
    String dir = sessionDir_ + "/lora";
    ensureDir(dir);
    File f = SD.open(dir + "/packets.jsonl", FILE_APPEND);
    if (!f) return;
    pkt["uptime_ms"] = millis();
    pkt["freq_mhz"] = cfg_.loraFreqMHz;
    pkt["sf"] = cfg_.loraSf;
    serializeJson(pkt, f);
    f.println();
    f.flush();
    f.close();
  }

  void appendRfidTag(const char* kind, const String& uid, const String& atqa, const String& sak) {
    if (freeMB() < 32) return;
    cntRfid_++;
    String dir = sessionDir_ + "/rfid";
    ensureDir(dir);
    File f = SD.open(dir + "/tags.jsonl", FILE_APPEND);
    if (!f) return;
    JsonDocument d;
    d["uptime_ms"] = millis();
    d["kind"] = kind;
    d["uid"] = uid;
    if (atqa.length() > 0) d["atqa"] = atqa;
    if (sak.length() > 0) d["sak"] = sak;
    serializeJson(d, f);
    f.println();
    f.flush();
    f.close();
  }

  void appendWifiAp(JsonObject ap) {
    if (freeMB() < 32) return;
    cntWifi_++;
    String dir = sessionDir_ + "/wireless";
    ensureDir(dir);
    File f = SD.open(dir + "/wifi_aps.jsonl", FILE_APPEND);
    if (!f) return;
    ap["uptime_ms"] = millis();
    serializeJson(ap, f);
    f.println();
    f.flush();
    f.close();
  }
#endif
};
