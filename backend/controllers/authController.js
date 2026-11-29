import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { z } from "zod";
import User from "../models/User.js";
import OtpChallenge from "../models/OtpChallenge.js";
import AccountInvitation from "../models/AccountInvitation.js";
import Employee from "../models/Employee.js";
import Department from "../models/Department.js";
import {
    generateOtp,
    hashOtp,
    generateChallengeId,
    generateResetToken,
} from "../utils/otp.js";
import {
    sendOtpEmail,
    sendPasswordChangedEmail,
    sendAccountInvitation,
} from "../services/emailService.js";
import { normalizeRole } from "../middleware/roleMiddleware.js";

// 1. Registration Validation

const registerSchema = z.object({
    firstName: z.string().trim().min(1,"First name is required"),
    lastName: z.string().trim().min(1,"Last Name is required"),
    email: z.string().trim().toLowerCase().pipe(z.email({error: "Enter a valid email"})),

    password: z.string().min(8,"Password must be at least 8 characters").max(72, "Password must be 72 characters or fewer"),
});

//  2.Login Validation

const loginSchema = z.object({
    email: z.string().trim().toLowerCase().pipe(z.email({error:"Enter a valid email"})),
    password: z.string().min(1,"Password is required"),
    portal: z.enum(["admin", "hr", "employee", "manager", "candidate"]).optional(),
});

const changePasswordSchema = z.object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z.string()
        .min(8, "New password must be at least 8 characters")
        .max(72, "New password must be 72 characters or fewer"),
});

const statusSchema = z.object({
    isActive: z.boolean({
        error: "isActive must be true or false",
    }),
});

// 3. Genrate JWT Token

const generateToken = (userId) => {
    return jwt.sign(
        {id: userId},
        process.env.JWT_SECRET,
        {expiresIn: process.env.JWT_EXPIRES_IN || "1d"}
    );
};

const otpSchema = z.object({
    challengeId: z.string().min(1),
    otp: z.string().regex(/^\d{6}$/),
});

const resendSchema = z.object({
    challengeId: z.string().min(1),
});

const forgotSchema = z.object({
    email: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email" })),
});

const resetPasswordSchema = z.object({
    resetToken: z.string().min(32),
    newPassword: z.string().min(8).max(72),
});

const invitedRegistrationSchema = registerSchema.extend({
    invitationToken: z.string().min(32).max(256),
});

const invitationSchema = z.object({
    email: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email" })),
    role: z.enum(["super_admin", "hr_manager", "employee", "department_manager"]),
    employeeId: z.string().trim().min(1).max(50).optional(),
    department: z.string().optional(),
    designation: z.string().trim().min(1).optional(),
    employmentType: z.enum(["Full-time", "Part-time", "Contract", "Internship"]).optional(),
    joiningDate: z.coerce.date().optional(),
}).superRefine((value, context) => {
    if (value.role === "employee") {
        for (const field of ["employeeId", "department", "designation", "employmentType"]) {
            if (!value[field]) {
                context.addIssue({
                    code: "custom",
                    path: [field],
                    message: `${field} is required for employee invitations`,
                });
            }
        }
    }
    if (value.role === "department_manager" && !value.department) {
        context.addIssue({
            code: "custom",
            path: ["department"],
            message: "Department is required for Department Manager invitations",
        });
    }
});

const portalRoles = {
    admin: ["super_admin"],
    hr: ["hr_manager", "recruiter"],
    employee: ["employee"],
    manager: ["department_manager"],
    candidate: ["candidate"],
};

const createOtpChallenge = async ({ email, purpose, registration, userId }) => {
    const otp = generateOtp();
    const challengeId = generateChallengeId();
    const now = new Date();
    await OtpChallenge.deleteMany({ email, purpose, verified: false });
    const challenge = await OtpChallenge.create({
        challengeId,
        email,
        purpose,
        otpHash: hashOtp(otp),
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
        resendAvailableAt: new Date(now.getTime() + 60 * 1000),
        attempts: 0,
        registration,
        userId,
    });
    try {
        await sendOtpEmail({ email, otp, purpose });
    } catch (error) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        throw error;
    }
    return challenge;
};

