// Features built from the client's 29-30 Nov list. Switched off until the client wants them (owner 1 Dec):
// the code stays, the screens hide them. true = on. Change and deploy the frontend to turn one on.
export const FEATURES = {
  barcode: false,        // scanning at the POS, Barcode box on products
  serviceCharge: false,  // Admin > Service Charge, Table Billing tick
  addons: false,         // raw material add-ons, product add-on prices, POS picker
  offline: false,        // counter billing with no internet (bills kept on the computer)
};
