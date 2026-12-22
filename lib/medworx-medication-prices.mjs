// Opt-in clinic template only; not a global default or automatic posting hook.
export const medworxMedicationPrices = Object.freeze([
  {
    "code": "MW-SEMAGLUTIDE-0.25",
    "medication": "semaglutide",
    "value": 0.25,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 9900,
    "selfPay": true
  },
  {
    "code": "MW-SEMAGLUTIDE-0.5",
    "medication": "semaglutide",
    "value": 0.5,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 9900,
    "selfPay": true
  },
  {
    "code": "MW-SEMAGLUTIDE-1",
    "medication": "semaglutide",
    "value": 1,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 10900,
    "selfPay": true
  },
  {
    "code": "MW-SEMAGLUTIDE-1.7",
    "medication": "semaglutide",
    "value": 1.7,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 11900,
    "selfPay": true
  },
  {
    "code": "MW-SEMAGLUTIDE-2.4",
    "medication": "semaglutide",
    "value": 2.4,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 12900,
    "selfPay": true
  },
  {
    "code": "MW-TIRZEPATIDE-2.5",
    "medication": "tirzepatide",
    "value": 2.5,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 20900,
    "selfPay": true
  },
  {
    "code": "MW-TIRZEPATIDE-5",
    "medication": "tirzepatide",
    "value": 5,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 20900,
    "selfPay": true
  },
  {
    "code": "MW-TIRZEPATIDE-7.5",
    "medication": "tirzepatide",
    "value": 7.5,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 21900,
    "selfPay": true
  },
  {
    "code": "MW-TIRZEPATIDE-10",
    "medication": "tirzepatide",
    "value": 10,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 23900,
    "selfPay": true
  },
  {
    "code": "MW-TIRZEPATIDE-12.5",
    "medication": "tirzepatide",
    "value": 12.5,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 24900,
    "selfPay": true
  },
  {
    "code": "MW-TIRZEPATIDE-15",
    "medication": "tirzepatide",
    "value": 15,
    "unit": "weekly-dose-mg-monthly-supply",
    "amountCents": 25900,
    "selfPay": true
  },
  {
    "code": "MW-PHENTERMINE-30",
    "medication": "phentermine",
    "value": 30,
    "unit": "tablets",
    "amountCents": 4900,
    "selfPay": true
  },
  {
    "code": "MW-PHENTERMINE-45",
    "medication": "phentermine",
    "value": 45,
    "unit": "tablets",
    "amountCents": 6500,
    "selfPay": true
  },
  {
    "code": "MW-CYANOCOBALAMIN-1",
    "medication": "cyanocobalamin",
    "value": 1,
    "unit": "injection",
    "amountCents": 1000,
    "selfPay": true
  },
  {
    "code": "MW-LIPOTROPIC-1",
    "medication": "lipotropic",
    "value": 1,
    "unit": "injection",
    "amountCents": 1800,
    "selfPay": true
  }
].map(Object.freeze));
export function medicationPrice(code) { return medworxMedicationPrices.find(row => row.code === code) ?? null; }
