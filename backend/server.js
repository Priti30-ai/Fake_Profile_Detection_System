const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

const cors = require("cors");
const express = require("express");
const jwt = require("jsonwebtoken");

const {
  DB_NAME,
  closeDatabase,
  getPool,
  initDatabase,
  isReady: isDatabaseReady
} = require("./db");
const predictor = require("./predictor");

const app = express();

const PORT = Number(process.env.PORT || 5000);
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@example.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me";
const JWT_SECRET = process.env.JWT_SECRET || "dev-only-change-this-secret";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
  console.warn(
    "Admin credentials are using defaults. Configure ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env."
  );
}
if (!process.env.JWT_SECRET) {
  console.warn("JWT_SECRET is not set. Configure a long random value in backend/.env.");
}

const allowedOrigins = (
  process.env.CLIENT_ORIGIN ||
  `http://localhost:3000,http://127.0.0.1:3000,http://localhost:${PORT},http://127.0.0.1:${PORT}`
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const isSameOrigin = (origin, host) => {
  if (!origin || !host) {
    return false;
  }
  try {
    return new URL(origin).host.toLowerCase() === String(host).toLowerCase();
  } catch (error) {
    return false;
  }
};

app.disable("x-powered-by");
app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    const normalizedOrigin = typeof origin === "string" ? origin.replace(/\/+$/, "") : "";
    const host = req.get("host");
    if (
      !origin ||
      allowedOrigins.includes("*") ||
      allowedOrigins.includes(normalizedOrigin) ||
      isSameOrigin(origin, host)
    ) {
      return callback(null, { origin: true });
    }
    return callback(new Error("Origin is not allowed by CORS"));
  })
);
app.use(express.json({ limit: "100kb" }));

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

const digest = (value) => crypto.createHash("sha256").update(String(value)).digest();

const safeEqual = (left, right) => {
  const leftDigest = digest(left);
  const rightDigest = digest(right);
  return crypto.timingSafeEqual(leftDigest, rightDigest);
};

const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

const loginRateLimiter = (req, res, next) => {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return next();
  }
  entry.count += 1;
  if (entry.count > LOGIN_MAX_ATTEMPTS) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    res.set("Retry-After", String(retryAfter));
    return res.status(429).json({
      success: false,
      error: "Too many login attempts. Please try again later."
    });
  }
  return next();
};

const requireAdmin = (req, res, next) => {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ success: false, error: "Authentication required" });
  }
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (error) {
    return res
      .status(401)
      .json({ success: false, error: "Session expired or token is invalid" });
  }
};

const USERNAME_PATTERN = /^[A-Za-z0-9._]{1,30}$/;

const parseInteger = (value, label, { min = 0, max = 1000000000 } = {}) => {
  if (value === "" || value === null || value === undefined) {
    throw new ValidationError(`${label} is required`);
  }
  const number = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(number) || !Number.isInteger(number)) {
    throw new ValidationError(`${label} must be a whole number`);
  }
  if (number < min || number > max) {
    throw new ValidationError(`${label} must be between ${min} and ${max}`);
  }
  return number;
};

const parseBoolean = (value, label, defaultValue) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number" && (value === 1 || value === 0)) {
    return value === 1;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off"].includes(normalized)) return false;
  }
  throw new ValidationError(`${label} must be true or false`);
};

const parseProfileInput = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Request body must be a JSON object");
  }

  const rawUsername = typeof body.username === "string" ? body.username.trim() : "";
  const username = rawUsername.replace(/^@/, "");
  if (!username) {
    throw new ValidationError("username is required");
  }
  if (!USERNAME_PATTERN.test(username)) {
    throw new ValidationError(
      "username must be 1-30 characters using letters, numbers, dots or underscores"
    );
  }

  if (body.full_name !== undefined && body.full_name !== null && typeof body.full_name !== "string") {
    throw new ValidationError("full_name must be a string");
  }
  const fullName = (body.full_name || "").trim();
  if (fullName.length > 100) {
    throw new ValidationError("full_name must be 100 characters or fewer");
  }

  if (body.bio !== undefined && body.bio !== null && typeof body.bio !== "string") {
    throw new ValidationError("bio must be a string");
  }
  const bio = (body.bio || "").trim();
  if (bio.length > 500) {
    throw new ValidationError("bio must be 500 characters or fewer");
  }

  const followers = parseInteger(body.followers, "followers", { max: 2000000000 });
  const following = parseInteger(body.following, "following", { max: 100000000 });
  const posts = parseInteger(body.posts, "posts", { max: 100000000 });

  const profilePicture = parseBoolean(body.profile_pic, "profile_pic", true);
  const externalUrl = parseBoolean(body.external_url, "external_url", false);
  const verified = parseBoolean(body.verified, "verified", false);
  const business = parseBoolean(body.business, "business", false);

  const digitCount = (username.match(/\d/g) || []).length;
  const usernameDigitRatio = Number((digitCount / username.length).toFixed(4));
  const fullNameWords = fullName ? Math.min(fullName.split(/\s+/).length, 20) : 0;
  const bioLength = Math.min(bio.length, 150);

  return {
    username,
    features: {
      profile_pic: profilePicture ? 1 : 0,
      username_digit_ratio: usernameDigitRatio,
      full_name_words: fullNameWords,
      bio_length: bioLength,
      external_url: externalUrl ? 1 : 0,
      verified: verified ? 1 : 0,
      business: business ? 1 : 0,
      posts,
      followers,
      following
    }
  };
};

