import argparse
import json
import math
import sys
from pathlib import Path

import joblib
import pandas as pd

from features import FEATURES

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "model.pkl"
METRICS_PATH = BASE_DIR / "model_metrics.json"


def load_model():
    if not MODEL_PATH.exists():
        raise FileNotFoundError(
            f"Model file not found at {MODEL_PATH}. Run: python ai-model/train.py"
        )
    return joblib.load(MODEL_PATH)


def load_model_info() -> dict:
    if not METRICS_PATH.exists():
        return {}
    try:
        metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    selected = metrics.get("selected_metrics", {})
    return {
        "type": metrics.get("model_name", "Unknown"),
        "test_accuracy": selected.get("accuracy"),
        "roc_auc": selected.get("roc_auc"),
        "f1": selected.get("f1"),
        "trained_at": metrics.get("trained_at"),
        "samples": metrics.get("dataset", {}).get("samples"),
    }


def coerce_features(raw: dict) -> dict:
    if not isinstance(raw, dict):
        raise ValueError("features must be an object")
    values = {}
    for feature in FEATURES:
        if feature not in raw:
            raise ValueError(f"missing feature: {feature}")
        value = raw[feature]
        if isinstance(value, bool):
            value = int(value)
        try:
            numeric = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"invalid value for {feature}") from exc
        if not math.isfinite(numeric) or numeric < 0:
            raise ValueError(f"invalid value for {feature}")
        values[feature] = numeric
    return values


def risk_level(probability: float) -> str:
    if probability >= 0.7:
        return "High"
    if probability >= 0.35:
        return "Moderate"
    return "Low"


def build_reasons(features: dict) -> list:
    signals = []
    username_digit_ratio = features["username_digit_ratio"]
    full_name_words = int(features["full_name_words"])
    bio_length = int(features["bio_length"])
    posts = int(features["posts"])
    followers = int(features["followers"])
    following = int(features["following"])

    if features["verified"] >= 1:
        signals.append((10, "positive", "Verified account badge is a strong sign of authenticity."))
    if features["business"] >= 1:
        signals.append((4, "positive", "Registered as a business account."))
    if features["external_url"] >= 1:
        signals.append(
            (4, "positive", "Profile includes an external link, common for legitimate brands and creators.")
        )
    if features["profile_pic"] < 1:
        signals.append((8, "risk", "No profile picture, which is common among fake accounts."))
    if posts == 0:
        signals.append((9, "risk", "No posts have been published on the account."))
    elif posts <= 5:
        signals.append((9, "risk", f"Only {posts} post(s) published; fake accounts usually have very few posts."))
    elif posts >= 30:
        signals.append((7, "positive", f"Active posting history with {posts} posts."))
    if followers < 100:
        signals.append((7, "risk", f"Low follower count ({followers} followers)."))
    elif followers >= 1000:
        signals.append((6, "positive", f"Established follower base ({followers} followers)."))
    follower_base = max(followers, 1)
    ratio = following / follower_base
    if following >= 100 and ratio >= 3:
        signals.append(
            (
                9,
                "risk",
                f"Follows {following} accounts but has {followers} followers "
                f"(ratio {ratio:.1f}:1), a common bot or spam pattern.",
            )
        )
    elif following >= 2000:
        signals.append((7, "risk", f"Mass-following activity ({following} accounts followed)."))
    if username_digit_ratio >= 0.3:
        signals.append(
            (5, "risk", "Username contains a high proportion of digits, a frequent fake-account signal.")
        )
    if full_name_words == 0:
        signals.append((4, "risk", "No full name is set on the profile."))
    if bio_length == 0:
        signals.append((6, "risk", "Profile bio is empty."))
    elif bio_length < 15:
        signals.append((3, "risk", "Profile bio is very short."))
    if bio_length >= 30 and full_name_words >= 2:
        signals.append((4, "positive", "Profile has a complete name and bio."))

    signals.sort(key=lambda item: item[0], reverse=True)
    reasons = [{"type": kind, "text": text} for _, kind, text in signals[:5]]
    if not reasons:
        reasons.append(
            {"type": "neutral", "text": "Prediction is based on the combined profile metrics."}
        )
    return reasons


def predict(model, raw_features: dict) -> dict:
    features = coerce_features(raw_features)
    frame = pd.DataFrame([[features[feature] for feature in FEATURES]], columns=FEATURES)
    probability = float(model.predict_proba(frame)[0][1])
    probability = min(max(probability, 0.0), 1.0)
    is_fake = probability >= 0.5
    return {
        "prediction": "Fake Profile" if is_fake else "Real Profile",
        "is_fake": bool(is_fake),
        "fake_probability": round(probability, 4),
        "confidence": round(max(probability, 1.0 - probability) * 100.0, 1),
        "risk_level": risk_level(probability),
        "reasons": build_reasons(features),
    }


def serve(model) -> None:
    info = load_model_info()
    predict(
        model,
        {
            "profile_pic": 1,
            "username_digit_ratio": 0,
            "full_name_words": 2,
            "bio_length": 30,
            "external_url": 0,
            "verified": 0,
            "business": 0,
            "posts": 30,
            "followers": 500,
            "following": 400,
        },
    )
    print(json.dumps({"ready": True, "model": info}), flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            result = predict(model, request.get("features"))
            print(
                json.dumps({"id": request_id, "ok": True, "result": result}),
                flush=True,
            )
        except Exception as exc:
            print(
                json.dumps({"id": request_id, "ok": False, "error": str(exc)}),
                flush=True,
            )


def main() -> None:
    parser = argparse.ArgumentParser(description="Fake profile prediction service.")
    parser.add_argument("--serve", action="store_true", help="Run in JSON-lines server mode.")
    parser.add_argument("--check", action="store_true", help="Verify the model loads and exit.")
    parser.add_argument("payload", nargs="?", help="JSON object with profile features.")
    args = parser.parse_args()

    model = load_model()

    if args.check:
        print(json.dumps({"ok": True, "model": load_model_info()}))
        return
    if args.serve:
        serve(model)
        return
    if args.payload:
        print(json.dumps(predict(model, json.loads(args.payload))))
        return
    payload = sys.stdin.read().strip()
    if not payload:
        raise SystemExit("Provide features as a JSON argument or through stdin.")
    print(json.dumps(predict(model, json.loads(payload))))


if __name__ == "__main__":
    main()
