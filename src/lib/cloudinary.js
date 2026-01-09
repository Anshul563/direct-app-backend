// src/lib/cloudinary.ts
import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";
dotenv.config();
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});
export const generateSignature = () => {
    const timestamp = Math.round(new Date().getTime() / 1000);
    // We want to sign a request that allows image uploads
    const signature = cloudinary.utils.api_sign_request({
        timestamp: timestamp,
        folder: "direct-messaging-app", // Folder in your Cloudinary dashboard
    }, process.env.CLOUDINARY_API_SECRET);
    return { timestamp, signature };
};
export default cloudinary;
//# sourceMappingURL=cloudinary.js.map