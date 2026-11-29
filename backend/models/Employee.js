import mongoose from "mongoose";

const employeeSchema = new mongoose.Schema({
    employeeId: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true, index: true },
    designation: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, maxlength: 20 },
    address: { type: String, trim: true, maxlength: 300 },
    dateOfBirth: { type: Date },
    joiningDate: { type: Date, required: true, default: Date.now },
    employmentType: { type: String, enum: ["Full-time", "Part-time", "Contract", "Internship"], required: true },
    salary: { type: Number, min: 0 },
    employmentStatus: { type: String, enum: ["Active", "Inactive", "On Leave", "Terminated"], default: "Active", index: true },
}, { timestamps: true });

export default mongoose.model("Employee", employeeSchema);
