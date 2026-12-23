/** Canonical representation used by User.phone and OtpVerification.phone. */
function normalizePhone(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return '';
  let phone = String(input)
    .trim()
    .replace(/[\s()-]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(phone)) phone = phone.slice(3);
  else if (/^91[6-9]\d{9}$/.test(phone)) phone = phone.slice(2);
  return /^[6-9]\d{9}$/.test(phone) ? phone : '';
}
module.exports = { normalizePhone };
