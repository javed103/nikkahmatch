// services/upload.js — Photo upload: Cloudinary if configured, else local disk

const path = require('path');
const fs = require('fs');

// ── Determine strategy ─────────────────────────────
function isCloudinaryConfigured() {
  return !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

// ── Cloudinary upload ──────────────────────────────
async function uploadToCloudinary(filePath, folder = 'nikkahmatch/profiles') {
  const cloudinary = require('cloudinary').v2;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });

  const result = await cloudinary.uploader.upload(filePath, {
    folder,
    transformation: [
      { width: 800, height: 800, crop: 'limit', quality: 'auto:good' },
      { fetch_format: 'auto' }
    ],
    resource_type: 'image',
  });

  // Clean up local temp file
  try { fs.unlinkSync(filePath); } catch (_) {}

  return {
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width,
    height: result.height,
  };
}

// ── Delete from Cloudinary ─────────────────────────
async function deleteFromCloudinary(publicId) {
  if (!publicId) return;
  const cloudinary = require('cloudinary').v2;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  await cloudinary.uploader.destroy(publicId);
}

// ── Process & optimize local upload ───────────────
async function processLocalUpload(filePath, outputDir) {
  try {
    const sharp = require('sharp');
    const filename = path.basename(filePath);
    const outputPath = path.join(outputDir, filename.replace(/\.[^.]+$/, '.webp'));

    await sharp(filePath)
      .resize(800, 800, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toFile(outputPath);

    // Remove original
    fs.unlinkSync(filePath);
    return outputPath;
  } catch (_) {
    // If sharp fails, return original
    return filePath;
  }
}

// ── Main upload function ───────────────────────────
// Returns { url, publicId? } regardless of strategy
async function uploadPhoto(filePath, userId) {
  if (isCloudinaryConfigured()) {
    return await uploadToCloudinary(filePath, `nikkahmatch/${userId}`);
  }

  // Local storage: optimize with sharp
  const uploadDir = path.join(process.env.UPLOAD_DIR || './uploads', userId);
  const processed = await processLocalUpload(filePath, uploadDir);
  const relPath = '/' + path.relative('.', processed).replace(/\\/g, '/');
  return { url: relPath, publicId: null };
}

// ── Main delete function ───────────────────────────
async function deletePhoto(url, publicId) {
  if (publicId && isCloudinaryConfigured()) {
    await deleteFromCloudinary(publicId);
    return;
  }
  // Local file
  if (url && url.startsWith('/uploads/')) {
    const filePath = '.' + url;
    try { fs.unlinkSync(filePath); } catch (_) {}
  }
}

module.exports = { uploadPhoto, deletePhoto, isCloudinaryConfigured };
