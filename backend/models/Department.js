import mongoose from "mongoose";

const departmentSchema = new mongoose.Schema({
    name: { type: String, required: true, unique: true, trim: true, index: true },
    description: { type: String, trim: true, maxlength: 3000 },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
}, { timestamps: true });

departmentSchema.index(
    { manager: 1 },
    { unique: true, partialFilterExpression: { manager: { $type: "objectId" } } }
);

export default mongoose.model("Department", departmentSchema);