const challengeResponse = (challenge) => ({
    success: true,
    message: "Verification code sent",
    data: {
        challengeId: challenge.challengeId,
        email: challenge.email,
        purpose: challenge.purpose,
        expiresAt: challenge.expiresAt,
        resendAvailableAt: challenge.resendAvailableAt,
    },
});

const issueAuthenticatedSession = (res, user) => {
    const token = generateToken(user._id);
    const publicUser = {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: String(user.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_"),
    };
    return res.status(200).cookie("token", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
        maxAge: 24 * 60 * 60 * 1000,
    }).json({
        success: true,
        message: "Verification successful",
        data: { user: publicUser },
        token,
    });
};

export const registerUser = async (req, res, next) => {
    try {
        const validation = registerSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid registration details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const { firstName, lastName, email, password } = validation.data;
        if (await User.exists({ email })) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists",
            });
        }
        const passwordHash = await bcrypt.hash(password, 12);
        const challenge = await createOtpChallenge({
            email,
            purpose: "registration",
            registration: { firstName, lastName, passwordHash, role: "candidate" },
        });
        return res.status(201).json(challengeResponse(challenge));
    } catch (error) {
        next(error);
    }
};

export const registerInvitedUser = async (req, res, next) => {
    try {
        const validation = invitedRegistrationSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid invited registration details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }

        const { firstName, lastName, email, password, invitationToken } = validation.data;
        const invitation = await AccountInvitation.findOne({
            tokenHash: hashOtp(invitationToken),
            email,
            usedAt: null,
            expiresAt: { $gt: new Date() },
        });
        if (!invitation) {
            return res.status(400).json({
                success: false,
                message: "This invitation is invalid, expired, or belongs to another email address",
                errors: [],
            });
        }
        if (invitation.role === "department_manager" && !invitation.managerDepartment) {
            return res.status(400).json({
                success: false,
                message: "This invitation has no department assignment. Ask HR to send a new invitation.",
                errors: [],
            });
        }
        if (await User.exists({ email })) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists",
                errors: [],
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);
        const challenge = await createOtpChallenge({
            email,
            purpose: "registration",
            registration: {
                firstName,
                lastName,
                passwordHash,
                role: invitation.role,
                invitationId: invitation._id,
                employee: invitation.employee,
            },
        });
        return res.status(201).json(challengeResponse(challenge));
    } catch (error) {
        next(error);
    }
};

export const createAccountInvitation = async (req, res, next) => {
    try {
        const validation = invitationSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid invitation details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }

        const {
            email,
            role,
            employeeId,
            department,
            designation,
            employmentType,
            joiningDate,
        } = validation.data;
        const inviterRole = normalizeRole(req.user.role);
        if (
            ["super_admin", "hr_manager"].includes(role) &&
            inviterRole !== "super_admin"
        ) {
            return res.status(403).json({
                success: false,
                message: "Only a super admin can invite administrator or HR accounts",
                errors: [],
            });
        }
        if (await User.exists({ email })) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists",
                errors: [],
            });
        }
        let employeeDetails;
        let managerDepartment;
        if (role === "employee") {
            if (!mongoose.isValidObjectId(department) || !(await Department.exists({ _id: department }))) {
                return res.status(400).json({
                    success: false,
                    message: "Select a valid department for this employee",
                    errors: [],
                });
            }
            if (await Employee.exists({ employeeId: employeeId.toUpperCase() })) {
                return res.status(409).json({
                    success: false,
                    message: "This employee ID is already assigned",
                    errors: [],
                });
            }
            employeeDetails = {
                employeeId,
                department,
                designation,
                employmentType,
                joiningDate: joiningDate || new Date(),
            };
        }
        if (role === "department_manager") {
            if (!mongoose.isValidObjectId(department)) {
                return res.status(400).json({
                    success: false,
                    message: "Select a valid department for this Department Manager",
                    errors: [],
                });
            }
            const selectedDepartment = await Department.findOne({
                _id: department,
                status: { $ne: "Inactive" },
            }).select("_id manager");
            if (!selectedDepartment) {
                return res.status(400).json({
                    success: false,
                    message: "Select an active department for this Department Manager",
                    errors: [],
                });
            }
            if (selectedDepartment.manager) {
                return res.status(409).json({
                    success: false,
                    message: "This department already has an assigned manager",
                    errors: [],
                });
            }
            if (await AccountInvitation.exists({
                role,
                managerDepartment: selectedDepartment._id,
                email: { $ne: email },
                usedAt: null,
                expiresAt: { $gt: new Date() },
            })) {
                return res.status(409).json({
                    success: false,
                    message: "This department already has a pending manager invitation",
                    errors: [],
                });
            }
            managerDepartment = selectedDepartment._id;
        }

        await AccountInvitation.deleteMany({ email, role, usedAt: null });
        const rawToken = generateResetToken();
        const invitation = await AccountInvitation.create({
            email,
            role,
            tokenHash: hashOtp(rawToken),
            invitedBy: req.user._id,
            employee: employeeDetails,
            managerDepartment,
            expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        });

        const registrationPath = {
            super_admin: "/admin/accept-invitation",
            hr_manager: "/hr/accept-invitation",
            employee: "/employee/register",
            department_manager: "/manager/register",
        }[role];
        const baseUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
        const inviteUrl = `${baseUrl}${registrationPath}?invite=${encodeURIComponent(rawToken)}`;
        try {
            await sendAccountInvitation({ email, role, inviteUrl });
        } catch (error) {
            await AccountInvitation.deleteOne({ _id: invitation._id });
            throw error;
        }

        return res.status(201).json({
            success: true,
            message: "Invitation sent",
            data: {
                email,
                role,
                expiresAt: invitation.expiresAt,
            },
        });
    } catch (error) {
        next(error);
    }
};

