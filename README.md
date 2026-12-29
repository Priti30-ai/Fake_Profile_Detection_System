# Fake Profile Detection System

A full-stack web application that estimates whether an Instagram profile is real or fake using public profile metrics and an explainable machine learning model.

Users enter profile details into a React interface, an Express API validates the input and derives model features, a Python service scores the profile, and results are stored in MySQL for an authenticated admin dashboard.

## Features

- Real/fake prediction with a calibrated fake-probability score, confidence value and risk level (`Low`, `Moderate`, `High`).
- Human-readable explanations showing which signals influenced the result.
- Input validation and clear error messages on both client and server.
- Persisted prediction history in MySQL with search, filter, summary statistics and delete.
- JWT-protected admin login with password hashing comparison and login rate limiting.
- Responsive React UI with example profiles and production build served by Express.
- Reproducible training script, saved model artifact and recorded evaluation metrics.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, React Router 6, React Scripts 5 |
| Backend | Node.js, Express 5, mysql2, jsonwebtoken, dotenv |
| AI model | Python 3, scikit-learn, pandas, numpy, joblib |
| Database | MySQL 8 |

## Repository Layout

```
ai-model/            Training, prediction service, features, model and datasets
backend/             Express API, MySQL connection, Python predictor bridge
database/schema.sql  MySQL database and profile_checks table definition
frontend/            React application (analyzer, admin login, admin dashboard)
README.md
```

## Dataset

The model is trained on two public Instagram profile datasets:

- `ai-model/data/OldDataSet.csv`
- `ai-model/data/NewDataset.csv`

