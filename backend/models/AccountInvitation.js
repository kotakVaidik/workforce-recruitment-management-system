import mongoose from "mongoose";

const accountInvitationSchema = new mongoose.Schema(
    {
        email: { type: String, required: true, lowercase: true, trim: true },
        role: {
            type: String,
            required: true,
            enum: ["super_admin", "hr_manager", "employee", "department_manager"],
        },
        tokenHash: { type: String, required: true, unique: true },
        invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        managerDepartment: { type: mongoose.Schema.Types.ObjectId, ref: "Department" },
        employee: {
            employeeId: String,
            department: { type: mongoose.Schema.Types.ObjectId, ref: "Department" },
            designation: String,
            employmentType: {
                type: String,
                enum: ["Full-time", "Part-time", "Contract", "Internship"],
            },
            joiningDate: Date,
        },
        expiresAt: { type: Date, required: true },
        usedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

accountInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const AccountInvitation = mongoose.model("AccountInvitation", accountInvitationSchema);
export default AccountInvitation;