const normalizeReasons = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }
  return [];
};

const formatRecord = (row) => ({
  id: row.id,
  username: row.username,
  features: {
    profile_pic: Boolean(row.profile_pic),
    username_digit_ratio: Number(row.username_digit_ratio),
    full_name_words: Number(row.full_name_words),
    bio_length: Number(row.bio_length),
    external_url: Boolean(row.external_url),
    verified: Boolean(row.verified),
    business: Boolean(row.business),
    posts: Number(row.posts_count),
    followers: Number(row.followers_count),
    following: Number(row.following_count)
  },
  prediction: row.prediction,
  is_fake: Boolean(row.is_fake),
  fake_probability: Number(row.fake_probability),
  confidence: Number(row.confidence),
  risk_level: row.risk_level,
  reasons: normalizeReasons(row.reasons),
  created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at
});

app.get(
  "/api/health",
  asyncHandler(async (req, res) => {
    let database = "disconnected";
    if (isDatabaseReady()) {
      try {
        await getPool().query("SELECT 1");
        database = "connected";
      } catch (error) {
        database = "disconnected";
      }
    }
    res.json({
      status: "ok",
      database,
      model: predictor.getInfo(),
      timestamp: new Date().toISOString()
    });
  })
);

app.post(
  "/api/admin/login",
  loginRateLimiter,
  (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const emailMatches = safeEqual(email.toLowerCase(), ADMIN_EMAIL.toLowerCase());
    const passwordMatches = safeEqual(password, ADMIN_PASSWORD);
    if (!emailMatches || !passwordMatches) {
      return res.status(401).json({ success: false, error: "Invalid email or password" });
    }
    loginAttempts.delete(req.ip || "unknown");
    const token = jwt.sign(
      { role: "admin", email: ADMIN_EMAIL },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );
    return res.json({ success: true, token, admin: { email: ADMIN_EMAIL } });
  }
);

