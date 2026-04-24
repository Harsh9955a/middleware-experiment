# Express Middleware Experiment
### Logging & Authentication in Node.js

> **Live demo deployed on Netlify** — Interactive dashboard for examiner review.

---

## 🎯 Aim
Implement Express middleware for logging and authentication in Node.js applications.

## ⚙️ Middleware Stack (Execution Order)

| # | Middleware | Type | Purpose |
|---|-----------|------|---------|
| 1 | CORS | Built-in | Cross-origin headers |
| 2 | JSON Parser | Built-in | Parse `req.body` |
| 3 | `requestLogger` | **Custom** | Log method/path/status/duration to console + DB |
| 4 | `rateLimiter` | **Custom** | 20 req/min per IP, returns 429 |
| 5 | `authenticate` | **Custom** | JWT verification, attaches `req.user` |
| 6 | `authorize(role)` | **Custom** | Role-based route guard |
| 7 | `errorHandler` | **Custom** | 4-param catch-all, returns 500 JSON |

---

## 🚀 Deploy to Netlify (Step-by-Step)

### Option A — Netlify CLI (Recommended)

```bash
# 1. Install dependencies
npm install

# 2. Install Netlify CLI globally
npm install -g netlify-cli

# 3. Login to Netlify
netlify login

# 4. Deploy (creates a new site)
netlify deploy --prod
```

### Option B — GitHub + Netlify UI

1. Push this folder to a **GitHub repository**
2. Go to [app.netlify.com](https://app.netlify.com) → **Add new site** → **Import from Git**
3. Select your repo
4. Set build settings:
   - **Build command:** *(leave empty)*
   - **Publish directory:** `public`
5. Click **Deploy site**
6. (Optional) Add environment variables in Site Settings → Environment Variables

### Environment Variables (Optional)

| Variable | Description | Default |
|----------|-------------|---------|
| `JWT_SECRET` | Secret key for signing JWT tokens | `middleware_experiment_secret_2024` |
| `MONGO_URI` | MongoDB Atlas connection string | In-memory only |

---

## 📡 API Endpoints

### Public
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/` | API info + endpoint list |
| GET | `/api/health` | Health check, uptime, DB status |
| POST | `/api/login` | Get JWT token |
| GET | `/api/middleware-chain` | Visualise chain |
| GET | `/api/logs` | View recent request logs |

### Protected (requires JWT)
| Method | Endpoint | Roles |
|--------|----------|-------|
| GET | `/api/profile` | Any authenticated |
| GET | `/api/dashboard` | Any authenticated |
| GET | `/api/admin` | `admin` only |
| DELETE | `/api/admin/logs` | `admin` only |

### Error Demo
| URL | Behaviour |
|-----|-----------|
| `/api/error-demo?type=crash` | Throws synchronous error → 500 |
| `/api/error-demo?type=async` | next(err) → error handler |
| `/api/nonexistent` | 404 Not Found |

---

## 🔑 Demo Credentials

| Username | Password | Role |
|----------|----------|------|
| `student` | `student123` | student |
| `examiner` | `exam2024` | examiner |
| `admin` | `admin@123` | admin |

---

## 📁 Project Structure

```
middleware-experiment/
├── netlify.toml                  ← Netlify configuration + redirects
├── package.json
├── public/
│   └── index.html               ← Interactive frontend dashboard
└── netlify/
    └── functions/
        └── api.js               ← Express app (all middleware + routes)
```

---

## 💻 Software Requirements
- Node.js 18+
- Express.js 4
- jsonwebtoken
- mongoose (optional, for MongoDB)
- serverless-http (Netlify adapter)

## 🖥 Hardware Requirements
- 4 GB RAM
- Dual-core processor
