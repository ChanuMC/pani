"""
Water Quality Monitoring Dashboard - Backend
-----------------------------------------------
Flask server that:
  1. Accepts sensor readings (from ESP32 POST, or a built-in dummy
     data generator while your hardware isn't ready yet).
  2. Accepts an uploaded water sample image, runs it through the
     CV model, and combines it with the latest sensor reading via
     the fusion layer to produce a final verdict.
  3. Serves a simple web dashboard showing live readings + verdict.

RUN:
  pip install -r ../requirements.txt
  python app.py
Then open http://localhost:5000 in your browser.

SWITCHING FROM DUMMY DATA TO REAL ESP32 DATA:
  Just flash sensor_reader.ino to your ESP32 once it's ready and
  point SERVER_URL in that file at this machine's IP + port 5000.
  Real POSTs to /api/sensor-data will start overriding the dummy
  values automatically - no code change needed here.
"""

import os
import random
import sys
import threading
import time
from collections import deque

from flask import Flask, jsonify, render_template, request, send_from_directory

sys.path.append(os.path.join(os.path.dirname(__file__), ".."))
from fusion.fusion_model import rule_based_fusion  # noqa: E402

app = Flask(__name__)

UPLOAD_FOLDER = os.path.join(os.path.dirname(__file__), "uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# In-memory state (fine for a college project / single demo device)
latest_data = {
    "tds": 0,
    "turbidity": 0,
    "temperature": 0,
    "ph": None,
    "do": None,
    "orp": None,
    "source": "waiting...",
    "timestamp": None,
}
latest_verdict = None

# Set to True only if you want fake data for testing the UI without
# hardware connected. Set to False (default) to wait for real ESP32
# readings only.
USE_DUMMY_DATA = False

# Rolling history for the dashboard chart (last 50 readings)
HISTORY_MAX_LEN = 50
reading_history = deque(maxlen=HISTORY_MAX_LEN)


def dummy_data_loop():
    """Generates plausible fake sensor readings every 5s while
    USE_DUMMY_DATA is toggled on. Runs continuously in the background;
    it just no-ops (sleeps) while the flag is off."""
    global latest_data
    while True:
        if USE_DUMMY_DATA:
            latest_data = {
                "tds": round(random.uniform(150, 700), 1),
                "turbidity": round(random.uniform(0, 12), 1),
                "temperature": round(random.uniform(20, 32), 1),
                "ph": round(random.uniform(5.5, 9.0), 2),
                "do": round(random.uniform(3.0, 9.0), 2),
                "orp": round(random.uniform(100, 700), 1),
                "source": "dummy (simulated)",
                "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
            }
            reading_history.append(dict(latest_data))
        time.sleep(5)


# Start the background thread unconditionally, at import time (not just
# inside `if __name__ == "__main__"`). This matters because gunicorn
# imports this module directly and never runs that block - without this,
# the dummy generator would never start in production even after the
# toggle button switches USE_DUMMY_DATA to True.
threading.Thread(target=dummy_data_loop, daemon=True).start()


@app.route("/")
def dashboard():
    return render_template("index.html")


@app.route("/api/sensor-data", methods=["POST"])
def receive_sensor_data():
    """Real ESP32 posts JSON here: {"tds":.., "turbidity":.., "temperature":..}"""
    global latest_data, USE_DUMMY_DATA
    payload = request.get_json(force=True)

    USE_DUMMY_DATA = False  # real hardware has spoken, stop faking it
    latest_data = {
        "tds": payload.get("tds"),
        "turbidity": payload.get("turbidity"),
        "temperature": payload.get("temperature"),
        "ph": payload.get("ph"),
        "do": payload.get("do"),
        "orp": payload.get("orp"),
        "source": "ESP32 (live)",
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    reading_history.append(dict(latest_data))
    return jsonify({"status": "ok"})


@app.route("/api/history", methods=["GET"])
def get_history():
    return jsonify(list(reading_history))


@app.route("/uploads/<filename>")
def serve_upload(filename):
    return send_from_directory(UPLOAD_FOLDER, filename)


@app.route("/api/toggle-dummy", methods=["POST"])
def toggle_dummy():
    """Flips the dummy-data generator on/off. Used by the dashboard's
    toggle button so you can demo the UI without real ESP32 hardware."""
    global USE_DUMMY_DATA
    USE_DUMMY_DATA = not USE_DUMMY_DATA
    if not USE_DUMMY_DATA:
        latest_data["source"] = "waiting..."
    return jsonify({"dummy_active": USE_DUMMY_DATA})


@app.route("/api/latest", methods=["GET"])
def get_latest():
    return jsonify({
        "sensors": latest_data,
        "verdict": latest_verdict,
        "dummy_active": USE_DUMMY_DATA,
    })


@app.route("/api/analyze-image", methods=["POST"])
def analyze_image():
    """Upload a water sample image -> runs CV model + fuses with the
    latest sensor reading -> returns final verdict."""
    global latest_verdict

    if "image" not in request.files:
        return jsonify({"error": "No image uploaded"}), 400

    image_file = request.files["image"]
    save_path = os.path.join(UPLOAD_FOLDER, "latest_sample.jpg")
    image_file.save(save_path)

    try:
        from cv_model.predict_yolo import predict_image
        cv_result = predict_image(save_path)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 400

    result = rule_based_fusion(
        tds=latest_data["tds"] or 0,
        turbidity=latest_data["turbidity"] or 0,
        temperature=latest_data["temperature"] or 0,
        cv_result=cv_result,
        ph=latest_data.get("ph"),
        do=latest_data.get("do"),
        orp=latest_data.get("orp"),
    )
    result["image_url"] = "/uploads/latest_sample.jpg"
    latest_verdict = result
    return jsonify(result)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug, use_reloader=False)
