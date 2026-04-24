const express = require("express");
const serverless = require("serverless-http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const cors = require("cors");

const app = express();
const router = express.Router();

// ─────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────
const JWT_SECRET = process.env.JWT_SECRET || "middleware_experiment_secret_2024";
const MONGO_URI = process.env.MONGO_URI || "";

// ─────────────────────────────────────────────
// IN-MEMORY LOG STORE (for demo dashboard)
// ─────────────────────────────────────────────
const requestLogs = [];
const MAX_LOGS = 50;

function addLog(entry) {
  requestLogs.unshift({ ...entry, id: Date.now() });
  if (requestLogs.length > MAX_LOGS) requestLogs.pop();
}

// ─────────────────────────────────────────────
// MONGOOSE MODEL (optional — only if MONGO_URI)
// ─────────────────────────────────────────────
let LogModel = null;
let dbConnected = false;

async function connectDB() {
  if (!MONGO_URI || dbConnected) return;
  try {
    await mongoose.connect(MONGO_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      serverSelectionTimeoutMS: 3000,
    });
    dbConnected = true;

    const LogSchema = new mongoose.Schema({
      method:     String,
      path:       String,
      statusCode: Number,
      duration:   Number,
      ip:         String,
      userAgent:  String,
      authenticated: Boolean,
      timestamp:  { type: Date, default: Date.now },
    });
    LogModel = mongoose.models.Log || mongoose.model("Log", LogSchema);
    console.log("✅ MongoDB connected");
  } catch (err) {
    console.warn("⚠️  MongoDB unavailable – using in-memory logs only:", err.message);
  }
}
connectDB();

// ─────────────────────────────────────────────
// MIDDLEWARE 1 — REQUEST LOGGER
// ─────────────────────────────────────────────
function requestLogger(req, res, next) {
  const start = Date.now();
  const timestamp = new Date().toISOString();

  // Capture original end to hook into response
  const originalEnd = res.end.bind(res);
  res.end = function (...args) {
    const duration = Date.now() - start;
    const logEntry = {
      timestamp,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
      ip: req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown",
      userAgent: req.headers["user-agent"] || "unknown",
      authenticated: !!req.user,
    };

    // Console log (visible in Netlify function logs)
    console.log(
      `[${logEntry.timestamp}] ${logEntry.method} ${logEntry.path} → ${logEntry.statusCode} (${logEntry.duration})`
    );

    // In-memory store
    addLog(logEntry);

    // Persist to MongoDB if available
    if (LogModel) {
      LogModel.create({ ...logEntry, duration: duration }).catch(() => {});
    }

    return originalEnd(...args);
  };

  next();
}

// ─────────────────────────────────────────────
// MIDDLEWARE 2 — JWT AUTHENTICATION
// ─────────────────────────────────────────────
function authenticate(req, res, next) {
  const authHeader = req.headers["authorization"];

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      error: "Unauthorized",
      message: "Missing or malformed Authorization header. Expected: Bearer <token>",
      hint: "Call POST /api/login to get a token",
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    const isExpired = err.name === "TokenExpiredError";
    return res.status(401).json({
      success: false,
      error: isExpired ? "TokenExpired" : "InvalidToken",
      message: isExpired
        ? "Token has expired. Please login again."
        : "Invalid token signature.",
    });
  }
}

// ─────────────────────────────────────────────
// MIDDLEWARE 3 — ROLE AUTHORIZATION
// ─────────────────────────────────────────────
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: "Not authenticated" });
    }
    if (roles.length && !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: "Forbidden",
        message: `Access denied. Required role: ${roles.join(" or ")}. Your role: ${req.user.role}`,
      });
    }
    next();
  };
}

// ─────────────────────────────────────────────
// MIDDLEWARE 4 — RATE LIMITER (simple in-memory)
// ─────────────────────────────────────────────
const requestCounts = new Map();
function rateLimiter(limit = 20, windowMs = 60000) {
  return (req, res, next) => {
    const ip = req.headers["x-forwarded-for"] || "unknown";
    const now = Date.now();
    const entry = requestCounts.get(ip) || { count: 0, resetAt: now + windowMs };

    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + windowMs;
    }
    entry.count++;
    requestCounts.set(ip, entry);

    res.setHeader("X-RateLimit-Limit", limit);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, limit - entry.count));

    if (entry.count > limit) {
      return res.status(429).json({
        success: false,
        error: "TooManyRequests",
        message: `Rate limit exceeded. Max ${limit} requests per minute.`,
        retryAfter: Math.ceil((entry.resetAt - now) / 1000),
      });
    }
    next();
  };
}

// ─────────────────────────────────────────────
// GLOBAL MIDDLEWARE APPLICATION (ORDER MATTERS)
// ─────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(requestLogger);       // 1st — log everything
app.use(rateLimiter(20));     // 2nd — rate limit

// ─────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────

// --- PUBLIC ROUTES ---

