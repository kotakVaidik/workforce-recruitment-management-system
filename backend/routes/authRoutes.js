import express from "express";
import{
    registerUser,
    loginUser,
    getProfile,
    logoutUser,
    changePassword,
    setAccountStatus,
    verifyOtp,
    resendOtp,
    forgotPassword,
    resetPassword,
    getModuleAccess,
    registerInvitedUser,
    createAccountInvitation,
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";

const router = express.Router();

// Registration API
router.post("/register",registerUser);
router.post("/register-invited", registerInvitedUser);
router.post(
    "/invitations",
    protect,
    authorize("super_admin", "hr_manager"),
    createAccountInvitation
);

// Login API
router.post("/login",loginUser);
router.post("/verify-otp", verifyOtp);
router.post("/resend-otp", resendOtp);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

router.get("/me", protect, getProfile);
router.get("/module-access/:module", protect, getModuleAccess);
router.post("/logout", protect, logoutUser);
router.patch("/change-password", protect, changePassword);
router.patch(
    "/users/:userId/status",
    protect,
    authorize("super_admin", "hr_manager"),
    setAccountStatus
);

export default router;