export const loginUser = async (req, res, next) => {
    try {
        const validation = loginSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid login details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const { email, password, portal } = validation.data;
        const user = await User.findOne({ email }).select("+password");
        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password",
            });
        }
        if (!user.isActive) {
            return res.status(403).json({
                success: false,
                message: "Your account is inactive",
            });
        }
        if (portal && !portalRoles[portal]?.includes(normalizeRole(user.role))) {
            return res.status(403).json({
                success: false,
                message: "These credentials do not have access to this sign-in portal",
                errors: [],
            });
        }
        return issueAuthenticatedSession(res, user);
    } catch (error) {
        next(error);
    }
};

export const verifyOtp = async (req, res, next) => {
    try {
        const validation = otpSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Enter the complete 6-digit verification code",
                errors: [],
            });
        }
        const { challengeId, otp } = validation.data;
        const challenge = await OtpChallenge.findOne({
            challengeId,
            verified: false,
        });
        if (!challenge) {
            return res.status(400).json({
                success: false,
                message: "This verification code is invalid or has already been used",
                errors: [],
            });
        }
        if (challenge.expiresAt <= new Date()) {
            return res.status(400).json({
                success: false,
                message: "This verification code has expired",
                code: "OTP_EXPIRED",
                errors: [],
            });
        }
        if (challenge.attempts >= 5) {
            return res.status(429).json({
                success: false,
                message: "Too many incorrect attempts. Request a new verification code",
                errors: [],
            });
        }

        const claimed = await OtpChallenge.findOneAndUpdate(
            {
                _id: challenge._id,
                verified: false,
                otpHash: hashOtp(otp),
                expiresAt: { $gt: new Date() },
                attempts: { $lt: 5 },
            },
            { $set: { verified: true } },
            { returnDocument: "after" }
        );
        if (!claimed) {
            const updated = await OtpChallenge.findOneAndUpdate(
                { _id: challenge._id, verified: false, attempts: { $lt: 5 } },
                { $inc: { attempts: 1 } },
                { returnDocument: "after" }
            );
            if (!updated || updated.attempts >= 5) {
                return res.status(429).json({
                    success: false,
                    message: "Too many incorrect attempts. Request a new verification code",
                    errors: [],
                });
            }
            return res.status(400).json({
                success: false,
                message: "Invalid verification code",
                errors: [],
            });
        }

        if (claimed.purpose === "registration") {
            const role = normalizeRole(claimed.registration?.role || "candidate");
            let invitationClaim = null;
            if (role !== "candidate") {
                invitationClaim = await AccountInvitation.findOneAndUpdate(
                    {
                        _id: claimed.registration?.invitationId,
                        email: claimed.email,
                        role,
                        usedAt: null,
                        expiresAt: { $gt: new Date() },
                    },
                    { $set: { usedAt: new Date() } },
                    { returnDocument: "after" }
                );
                if (!invitationClaim) {
                    await OtpChallenge.deleteOne({ _id: claimed._id });
                    return res.status(400).json({
                        success: false,
                        message: "This account invitation is invalid, expired, or has already been used",
                        errors: [],
                    });
                }
            }
            let createdUser;
            try {
                createdUser = await User.create({
                    firstName: claimed.registration.firstName,
                    lastName: claimed.registration.lastName,
                    email: claimed.email,
                    password: claimed.registration.passwordHash,
                    role,
                    emailVerified: true,
                });
                if (role === "employee") {
                    await Employee.create({
                        employeeId: invitationClaim.employee.employeeId,
                        department: invitationClaim.employee.department,
                        designation: invitationClaim.employee.designation,
                        employmentType: invitationClaim.employee.employmentType,
                        joiningDate: invitationClaim.employee.joiningDate,
                        user: createdUser._id,
                    });
                }
                if (role === "department_manager") {
                    if (!invitationClaim.managerDepartment) {
                        const error = new Error("The invitation has no department assignment");
                        error.status = 409;
                        throw error;
                    }
                    const assignment = await Department.updateOne(
                        {
                            _id: invitationClaim.managerDepartment,
                            status: { $ne: "Inactive" },
                            manager: null,
                        },
                        { $set: { manager: createdUser._id } }
                    );
                    if (assignment.modifiedCount !== 1) {
                        const error = new Error("The selected department is no longer available for assignment");
                        error.status = 409;
                        throw error;
                    }
                }
                await OtpChallenge.deleteOne({ _id: claimed._id });
                return issueAuthenticatedSession(res, createdUser);
            } catch (error) {
                if (invitationClaim) {
                    await AccountInvitation.updateOne(
                        { _id: invitationClaim._id, usedAt: invitationClaim.usedAt },
                        { $set: { usedAt: null } }
                    );
                }
                await OtpChallenge.deleteOne({ _id: claimed._id });
                if (createdUser) {
                    if (role === "department_manager" && invitationClaim?.managerDepartment) {
                        await Department.updateOne(
                            { _id: invitationClaim.managerDepartment, manager: createdUser._id },
                            { $set: { manager: null } }
                        );
                    }
                    await User.deleteOne({ _id: createdUser._id });
                }
                if (error.code === 11000) {
                    return res.status(409).json({
                        success: false,
                        message: "An account or employee record conflicts with this invitation",
                        errors: [],
                    });
                }
                throw error;
            }
        }

        if (claimed.purpose === "login") {
            const user = await User.findById(claimed.userId);
            if (!user || !user.isActive) {
                return res.status(403).json({
                    success: false,
                    message: "Your account is inactive or unavailable",
                    errors: [],
                });
            }
            await OtpChallenge.deleteOne({ _id: claimed._id });
            return issueAuthenticatedSession(res, user);
        }

        if (claimed.purpose === "password_reset") {
            const resetToken = generateResetToken();
            claimed.resetTokenHash = hashOtp(resetToken);
            await claimed.save();
            return res.status(200).json({
                success: true,
                message: "Verification successful",
                data: {
                    resetToken,
                    expiresAt: claimed.expiresAt,
                },
            });
        }

        return res.status(400).json({
            success: false,
            message: "Unsupported verification request",
            errors: [],
        });
    } catch (error) {
        next(error);
    }
};

