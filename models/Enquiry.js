import mongoose, { Schema } from 'mongoose';

const EnquirySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    type: { type: String, enum: ['part', 'scrap', 'general'], default: 'part' },
    customerName: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, default: '' },
    productId: { type: String, default: '' },
    productName: { type: String, default: '' },
    carBrand: { type: String, required: true },
    carModel: { type: String, required: true },
    carYear: { type: String, default: '' },
    message: { type: String, default: '' },
    status: { type: String, enum: ['new', 'contacted', 'quoted', 'closed'], default: 'new' },
  },
  { timestamps: true }
);

export const Enquiry = mongoose.models.Enquiry || mongoose.model('Enquiry', EnquirySchema);
