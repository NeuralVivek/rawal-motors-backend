import mongoose, { Schema } from 'mongoose';

const ProductSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    description: { type: String, required: true },
    condition: { type: String, enum: ['new', 'used'], required: true },
    categoryId: { type: String, required: true },
    categoryName: { type: String, required: true },
    compatibleBrands: [{ type: String }],
    compatibleModels: { type: String, required: true },
    oemPartNumber: { type: String, default: '' },
    images: [{ type: String }],
    cloudinaryPublicIds: [{ type: String }],
    imageAlt: { type: String, default: '' },
    visible: { type: Boolean, default: true },
    featured: { type: Boolean, default: false },
    inStock: { type: Boolean, default: true },
    warranty: { type: String, default: '30-Day Fitment Guarantee' },
  },
  { timestamps: true }
);

export const Product = mongoose.models.Product || mongoose.model('Product', ProductSchema);
