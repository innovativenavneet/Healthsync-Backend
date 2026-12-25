const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");
const http = require("http");
require("dotenv").config({ path: "./config/.env" });

const connectDB = async () => {
  try {
    if (!process.env.MONGO_URI) {
      console.error("❌ MONGO_URI environment variable is not set");
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI);
  } catch (err) {
    console.error("❌ MongoDB connection error:", err.message);
    process.exit(1);
  }
};
// calling mongodb funtion
connectDB();

const patientRoutes = require("./routes/patientRoutes");
const transcribeRoutes = require("./routes/transcribeRoutes");
const mailerRoutes = require("./routes/mailerRoutes");
const authRoutes = require("./routes/authRoutes");
const consultationRoutes = require("./routes/consultationRoutes");
const { attachPatientStatus } = require("./sockets/patientStatus");
const app = express();
// here work needed so that can be added protection
const defaultAllowedOrigins = [
  "https://healthsync-frontend-nine.vercel.app",
  "https://healthsync-backend-2qcw.onrender.com",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
];
const configuredOrigins = (process.env.CLIENT_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const allowedOrigins = [
  ...new Set([...defaultAllowedOrigins, ...configuredOrigins]),
];

const corsOptions = {
  origin: (origin, callback) => {
    const normalizedOrigin = origin?.replace(/\/+$/, "");
    if (!origin || allowedOrigins.includes(normalizedOrigin)) {
      callback(null, true);
      return;
    }
    console.warn(
      `Origin not allowed by CORS: ${origin}. Allowed origins: ${allowedOrigins.join(", ")}`
    );
    callback(null, false);
  },
  credentials: true,
  allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
};

// CORS configuration for production
app.use(cors(corsOptions));
app.use(cookieParser());

app.use(express.json());
app.use("/uploads", express.static("uploads"));

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({ status: "OK", message: "HealthSync Backend is running" });
});

// Routes
app.use("/api/patients", patientRoutes);
app.use("/api/transcribe", transcribeRoutes);
app.use("/api/mail", mailerRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/consultations", consultationRoutes);

const PORT = process.env.PORT || 5000;
const httpServer = http.createServer(app);
const io = attachPatientStatus(httpServer, corsOptions);
app.set("io", io);
httpServer.listen(PORT, () => console.log(`Server running on port ${PORT}`));
