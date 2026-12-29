import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./App.css";
import { apiRequest } from "./api";

const EMPTY_FORM = {
  username: "",
  full_name: "",
  bio: "",
  followers: "",
  following: "",
  posts: "",
  profile_pic: true,
  external_url: false,
  verified: false,
  business: false
};

const EXAMPLES = {
  real: {
    username: "priti.creates",
    full_name: "Priti Sharma",
    bio: "Product designer and travel photographer based in Mumbai.",
    followers: "2400",
    following: "310",
    posts: "86",
    profile_pic: true,
    external_url: true,
    verified: false,
    business: true
  },
  fake: {
    username: "lucky_win_9988",
    full_name: "",
    bio: "",
    followers: "42",
    following: "3200",
    posts: "2",
    profile_pic: false,
    external_url: false,
    verified: false,
    business: false
  }
};

const TRAITS = [
  { name: "profile_pic", label: "Profile picture", hint: "Account has a profile photo" },
  { name: "external_url", label: "External link", hint: "Bio contains a website link" },
  { name: "verified", label: "Verified badge", hint: "Blue verification badge is visible" },
  { name: "business", label: "Business account", hint: "Professional or brand account" }
];

const TAG_LABELS = { risk: "Risk", positive: "Positive", neutral: "Info" };

function Toggle({ name, label, hint, checked, onChange }) {
  return (
    <label className={`toggle ${checked ? "toggle-on" : ""}`}>
      <input type="checkbox" name={name} checked={checked} onChange={onChange} />
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
      <span className="toggle-text">
        <span className="toggle-label">{label}</span>
        <span className="toggle-hint">{hint}</span>
      </span>
    </label>
  );
}

