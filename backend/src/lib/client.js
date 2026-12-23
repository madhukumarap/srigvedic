// Normal processes always resolve the generated MySQL client.
// Only the local sandbox entry point and workflow tests select an isolated client.
let isolated;
exports.get = () => isolated || require('@prisma/client');
exports.useIsolatedClient = (client) => {
  if (isolated || process.env.NODE_ENV === 'production') throw Error('Cannot switch database clients.');
  isolated = client;
};
