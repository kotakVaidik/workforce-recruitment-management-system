import mongoose from "mongoose";

const candidateSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    phone: { type: String, trim: true, maxlength: 20 },
    address: { type: String, trim: true, maxlength: 300 },
    dateOfBirth: { type: Date },
    gender: { type: String, enum: ["Male", "Female", "Other", "Prefer not to say"] },
    education: [{
        institution: { type: String, trim: true },
        degree: { type: String, trim: true },
        fieldOfStudy: { type: String, trim: true },
        startYear: { type: Number, min: 1900, max: 2100 },
        endYear: { type: Number, min: 1900, max: 2100 },
    }],
    skills: [{ type: String, trim: true }],
    experience: [{
        company: { type: String, trim: true },
        position: { type: String, trim: true },
        startDate: { type: Date },
        endDate: { type: Date },
        isCurrent: { type: Boolean, default: false },
        description: { type: String, trim: true },
    }],
    resumeUrl: { type: String, trim: true },
    portfolioUrl: { type: String, trim: true },
}, { timestamps: true });

candidateSchema.index({ skills: 1 });

export default mongoose.model("Candidate", candidateSchema);
