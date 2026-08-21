# Intelligent Water Quality Monitoring & Contamination Detection

Final year project — combines IoT sensors (TDS, turbidity, pH,
temperature, dissolved oxygen, ORP) with a Computer Vision model to
detect water contamination, fused into one final safety verdict
shown on a live web dashboard.

## Hardware bill of materials (~₹17,600)

| Category | Items | Approx. cost |
|---|---|---|
| Sensors | ESP32 DevKit, DFRobot TDS, DFRobot Turbidity, DS18B20 temp, **Atlas Scientific pH probe (upgraded)** + buffers, DFRobot DO sensor, DFRobot ORP sensor | ₹9350 |
| CV camera | ESP32-CAM + FTDI programmer + lens mount | ₹1050 |
| Automation & alerts | Relay module, solenoid valve, mini pump, buzzer+RGB LED, I2C LCD, SD card module+card | ₹1860 |
| Power & build | 12V adapter, buck converter, 18650 battery+charger, **IP67 polycarbonate enclosure (upgraded)**, PCB, wiring/connectors | ₹2550 |
| Extra sensor | Ultrasonic water level sensor | ₹450 |
| Redundancy/buffer | Spare ESP32, DO/ORP calibration solutions, contingency | ₹2150 |

Upgraded from the base ₹15k build: the pH probe (Atlas Scientific,
better long-term stability/less drift) and the enclosure (IP67
polycarbonate, better weatherproofing) — both worth the extra spend
since they directly affect reading accuracy and durability.

See chat history / project notes for the full itemized list if needed
when actually ordering.

## Folder structure

```
water_quality_project/
├── esp32_arduino/
│   └── sensor_reader.ino      # ESP32 code: reads sensors, sends to dashboard
├── cv_model/
│   ├── train_yolo.py          # trains YOLOv8 on your images+labels dataset  <- USE THIS
│   ├── predict_yolo.py        # runs YOLO inference on one image             <- USE THIS
│   ├── split_dataset.py       # (unused, for classification-style datasets only)
│   ├── train_model.py         # (unused, for classification-style datasets only)
│   └── predict.py             # (unused, for classification-style datasets only)
├── fusion/
│   └── fusion_model.py        # combines sensor + CV output into final verdict
├── dashboard/
│   ├── app.py                 # Flask backend (dummy data + real ESP32 + CV + fusion)
│   ├── templates/index.html   # dashboard page
│   └── static/                # CSS + JS
├── requirements.txt
└── README.md
```

**Note:** since your dataset is labeled in YOLO format (images/ + labels/ +
a data.yaml/classes file), use `train_yolo.py` and `predict_yolo.py`.
The `train_model.py`/`predict.py`/`split_dataset.py` files are a
classification-style alternative kept in case you ever get a
folder-per-class dataset instead — you can ignore them.

## Setup

```bash
cd water_quality_project
pip install -r requirements.txt
```

## Step-by-step order to build this out

### 1. Run the dashboard (waits for real ESP32 data by default)
```bash
cd dashboard
python app.py
```
Open `http://localhost:5000`. The sensor cards will show `—` until
your real ESP32 starts sending data — this is expected since dummy
data is now switched off by default.

If you want to test the UI without hardware connected, open
`dashboard/app.py` and set `USE_DUMMY_DATA = True` near the top,
then restart. Set it back to `False` once your ESP32 is ready.

### 2. Train the YOLO model on your dataset
Your dataset is already in YOLO format (images/ + labels/ + a
data.yaml or classes.txt). Just point the training script at your
data.yaml:
```bash
cd cv_model
pip install ultralytics
python train_yolo.py --data /path/to/your/data.yaml --epochs 50
```
This trains a YOLOv8-nano model (fast, works fine on a laptop CPU,
good for small datasets). When it finishes, it auto-copies the best
weights to `cv_model/water_yolo_model.pt`. The dashboard picks this
up automatically — restart `app.py` after training.

If your data.yaml doesn't already have `train:`/`val:` paths split
out, Ultralytics also accepts just pointing at one `images:` folder
and will handle it — check your data.yaml's existing format first
since your dataset apparently already came with one.

### 3. Test image upload + verdict on the dashboard
With the model trained and the dashboard running, upload a water
sample photo on the page. It'll run the CV model, combine the result
with the latest sensor reading (dummy or real), and show a verdict:
**Safe / Needs Treatment / Contaminated**.

### 4. Connect the real ESP32 (once hardware arrives)
1. Open `esp32_arduino/sensor_reader.ino` in Arduino IDE.
2. Fill in your WiFi SSID/password and your laptop's local IP
   (find it with `ipconfig`/`ifconfig`) in `SERVER_URL`.
3. Wire up TDS (GPIO34), Turbidity (GPIO35), DS18B20 temp (GPIO4),
   pH (GPIO32), Dissolved Oxygen (GPIO33), and ORP (GPIO25) — see
   comments at the top of the `.ino` file.
4. **Calibrate pH, DO, and ORP** before trusting their readings —
   each has a calibration formula placeholder in the code with
   instructions in the comment above its read function
   (`readPH()`, `readDO()`, `readORP()`). The values shipped in the
   code are placeholders and WILL be inaccurate until calibrated.
5. Flash it. Once it starts POSTing data, the dashboard automatically
   switches from dummy data to live ESP32 readings — no code change
   needed.

## How the fusion logic works

`fusion/fusion_model.py` has two modes:
- **Rule-based** (used by default): compares TDS/turbidity against
  standard safe thresholds (BIS 10500:2012, simplified) and checks if
  the CV model flagged contamination. Easy to explain in your report
  and viva.
- **ML-based** (optional upgrade): trains a small Random Forest on
  labeled examples if you want to show a "real" trained model doing
  the fusion instead of if/else rules. Only bother with this if you
  have time left after the rule-based version works end-to-end —
  it needs a labeled CSV of past readings + verdicts to train on.

## Dashboard features

- Live sensor cards that turn amber/red when a reading crosses the
  safe threshold (TDS > 500 ppm, Turbidity > 5 NTU)
- Live history chart of the last 50 readings
- Image upload with a preview showing detected contamination objects
  as bounding boxes drawn directly on the image
- Verdict panel with icon + color (green = Safe, amber = Needs
  Treatment, red = Contaminated)

## Suggested report/viva talking points

- Why fusion matters: sensors alone can miss visual contamination
  (algae, discoloration) that doesn't affect TDS; CV alone can't
  measure dissolved solids. Combining both gives a more complete
  picture.
- 6-parameter monitoring (TDS, turbidity, pH, temperature, dissolved
  oxygen, ORP) gives a research-grade picture of water health — low
  DO and abnormal ORP are strong pollution/sewage indicators that
  TDS/turbidity alone would miss.
- TDS/turbidity/pH thresholds are based on BIS 10500:2012 drinking
  water standards (cite this in your report).
- Transfer learning (YOLOv8, pretrained on COCO) was used for the CV
  model since it's lightweight and works well with a small dataset —
  appropriate given time/data constraints of a student project.
