import mongoose, { Schema } from 'mongoose';

const SiteConfigSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    settings: { type: Schema.Types.Mixed, required: true },
    adminPasswordHash: { type: String, default: '' },
  },
  { timestamps: true }
);

export const SiteConfig = mongoose.models.SiteConfig || mongoose.model('SiteConfig', SiteConfigSchema);
