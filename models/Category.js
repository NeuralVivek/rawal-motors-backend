import mongoose, { Schema } from 'mongoose';

const CategorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    image: { type: String, default: '' },
    imagePublicId: { type: String, default: '' },
    imageAlt: { type: String, default: '' },
    itemCount: { type: Number, default: 0 },
    order: { type: Number, default: 0 },
    showOnHome: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Category = mongoose.models.Category || mongoose.model('Category', CategorySchema);
