import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import "../App.css";
import { apiRequest, setToken } from "../api";

function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your admin email and password.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/admin/login", {
        method: "POST",
        body: { email: email.trim(), password }
      });
      if (!data?.token) {
        throw new Error("Login response did not include a token.");
      }
      setToken(data.token);
      navigate("/admin", { replace: true });
    } catch (requestError) {
      setError(
        requestError.status === 401
          ? "Invalid email or password."
          : requestError.message
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="navbar">
        <button type="button" className="brand" onClick={() => navigate("/")}>
          <span className="brand-mark" aria-hidden="true">
            FP
          </span>
          <span>Fake Profile Detection</span>
        </button>
        <button type="button" className="ghost-btn" onClick={() => navigate("/")}>
          Back to analyzer
        </button>
      </header>

      <main className="auth-main">
        <section className="auth-card">
          <p className="eyebrow">Admin access</p>
          <h1>Sign in to review checks</h1>
          <p className="card-subtitle">
            Use the admin credentials configured in <code>backend/.env</code>.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="admin-email">Email</label>
              <input
                id="admin-email"
                type="email"
                autoComplete="username"
                placeholder="admin@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="admin-password">Password</label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>

            {error && (
              <div className="alert error" role="alert">
                {error}
              </div>
            )}

            <button type="submit" className="primary-btn full-width" disabled={loading}>
              {loading && <span className="spinner" aria-hidden="true" />}
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}

export default AdminLogin;
