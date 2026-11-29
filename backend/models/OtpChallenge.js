import mongoose from "mongoose";

const otpChallengeSchema = new mongoose.Schema(
    {
        challengeId: { type: String, required: true, unique: true, index: true },
        email: { type: String, required: true, lowercase: true, trim: true, index: true },
        purpose: {
            type: String,
            required: true,
            enum: ["registration", "login", "password_reset"],
        },
        otpHash: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        resendAvailableAt: { type: Date, required: true },
        attempts: { type: Number, default: 0, min: 0, max: 5 },
        verified: { type: Boolean, default: false },
        registration: {
            firstName: String,
            lastName: String,
            passwordHash: String,
            role: {
                type: String,
                enum: ["candidate", "employee", "department_manager", "hr_manager", "super_admin"],
            },
            invitationId: { type: mongoose.Schema.Types.ObjectId, ref: "AccountInvitation" },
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
        },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        resetTokenHash: String,
    },
    { timestamps: true }
);

otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const OtpChallenge = mongoose.model("OtpChallenge", otpChallengeSchema);
export default OtpChallenge;
