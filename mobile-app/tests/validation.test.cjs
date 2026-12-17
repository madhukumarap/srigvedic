const test = require('node:test');
const assert = require('node:assert/strict');
const {normalizePhone,validPhone,validOtp,validAge,validEmail,dayIso,bookingTime,stayNights,todayIndia,money}=require('../src/utils/validation.ts');
const {endpoints,catalogPath}=require('../src/api/endpoints.ts');
test('phone normalization matches the backend Indian phone schema',()=>{
  for(const phone of ['9876543210','+91 98765-43210','919876543210']) assert.equal(normalizePhone(phone),'9876543210');
  assert.equal(validPhone(normalizePhone('5678901234')),false);
  assert.equal(validPhone('9876543210'),true);
  assert.equal(validOtp('123456'),true);assert.equal(validOtp('12345a'),false);
});
test('profile validates optional age and email',()=>{
  assert.equal(validAge(''),true); assert.equal(validAge('120'),true);
  assert.equal(validAge('0'),false); assert.equal(validAge('121'),false);assert.equal(validAge('2.5'),false);
  assert.equal(validEmail(''),true);assert.equal(validEmail('person@example.com'),true);assert.equal(validEmail('bad.email'),false);
});
test('calendar dates reject impossible days and convert pooja IST to UTC',()=>{
  assert.equal(dayIso('2027-02-29'),null); assert.equal(dayIso('2028-02-29'),'2028-02-29T00:00:00.000Z');
  assert.equal(dayIso('2027-04-31'),null);assert.equal(dayIso('2027-1-01'),null);
  assert.equal(bookingTime('2027-01-01','09:00'),'2027-01-01T03:30:00.000Z');
  assert.equal(bookingTime('2027-01-01','24:00'),null);
  assert.equal(todayIndia(new Date('2027-01-01T20:00:00Z')),'2027-01-02');
});
test('room stays use consistent UTC dates and valid durations',()=>{
  assert.equal(stayNights('2027-01-01','2027-01-04'),3);
  assert.equal(stayNights('2027-01-02','2027-01-01'),0);
  assert.equal(stayNights('invalid','2027-01-04'),0);
});
test('the API paths match the supplied route contract',()=>{
  assert.equal(endpoints.profile,'/users/profile');assert.equal(endpoints.events,'/community/events');
  assert.equal(catalogPath('pandits',42),'/temples/42/pandits');assert.throws(()=>catalogPath('pandits'));
  const url=new URL('http://test/api/v1'+endpoints.availability(2,'2027-01-01T00:00:00.000Z','2027-01-04T00:00:00.000Z'));
  assert.equal(url.pathname,'/api/v1/temple-rooms/availability');assert.equal(url.searchParams.get('templeId'),'2');
  assert.equal(url.searchParams.get('checkIn'),'2027-01-01T00:00:00.000Z');
  assert.equal(endpoints.myBookings,'/bookings/my');assert.equal(endpoints.verifyPayment,'/payments/verify');
  assert.equal(money('123.50'),'₹123.5');assert.equal(money(undefined),'—');
});
