import mongoose from "mongoose";

const applicationSchema = new mongoose.Schema({
    job: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true, index: true },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: "Candidate", required: true, index: true },
    applicant: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: {
        type: String,
        enum: ["Applied", "Under Review", "Shortlisted", "Rejected", "Selected", "Withdrawn"],
        default: "Applied",
        index: true,
    },
    coverLetter: { type: String, trim: true, maxlength: 5000 },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    notes: { type: String, trim: true, maxlength: 3000 },
}, { timestamps: true });

applicationSchema.index({ job: 1, applicant: 1 }, { unique: true });

export default mongoose.model("Application", applicationSchema);
