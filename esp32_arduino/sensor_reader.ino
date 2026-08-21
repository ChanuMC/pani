/*
  Intelligent Water Quality Monitoring - ESP32 Sensor Reader
  ------------------------------------------------------------
  Reads TDS, Turbidity, and Temperature sensors and POSTs the
  readings as JSON to the Flask dashboard backend every few
  seconds over WiFi.

  WIRING (adjust pins to match your board):
    TDS Sensor        -> GPIO 34 (analog in)
    Turbidity Sensor   -> GPIO 35 (analog in)
    DS18B20 Temp Sensor -> GPIO 4  (digital, needs OneWire lib)
    pH Sensor (pH-4502C or similar) -> GPIO 32 (analog in)
    Dissolved Oxygen (DO) Sensor -> GPIO 33 (analog in)
    ORP Sensor -> GPIO 25 (analog in)

  LIBRARIES NEEDED (Arduino IDE -> Library Manager):
    - WiFi.h            (built-in with ESP32 board package)
    - HTTPClient.h       (built-in)
    - OneWire
    - DallasTemperature

  HOW TO USE:
    1. Fill in your WiFi credentials and server IP below.
    2. Run the Flask dashboard first (dashboard/app.py) and note
       the IP shown in the terminal (e.g. 192.168.1.5:5000).
    3. Flash this code to the ESP32.
    4. Open Serial Monitor at 115200 baud to confirm readings.

  NOTE: Until your hardware/sensors physically arrive, use the
  dashboard's built-in dummy data generator (see app.py) to keep
  developing the CV + fusion + UI parts in parallel.
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// ---------- CONFIG: EDIT THESE ----------
const char* WIFI_SSID     = "YOUR_WIFI_NAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SERVER_URL    = "http://192.168.1.5:5000/api/sensor-data"; // your laptop's IP
const unsigned long SEND_INTERVAL_MS = 5000; // send every 5 seconds
// -----------------------------------------

#define TDS_PIN        34
#define TURBIDITY_PIN  35
#define TEMP_PIN       4
#define PH_PIN         32
#define DO_PIN         33
#define ORP_PIN        25

OneWire oneWire(TEMP_PIN);
DallasTemperature tempSensor(&oneWire);

unsigned long lastSendTime = 0;

void connectWiFi() {
  Serial.print("Connecting to WiFi");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nConnected! IP: " + WiFi.localIP().toString());
}

// Convert raw ADC reading to approximate TDS value (ppm)
float readTDS() {
  int raw = analogRead(TDS_PIN);
  float voltage = raw * (3.3 / 4095.0);
  // Simplified linear approximation - calibrate with known
  // TDS standard solutions (e.g. 342 ppm solution) for accuracy.
  float tdsValue = (voltage / 3.3) * 1000.0;
  return tdsValue;
}

// Convert raw ADC reading to turbidity (NTU) - lower voltage = more turbid
float readTurbidity() {
  int raw = analogRead(TURBIDITY_PIN);
  float voltage = raw * (3.3 / 4095.0);
  // Calibrate against clear water (~3.3V ~ 0 NTU) and muddy water
  float ntu = (3.3 - voltage) * 100.0;
  if (ntu < 0) ntu = 0;
  return ntu;
}

float readTemperature() {
  tempSensor.requestTemperatures();
  return tempSensor.getTempCByIndex(0);
}

// Converts raw ADC reading to pH value.
// NEEDS CALIBRATION: dip the probe in pH 4.0 and pH 7.0 buffer
// solutions, note the voltage each gives (print it via Serial), then
// recompute PH_SLOPE and PH_OFFSET below using two-point calibration:
//   slope  = (7.0 - 4.0) / (voltage_at_pH7 - voltage_at_pH4)
//   offset = 7.0 - slope * voltage_at_pH7
const float PH_SLOPE = -5.70;   // placeholder - recalibrate for your probe
const float PH_OFFSET = 21.34; // placeholder - recalibrate for your probe

float readPH() {
  int raw = analogRead(PH_PIN);
  float voltage = raw * (3.3 / 4095.0);
  float ph = PH_SLOPE * voltage + PH_OFFSET;
  return ph;
}

// Converts raw ADC reading to Dissolved Oxygen (mg/L).
// NEEDS CALIBRATION: DO sensors are temperature-sensitive. Standard
// calibration is single-point in air-saturated water (just leave the
// probe in a cup of water exposed to air for 15+ min, then note the
// voltage - that corresponds to ~100% saturation for your local temp,
// look up the mg/L value in a DO saturation table for that temp).
// DFRobot's official library has more accurate temperature-compensated
// tables if you want to go further than this simplified version.
const float DO_VOLTAGE_AT_SATURATION = 1.60; // placeholder - recalibrate
const float DO_MGL_AT_SATURATION = 8.0;       // placeholder - depends on temp, look up table

float readDO() {
  int raw = analogRead(DO_PIN);
  float voltage = raw * (3.3 / 4095.0);
  float doValue = (voltage / DO_VOLTAGE_AT_SATURATION) * DO_MGL_AT_SATURATION;
  return doValue;
}

// Converts raw ADC reading to ORP (millivolts).
// NEEDS CALIBRATION: dip probe in a 225mV ORP standard solution,
// note the raw voltage, then adjust ORP_OFFSET so the formula outputs
// ~225 for that voltage.
const float ORP_OFFSET = 1500.0; // placeholder - recalibrate for your probe

float readORP() {
  int raw = analogRead(ORP_PIN);
  float voltage = raw * (3.3 / 4095.0);
  float orp = (voltage * 1000.0) - ORP_OFFSET; // mV
  return orp;
}

void sendData(float tds, float turbidity, float temperature, float ph, float doValue, float orp) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi not connected, skipping send.");
    return;
  }

  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");

  String payload = "{";
  payload += "\"tds\":" + String(tds, 2) + ",";
  payload += "\"turbidity\":" + String(turbidity, 2) + ",";
  payload += "\"temperature\":" + String(temperature, 2) + ",";
  payload += "\"ph\":" + String(ph, 2) + ",";
  payload += "\"do\":" + String(doValue, 2) + ",";
  payload += "\"orp\":" + String(orp, 2);
  payload += "}";

  int responseCode = http.POST(payload);
  Serial.println("Sent: " + payload + " | Response: " + String(responseCode));
  http.end();
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12); // 0-4095
  tempSensor.begin();
  connectWiFi();
}

void loop() {
  if (millis() - lastSendTime >= SEND_INTERVAL_MS) {
    float tds = readTDS();
    float turbidity = readTurbidity();
    float temperature = readTemperature();
    float ph = readPH();
    float doValue = readDO();
    float orp = readORP();

    Serial.printf("TDS: %.2f ppm | Turbidity: %.2f NTU | Temp: %.2f C | pH: %.2f | DO: %.2f mg/L | ORP: %.2f mV\n",
                  tds, turbidity, temperature, ph, doValue, orp);

    sendData(tds, turbidity, temperature, ph, doValue, orp);
    lastSendTime = millis();
  }
}
