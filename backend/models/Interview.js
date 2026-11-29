import mongoose from "mongoose";

const interviewSchema = new mongoose.Schema({
    application: { type: mongoose.Schema.Types.ObjectId, ref: "Application", required: true, index: true },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: "Candidate", required: true, index: true },
    job: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true, index: true },
    scheduledAt: { type: Date, required: true, index: true },
    durationMinutes: { type: Number, min: 15, max: 480, default: 60 },
    mode: { type: String, enum: ["In-person", "Phone", "Video"], required: true },
    meetingLink: { type: String, trim: true },
    location: { type: String, trim: true },
    interviewers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    status: { type: String, enum: ["Scheduled", "Completed", "Cancelled", "Rescheduled"], default: "Scheduled", index: true },
    feedback: { type: String, trim: true, maxlength: 5000 },
    result: { type: String, enum: ["Pending", "Pass", "Fail", "Hold"], default: "Pending" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

export default mongoose.model("Interview", interviewSchema);