Both files come from [BeleRicks11/Instagram_Fake_Account_Detection](https://github.com/BeleRicks11/Instagram_Fake_Account_Detection), which is distributed under the GNU General Public License (GPL). The files are included here for reproducibility; retain the upstream license and attribution when reusing them.

After merging and de-duplicating rows on the shared schema, the training set contains 2,270 profiles: 1,173 real and 1,097 fake.

### Model Features

| Feature | Description |
| --- | --- |
| `profile_pic` | `1` when the account has a profile picture |
| `username_digit_ratio` | Digits in the username divided by username length |
| `full_name_words` | Number of words in the full name (capped at 20 by the API) |
| `bio_length` | Bio length in characters (capped at 150) |
| `external_url` | `1` when the bio contains a link |
| `verified` | `1` when the account is verified |
| `business` | `1` when the account is a business account |
| `posts` | Number of posts |
| `followers` | Number of followers |
| `following` | Number of accounts followed |

The API derives `username_digit_ratio`, `full_name_words` and `bio_length` from the submitted username, full name and bio; the remaining seven values come directly from the form.

## Model and Evaluation

`ai-model/train.py` compares Random Forest, HistGradientBoosting and calibrated HistGradientBoosting models on a stratified 80/20 holdout split, then refits the selected model on all rows. Selection favors ROC AUC, then accuracy, then lower Brier score. `HistGradientBoosting` was selected.

| Metric | Holdout | 5-fold CV |
| --- | --- | --- |
| Accuracy | 0.9868 | 0.9758 |
| Precision | 0.9863 | - |
| Recall | 0.9863 | - |
| F1 | 0.9863 | 0.9748 |
| ROC AUC | 0.9994 | 0.9968 |
| Brier score | 0.0075 | 0.0201 |
| Log loss | 0.0307 | - |

Holdout confusion matrix: `[[232, 3], [3, 216]]`. Full metrics, permutation importance and environment versions are stored in `ai-model/model_metrics.json`. `followers` and `following` dominate permutation importance on this dataset.

## Prerequisites

- Node.js 18 or newer and npm
- Python 3.10 or newer with pip
- MySQL 8 server running locally or reachable over the network

## Setup

### 1. Database

The backend creates the database (`fake_profile_db` by default) and the `profile_checks` table automatically on startup using the credentials in `backend/.env`.

To initialize manually instead:

```bash
mysql -u root -p < database/schema.sql
```

### 2. Python Model Dependencies

From the project root:

```bash
pip install -r ai-model/requirements.txt
python ai-model/predict.py --check
```

`--check` loads `ai-model/model.pkl` and prints model metadata as JSON. If Python is not on `PATH`, set `PYTHON_PATH` in `backend/.env` to the full interpreter path (for example a virtualenv's `Scripts\python.exe` on Windows).

### 3. Backend

```bash
cd backend
npm install
cp .env.example .env
```

On PowerShell use `Copy-Item .env.example .env`. Edit `backend/.env`:

```env
PORT=5000
CLIENT_ORIGIN=http://localhost:3000,http://127.0.0.1:3000

DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=fake_profile_db

ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change-this-password
JWT_SECRET=replace-with-a-long-random-string
JWT_EXPIRES_IN=8h

PYTHON_PATH=
```

Optional variables: `MODEL_START_TIMEOUT_MS` (default `90000`), `MODEL_REQUEST_TIMEOUT_MS` (default `20000`), `OMP_NUM_THREADS` (default `2`, passed to Python to avoid thread oversubscription on Windows).

Start the API:

```bash
npm start
```

For auto-restart during development use `npm run dev`. The startup log reports MySQL status, AI model status and the listening URL (`http://localhost:5000`).

### 4. Frontend

In a second terminal:

```bash
cd frontend
npm install
npm start
```

The development server runs at `http://localhost:3000` and calls `http://localhost:5000/api` by default. To point it elsewhere, create `frontend/.env`:

```env
REACT_APP_API_URL=http://localhost:5000/api
```

### 5. Production Build

```bash
cd frontend
npm run build
```

Restart the backend. Express detects `frontend/build` and serves the SPA, so the whole app is available at `http://localhost:5000`. In production the frontend calls the relative `/api` path unless `REACT_APP_API_URL` is set at build time.

## Using the App

- Analyzer: `http://localhost:3000/` (dev) or `http://localhost:5000/` (production build). Fill in profile metrics, optionally load an example, and submit.
- Admin login: `/admin-login`, using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `backend/.env`.
- Admin dashboard: `/admin`, showing statistics and saved checks. History requires the JWT stored in `localStorage`.

## API Reference

All responses are JSON. Errors use the shape `{ "success": false, "error": "message" }`. JSON bodies are limited to 100 KB.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | None | API status, database connectivity and model metadata |
| `POST` | `/api/admin/login` | None | Exchange admin credentials for a JWT (max 10 attempts per 15 minutes per IP) |
| `POST` | `/api/predict` | None | Validate profile input, run the model, save the check and return the result |
| `GET` | `/api/history` | Bearer token | Paginated history with optional `search` and `prediction` filters |
| `DELETE` | `/api/history/:id` | Bearer token | Delete a saved profile check |

### `POST /api/predict`

```json
{
  "username": "priti.creates",
  "full_name": "Priti Sharma",
  "bio": "Product designer and travel photographer based in Mumbai.",
  "followers": 2400,
  "following": 310,
  "posts": 86,
  "profile_pic": true,
  "external_url": true,
  "verified": false,
  "business": true
}
```

Validation rules:

- `username` is required, 1-30 characters from letters, numbers, dots and underscores; a leading `@` is stripped.
- `full_name` is optional and at most 100 characters.
- `bio` is optional and at most 500 characters; `bio_length` is capped at 150.
- `followers` is a required whole number from 0 to 2,000,000,000.
- `following` and `posts` are required whole numbers from 0 to 100,000,000.
- `profile_pic` defaults to `true`; `external_url`, `verified` and `business` default to `false`.

Example response:

```json
{
  "success": true,
  "data": {
    "id": 12,
    "username": "priti.creates",
    "features": {
      "profile_pic": true,
      "username_digit_ratio": 0,
      "full_name_words": 2,
      "bio_length": 57,
      "external_url": true,
      "verified": false,
      "business": true,
      "posts": 86,
      "followers": 2400,
      "following": 310
    },
    "prediction": "Real Profile",
    "is_fake": false,
    "fake_probability": 0.0004,
    "confidence": 99.96,
    "risk_level": "Low",
    "reasons": [
      { "type": "positive", "text": "..." }
    ],
    "created_at": "2026-12-29T12:00:00.000Z",
    "saved": true
  }
}
```

If the database is unavailable, the prediction is still returned with `"saved": false` and `"id": null`. If the model service is down the endpoint responds with `503`.

### `GET /api/history`

Query parameters: `limit` (1-200, default 50), `offset` (default 0), `search` (username substring), `prediction` (`fake` or `real`). Response contains `items`, `pagination` (`limit`, `offset`, `total`) and `stats` (`total`, `fake`, `real`, `avg_fake_probability`) computed across all saved checks.

## AI Model CLI

```bash
python ai-model/predict.py --check
python ai-model/predict.py '{"profile_pic":1,"username_digit_ratio":0.2,"full_name_words":0,"bio_length":0,"external_url":0,"verified":0,"business":0,"posts":2,"followers":42,"following":3200}'
```

The script also accepts JSON on stdin. With `--serve` it runs in JSON-lines server mode, which the backend launches as a persistent subprocess and reuses across requests. Retrain with:

```bash
python ai-model/train.py
```

This rewrites `ai-model/model.pkl` and `ai-model/model_metrics.json`.

## Tests

```bash
cd frontend && CI=true npm test -- --watchAll=false
cd frontend && npm run build
```

Backend scripts are defined (`npm test` runs `node --test`), though no automated backend test files are included yet.

## Limitations

- Predictions are statistical estimates based only on public profile metrics. Treat them as a screening aid, not proof that an account is fake.
- The model learns patterns from its training datasets; accuracy on newly emerging fake-account styles or different regions may be lower.
- The application does not log in to Instagram or scrape profiles. Users enter figures manually.
- `followers` and `following` dominate the current model's feature importance, so inaccurate counts will strongly affect the result.
- Login rate limiting is in-memory per server process and resets on restart.
- Default admin credentials must be replaced in `backend/.env` before exposing the app; never commit `.env`.

## Team

- **Priti Ahire** - Full-Stack Developer | AI/ML Enthusiast
- **Vaibhavi**
