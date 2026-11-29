import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            trim: true,
            maxlength: 100,
        },
        description: {
            type: String,
            trim: true,
            maxlength: 500,
        },
        type: {
            type: String,
            enum: ["direct", "group"],
            required: true,
            index: true,
        },
        // Sorted pair key ("idA_idB") for direct chats so two users never get duplicate DMs
        directKey: {
            type: String,
            trim: true,
        },
        members: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
        ],
        department: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
            default: null,
            index: true,
        },
        isCrossDepartment: {
            type: Boolean,
            default: false,
        },
        isManagerOnly: {
            type: Boolean,
            default: false,
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        admins: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        lastMessage: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },
    },
    { timestamps: true }
);

conversationSchema.index({ members: 1, updatedAt: -1 });
conversationSchema.index({ directKey: 1 }, { unique: true, sparse: true });

export default mongoose.model("Conversation", conversationSchema);