export const resendOtp = async (req, res, next) => {
    try {
        const validation = resendSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid verification request",
                errors: [],
            });
        }
        const challenge = await OtpChallenge.findOne({
            challengeId: validation.data.challengeId,
            verified: false,
        });
        if (!challenge) {
            return res.status(400).json({
                success: false,
                message: "This verification request is no longer available",
                errors: [],
            });
        }
        if (challenge.resendAvailableAt > new Date()) {
            return res.status(429).json({
                success: false,
                message: "Please wait before requesting another code",
                retryAfter: Math.ceil((challenge.resendAvailableAt - Date.now()) / 1000),
                errors: [],
            });
        }
        const replacement = await createOtpChallenge({
            email: challenge.email,
            purpose: challenge.purpose,
            registration: challenge.registration,
            userId: challenge.userId,
        });
        return res.status(200).json(challengeResponse(replacement));
    } catch (error) {
        next(error);
    }
};

export const forgotPassword = async (req, res, next) => {
    try {
        const validation = forgotSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "If this email is registered, a reset code will be sent",
                errors: [],
            });
        }
        const email = validation.data.email;
        const user = await User.findOne({ email });
        if (user && user.isActive) {
            const challenge = await createOtpChallenge({
                email,
                purpose: "password_reset",
                userId: user._id,
            });
            return res.status(200).json(challengeResponse(challenge));
        }
        return res.status(200).json({
            success: true,
            message: "If this email is registered, a reset code will be sent",
            data: {},
        });
    } catch (error) {
        next(error);
    }
};

