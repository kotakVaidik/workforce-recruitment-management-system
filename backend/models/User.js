import mongoose from "mongoose";
const userSchema = new mongoose.Schema({
    firstName: {
        type: String,
        required: true,
        trim: true,
    },
    lastName: {
        type: String,
        required: true,
        trim: true,
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
    },
    password: {
        type: String,
        required: true,
        minlength: 8,
        select: false,
    },
    role:{
        type: String,
        enum: [
            "super_admin",
            "hr_manager",
            "recruiter",
            "department_manager",
            "employee",
            "candidate",
        ],
        default: "candidate",
    },
    isActive:{
        type: Boolean,
        default:true,
    },
    emailVerified:{
        type: Boolean,
        default:true,
    },
},
    {
        timestamps:true,
    }
);

const User = mongoose.model("User",userSchema);
export default User;