import crypto from "node:crypto";

export const generateOtp = () =>
    crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

export const hashOtp = (otp) =>
    crypto.createHash("sha256").update(String(otp)).digest("hex");

export const generateChallengeId = () => crypto.randomUUID();

export const generateResetToken = () =>
    crypto.randomBytes(32).toString("hex");