// Health check / public
router.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Express Middleware Experiment API",
    version: "1.0.0",
    endpoints: {
      public:    ["GET /api/", "GET /api/health", "POST /api/login"],
      protected: ["GET /api/profile", "GET /api/dashboard"],
      admin:     ["GET /api/admin", "DELETE /api/admin/logs"],
      demo:      ["GET /api/logs", "GET /api/middleware-chain", "GET /api/error-demo"],
    },
  });
});

router.get("/health", (req, res) => {
  res.json({
    success: true,
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime().toFixed(2) + "s",
    database: dbConnected ? "MongoDB connected" : "In-memory only",
    middlewareStack: [
      "✅ CORS",
      "✅ JSON Parser",
      "✅ Request Logger",
      "✅ Rate Limiter",
    ],
  });
});

// Login — returns JWT
router.post("/login", (req, res) => {
  const { username, password } = req.body || {};

  const users = {
    student:  { password: "student123", role: "student",  name: "Student User"  },
    examiner: { password: "exam2024",   role: "examiner", name: "Examiner"      },
    admin:    { password: "admin@123",  role: "admin",    name: "Administrator" },
  };

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      error: "BadRequest",
      message: "username and password are required in request body",
    });
  }

  const user = users[username];
  if (!user || user.password !== password) {
    return res.status(401).json({
      success: false,
      error: "InvalidCredentials",
      message: "Invalid username or password",
      hint: "Try: student/student123, examiner/exam2024, or admin/admin@123",
    });
  }

  const token = jwt.sign(
    { username, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: "2h" }
  );

  res.json({
    success: true,
    message: `Welcome, ${user.name}!`,
    token,
    expiresIn: "2 hours",
    user: { username, role: user.role, name: user.name },
  });
});

// --- PROTECTED ROUTES ---

router.get("/profile", authenticate, (req, res) => {
  res.json({
    success: true,
    message: "Protected route accessed successfully",
    user: req.user,
    accessedAt: new Date().toISOString(),
    middlewarePassed: ["requestLogger", "rateLimiter", "authenticate ✅"],
  });
});

router.get("/dashboard", authenticate, (req, res) => {
  res.json({
    success: true,
    message: "Dashboard data — requires valid JWT",
    user: req.user,
    stats: {
      totalLogs:     requestLogs.length,
      recentRequest: requestLogs[0] || null,
      dbStatus:      dbConnected ? "connected" : "in-memory",
    },
  });
});

// --- ADMIN ROUTES (role-based) ---

router.get("/admin", authenticate, authorize("admin"), (req, res) => {
  res.json({
    success: true,
    message: "Admin panel — role:admin required",
    data: {
      totalRequests: requestLogs.length,
      logs: requestLogs.slice(0, 10),
    },
  });
});

router.delete("/admin/logs", authenticate, authorize("admin"), (req, res) => {
  const deleted = requestLogs.length;
  requestLogs.length = 0;
  res.json({ success: true, message: `Cleared ${deleted} log entries` });
});

// --- DEMO / EXPERIMENT ROUTES ---

// View in-memory logs (for dashboard)
router.get("/logs", (req, res) => {
  res.json({
    success: true,
    count: requestLogs.length,
    logs: requestLogs.slice(0, 20),
  });
});

// Visualise middleware chain
router.get("/middleware-chain", (req, res) => {
  res.json({
    success: true,
    message: "This request passed through the full middleware chain",
    chain: [
      { step: 1, name: "CORS",           status: "passed", description: "Cross-origin headers applied" },
      { step: 2, name: "JSON Parser",    status: "passed", description: "Body parsed as JSON" },
      { step: 3, name: "requestLogger",  status: "passed", description: `Logged at ${new Date().toISOString()}` },
      { step: 4, name: "rateLimiter",    status: "passed", description: "Under rate limit" },
      { step: 5, name: "Route Handler",  status: "passed", description: "Response generated" },
    ],
  });
});

// Intentional error demo
router.get("/error-demo", (req, res, next) => {
  const type = req.query.type || "generic";
  if (type === "crash") {
    throw new Error("Simulated server crash — caught by error middleware!");
  }
  if (type === "async") {
    return next(new Error("Simulated async error — passed via next(err)!"));
  }
  res.json({ success: true, message: "No error triggered. Use ?type=crash or ?type=async" });
});

// 404 for unknown routes under /api
router.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "NotFound",
    message: `Route ${req.method} ${req.path} not found`,
  });
});

// ─────────────────────────────────────────────
// ERROR-HANDLING MIDDLEWARE (must have 4 params)
// ─────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  console.error(`[ERROR] ${err.message}`);
  addLog({
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.path,
    statusCode: 500,
    duration: "N/A",
    ip: req.headers["x-forwarded-for"] || "unknown",
    userAgent: req.headers["user-agent"] || "unknown",
    authenticated: !!req.user,
    error: err.message,
  });

  res.status(err.status || 500).json({
    success: false,
    error: "InternalServerError",
    message: err.message || "Something went wrong",
    stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
  });
}

app.use("/api", router);
app.use(errorHandler);

module.exports.handler = serverless(app);