export const resetPassword = async (req, res, next) => {
    try {
        const validation = resetPasswordSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid password reset details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const challenge = await OtpChallenge.findOneAndUpdate(
            {
                purpose: "password_reset",
                verified: true,
                resetTokenHash: hashOtp(validation.data.resetToken),
                expiresAt: { $gt: new Date() },
            },
            { $set: { verified: false }, $unset: { resetTokenHash: "" } },
            { returnDocument: "after" }
        );
        if (!challenge) {
            return res.status(400).json({
                success: false,
                message: "This password reset request is invalid or has expired",
                errors: [],
            });
        }
        const user = await User.findById(challenge.userId).select("+password");
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found",
                errors: [],
            });
        }
        user.password = await bcrypt.hash(validation.data.newPassword, 12);
        await user.save();
        await sendPasswordChangedEmail(user.email);
        return res.status(200).json({
            success: true,
            message: "Password changed successfully",
            data: {},
        });
    } catch (error) {
        next(error);
    }
};

export const getModuleAccess = async (req, res) => {
    const moduleRoles = {
        admin: ["super_admin"],
        hr: ["hr_manager", "recruiter"],
        manager: ["department_manager"],
        employee: ["employee"],
    };
    const role = String(req.user.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const allowed = Boolean(moduleRoles[req.params.module]?.includes(role));
    return res.status(allowed ? 200 : 403).json({
        success: allowed,
        message: allowed ? "Module access granted" : "Module access denied",
        data: { module: req.params.module, allowed },
    });
};

export const getProfile = async (req, res, next) => {
    try {
        const publicUser = req.user.toObject ? req.user.toObject() : { ...req.user };
        publicUser.role = String(publicUser.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        return res.status(200).json({
            success: true,
            message: "Profile retrieved successfully",
            data: { user: publicUser },
        });
    } catch (error) {
        next(error);
    }
};

export const logoutUser = async (req, res) => {
    return res.status(200)
        .clearCookie("token", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
        })
        .json({
            success: true,
            message: "Logout successful",
            data: {},
        });
};

export const changePassword = async (req, res, next) => {
    try {
        const validation = changePasswordSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid password details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }

        const { currentPassword, newPassword } = validation.data;
        const user = await User.findById(req.user._id).select("+password");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found",
                errors: [],
            });
        }

        const isPasswordCorrect = await bcrypt.compare(
            currentPassword,
            user.password
        );

        if (!isPasswordCorrect) {
            return res.status(401).json({
                success: false,
                message: "Current password is incorrect",
                errors: [],
            });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({
                success: false,
                message: "New password must be different from the current password",
                errors: [],
            });
        }

        user.password = await bcrypt.hash(newPassword, 12);
        await user.save();

        return res.status(200).json({
            success: true,
            message: "Password changed successfully",
            data: {},
        });
    } catch (error) {
        next(error);
    }
};

export const setAccountStatus = async (req, res, next) => {
    try {
        const validation = statusSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid account status",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }

        if (req.user._id.toString() === req.params.userId) {
            return res.status(403).json({
                success: false,
                message: "You cannot change your own account status",
                errors: [],
            });
        }

        const user = await User.findById(req.params.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found",
                errors: [],
            });
        }

        user.isActive = validation.data.isActive;
        await user.save();

        return res.status(200).json({
            success: true,
            message: validation.data.isActive
                ? "Account activated successfully"
                : "Account deactivated successfully",
            data: {
                user: {
                    id: user._id,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    role: user.role,
                    isActive: user.isActive,
                },
            },
        });
    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID",
                errors: [],
            });
        }
        next(error);
    }
};