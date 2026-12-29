import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    classification_report,
    confusion_matrix,
    f1_score,
    log_loss,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split

from features import FEATURE_DESCRIPTIONS, FEATURES, TARGET

DATA_DIR = Path(__file__).resolve().parent / "data"
MODEL_PATH = Path(__file__).resolve().parent / "model.pkl"
METRICS_PATH = Path(__file__).resolve().parent / "model_metrics.json"

RENAME_MAP = {
    "Profile Pic": "profile_pic",
    "Nums/Length Username": "username_digit_ratio",
    "Full Name Words": "full_name_words",
    "Bio Length": "bio_length",
    "External Url": "external_url",
    "Verified": "verified",
    "Business": "business",
    "#Posts": "posts",
    "#Followers": "followers",
    "#Following": "following",
    "Fake": TARGET,
}


def load_dataset(data_dir: Path) -> pd.DataFrame:
    frames = []
    for name in ("OldDataSet.csv", "NewDataset.csv"):
        path = data_dir / name
        if not path.exists():
            raise FileNotFoundError(
                f"Missing dataset file: {path}. See the project README for dataset details."
            )
        frame = pd.read_csv(path, encoding="utf-8-sig")
        frame.columns = [column.strip() for column in frame.columns]
        frame = frame.rename(columns=RENAME_MAP)
        missing = [column for column in FEATURES + [TARGET] if column not in frame.columns]
        if missing:
            raise ValueError(f"{name} is missing columns: {missing}")
        frames.append(frame[FEATURES + [TARGET]])

    dataset = pd.concat(frames, ignore_index=True)
    dataset = dataset.dropna(subset=FEATURES + [TARGET])
    dataset = dataset.drop_duplicates().reset_index(drop=True)
    for column in FEATURES + [TARGET]:
        dataset[column] = pd.to_numeric(dataset[column], errors="coerce")
    dataset = dataset.dropna(subset=FEATURES + [TARGET])
    dataset[TARGET] = dataset[TARGET].astype(int)
    return dataset


def build_models() -> dict:
    return {
        "RandomForest": RandomForestClassifier(
            n_estimators=400,
            class_weight="balanced",
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1,
        ),
        "HistGradientBoosting": HistGradientBoostingClassifier(random_state=42),
        "CalibratedHistGradientBoosting": CalibratedClassifierCV(
            HistGradientBoostingClassifier(random_state=42),
            cv=5,
            method="sigmoid",
        ),
    }


def evaluate(model, x_test: pd.DataFrame, y_test: pd.Series) -> dict:
    probabilities = model.predict_proba(x_test)[:, 1]
    predictions = (probabilities >= 0.5).astype(int)
    return {
        "accuracy": round(float(accuracy_score(y_test, predictions)), 4),
        "precision": round(float(precision_score(y_test, predictions)), 4),
        "recall": round(float(recall_score(y_test, predictions)), 4),
        "f1": round(float(f1_score(y_test, predictions)), 4),
        "roc_auc": round(float(roc_auc_score(y_test, probabilities)), 4),
        "brier_score": round(float(brier_score_loss(y_test, probabilities)), 4),
        "log_loss": round(float(log_loss(y_test, probabilities)), 4),
        "confusion_matrix": confusion_matrix(y_test, predictions).tolist(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the fake profile detection model.")
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    parser.add_argument("--model-path", type=Path, default=MODEL_PATH)
    parser.add_argument("--metrics-path", type=Path, default=METRICS_PATH)
    args = parser.parse_args()

    dataset = load_dataset(args.data_dir)
    x = dataset[FEATURES].astype(float)
    y = dataset[TARGET].astype(int)

    x_train, x_test, y_train, y_test = train_test_split(
        x, y, test_size=0.2, stratify=y, random_state=42
    )

    candidates = {}
    for name, model in build_models().items():
        model.fit(x_train, y_train)
        candidates[name] = evaluate(model, x_test, y_test)
        metrics = candidates[name]
        print(
            f"{name}: accuracy={metrics['accuracy']:.4f} "
            f"auc={metrics['roc_auc']:.4f} f1={metrics['f1']:.4f} "
            f"brier={metrics['brier_score']:.4f}"
        )

    best_name = max(
        candidates,
        key=lambda name: (
            candidates[name]["roc_auc"],
            candidates[name]["accuracy"],
            -candidates[name]["brier_score"],
        ),
    )
    best_model = build_models()[best_name]
    best_model.fit(x_train, y_train)

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_probabilities = cross_val_predict(
        clone(best_model), x, y, cv=cv, method="predict_proba", n_jobs=1
    )[:, 1]
    cv_predictions = (cv_probabilities >= 0.5).astype(int)
    cv_metrics = {
        "accuracy": round(float(accuracy_score(y, cv_predictions)), 4),
        "f1": round(float(f1_score(y, cv_predictions)), 4),
        "roc_auc": round(float(roc_auc_score(y, cv_probabilities)), 4),
        "brier_score": round(float(brier_score_loss(y, cv_probabilities)), 4),
    }

    importance = permutation_importance(
        best_model, x_test, y_test, scoring="roc_auc", n_repeats=5, random_state=42
    )
    feature_importance = {
        feature: round(float(mean), 5)
        for feature, mean in sorted(
            zip(FEATURES, importance.importances_mean), key=lambda item: -item[1]
        )
    }

    final_model = clone(best_model)
    final_model.fit(x, y)
    joblib.dump(final_model, args.model_path)

    metrics = {
        "model_name": best_name,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "samples": int(len(dataset)),
            "real": int((y == 0).sum()),
            "fake": int((y == 1).sum()),
            "features": FEATURES,
            "feature_descriptions": FEATURE_DESCRIPTIONS,
        },
        "holdout": candidates,
        "selected_model": best_name,
        "selected_metrics": candidates[best_name],
        "cross_validation": {"folds": 5, **cv_metrics},
        "permutation_importance": feature_importance,
        "classification_report": classification_report(
            y_test, best_model.predict(x_test), digits=4
        ),
        "versions": {
            "python": ".".join(map(str, __import__("sys").version_info[:3])),
            "scikit_learn": sklearn.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "joblib": joblib.__version__,
        },
    }
    args.metrics_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"Selected model: {best_name}")
    print(f"Cross-validation: {cv_metrics}")
    print(f"Saved model to {args.model_path}")
    print(f"Saved metrics to {args.metrics_path}")


if __name__ == "__main__":
    main()
