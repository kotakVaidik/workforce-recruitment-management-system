import mongoose from "mongoose";

const taskUpdateSchema = new mongoose.Schema({
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: {
        type: String,
        enum: ["To Do", "In Progress", "Under Review", "Completed"],
        required: true,
    },
    progress: { type: Number, min: 0, max: 100, required: true },
    message: { type: String, trim: true, maxlength: 1000, default: "" },
}, { timestamps: true });

const taskSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true, index: true },
    priority: { type: String, enum: ["Low", "Medium", "High", "Urgent"], default: "Medium" },
    status: {
        type: String,
        enum: ["To Do", "In Progress", "Under Review", "Completed"],
        default: "To Do",
        index: true,
    },
    startDate: { type: Date, required: true },
    dueDate: {
        type: Date,
        required: true,
        validate: {
            validator(value) {
                return !this.startDate || value >= this.startDate;
            },
            message: "Due date cannot be before the start date",
        },
        index: true,
    },
    completionDate: { type: Date, default: null },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    reviewFeedback: { type: String, trim: true, maxlength: 1000, default: "" },
    updates: { type: [taskUpdateSchema], default: [] },
}, { timestamps: true });

taskSchema.index({ assignedTo: 1, status: 1, dueDate: 1 });
taskSchema.index({ department: 1, status: 1, dueDate: 1 });

export default mongoose.model("Task", taskSchema);