app.post(
  "/api/predict",
  asyncHandler(async (req, res) => {
    const { username, features } = parseProfileInput(req.body);

    let result;
    try {
      result = await predictor.predict(features);
    } catch (error) {
      console.error("Prediction failed:", error.message);
      return res.status(503).json({
        success: false,
        error:
          "Prediction service is unavailable. Make sure the Python AI model dependencies are installed."
      });
    }

    if (
      !result ||
      typeof result.fake_probability !== "number" ||
      typeof result.prediction !== "string"
    ) {
      return res.status(502).json({ success: false, error: "Invalid response from model" });
    }

    let id = null;
    let saved = false;
    try {
      const pool = getPool();
      const [insertResult] = await pool.execute(
        `INSERT INTO profile_checks (
          username, profile_pic, username_digit_ratio, full_name_words, bio_length,
          external_url, verified, business, posts_count, followers_count, following_count,
          is_fake, prediction, fake_probability, confidence, risk_level, reasons
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          username,
          features.profile_pic,
          features.username_digit_ratio,
          features.full_name_words,
          features.bio_length,
          features.external_url,
          features.verified,
          features.business,
          features.posts,
          features.followers,
          features.following,
          result.is_fake ? 1 : 0,
          result.prediction,
          result.fake_probability,
          result.confidence,
          result.risk_level,
          JSON.stringify(result.reasons || [])
        ]
      );
      id = insertResult.insertId;
      saved = true;
    } catch (error) {
      console.error("Could not save profile check:", error.message);
    }

    return res.json({
      success: true,
      data: {
        id,
        username,
        features: {
          profile_pic: Boolean(features.profile_pic),
          username_digit_ratio: features.username_digit_ratio,
          full_name_words: features.full_name_words,
          bio_length: features.bio_length,
          external_url: Boolean(features.external_url),
          verified: Boolean(features.verified),
          business: Boolean(features.business),
          posts: features.posts,
          followers: features.followers,
          following: features.following
        },
        prediction: result.prediction,
        is_fake: Boolean(result.is_fake),
        fake_probability: result.fake_probability,
        confidence: result.confidence,
        risk_level: result.risk_level,
        reasons: result.reasons,
        created_at: new Date().toISOString(),
        saved
      }
    });
  })
);

app.get(
  "/api/history",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pool = getPool();
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 200)
      : 50;
    const requestedOffset = Number(req.query.offset);
    const offset =
      Number.isInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
    const search =
      typeof req.query.search === "string" ? req.query.search.trim().slice(0, 60) : "";
    const predictionFilter = ["fake", "real"].includes(req.query.prediction)
      ? req.query.prediction
      : "";

    const conditions = [];
    const params = [];
    if (search) {
      conditions.push("username LIKE ?");
      params.push(`%${search}%`);
    }
    if (predictionFilter) {
      conditions.push("is_fake = ?");
      params.push(predictionFilter === "fake" ? 1 : 0);
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM profile_checks ${whereClause}`,
      params
    );
    const [rows] = await pool.query(
      `SELECT * FROM profile_checks ${whereClause} ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    const [[statsRow]] = await pool.query(
      `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(is_fake = 1), 0) AS fake,
        COALESCE(SUM(is_fake = 0), 0) AS real_count,
        COALESCE(AVG(fake_probability), 0) AS avg_fake_probability
      FROM profile_checks`
    );

    const total = Number(countRow.total);
    const stats = {
      total: Number(statsRow.total),
      fake: Number(statsRow.fake),
      real: Number(statsRow.real_count),
      avg_fake_probability: Number(statsRow.avg_fake_probability)
    };

    res.json({
      success: true,
      items: rows.map(formatRecord),
      pagination: { limit, offset, total },
      stats
    });
  })
);

app.delete(
  "/api/history/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: "Invalid record id" });
    }
    const [result] = await getPool().execute(
      "DELETE FROM profile_checks WHERE id = ?",
      [id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: "Record not found" });
    }
    return res.json({ success: true });
  })
);

app.use("/api", (req, res) => {
  res.status(404).json({ success: false, error: "API route not found" });
});

const buildDir = path.join(__dirname, "..", "frontend", "build");
if (fs.existsSync(path.join(buildDir, "index.html"))) {
  app.use(express.static(buildDir));
  app.use((req, res, next) => {
    if (req.method === "GET") {
      return res.sendFile(path.join(buildDir, "index.html"));
    }
    return next();
  });
}

app.use((req, res) => {
  res.status(404).json({ success: false, error: "Not found" });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).json({ success: false, error: "Invalid JSON body" });
  }
  if (error.message === "Origin is not allowed by CORS") {
    return res.status(403).json({ success: false, error: "Origin is not allowed" });
  }
  const status = error.statusCode || 500;
  if (status >= 500) {
    console.error("Request failed:", error);
  }
  return res.status(status).json({
    success: false,
    error: status >= 500 ? "Internal server error" : error.message
  });
});

async function startServer() {
  try {
    await initDatabase();
    console.log(`MySQL connected (${DB_NAME})`);
  } catch (error) {
    console.error(`Database unavailable: ${error.message}`);
    console.error(
      "Check DB_HOST, DB_USER, DB_PASSWORD and DB_NAME in backend/.env, and make sure MySQL is running."
    );
  }

  try {
    const info = await predictor.start();
    console.log(
      `AI model ready: ${info.type || "model"} (accuracy ${info.test_accuracy ?? "unknown"})`
    );
  } catch (error) {
    console.error(`AI model unavailable: ${error.message}`);
    console.error(
      "Install Python dependencies from ai-model/requirements.txt or set PYTHON_PATH in backend/.env."
    );
  }

  const server = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const shutdown = async () => {
    predictor.stop();
    try {
      await closeDatabase();
    } catch (error) {
      console.error("Error while closing database:", error.message);
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (require.main === module) {
  startServer();
}

module.exports = app;
