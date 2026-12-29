const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const PROJECT_ROOT = path.join(__dirname, "..");
const SCRIPT_PATH = path.join(PROJECT_ROOT, "ai-model", "predict.py");
const START_TIMEOUT_MS = Number(process.env.MODEL_START_TIMEOUT_MS || 90000);
const REQUEST_TIMEOUT_MS = Number(process.env.MODEL_REQUEST_TIMEOUT_MS || 20000);

function pythonCandidates() {
  const candidates = [];
  if (process.env.PYTHON_PATH) {
    candidates.push(process.env.PYTHON_PATH);
  }
  const venvPaths =
    process.platform === "win32"
      ? [
          path.join(PROJECT_ROOT, ".venv", "Scripts", "python.exe"),
          path.join(PROJECT_ROOT, "ai-model", ".venv", "Scripts", "python.exe")
        ]
      : [
          path.join(PROJECT_ROOT, ".venv", "bin", "python"),
          path.join(PROJECT_ROOT, "ai-model", ".venv", "bin", "python")
        ];
  for (const venvPath of venvPaths) {
    if (fs.existsSync(venvPath)) {
      candidates.push(venvPath);
    }
  }
  if (process.platform === "win32") {
    candidates.push("python", "py");
  } else {
    candidates.push("python3", "python");
  }
  return [...new Set(candidates)];
}

class PythonPredictor {
  constructor() {
    this.proc = null;
    this.reader = null;
    this.ready = false;
    this.starting = null;
    this.nextId = 1;
    this.pending = new Map();
    this.modelInfo = null;
    this.stderrTail = [];
    this.lastError = null;
  }

  isReady() {
    return Boolean(this.ready && this.proc && !this.proc.killed);
  }

  getInfo() {
    return { ready: this.isReady(), ...(this.modelInfo || {}) };
  }

  start() {
    if (this.isReady()) {
      return Promise.resolve(this.modelInfo || {});
    }
    if (!this.starting) {
      this.starting = this._startBest().finally(() => {
        this.starting = null;
      });
    }
    return this.starting;
  }

  async _startBest() {
    const errors = [];
    for (const binary of pythonCandidates()) {
      try {
        const info = await this._spawnAndWait(binary);
        this.modelInfo = info;
        this.lastError = null;
        return info;
      } catch (error) {
        errors.push(`${binary}: ${error.message}`);
        this._cleanup();
      }
    }
    this.lastError = `Could not start the Python predictor. Tried: ${errors.join(" | ")}`;
    throw new Error(this.lastError);
  }

  _spawnAndWait(binary) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;

      const settleReject = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      };

      const settleResolve = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };

      let proc;
      try {
        proc = spawn(binary, [SCRIPT_PATH, "--serve"], {
          cwd: PROJECT_ROOT,
          stdio: ["pipe", "pipe", "pipe"],
          env: {
            ...process.env,
            PYTHONIOENCODING: "utf-8",
            PYTHONUNBUFFERED: "1",
            OMP_NUM_THREADS: process.env.OMP_NUM_THREADS || "2"
          },
          windowsHide: true
        });
      } catch (error) {
        settleReject(error);
        return;
      }

      this.proc = proc;
      this.stderrTail = [];

      timer = setTimeout(() => {
        settleReject(new Error("model startup timed out"));
      }, START_TIMEOUT_MS);

      const reader = readline.createInterface({ input: proc.stdout });
      this.reader = reader;

      reader.on("line", (line) => {
        if (this.proc !== proc) return;
        const trimmed = line.trim();
        if (!trimmed) return;
        let message;
        try {
          message = JSON.parse(trimmed);
        } catch (error) {
          return;
        }
        if (!settled && message.ready) {
          this.ready = true;
          settleResolve(message.model || {});
          return;
        }
        if (settled) {
          this._handleResponse(message);
        }
      });

      proc.stderr.on("data", (chunk) => {
        if (this.proc !== proc) return;
        this.stderrTail.push(chunk.toString());
        if (this.stderrTail.length > 20) {
          this.stderrTail.shift();
        }
      });

      proc.on("error", (error) => {
        if (this.proc !== proc) return;
        if (!settled) {
          settleReject(error);
        } else {
          this._handleExit(error);
        }
      });

      proc.on("exit", (code, signal) => {
        if (this.proc !== proc) return;
        const error = new Error(
          `Python predictor stopped (code ${code}, signal ${signal || "none"})`
        );
        if (!settled) {
          settleReject(error);
        } else {
          this._handleExit(error);
        }
      });
    });
  }

  _handleResponse(message) {
    if (message.id === undefined || message.id === null) return;
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.ok) {
      entry.resolve(message.result);
    } else {
      entry.reject(new Error(message.error || "Prediction failed"));
    }
  }

  _handleExit(error) {
    this.ready = false;
    this.modelInfo = null;
    const details = this.stderrTail.join("").trim();
    const message = details ? `${error.message}: ${details.slice(-600)}` : error.message;
    this.lastError = message;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(message));
    }
    this.pending.clear();
    this._cleanup();
  }

  _cleanup() {
    this.ready = false;
    this.modelInfo = null;
    if (this.reader) {
      try {
        this.reader.close();
      } catch (error) {
        this.reader = null;
      }
      this.reader = null;
    }
    if (this.proc) {
      try {
        this.proc.kill();
      } catch (error) {
        this.proc = null;
      }
      this.proc = null;
    }
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(this.lastError || "Predictor is restarting"));
    }
    this.pending.clear();
  }

  async predict(features) {
    if (!this.isReady()) {
      await this.start();
    }
    if (!this.proc || !this.proc.stdin.writable) {
      throw new Error("Python predictor is not writable");
    }
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Prediction request timed out"));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(`${JSON.stringify({ id, features })}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  stop() {
    this._cleanup();
  }
}

module.exports = new PythonPredictor();
