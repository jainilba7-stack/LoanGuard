import mongoose from 'mongoose';

const citationSchema = new mongoose.Schema({ sourceFile: String, page: Number, score: Number }, { _id: false });
const loanAuditSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  bankName: { type: String, required: true, trim: true },
  loanRefNumber: { type: String, required: true, trim: true, uppercase: true },
  loanType: { type: String, default: 'Home Loan' },
  rateType: { type: String, enum: ['floating', 'fixed'], default: 'floating' },
  principal: { type: Number, required: true },
  interestRate: { type: Number, required: true },
  tenureMonths: { type: Number, required: true },
  statedEmi: { type: Number, required: true },
  calculatedEmi: { type: Number, required: true },
  effectiveApr: { type: Number, default: 0 },
  processingFee: { type: Number, default: 0 },
  foreclosureClause: { type: String, default: '' },
  receiptUrl: { type: String, default: '' },
  fraudFlags: { type: [String], default: [] },
  riskScore: { type: Number, default: 10, min: 0, max: 100 },
  riskLevel: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'LOW' },
  aiExplanation: { type: String, default: '' },
  citations: { type: [citationSchema], default: [] },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  reviewNote: { type: String, default: '' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

loanAuditSchema.index({ user: 1, loanRefNumber: 1 }, { unique: true });
export default mongoose.model('LoanAudit', loanAuditSchema);
