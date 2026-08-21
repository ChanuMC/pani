"""
Fusion Layer - Water Quality Final Verdict
---------------------------------------------
Combines:
  1. IoT sensor readings (TDS, turbidity, temperature)
  2. CV model output (contamination class + confidence)

...into one final verdict: "Safe", "Needs Treatment", or "Contaminated".

Two modes are provided:

  A) RULE-BASED (rule_based_fusion) - uses WHO/BIS standard thresholds.
     Works immediately, no training needed. Good default + easy to
     explain in your report/viva.

  B) ML-BASED (train_fusion_classifier / ml_fusion) - trains a small
     Random Forest on labeled examples if you want a "real" ML model
     for the AI/DL requirement of the project. Optional upgrade once
     rule-based is working end-to-end.
"""

import json
import os

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier

FUSION_MODEL_PATH = os.path.join(os.path.dirname(__file__), "fusion_rf_model.joblib")

# Standard-ish safe ranges (BIS/WHO drinking water guidelines, simplified
# for a student project - cite BIS 10500:2012 in your report)
TDS_SAFE_MAX = 500       # ppm
TURBIDITY_SAFE_MAX = 5   # NTU
PH_SAFE_MIN = 6.5
PH_SAFE_MAX = 8.5
DO_SAFE_MIN = 5.0    # mg/L - below this, water is poor for aquatic life / likely polluted
ORP_SAFE_MIN = 200   # mV - below this suggests poor disinfection / contamination
ORP_SAFE_MAX = 600   # mV - unusually high can indicate over-chlorination


def rule_based_fusion(tds, turbidity, temperature, cv_result, ph=None, do=None, orp=None):
    """
    cv_result: dict from cv_model/predict_yolo.py, e.g.
      {"detections": [{"class": "algae", "confidence": 0.82}, ...],
       "is_contaminated": true, "top_confidence": 0.82}
    ph, do, orp: optional, included if those sensors are connected
    """
    issues = []

    if tds > TDS_SAFE_MAX:
        issues.append(f"TDS too high ({tds:.0f} ppm > {TDS_SAFE_MAX} ppm)")
    if turbidity > TURBIDITY_SAFE_MAX:
        issues.append(f"Turbidity too high ({turbidity:.1f} NTU > {TURBIDITY_SAFE_MAX} NTU)")
    if ph is not None and (ph < PH_SAFE_MIN or ph > PH_SAFE_MAX):
        issues.append(f"pH out of safe range ({ph:.1f}, safe is {PH_SAFE_MIN}-{PH_SAFE_MAX})")
    if do is not None and do < DO_SAFE_MIN:
        issues.append(f"Dissolved oxygen too low ({do:.1f} mg/L < {DO_SAFE_MIN} mg/L)")
    if orp is not None and (orp < ORP_SAFE_MIN or orp > ORP_SAFE_MAX):
        issues.append(f"ORP out of safe range ({orp:.0f} mV, safe is {ORP_SAFE_MIN}-{ORP_SAFE_MAX} mV)")
    if cv_result.get("is_contaminated"):
        detected_names = ", ".join(
            f"{d['class']} ({d['confidence']:.0%})" for d in cv_result["detections"]
        )
        issues.append(f"CV model detected: {detected_names}")

    if not issues:
        verdict = "Safe"
    elif len(issues) == 1:
        verdict = "Needs Treatment"
    else:
        verdict = "Contaminated"

    return {
        "verdict": verdict,
        "issues": issues,
        "sensor_readings": {
            "tds": tds, "turbidity": turbidity, "temperature": temperature,
            "ph": ph, "do": do, "orp": orp,
        },
        "cv_result": cv_result,
    }


# ---------------------------------------------------------------
# Optional: ML-based fusion (Random Forest) if you want to show a
# trained AI model combining sensor + CV features, not just if/else
# rules. Needs a small CSV of labeled examples to train on - see
# sample_training_data.csv for the expected format.
# ---------------------------------------------------------------

def train_fusion_classifier(csv_path):
    """
    csv_path should have columns:
      tds, turbidity, temperature, cv_confidence, cv_is_contaminated, label
    where label is 0=Safe, 1=Needs Treatment, 2=Contaminated
    """
    import pandas as pd

    df = pd.read_csv(csv_path)
    X = df[["tds", "turbidity", "temperature", "cv_confidence", "cv_is_contaminated"]]
    y = df["label"]

    clf = RandomForestClassifier(n_estimators=100, random_state=42)
    clf.fit(X, y)

    joblib.dump(clf, FUSION_MODEL_PATH)
    print(f"Fusion model trained and saved to {FUSION_MODEL_PATH}")
    return clf


def ml_fusion(tds, turbidity, temperature, cv_result):
    if not os.path.exists(FUSION_MODEL_PATH):
        raise FileNotFoundError(
            "No trained fusion model found. Run train_fusion_classifier() "
            "first, or just use rule_based_fusion() instead."
        )
    clf = joblib.load(FUSION_MODEL_PATH)

    cv_is_contaminated = 1 if cv_result.get("is_contaminated") else 0
    features = np.array([[tds, turbidity, temperature, cv_result.get("top_confidence", 0.0), cv_is_contaminated]])

    label_map = {0: "Safe", 1: "Needs Treatment", 2: "Contaminated"}
    prediction = clf.predict(features)[0]

    return {
        "verdict": label_map[int(prediction)],
        "sensor_readings": {"tds": tds, "turbidity": turbidity, "temperature": temperature},
        "cv_result": cv_result,
    }


if __name__ == "__main__":
    # Quick manual test
    dummy_cv_result = {
        "detections": [{"class": "algae", "confidence": 0.75}],
        "is_contaminated": True,
        "top_confidence": 0.75,
    }
    result = rule_based_fusion(tds=650, turbidity=8, temperature=26, cv_result=dummy_cv_result)
    print(json.dumps(result, indent=2))
