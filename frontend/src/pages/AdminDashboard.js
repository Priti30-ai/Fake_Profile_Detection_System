import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./AdminDashboard.css";
import { apiRequest, clearToken, getToken } from "../api";

const EMPTY_STATS = { total: 0, fake: 0, real: 0, avg_fake_probability: 0 };

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Unknown";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

function AdminDashboard() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const requestRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    clearToken();
    navigate("/admin-login", { replace: true });
  }, [navigate]);

  const loadHistory = useCallback(async () => {
    const token = getToken();
    if (!token) {
      redirectToLogin();
      return;
    }
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("limit", "100");
      if (search.trim()) params.set("search", search.trim());
      if (filter) params.set("prediction", filter);
      const data = await apiRequest(`/history?${params.toString()}`, { token });
      if (requestId !== requestRef.current) return;
      setItems(Array.isArray(data.items) ? data.items : []);
      setStats(data.stats || EMPTY_STATS);
      setTotal(data.pagination?.total || 0);
    } catch (requestError) {
      if (requestId !== requestRef.current) return;
      if (requestError.status === 401) {
        redirectToLogin();
        return;
      }
      setError(requestError.message);
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
      }
    }
  }, [search, filter, redirectToLogin]);

  useEffect(() => {
    if (!getToken()) {
      navigate("/admin-login", { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadHistory();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadHistory, refreshKey]);

  const handleLogout = () => {
    clearToken();
    navigate("/admin-login", { replace: true });
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete the profile check for @${item.username}?`)) {
      return;
    }
    setDeletingId(item.id);
    setError("");
    try {
      await apiRequest(`/history/${item.id}`, { method: "DELETE", token: getToken() });
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      if (requestError.status === 401) {
        redirectToLogin();
        return;
      }
      setError(requestError.message);
    } finally {
      setDeletingId(null);
    }
  };

  const fakeRate = stats.total ? Math.round((stats.fake / stats.total) * 100) : 0;
  const avgFakeProbability = Math.round((stats.avg_fake_probability || 0) * 100);

  return (
    <div className="app-shell">
      <header className="navbar">
        <button type="button" className="brand" onClick={() => navigate("/")}>
          <span className="brand-mark" aria-hidden="true">
            FP
          </span>
          <span>Fake Profile Detection</span>
        </button>
        <div className="navbar-actions">
          <button type="button" className="ghost-btn" onClick={() => navigate("/")}>
            Analyzer
          </button>
          <button type="button" className="ghost-btn" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className="dashboard-main">
        <section className="dashboard-head">
          <div>
            <p className="eyebrow">Admin console</p>
            <h1>Profile check history</h1>
            <p className="card-subtitle">
              Review recent predictions, monitor detection trends and remove old records.
            </p>
          </div>
          <button
            type="button"
            className="primary-btn compact"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </section>

        <section className="stats-grid" aria-label="Summary statistics">
          <article className="stat-card">
            <span>Total checks</span>
            <strong>{formatNumber(stats.total)}</strong>
            <small>Avg fake score {avgFakeProbability}%</small>
          </article>
          <article className="stat-card stat-fake">
            <span>Fake profiles</span>
            <strong>{formatNumber(stats.fake)}</strong>
            <small>{fakeRate}% of all checks</small>
          </article>
          <article className="stat-card stat-real">
            <span>Real profiles</span>
            <strong>{formatNumber(stats.real)}</strong>
            <small>{100 - fakeRate}% of all checks</small>
          </article>
          <article className="stat-card">
            <span>Fake rate</span>
            <strong>{fakeRate}%</strong>
            <small>Across all saved checks</small>
          </article>
        </section>

        <section className="history-card">
          <div className="toolbar">
            <div className="search-wrap">
              <label htmlFor="history-search" className="sr-only">
                Search by username
              </label>
              <input
                id="history-search"
                type="search"
                placeholder="Search username..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="history-filter" className="sr-only">
                Filter by prediction
              </label>
              <select
                id="history-filter"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="">All results</option>
                <option value="fake">Fake profiles</option>
                <option value="real">Real profiles</option>
              </select>
            </div>
            <span className="result-count">
              {loading && items.length === 0
                ? "Loading..."
                : `Showing ${items.length} of ${total} matching checks`}
            </span>
          </div>

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="empty-state">Loading profile checks...</div>
          ) : items.length === 0 ? (
            <div className="empty-state">
              No checks found. Run an analysis from the analyzer page or adjust your filters.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Profile</th>
                    <th>Activity</th>
                    <th>Signals</th>
                    <th>Verdict</th>
                    <th>Fake probability</th>
                    <th>Checked</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const probability = Math.round((item.fake_probability || 0) * 100);
                    const features = item.features || {};
                    const signals = [];
                    if (features.verified) signals.push("Verified");
                    if (features.business) signals.push("Business");
                    if (features.external_url) signals.push("Link");
                    if (features.profile_pic === false) signals.push("No photo");
                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="profile-cell">
                            <strong>@{item.username}</strong>
                            <span>
                              {features.full_name_words || 0} name word(s) &middot;{" "}
                              {features.bio_length || 0} char bio
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="activity-cell">
                            <span>{formatNumber(features.posts)} posts</span>
                            <span>
                              {formatNumber(features.followers)} followers &middot;{" "}
                              {formatNumber(features.following)} following
                            </span>
                          </div>
                        </td>
                        <td>
                          {signals.length > 0 ? (
                            <div className="signal-tags">
                              {signals.map((signal) => (
                                <span key={signal} className="mini-tag">
                                  {signal}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="muted">None</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`verdict-badge ${item.is_fake ? "fake" : "real"}`}
                          >
                            {item.prediction}
                          </span>
                          <span
                            className={`risk-pill risk-${String(item.risk_level || "").toLowerCase()}`}
                          >
                            {item.risk_level} risk
                          </span>
                        </td>
                        <td>
                          <div className="prob-cell">
                            <strong>{probability}%</strong>
                            <div className="mini-track">
                              <div
                                className={`mini-fill ${item.is_fake ? "fake" : "real"}`}
                                style={{ width: `${Math.min(Math.max(probability, 2), 100)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="date-cell">{formatDate(item.created_at)}</td>
                        <td>
                          <button
                            type="button"
                            className="delete-btn"
                            onClick={() => handleDelete(item)}
                            disabled={deletingId === item.id}
                          >
                            {deletingId === item.id ? "Deleting..." : "Delete"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <p>Admin data is stored in MySQL and only visible with a valid admin session.</p>
      </footer>
    </div>
  );
}

export default AdminDashboard;
