import mongoose from "mongoose";

const meetingSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 150 },
    agenda: { type: String, trim: true, maxlength: 3000, default: "" },
    startAt: { type: Date, required: true, index: true },
    endAt: {
        type: Date,
        required: true,
        validate: {
            validator(value) {
                return !this.startAt || value > this.startAt;
            },
            message: "Meeting end time must be after its start time",
        },
    },
    mode: { type: String, enum: ["In-person", "Phone", "Video"], required: true },
    meetingLink: { type: String, trim: true },
    location: { type: String, trim: true, maxlength: 250 },
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: "User", index: true }],
    status: { type: String, enum: ["Scheduled", "Completed", "Cancelled"], default: "Scheduled", index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
}, { timestamps: true });

meetingSchema.index({ participants: 1, startAt: 1 });

export default mongoose.model("Meeting", meetingSchema);