function ResultPanel({ result }) {
  const probability = Math.round((result.fake_probability || 0) * 100);
  const verdictClass = result.is_fake ? "fake" : "real";
  return (
    <section className={`result-panel ${verdictClass}`} aria-live="polite">
      <div className="result-head">
        <div>
          <p className="eyebrow">Analysis for @{result.username}</p>
          <h2>{result.is_fake ? "Likely Fake Profile" : "Likely Real Profile"}</h2>
          <p className="result-sub">
            The model is {result.confidence}% confident in this classification.
          </p>
        </div>
        <span className={`verdict-badge ${verdictClass}`}>{result.prediction}</span>
      </div>

      <div className="probability-block">
        <div className="probability-labels">
          <span>Fake probability</span>
          <strong>{probability}%</strong>
        </div>
        <div className="probability-track" role="img" aria-label={`${probability}% fake probability`}>
          <div
            className={`probability-fill ${verdictClass}`}
            style={{ width: `${Math.min(Math.max(probability, 2), 100)}%` }}
          />
        </div>
        <div className="probability-foot">
          <span>
            Risk level: <strong>{result.risk_level}</strong>
          </span>
          <span>
            Model confidence: <strong>{result.confidence}%</strong>
          </span>
        </div>
      </div>

      {Array.isArray(result.reasons) && result.reasons.length > 0 && (
        <div className="signals">
          <h3>What influenced this result</h3>
          <ul>
            {result.reasons.map((reason, index) => (
              <li key={`${reason.type}-${index}`} className={`signal ${reason.type}`}>
                <span className="signal-tag">{TAG_LABELS[reason.type] || TAG_LABELS.neutral}</span>
                <span>{reason.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.saved === false && (
        <p className="inline-warning">
          The prediction was generated but could not be stored in the database.
        </p>
      )}

      <p className="disclaimer">
        This is a statistical estimate based on publicly visible profile metrics. Use it as a
        screening signal, not as proof that an account is fake.
      </p>
    </section>
  );
}

function validateForm(form) {
  const errors = {};
  const username = form.username.trim().replace(/^@/, "");
  if (!username) {
    errors.username = "Enter an Instagram username.";
  } else if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) {
    errors.username = "Use 1-30 letters, numbers, dots or underscores.";
  }

  const limits = { followers: 2000000000, following: 100000000, posts: 100000000 };
  for (const field of Object.keys(limits)) {
    const raw = String(form[field]).trim();
    if (raw === "") {
      errors[field] = "Required";
    } else if (!/^\d+$/.test(raw)) {
      errors[field] = "Whole number only";
    } else if (Number(raw) > limits[field]) {
      errors[field] = "Value is too large";
    }
  }
  return errors;
}

function App() {
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [modelInfo, setModelInfo] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest("/health")
      .then((data) => {
        if (active && data?.model?.ready) {
          setModelInfo(data.model);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value
    }));
    if (errors[name]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[name];
        return next;
      });
    }
  };

  const applyExample = (kind) => {
    setForm(EXAMPLES[kind]);
    setErrors({});
    setError("");
    setResult(null);
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setError("");
    setResult(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = validateForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setLoading(true);
    setError("");
    setResult(null);

    try {
      const payload = {
        username: form.username.trim().replace(/^@/, ""),
        full_name: form.full_name,
        bio: form.bio,
        followers: Number(form.followers),
        following: Number(form.following),
        posts: Number(form.posts),
        profile_pic: form.profile_pic,
        external_url: form.external_url,
        verified: form.verified,
        business: form.business
      };
      const response = await apiRequest("/predict", { method: "POST", body: payload });
      setResult(response.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  const accuracyLabel = modelInfo?.test_accuracy
    ? `${(modelInfo.test_accuracy * 100).toFixed(1)}%`
    : "ML-powered";

  return (
    <div className="app-shell">
      <header className="navbar">
        <button type="button" className="brand" onClick={() => navigate("/")}>
          <span className="brand-mark" aria-hidden="true">
            FP
          </span>
          <span>Fake Profile Detection</span>
        </button>
        <button type="button" className="ghost-btn" onClick={() => navigate("/admin-login")}>
          Admin
        </button>
      </header>

      <main className="main">
        <section className="hero">
          <p className="eyebrow">Instagram profile analyzer</p>
          <h1>Spot fake profiles before they waste your trust.</h1>
          <p className="hero-copy">
            Enter the public metrics shown on an Instagram profile. The model scores the account
            and explains the signals behind its decision.
          </p>
          <div className="hero-badges">
            <span className="hero-badge">{accuracyLabel} test accuracy</span>
            <span className="hero-badge">Explainable risk signals</span>
            <span className="hero-badge">No Instagram login needed</span>
          </div>
        </section>

        <div className="workspace">
          <section className="card form-card">
            <div className="card-head">
              <div>
                <h2>Profile details</h2>
                <p className="card-subtitle">Copy the numbers from the profile and submit.</p>
              </div>
              <div className="example-buttons">
                <button type="button" className="chip" onClick={() => applyExample("real")}>
                  Real example
                </button>
                <button type="button" className="chip chip-fake" onClick={() => applyExample("fake")}>
                  Fake example
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} noValidate>
              <fieldset className="field-group">
                <legend>Identity</legend>
                <div className="field">
                  <label htmlFor="username">Instagram username</label>
                  <div className={`input-wrap ${errors.username ? "has-error" : ""}`}>
                    <span className="input-prefix">@</span>
                    <input
                      id="username"
                      name="username"
                      type="text"
                      maxLength={30}
                      autoComplete="off"
                      placeholder="username"
                      value={form.username}
                      onChange={handleChange}
                      aria-invalid={Boolean(errors.username)}
                      aria-describedby={errors.username ? "username-error" : undefined}
                    />
                  </div>
                  {errors.username && (
                    <p id="username-error" className="field-error">
                      {errors.username}
                    </p>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="full_name">
                    Full name <span className="optional">as shown on profile</span>
                  </label>
                  <input
                    id="full_name"
                    name="full_name"
                    type="text"
                    maxLength={100}
                    placeholder="e.g. Priya Patel"
                    value={form.full_name}
                    onChange={handleChange}
                  />
                </div>

                <div className="field">
                  <label htmlFor="bio">
                    Bio <span className="optional">up to 150 characters</span>
                  </label>
                  <textarea
                    id="bio"
                    name="bio"
                    rows={2}
                    maxLength={150}
                    placeholder="Paste the profile bio text"
                    value={form.bio}
                    onChange={handleChange}
                  />
                </div>
              </fieldset>

              <fieldset className="field-group">
                <legend>Activity</legend>
                <div className="field-grid">
                  {[
                    ["followers", "Followers", "12,400"],
                    ["following", "Following", "480"],
                    ["posts", "Posts", "86"]
                  ].map(([name, label, placeholder]) => (
                    <div className="field" key={name}>
                      <label htmlFor={name}>{label}</label>
                      <input
                        id={name}
                        name={name}
                        type="text"
                        inputMode="numeric"
                        placeholder={placeholder}
                        value={form[name]}
                        onChange={handleChange}
                        aria-invalid={Boolean(errors[name])}
                        aria-describedby={errors[name] ? `${name}-error` : undefined}
                      />
                      {errors[name] && (
                        <p id={`${name}-error`} className="field-error">
                          {errors[name]}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </fieldset>

              <fieldset className="field-group">
                <legend>Account traits</legend>
                <div className="toggle-grid">
                  {TRAITS.map((trait) => (
                    <Toggle
                      key={trait.name}
                      name={trait.name}
                      label={trait.label}
                      hint={trait.hint}
                      checked={form[trait.name]}
                      onChange={handleChange}
                    />
                  ))}
                </div>
              </fieldset>

              {error && (
                <div className="alert error" role="alert">
                  {error}
                </div>
              )}

              <div className="form-actions">
                <button type="submit" className="primary-btn" disabled={loading}>
                  {loading && <span className="spinner" aria-hidden="true" />}
                  {loading ? "Analyzing profile..." : "Analyze profile"}
                </button>
                <button type="button" className="secondary-btn" onClick={resetForm} disabled={loading}>
                  Reset
                </button>
              </div>
            </form>
          </section>

          <aside className="side-column" aria-live="polite">
            {result ? (
              <ResultPanel result={result} />
            ) : (
              <section className="result-panel placeholder">
                <p className="eyebrow">How it works</p>
                <h2>Three quick steps</h2>
                <ol className="steps">
                  <li>
                    <strong>Read the public profile.</strong> Note followers, following, posts,
                    name, bio and visible account traits.
                  </li>
                  <li>
                    <strong>We derive model features.</strong> Username digits, name words and bio
                    length are computed automatically.
                  </li>
                  <li>
                    <strong>Get a transparent verdict.</strong> Review the fake probability, risk
                    level and the signals that shaped the result.
                  </li>
                </ol>
                <div className="mini-stats">
                  <div>
                    <strong>{accuracyLabel}</strong>
                    <span>Held-out test accuracy</span>
                  </div>
                  <div>
                    <strong>{modelInfo?.samples ? modelInfo.samples.toLocaleString() : "2,270"}</strong>
                    <span>Labeled profiles used</span>
                  </div>
                  <div>
                    <strong>10</strong>
                    <span>Behavioral features</span>
                  </div>
                </div>
              </section>
            )}
          </aside>
        </div>
      </main>

      <footer className="site-footer">
        <p>
          Fake Profile Detection System &middot; Machine learning screening aid for Instagram
          profiles. Results are probabilistic and should be verified manually.
        </p>
      </footer>
    </div>
  );
}

export default App;
