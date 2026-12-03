import http from "node:http";
import path from "node:path";
import { existsSync } from "node:fs";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import connectDB from "./config/db.js";
import { initChatSocket } from "./sockets/chatSocket.js";
import authRoutes from "./routes/authRoutes.js";
import jobRoutes from "./routes/jobRoutes.js";
import candidateRoutes from "./routes/candidateRoutes.js";
import applicationRoutes from "./routes/applicationRoutes.js";
import interviewRoutes from "./routes/interviewRoutes.js";
import departmentRoutes from "./routes/departmentRoutes.js";
import employeeRoutes from "./routes/employeeRoutes.js";
import attendanceRoutes from "./routes/attendanceRoutes.js";
import leaveRoutes from "./routes/leaveRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import taskRoutes from "./routes/taskRoutes.js";
import meetingRoutes from "./routes/meetingRoutes.js";

dotenv.config();

const app = express();

app.use(helmet());

const rawClientUrls = (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);

const allowedClientOrigins = new Set();
for (const rawUrl of rawClientUrls) {
    try {
        const parsed = new URL(rawUrl);
        allowedClientOrigins.add(parsed.origin);
        if (
            process.env.NODE_ENV !== "production" &&
            ["localhost", "127.0.0.1"].includes(parsed.hostname)
        ) {
            const alternateHostname = parsed.hostname === "localhost"
                ? "127.0.0.1"
                : "localhost";
            const port = parsed.port ? `:${parsed.port}` : "";
            allowedClientOrigins.add(`${parsed.protocol}//${alternateHostname}${port}`);
        }
    } catch {
        // Ignore malformed URL entries
    }
}

const isVercelProjectOrigin = (origin) =>
    /^https:\/\/workforce-recruitment-management-[a-z0-9-]+\.vercel\.app$/i.test(origin);

const isOriginAllowed = (origin) =>
    !origin || allowedClientOrigins.has(origin) || isVercelProjectOrigin(origin);

app.use(cors({
    origin(origin, callback) {
        if (isOriginAllowed(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true,
}));

//Body parsind middleware 
app.use(express.json({limit:"10kb"}));
app.use(express.urlencoded({extended: true}));
app.use(cookieParser());



app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        status: "Server is healthy",
        timestamp: new Date().toISOString(),
    });
});

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "production" ? 600 : 1000,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many API requests. Please wait before trying again.",
    },
});

const authenticationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many authentication attempts. Please wait before trying again.",
    },
});

app.use("/api", apiLimiter);
app.use("/api/auth/login", authenticationLimiter);
app.use("/api/auth/register", authenticationLimiter);
app.use("/api/auth/register-invited", authenticationLimiter);
app.use("/api/auth/verify-otp", authenticationLimiter);
app.use("/api/auth/resend-otp", authenticationLimiter);
app.use("/api/auth/forgot-password", authenticationLimiter);
app.use("/api/auth/reset-password", authenticationLimiter);

// Authentication routes
app.use("/api/auth",authRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/candidates", candidateRoutes);
app.use("/api/applications", applicationRoutes);
app.use("/api/interviews", interviewRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/leaves", leaveRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/meetings", meetingRoutes);

// Welcome route
app.get("/",(req,res) => {
    res.status(200).json({
        success: true,
        message: "Recruitment and Workforce Managment API IS running!",
    });
});

const frontendDist = path.resolve(process.cwd(), "../frontend/dist");
if (process.env.NODE_ENV === "production" && existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.use((req, res, next) => {
        if (
            req.method === "GET" &&
            !req.path.startsWith("/api") &&
            req.accepts("html")
        ) {
            return res.sendFile(path.join(frontendDist, "index.html"));
        }
        return next();
    });
}

app.use((err, req,res,next) => {
    console.error(err);
    res.status(err.status || 500).json({
        success: false,
        message: err.status ? err.message : (
            process.env.NODE_ENV === "production"
                ? "Internal server error"
                : err.message
        ),
        errors: err.errors || [],
    });
});


// 404 handler
app.use((req,res) => {
    res.status(404).json({
        success: false,
        message: "API route not found",
    });
});


// Start server 
const PORT = process.env.PORT || 5000;
const httpServer = http.createServer(app);
const io = initChatSocket(httpServer, isOriginAllowed);
app.set("io", io);

const startServer = async() => {
try{
    await connectDB();
    httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);

});
} catch(error)
{
    console.error("Server startup failed:",error.message);
    process.exit(1);

}
};
startServer();