import mongoose from "mongoose";

const leaveSchema = new mongoose.Schema({
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    leaveType: { type: String, enum: ["Casual", "Sick", "Earned", "Maternity", "Paternity", "Unpaid"], required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 2000 },
    leaveDays: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ["Pending", "Approved", "Rejected", "Cancelled"], default: "Pending", index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewComment: { type: String, trim: true, maxlength: 2000 },
}, { timestamps: true });

leaveSchema.index({ employee: 1, startDate: 1, endDate: 1 });

export default mongoose.model("Leave", leaveSchema);
