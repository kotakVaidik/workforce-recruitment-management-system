import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/User.js";

dotenv.config();

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;

if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI must be set.");
    process.exit(1);
}

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error("Set ADMIN_EMAIL to a valid email address.");
    process.exit(1);
}

if (!password || password.length < 8) {
    console.error("Set ADMIN_PASSWORD to a password with at least 8 characters.");
    process.exit(1);
}

try {
    await mongoose.connect(process.env.MONGODB_URI);

    const superAdmins = await User.find({ role: "super_admin" });
    if (superAdmins.length !== 1) {
        throw new Error("Expected exactly one existing super-admin account.");
    }

    const emailOwner = await User.findOne({ email });
    if (emailOwner && !emailOwner._id.equals(superAdmins[0]._id)) {
        throw new Error("The requested email is already assigned to another account.");
    }

    superAdmins[0].email = email;
    superAdmins[0].password = await bcrypt.hash(password, 12);
    await superAdmins[0].save();

    console.log("Super-admin credentials updated. The password is stored as a hash.");
} catch (error) {
    console.error(`Super-admin credentials were not updated: ${error.message}`);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
