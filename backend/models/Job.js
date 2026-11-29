import mongoose from "mongoose";

const jobSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 150, index: true },
    description: { type: String, required: true, trim: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true, index: true },
    location: { type: String, required: true, trim: true, index: true },
    employmentType: {
        type: String,
        enum: ["Full-time", "Part-time", "Contract", "Internship", "Temporary"],
        required: true,
    },
    experienceRequired: { type: Number, min: 0, default: 0 },
    salary: {
        min: { type: Number, min: 0 },
        max: { type: Number, min: 0 },
        currency: { type: String, default: "INR", uppercase: true },
    },
    requiredSkills: [{ type: String, trim: true }],
    vacancies: { type: Number, required: true, min: 1, default: 1 },
    applicationDeadline: { type: Date, required: true },
    status: { type: String, enum: ["Open", "Closed", "Draft"], default: "Draft", index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
}, { timestamps: true });

jobSchema.index({ title: "text", description: "text", location: "text" });

export default mongoose.model("Job", jobSchema);
