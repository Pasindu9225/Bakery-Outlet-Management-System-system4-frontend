// Service charge (client 29 Nov): percent % of the bill after discounts, rounded to cents half-up exactly as the
// server does (BigDecimal HALF_UP). Worked in whole cents so 333.33 x 7.5% gives 25.00, not 24.99.
export const serviceChargeOf = (amount, percent) => {
  const cents = Math.round((Number(amount) || 0) * 100);
  const basis = Math.round((Number(percent) || 0) * 100);   // the Admin's % has at most 2 decimals
  if (cents <= 0 || basis <= 0) return 0;
  return Math.round((cents * basis) / 10000) / 100;
};
