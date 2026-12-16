#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#if defined(ESP32)
  #include <WiFi.h>
#elif defined(ESP8266)
  #include <ESP8266WiFi.h>
#endif

// Read-only 2.4 GHz Wi-Fi AP telemetry survey module for DA-Deck ESP32 / ESP32-C6 / ESP8266 (F-50).
class DeckWirelessModule {
public:
  void scanWifi(JsonArray outAps) {
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();
    delay(60);

    int count = WiFi.scanNetworks(false, true); // include hidden SSIDs
    for (int i = 0; i < count && i < 40; i++) {
      JsonObject ap = outAps.add<JsonObject>();
      ap["bssid"] = WiFi.BSSIDstr(i);
      ap["ssid"] = WiFi.SSID(i);
      ap["channel"] = WiFi.channel(i);
      ap["band"] = "2.4 GHz";
      ap["rssi"] = WiFi.RSSI(i);
      ap["security"] = authModeToString(WiFi.encryptionType(i));
      ap["pmf"] = "Unknown";
    }
    WiFi.scanDelete();
  }

private:
  static const char* authModeToString(int enc) {
#if defined(ESP32)
    switch (enc) {
      case WIFI_AUTH_OPEN:
        return "OPEN";
      case WIFI_AUTH_WEP:
        return "WEP";
      case WIFI_AUTH_WPA_PSK:
        return "WPA";
      case WIFI_AUTH_WPA2_PSK:
        return "WPA2-PSK";
      case WIFI_AUTH_WPA_WPA2_PSK:
        return "WPA2-PSK";
      case WIFI_AUTH_WPA2_ENTERPRISE:
        return "WPA2-EAP";
      case WIFI_AUTH_WPA3_PSK:
        return "WPA3-SAE";
      case WIFI_AUTH_WPA2_WPA3_PSK:
        return "WPA2/WPA3";
      default:
        return "WPA2-PSK";
    }
#else
    if (enc == ENC_TYPE_NONE) return "OPEN";
    if (enc == ENC_TYPE_WEP) return "WEP";
    if (enc == ENC_TYPE_TKIP) return "WPA";
    return "WPA2-PSK";
#endif
  }
};
