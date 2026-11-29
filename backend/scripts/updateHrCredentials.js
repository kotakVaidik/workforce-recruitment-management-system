import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/User.js";

dotenv.config();

const email = process.env.HR_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;

if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI must be set.");
    process.exit(1);
}

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error("Set HR_EMAIL to a valid email address.");
    process.exit(1);
}

if (!password || password.length < 8) {
    console.error("Set ADMIN_PASSWORD to a password with at least 8 characters.");
    process.exit(1);
}

try {
    await mongoose.connect(process.env.MONGODB_URI);

    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    if (adminEmail === email) {
        throw new Error("HR_EMAIL must be different from ADMIN_EMAIL because account emails must be unique.");
    }

    const hrManagers = await User.find({ role: "hr_manager" });
    if (hrManagers.length > 1) {
        throw new Error("Expected zero or one existing HR-manager account.");
    }

    const emailOwner = await User.findOne({ email });
    if (emailOwner && hrManagers.length === 0) {
        throw new Error("HR_EMAIL is already assigned to another account.");
    }
    if (emailOwner && !emailOwner._id.equals(hrManagers[0]._id)) {
        throw new Error("HR_EMAIL is already assigned to another account.");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    if (hrManagers.length === 1) {
        hrManagers[0].email = email;
        hrManagers[0].password = passwordHash;
        hrManagers[0].isActive = true;
        await hrManagers[0].save();
    } else {
        await User.create({
            firstName: "HR",
            lastName: "Manager",
            email,
            password: passwordHash,
            role: "hr_manager",
            isActive: true,
            emailVerified: true,
        });
    }

    console.log("HR credentials updated. The password is stored as a hash.");
} catch (error) {
    console.error(`HR credentials were not updated: ${error.message}`);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
