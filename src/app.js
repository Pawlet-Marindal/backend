const express = require("express");
const cors = require("cors");
require("dotenv").config();

const authRoutes = require("./routes/auth");
const productRoutes = require("./routes/product");
const transactionRoutes = require("./routes/transaction");
const dashboardRoutes = require("./routes/dashboard");
const analyticsRoutes = require("./routes/analytics");
const aiRoutes = require("./routes/ai");
const settingsRoutes = require("./routes/settings");
const notificationRoutes = require("./routes/notification");
const userRoutes = require("./routes/user");
const { notFound, errorHandler } = require("./middleware/errorHandler");

const app = express();

// Middleware CORS
const DEFAULT_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5000",
  "https://pawlet-preview.netlify.app",
  "https://pawlet-marindal.vercel.app",
  "https://ai-service-wine.vercel.app"];
const envOrigins = process.env.CLIENT_URL
  ? String(process.env.CLIENT_URL).split(",").map((s) => s.trim()).filter(Boolean)
  : [];
const ALLOWED_ORIGINS = [...new Set([...envOrigins, ...DEFAULT_ORIGINS])];

app.use(
  cors({
    origin: ALLOWED_ORIGINS,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "X-Requested-With"],
    optionsSuccessStatus: 204,
  })
);

// Middleware JSON (5mb untuk mendukung upload avatar base64 hingga 2 MB)
app.use(express.json({ limit: "5mb" }));

// Middleware URL encoded
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/api/v1/health", (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Pawlet API berjalan baik.",
    data: {
      status: "OK",
      environment: process.env.NODE_ENV,
    },
  });
});

// Routes API v1
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/products", productRoutes);
app.use("/api/v1/transactions", transactionRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/ai", aiRoutes);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/users", userRoutes);

// Route tidak ditemukan + error handler global (harus paling akhir)
app.use(notFound);
app.use(errorHandler);

module.exports = app;

